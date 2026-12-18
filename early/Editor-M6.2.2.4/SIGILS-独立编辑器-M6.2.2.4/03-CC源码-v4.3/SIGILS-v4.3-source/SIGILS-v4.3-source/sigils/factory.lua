local PeripheralCache = require('sigils.PeripheralCache')
--- factory.lua: Functions for modifying the factory data structure (in place)
local Machine = require('sigils.machine')
local Utils = require('sigils.utils')

---A data structure for a Factory matching `/server/src/types/core-types.ts#Factory`
---@class Factory

---A data structure for a Machine matching `/server/src/types/core-types.ts#Machine`
---@class Machine

---A data structure for a Group matching `/server/src/types/core-types.ts#Group`
---@class Group

local getFactoryPath
local isFactoryHealthy

---Write text to a file and always close the handle, including on write errors.
local function writeTextFile(path, contents)
  local handle = fs.open(path, 'w')
  if not handle then error('Unable to open file for writing: ' .. path) end

  local writeOk, writeErr = pcall(function() handle.write(contents) end)
  local closeOk, closeErr = pcall(function() handle.close() end)

  if not writeOk then error(writeErr) end
  if not closeOk then error(closeErr) end
end

local function readTextFile(path)
  if not fs.exists(path) or fs.isDir(path) then return nil end
  local handle = fs.open(path, 'r')
  if not handle then return nil end

  local readOk, contents = pcall(function() return handle.readAll() end)
  local closeOk = pcall(function() handle.close() end)
  if not readOk or not closeOk or type(contents) ~= 'string' then return nil end
  return contents
end

local function removeIfExists(path)
  if fs.exists(path) then fs.delete(path) end
end

---Check whether a file is a structurally valid factory JSON document.
---The website-facing schema is deliberately unchanged.
---@param filePath? string
---@return boolean
isFactoryHealthy = function(filePath)
  local path = filePath or getFactoryPath()
  local contents = readTextFile(path)
  if not contents then return false end

  local ok, parsed = pcall(textutils.unserializeJSON, contents)
  if not ok or type(parsed) ~= 'table' then return false end

  for _, key in ipairs({ 'machines', 'groups', 'pipes', 'missing', 'available' }) do
    if type(parsed[key]) ~= 'table' then return false end
  end

  return true
end

---Move a verified backup into place without deleting the only good backup first.
local function promoteBackup(backupTempPath, backupPath)
  local backupPreviousPath = backupPath .. '.prev'

  if fs.exists(backupPath) then
    if isFactoryHealthy(backupPath) then
      -- The active backup is known-good, so it can replace an older recovery copy.
      removeIfExists(backupPreviousPath)
      fs.move(backupPath, backupPreviousPath)
    else
      -- Keep a valid .prev recovery copy until the new backup is promoted.
      removeIfExists(backupPath)
    end
  end

  local moveOk, moveErr = pcall(function()
    fs.move(backupTempPath, backupPath)
  end)

  if not moveOk then
    if fs.exists(backupPath) then removeIfExists(backupPath) end
    if isFactoryHealthy(backupPreviousPath) then
      pcall(function() fs.move(backupPreviousPath, backupPath) end)
    end
    error('Unable to promote factory backup: ' .. tostring(moveErr))
  end

  if not isFactoryHealthy(backupPath) then
    removeIfExists(backupPath)
    if isFactoryHealthy(backupPreviousPath) then
      pcall(function() fs.move(backupPreviousPath, backupPath) end)
    end
    error('Promoted factory backup failed validation')
  end

  removeIfExists(backupPreviousPath)
end

---Create and recoverably promote a verified copy of the current factory file.
local function writeBackupFrom(sourcePath)
  local backupPath = Utils.absolutePathTo('factory.json.bak')
  local backupTempPath = backupPath .. '.tmp'
  removeIfExists(backupTempPath)

  fs.copy(sourcePath, backupTempPath)
  if not isFactoryHealthy(backupTempPath) then
    removeIfExists(backupTempPath)
    error('Factory backup copy failed validation')
  end

  promoteBackup(backupTempPath, backupPath)
end

---Save a factory through a verified temporary file and recoverable previous file.
---No new fields are added to the website-facing factory JSON.
---@param factory Factory
local function saveFactory(factory)
  local factoryPath = getFactoryPath and getFactoryPath() or Utils.absolutePathTo('factory.json')
  local tempPath = factoryPath .. '.tmp'
  local previousPath = factoryPath .. '.prev'

  local encodeOk, json = pcall(textutils.serializeJSON, factory)
  if not encodeOk or type(json) ~= 'string' then
    error('Unable to serialize factory.json: ' .. tostring(json))
  end

  removeIfExists(tempPath)
  local writeOk, writeErr = pcall(writeTextFile, tempPath, json)
  if not writeOk then
    removeIfExists(tempPath)
    error('Unable to write temporary factory.json: ' .. tostring(writeErr))
  end

  if not isFactoryHealthy(tempPath) then
    removeIfExists(tempPath)
    error('Refusing to replace factory.json: temporary JSON failed validation')
  end

  -- A corrupt live file is never silently promoted over the last known-good copy.
  if fs.exists(factoryPath) and not isFactoryHealthy(factoryPath) then
    removeIfExists(tempPath)
    error('Refusing to overwrite an unhealthy factory.json; run recovery first')
  end

  -- Preserve the old live configuration as the new backup before replacing it.
  local backupSourcePath = isFactoryHealthy(factoryPath) and factoryPath or
    (isFactoryHealthy(previousPath) and previousPath or nil)
  if backupSourcePath then
    local backupOk, backupErr = pcall(writeBackupFrom, backupSourcePath)
    if not backupOk then
      removeIfExists(tempPath)
      error('Unable to preserve last known-good factory config: ' .. tostring(backupErr))
    end
  end

  removeIfExists(previousPath)
  if fs.exists(factoryPath) then
    local previousMoveOk, previousMoveErr = pcall(function() fs.move(factoryPath, previousPath) end)
    if not previousMoveOk then
      if isFactoryHealthy(factoryPath) then removeIfExists(tempPath) end
      error('Unable to preserve previous factory.json: ' .. tostring(previousMoveErr))
    end
  end

  local moveOk, moveErr = pcall(function()
    fs.move(tempPath, factoryPath)
  end)
  if not moveOk then
    if not fs.exists(factoryPath) and isFactoryHealthy(previousPath) then
      pcall(function() fs.move(previousPath, factoryPath) end)
    end
    -- Keep a valid temp file for startup recovery if the promotion failed.
    error('Unable to promote temporary factory config: ' .. tostring(moveErr))
  end

  if not isFactoryHealthy(factoryPath) then
    removeIfExists(factoryPath)
    if isFactoryHealthy(previousPath) then
      pcall(function() fs.move(previousPath, factoryPath) end)
    end
    error('Saved factory.json failed validation; previous file restored if available')
  end

  removeIfExists(previousPath)
  removeIfExists(tempPath)

  -- Explicit success signal: callers must not treat a non-throwing pcall as
  -- proof that the file was written.
  return true
end

---Path to the factory.json config file
---@return string path Absolute path to factory.json
getFactoryPath = function()
  return Utils.absolutePathTo('factory.json')
end

---Path to the single backup copy of factory.json
---@return string path Absolute path to factory.json.bak
local function getBackupPath()
  return Utils.absolutePathTo('factory.json.bak')
end

---Back up the current factory.json without risking the previous backup on failure.
---@return boolean backedUp
local function backupFactory()
  if not isFactoryHealthy() then
    print('[SIGILS] factory.json is corrupt or missing - skipping backup')
    return false
  end

  local ok, err = pcall(writeBackupFrom, getFactoryPath())
  if not ok then
    print('[SIGILS] Failed to back up factory.json: ' .. tostring(err))
    return false
  end

  print('[SIGILS] factory.json backed up to factory.json.bak')
  return true
end

---Recover the live config and backup after an interrupted save.
---@return boolean recovered
local function recoverFactory()
  local factoryPath = getFactoryPath()
  local tempPath = factoryPath .. '.tmp'
  local previousPath = factoryPath .. '.prev'
  local backupPath = getBackupPath()
  local backupTempPath = backupPath .. '.tmp'
  local backupPreviousPath = backupPath .. '.prev'

  local function promoteCandidate(sourcePath, copyInstead)
    if not isFactoryHealthy(sourcePath) then return false end
    removeIfExists(factoryPath)
    local ok = pcall(function()
      if copyInstead then
        fs.copy(sourcePath, factoryPath)
      else
        fs.move(sourcePath, factoryPath)
      end
    end)
    return ok and isFactoryHealthy(factoryPath)
  end

  if not isFactoryHealthy(factoryPath) then
    -- A complete temp file represents a save whose final rename was interrupted.
    if not promoteCandidate(tempPath, false) and
       not promoteCandidate(previousPath, false) and
       not promoteCandidate(backupPath, true) and
       not promoteCandidate(backupTempPath, true) and
       not promoteCandidate(backupPreviousPath, true) then
      return false
    end
  end

  -- Repair the backup independently. A healthy live config always takes priority.
  if isFactoryHealthy(backupPath) then
    removeIfExists(backupTempPath)
    removeIfExists(backupPreviousPath)
  elseif isFactoryHealthy(backupTempPath) then
    local ok = pcall(promoteBackup, backupTempPath, backupPath)
    if not ok and isFactoryHealthy(backupPreviousPath) then
      removeIfExists(backupPath)
      pcall(function() fs.move(backupPreviousPath, backupPath) end)
    end
  elseif isFactoryHealthy(backupPreviousPath) then
    removeIfExists(backupPath)
    pcall(function() fs.move(backupPreviousPath, backupPath) end)
  end

  if isFactoryHealthy(factoryPath) then
    removeIfExists(tempPath)
    removeIfExists(previousPath)
    return true
  end

  return false
end

---Add a pipe to a factory
---@param factory Factory Factory to add to
---@param pipe Pipe Pipe to add
---@return table diffs List of jsondiffpatch Deltas for the factory
local function pipeAdd (factory, pipe)
  factory.pipes[pipe.id] = pipe

  local diff = {
    pipes = {
      [pipe.id] = {pipe}
    }
  }
  return {diff}
end

---Delete a pipe from a factory
---@param factory Factory Factory to delete from
---@param pipeId string ID of pipe to remove
---@return table diffs List of jsondiffpatch Deltas for the factory
local function pipeDel (factory, pipeId)
  factory.pipes[pipeId] = nil

  local diff = {
    pipes = {
      [pipeId] = {
        nil, 0, 0
      }
    }
  }
  return {diff}
end

---Edit a pipe in a factory
---@param factory Factory Factory the pipe is in
---@param pipeId string ID of pipe to edit
---@param edits table Map of keys to edit -> new values
---@return table diffs List of jsondiffpatch Deltas for the factory
local function pipeEdit (factory, pipeId, edits)
  local pipe = factory.pipes[pipeId]

  local diff = {
    pipes = {
      [pipeId] = {}
    }
  }

  for k, v in pairs(edits) do
    diff.pipes[pipe.id][k] = {nil, v}
    pipe[k] = v
  end

  return {diff}
end


---Edit a machine in the factory
---@param factory Factory Factory the machine is in
---@param machineId string ID of machine to edit
---@param edits table Map of keys to edit -> new values
---@return table diffs List of jsondiffpatch Deltas for the factory
local function machineEdit (factory, machineId, edits)
  local machine = factory.machines[machineId]

  local diff = {
    machines = {
      [machineId] = {}
    }
  }

  for k, v in pairs(edits) do
    diff.machines[machineId][k] = {
      nil,
      v
    }
    machine[k] = v
  end

  return {diff}
end

---Add a newly created group to a machine in the factory
---@param factory Factory Factory the machine is in
---@param group Group New group to add
---@param machineId? string ID of machine to add the group to. If provided, the group ID will be added to the machine's group list.
---@return table diffs List of jsondiffpatch Deltas for the factory
local function groupAdd (factory, group, machineId)
  local diff = {
    groups = {
      [group.id] = {group}
    }
  }

  factory.groups[group.id] = group

  if machineId then
    local machineUpdatedGroups = Utils.shallowCopy(factory.machines[machineId].groups)
    table.insert(machineUpdatedGroups, group.id)

    return Utils.concatArrays(
      {diff},
      machineEdit(factory, machineId, { groups=machineUpdatedGroups })
    )
  end

  return {diff}
end

---Delete a machine from the factory
---@param factory Factory Factory to delete from
---@param machineId string ID of the machine to delete
---@return table diffs List of jsondiffpatch Deltas for the factory
local function machineDel (factory, machineId)
  factory.machines[machineId] = nil

  local diff = {
    machines = {
      [machineId] = {
        nil, 0, 0
      }
    }
  }
  return {diff}
end

---Delete a group from the factory
---@param factory Factory Factory the group is in
---@param groupId string ID of group to remove
---@return table diffs List of jsondiffpatch Deltas for the factory
local function groupDel (factory, groupId)
  local oldGroup = factory.groups[groupId]
  factory.groups[groupId] = nil

  local diff = {
    groups = {
      [groupId] = {
        nil, 0, 0
      }
    }
  }

  -- delete all pipes that have this group at either end
  local pipeDels = {}
  for pipeId, pipe in pairs(factory.pipes) do
    if pipe.from == groupId or pipe.to == groupId then
      table.insert(pipeDels, pipeDel(factory, pipeId))
    end
  end
  pipeDels = Utils.concatArrays(unpack(pipeDels))

  -- find the machine that had the group in it and remove the group from it
  local machineUpdates = {}
  for machineId, machine in pairs(factory.machines) do
    for groupIdxInMachine, groupIdInMachine in ipairs(machine.groups) do
      if groupIdInMachine == groupId then
        table.remove(machine.groups, groupIdxInMachine)
        if #machine.groups == 0 then
          table.insert(machineUpdates, machineDel(factory, machineId))
        else
          table.insert(machineUpdates, machineEdit(factory, machineId, { groups = machine.groups }))
        end
        break
      end
    end

    if #machineUpdates > 0 then
      break
    end
  end
  machineUpdates = Utils.concatArrays(unpack(machineUpdates))

  return Utils.concatArrays(
    {diff},
    pipeDels,
    machineUpdates
  )
end

---Edit a group in the factory
---@param factory Factory Factory the group is in
---@param groupId string ID of group to edit
---@param edits table Map of keys to edit -> new values
---@return table diffs List of jsondiffpatch Deltas for the factory
local function groupEdit (factory, groupId, edits)
  local group = factory.groups[groupId]

  local diff = {
    groups = {
      [groupId] = {}
    }
  }

  for k, v in pairs(edits) do
    diff.groups[groupId][k] = {
      nil,
      v
    }
    group[k] = v
  end

  return {diff}
end

---Add a machine to a factory
---@param factory Factory Factory to add to
---@param machine Machine Machine to add
---@return table diffs List of jsondiffpatch Deltas for the factory
local function machineAdd (factory, machine)
  factory.machines[machine.id] = machine

  local diff = {
    machines = {
      [machine.id] = {machine}
    }
  }
  return {diff}
end

---Add a peripheral to the missing peripherals set
---@param factory Factory Factory to add to
---@param periphId string CC Peripheral ID
---@param skipPresenceCheck? boolean Whether to skip checking for if the periphId is already in the factory
---@return table diffs List of jsondiffpatch Deltas for the factory
local function missingAdd (factory, periphId, skipPresenceCheck)
  if skipPresenceCheck then
    factory.missing[periphId] = true

    local diff = {
      missing = {
        [periphId] = {true}
      }
    }
    return {diff}
  end

  -- try to find periphId in the factory. if it's not there, it doesn't matter
  -- if it's missing, so we don't change anything.
  for _, group in pairs(factory.groups) do
    for _, slot in pairs(group.slots) do
      if periphId == slot.periphId then
        factory.missing[periphId] = true

        local diff = {
          missing = {
            [periphId] = {true}
          }
        }
        return {diff}
      end
    end
  end

  return {}
end

---Delete a peripheral from the missing peripherals set
---@param factory Factory Factory to delete from to
---@param periphId string CC Peripheral ID
---@return table diffs List of jsondiffpatch Deltas for the factory
local function missingDel (factory, periphId)
  factory.missing[periphId] = nil

  local diff = {
    missing = {
      [periphId] = {
        nil, 0, 0
      }
    }
  }
  return {diff}
end

---Add a peripheral to the available peripherals set
---@param factory Factory Factory to add to
---@param periphId string CC Peripheral ID
---@param skipPresenceCheck? boolean Whether to skip checking for if the periphId is already in the factory
---@return table diffs List of jsondiffpatch Deltas for the factory
local function availableAdd (factory, periphId, skipPresenceCheck)
  -- try to find periphId in the factory. if it's there, it doesn't matter
  -- because it's in a machine already, so we don't change anything.\
  if not skipPresenceCheck then
    for _, group in pairs(factory.groups) do
      for _, slot in pairs(group.slots) do
        if periphId == slot.periphId then
          return {}
        end
      end
    end
  end

  factory.available[periphId] = true

  local diff = {
    available = {
      [periphId] = {true}
    }
  }
  return {diff}
end

---Delete a peripheral from the available peripherals set
---@param factory Factory Factory to delete from to
---@param periphId string CC Peripheral ID
---@return table diffs List of jsondiffpatch Deltas for the factory
local function availableDel (factory, periphId)
  factory.available[periphId] = nil

  local diff = {
    available = {
      [periphId] = {
        nil, 0, 0
      }
    }
  }
  return {diff}
end

---Add a peripheral to the factory as a new machine
---@param factory Factory Factory to add the peripheral to
---@param periphId string Peripheral to add
---@param initialOptions table? Options to initialize the machine with
---@return table diffs List of jsondiffpatch Deltas for the factory
local function periphAdd (factory, periphId, initialOptions)
  local newMachine, newGroups = Machine.fromPeriphId(periphId)

  for option, v in pairs(initialOptions) do
    newMachine[option] = v
  end

  local periphAttachDiffs = {}

  if factory.available[periphId] then
    table.insert(periphAttachDiffs, availableDel(factory, periphId))
  end

  local machineAddDiff = machineAdd(factory, newMachine)
  machineAddDiff = Utils.freezeTable(machineAddDiff)
  table.insert(periphAttachDiffs, machineAddDiff)

  for groupId, group in pairs(newGroups) do
    local groupAddDiff = groupAdd(factory, group)
    groupAddDiff = Utils.freezeTable(groupAddDiff)
    table.insert(periphAttachDiffs, groupAddDiff)
  end

  return Utils.concatArrays(unpack(periphAttachDiffs))
end

---Remove a peripheral's slots from all groups in the factory.
---
---If any groups are empty after the peripheral is removed, the group is removed
---as well.
---@param factory Factory Factory to remove from
---@param periphId string CC peripheral ID
---@return table diffs List of jsondiffpatch Deltas for the factory
local function periphDel (factory, periphId)
  local diffs = {}

  if factory.missing[periphId] then
    table.insert(diffs, missingDel(factory, periphId))
  end

  for groupId, group in pairs(factory.groups) do
    local numSlots = #group.slots
    local keptSlots = {}
    for i, slot in ipairs(group.slots) do
      if slot.periphId ~= periphId then
        table.insert(keptSlots, slot)
      end
    end

    if #keptSlots == 0 then
      local groupDelDiff = groupDel(factory, groupId)
      table.insert(diffs, Utils.freezeTable(groupDelDiff))
    elseif numSlots ~= #keptSlots then
      local groupEditDiff = groupEdit(factory, groupId, { slots = keptSlots })
      table.insert(diffs, Utils.freezeTable(groupEditDiff))
    end
  end

  return Utils.concatArrays(unpack(diffs))
end

---Get peripheral IDs connected to the network
---@return string[] periphs List of peripheral IDs
local function getPeripheralIds ()
  local periphs = {}
  for i, periphId in ipairs(peripheral.getNames()) do
    -- add if the peripheral has an inventory and is connected via a modem
    local periph = PeripheralCache.wrap(periphId)

    local inventorySize = PeripheralCache.getInventorySize(periphId)
    local isInventory = periph ~= nil and type(periph['pushItems']) == 'function' and
      type(inventorySize) == 'number' and inventorySize >= 1
    local isFluidTank = periph ~= nil and type(periph['tanks']) == 'function'

    if isInventory or isFluidTank then
      table.insert(periphs, periphId)
    end
  end
  return periphs
end

---Get the list of peripheral IDs that are represented in the factory
---@param factory Factory Factory containing peripherals
---@return table periphs List of peripheral IDs represented in the factory
local function getPeripheralIdsInFactory (factory)
  local periphs = {}
  for groupId, group in pairs(factory.groups) do
    for i, slot in ipairs(group.slots) do
      periphs[slot.periphId] = true
    end
  end
  return periphs
end

---Autodetect peripherals and generate a Factory
---@return Factory factory Factory with autodetected peripherals
local function autodetectFactory ()
  local factory = {
    machines = {},
    groups = {},
    pipes = {},
    missing = {},
    available = {},
  }
  for i, periphId in ipairs(getPeripheralIds()) do
    local machine, groups = Machine.fromPeriphId(periphId)
    if machine then
      factory.machines[machine.id] = machine

      for groupId, group in pairs(groups) do
        factory.groups[groupId] = group
      end
    end
  end

  return factory
end

---Given an existing factory, add peripherals that are no longer on the network
---to the missing peripheral set and add newly added peripherals to the
---available peripheral set.
---@param factory Factory Factory to update with peripheral changes
local function updateWithPeriphChanges (factory)
  local diffs = {}

  local currentPeriphSet = {}
  for i, periphId in ipairs(getPeripheralIds()) do
    currentPeriphSet[periphId] = true
  end

  local oldPeriphSet = getPeripheralIdsInFactory(factory)

  -- put disconnected peripherals in missing:
  -- (any periphId in oldPeriphSet that's not in currentPeriphSet goes into missing)
  for oldPeriphId, _ in pairs(oldPeriphSet) do
    if currentPeriphSet[oldPeriphId] == nil then
      table.insert(diffs, missingAdd(factory, oldPeriphId, true))
    end
  end

  -- put newly connected peripherals in available
  -- (any periphId in currentPeriphSet that's not in oldPeriphSet goes into available)
  for currentPeriphId, _ in pairs(currentPeriphSet) do
    if oldPeriphSet[currentPeriphId] == nil then
      table.insert(diffs, availableAdd(factory, currentPeriphId, true))
    end
  end

  -- remove peripherals from missing peripheral list are connected now
  for periphId, _ in pairs(factory.missing) do
    if currentPeriphSet[periphId] then
      table.insert(diffs, missingDel(factory, periphId))
    end
  end

  -- remove peripherals from available peripheral list that are not longer connected
  for periphId, _ in pairs(factory.available) do
    if currentPeriphSet[periphId] == nil then
      table.insert(diffs, availableDel(factory, periphId))
    end
  end

  return Utils.concatArrays(unpack(diffs))
end

return {
  pipeAdd = pipeAdd,
  pipeDel = pipeDel,
  pipeEdit = pipeEdit,
  machineAdd = machineAdd,
  machineDel = machineDel,
  machineEdit = machineEdit,
  groupAdd = groupAdd,
  groupDel = groupDel,
  groupEdit = groupEdit,
  periphAdd = periphAdd,
  periphDel = periphDel,
  missingAdd = missingAdd,
  missingDel = missingDel,
  availableAdd = availableAdd,
  availableDel = availableDel,
  autodetectFactory = autodetectFactory,
  updateWithPeriphChanges = updateWithPeriphChanges,
  saveFactory = saveFactory,
  isFactoryHealthy = isFactoryHealthy,
  backupFactory = backupFactory,
  recoverFactory = recoverFactory,
}
