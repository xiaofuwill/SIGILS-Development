local PeripheralCache = require('sigils.PeripheralCache')
--- factory.lua: Functions for modifying the factory data structure (in place)
local Machine = require('sigils.machine')
local Utils = require('sigils.utils')
local MachineMergePlan = require('sigils.machineMergePlan')

---A data structure for a Factory matching `/server/src/types/core-types.ts#Factory`
---@class Factory

---A data structure for a Machine matching `/server/src/types/core-types.ts#Machine`
---@class Machine

---A data structure for a Group matching `/server/src/types/core-types.ts#Group`
---@class Group

local SlotCodec = require('sigils.slotCodec')
local Items = require('sigils.itemRuleValidation')
local Capacity = require('sigils.capacity')
local FACTORY_NAME = 'factory-v2.json'
local function getFactoryPath() return Utils.absolutePathTo(FACTORY_NAME) end
local function getBackupPath() return getFactoryPath() .. '.bak' end

-- Live free space already includes any archives, stale generations and logs.
-- Reserve the operator margin plus space for a transport marker replacement.
local function roomFor(path,bytes)
  if not fs.getFreeSpace then return end -- legacy in-memory hosts
  local n=fs.getFreeSpace(path)
  assert(n=='unlimited' or type(n)=='number' and n>=12524+math.max(500,bytes),
    'Insufficient free space for verified factory write and safety reserve')
end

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

-- Keep explicit JSON nulls: otherwise a null in a run can disappear and turn
-- malformed input into a valid-looking peripheral-only slot.
local function readDocument(path, expectedBytes)
  local contents = readTextFile(path)
  assert(contents and (not expectedBytes or contents == expectedBytes), 'missing or altered V2 file')
  return textutils.unserializeJSON(contents, { parse_null = true, parse_empty_array = true })
end

-- Both distribution maps passed schema checks. Compare the ordered arrays
-- and the member policy as well: a valid but different group is not our save.
local function sameDistributions(a, b)
  if a == b then return true end
  if type(a) ~= 'table' or type(b) ~= 'table' then return false end
  for key, value in pairs(a) do
    if not sameDistributions(value, b[key]) then return false end
  end
  for key in pairs(b) do if a[key] == nil then return false end end
  return true
end

local function isFactoryHealthy(filePath, expectedBytes, expectedPipes, expectedDistributions)
  local ok = pcall(function()
    local doc = readDocument(filePath or getFactoryPath(), expectedBytes)
    SlotCodec.validateFactory(doc)
    if expectedDistributions then
      assert(sameDistributions(expectedDistributions, doc.factory.distributions or {}), 'distributions changed in JSON')
    end
    if expectedPipes then
      for id, pipe in pairs(expectedPipes) do
        local saved = doc.factory.pipes[id]
        assert(saved and Items.same(pipe.itemRules, saved.itemRules), 'itemRules changed in JSON for pipe ' .. id)
        assert(saved.mode == pipe.mode and saved.perContainerLimit == pipe.perContainerLimit and
          saved.rotate == pipe.rotate and saved.skipOffline == pipe.skipOffline and
          saved.recipeId == pipe.recipeId and saved.recipeRatio == pipe.recipeRatio, 'allocation changed in JSON for pipe ' .. id)
      end
    end
  end)
  return ok
end

-- Decode the very bytes being checked, not a second, possibly different read.
local function loadFactory()
  return SlotCodec.decodeFactory(readDocument(getFactoryPath()))
end

---Move a verified backup into place without deleting the only good backup first.
local function promoteBackup(backupTempPath, backupPath, expectedBytes)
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

  if not isFactoryHealthy(backupPath, expectedBytes) then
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
  local backupPath = getBackupPath()
  local backupTempPath = backupPath .. '.tmp'
  removeIfExists(backupTempPath)

  local sourceBytes = readTextFile(sourcePath)
  if not sourceBytes then error('Unreadable V2 backup source') end
  if isFactoryHealthy(backupPath, sourceBytes) then return end
  roomFor(backupTempPath,#sourceBytes)
  local copied, copyError = pcall(fs.copy, sourcePath, backupTempPath)
  if not copied then
    -- A full drive may leave a short copy. Only this attempt's scratch file
    -- is disposable; never remove a previously validated backup here.
    pcall(removeIfExists, backupTempPath)
    error(copyError)
  end
  if not isFactoryHealthy(backupTempPath, sourceBytes) then
    removeIfExists(backupTempPath)
    error('Factory backup copy failed validation')
  end

  promoteBackup(backupTempPath, backupPath, sourceBytes)
end

---Save a factory through a verified temporary file and recoverable previous file.
---The V2 envelope and ranges never enter the runtime factory.
---@param factory Factory
local function saveFactory(factory)
  local factoryPath = getFactoryPath()
  local tempPath = factoryPath .. '.tmp'
  local previousPath = factoryPath .. '.prev'

  local valid, doc = pcall(SlotCodec.encodeFactory, factory)
  if not valid then error('Invalid V2 factory: ' .. tostring(doc)) end
  local encodeOk, json = Utils.serializeJson(doc)
  if not encodeOk or type(json) ~= 'string' then
    error('Unable to serialize factory-v2.json: ' .. tostring(json))
  end

  -- A failed startup may leave .tmp as the only recoverable copy. Never
  -- truncate it while the live file is missing or damaged.
  local liveExists = fs.exists(factoryPath)
  if liveExists and not isFactoryHealthy(factoryPath) then
    error('Refusing to overwrite an unhealthy factory-v2.json; run recovery first')
  end
  if not liveExists and (fs.exists(tempPath) or fs.exists(previousPath) or fs.exists(getBackupPath())) then
    error('Refusing to replace V2 recovery candidates; run recovery first')
  end
  removeIfExists(tempPath)
  -- Keep only three generations on the CC disk at peak. Finish rotating the
  -- verified live file into .bak BEFORE allocating the candidate .tmp.
  -- Until the candidate passes validation the live file remains authoritative.
  if liveExists then
    local backupOk, backupErr = pcall(writeBackupFrom, factoryPath)
    if not backupOk then
      error('Unable to preserve last known-good factory config: ' .. tostring(backupErr))
    end
  end

  roomFor(tempPath,#json)
  local writeOk, writeErr = pcall(writeTextFile, tempPath, json)
  if not writeOk then
    removeIfExists(tempPath)
    error('Unable to write temporary factory-v2.json: ' .. tostring(writeErr))
  end

  if not isFactoryHealthy(tempPath, json, factory.pipes, factory.distributions or {}) then
    removeIfExists(tempPath)
    error('Refusing to replace factory-v2.json: temporary JSON failed validation')
  end

  removeIfExists(previousPath)
  if fs.exists(factoryPath) then
    local previousMoveOk, previousMoveErr = pcall(function() fs.move(factoryPath, previousPath) end)
    if not previousMoveOk then
      if isFactoryHealthy(factoryPath) then removeIfExists(tempPath) end
      error('Unable to preserve previous factory-v2.json: ' .. tostring(previousMoveErr))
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

  if not isFactoryHealthy(factoryPath, json) then
    removeIfExists(factoryPath)
    if isFactoryHealthy(previousPath) then
      pcall(function() fs.move(previousPath, factoryPath) end)
    end
    error('Saved factory-v2.json failed validation; previous file restored if available')
  end

  -- The verified promotion, not disposal of the old generation, is the
  -- commit point. A cleanup failure cannot turn a committed edit into a NACK.
  local cleaned=pcall(removeIfExists,previousPath)
  if not cleaned then pcall(print,'[SIGILS] Saved; .prev retained. Inspect free space.') end

  -- Explicit success signal: callers must not treat a non-throwing pcall as
  -- proof that the file was written.
  return true
end

---Back up the current factory-v2.json without risking the previous backup on failure.
---@return boolean backedUp
local function backupFactory()
  if not isFactoryHealthy() then
    print('[SIGILS] factory-v2.json is corrupt or missing - skipping backup')
    return false
  end

  local ok, err = pcall(writeBackupFrom, getFactoryPath())
  if not ok then
    print('[SIGILS] Failed to back up factory-v2.json: ' .. tostring(err))
    return false
  end

  print('[SIGILS] factory-v2.json backup refreshed: factory-v2.json.bak')
  return true
end

---Copy a file and verify byte-for-byte equality before using it as an archive/staging file.
local function copyAndVerify(sourcePath, destinationPath)
  local ok, err = pcall(function()
    if fs.getFreeSpace then roomFor(destinationPath,fs.getSize(sourcePath)) end
    fs.copy(sourcePath, destinationPath)
  end)
  if not ok or not fs.exists(destinationPath) then return false, tostring(err or 'copy did not create destination') end
  local sourceBytes = readTextFile(sourcePath)
  local copiedBytes = readTextFile(destinationPath)
  if type(sourceBytes) ~= 'string' or copiedBytes ~= sourceBytes then
    return false, 'copied bytes do not match source'
  end
  return true
end

local function uniqueArchivePath(tag)
  local base = getFactoryPath() .. '.' .. tag .. '-' .. tostring(os.epoch('utc'))
  local candidate = base
  local suffix = 1
  while fs.exists(candidate) do
    suffix = suffix + 1
    candidate = base .. '-' .. tostring(suffix)
  end
  return candidate
end

local function archiveFile(sourcePath, tag)
  if not fs.exists(sourcePath) or fs.isDir(sourcePath) then return nil, 'source missing: ' .. sourcePath end
  local archivePath = uniqueArchivePath(tag)
  local ok, err = copyAndVerify(sourcePath, archivePath)
  if not ok then
    if fs.exists(archivePath) then pcall(function() fs.delete(archivePath) end) end
    return nil, err
  end
  return archivePath
end

---Recover only when the live file is absent or unhealthy. A healthy live Factory
---always wins over stale .tmp/.prev candidates.
---@return table result { status, recovered, source, archives, reason }
local function recoverFactory()
  local factoryPath = getFactoryPath()
  local tempPath = factoryPath .. '.tmp'
  local previousPath = factoryPath .. '.prev'
  local backupPath = getBackupPath()
  local backupTempPath = backupPath .. '.tmp'
  local backupPreviousPath = backupPath .. '.prev'
  local liveExists = fs.exists(factoryPath)
  local result = { status = 'healthy', recovered = false, archives = {} }
  local liveBytes=liveExists and readTextFile(factoryPath)
  if liveExists and not liveBytes then
    result.status,result.reason='failed','live-unreadable';return result
  end
  -- Classify the bytes already read: a second failed read must not select
  -- a stale backup over an otherwise healthy live factory.
  local liveHealthy = liveExists and pcall(function()
    local doc=textutils.unserializeJSON(liveBytes,{parse_null=true,parse_empty_array=true})
    SlotCodec.validateFactory(doc)
  end)

  -- Never roll a healthy live file back to a stale candidate.
  if liveHealthy then
    if fs.exists(backupPath) and not isFactoryHealthy(backupPath) then
      local archivedBackup, archiveErr = archiveFile(backupPath, 'corrupt-backup')
      if not archivedBackup then
        result.status = 'failed'
        result.reason = 'archive-failed: ' .. tostring(archiveErr)
        return result
      end
      result.archives.backup = archivedBackup
    end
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
    return result
  end

  local candidates = {
    { path = tempPath, kind = 'tmp' },
    { path = previousPath, kind = 'prev' },
    { path = backupPath, kind = 'bak' },
    { path = backupTempPath, kind = 'bak-tmp' },
    { path = backupPreviousPath, kind = 'bak-prev' },
  }
  local sourcePath, sourceKind
  for _, candidate in ipairs(candidates) do
    if isFactoryHealthy(candidate.path) then
      sourcePath, sourceKind = candidate.path, candidate.kind
      break
    end
  end

  if not sourcePath then
    local hasRecoveryArtifacts = fs.exists(tempPath) or fs.exists(previousPath) or
      fs.exists(backupPath) or fs.exists(backupTempPath) or fs.exists(backupPreviousPath) or
      fs.exists(factoryPath .. '.restore')
    local directory = fs.getDir(factoryPath)
    for _, name in ipairs(fs.list(directory)) do
      if name:sub(1, #FACTORY_NAME + 1) == FACTORY_NAME .. '.' then
        hasRecoveryArtifacts = true
        break
      end
    end
    result.status = (not liveExists and not hasRecoveryArtifacts) and 'first-run' or 'no-candidates'
    result.reason = result.status
    return result
  end

  -- Archive the damaged live bytes before any operation can replace them.
  if liveExists then
    local archived, archiveErr = archiveFile(factoryPath, 'corrupt')
    if not archived then
      result.status = 'failed'
      result.reason = 'archive-failed: ' .. tostring(archiveErr)
      return result
    end
    result.archives.live = archived
  end

  -- Archive the actual recovery source too; .bak may be refreshed by the normal
  -- startup save immediately after recovery.
  local archivedSource, sourceArchiveErr = archiveFile(sourcePath, 'recovered-from-' .. sourceKind)
  if not archivedSource then
    result.status = 'failed'
    result.reason = 'archive-failed: ' .. tostring(sourceArchiveErr)
    return result
  end
  result.archives.source = archivedSource

  local staging = factoryPath .. '.restore'
  removeIfExists(staging)
  local staged, stageErr = copyAndVerify(sourcePath, staging)
  if not staged or not isFactoryHealthy(staging) then
    removeIfExists(staging)
    result.status = 'failed'
    result.reason = 'restore-failed: staging: ' .. tostring(stageErr or 'health check failed')
    return result
  end

  -- Verify the archived bytes and revoke clean-start permission *before*
  -- the first destructive step. A reset at any later instruction must audit.
  local expected=readTextFile(archivedSource)
  if not expected or readTextFile(staging)~=expected then
    result.status,result.reason='failed','restore bytes unavailable';return result
  end
  local sealed=pcall(require('sigils.safety').beforeRestore)
  if not sealed then result.status,result.reason='failed','transport marker';return result end
  -- The damaged live file has been archived. Remove it only now, immediately
  -- before promoting the already-verified staging copy.
  if fs.exists(factoryPath)~=liveExists or liveExists and readTextFile(factoryPath)~=liveBytes then
    result.status,result.reason='failed','live-unstable';return result
  end
  if liveExists then removeIfExists(factoryPath) end
  local moveOk, moveErr = pcall(function() fs.move(staging, factoryPath) end)
  if not moveOk or not isFactoryHealthy(factoryPath, expected) then
    result.status = 'failed'
    result.reason = 'restore-failed: promote: ' .. tostring(moveErr or 'health check failed')
    return result
  end

  result.status = 'recovered'
  result.recovered = true
  result.source = sourcePath
  -- Keep all source candidates until the restored live file is known healthy.
  if sourceKind == 'tmp' or sourceKind == 'prev' then removeIfExists(sourcePath) end
  return result
end

-- Distributions are replaced as a unit. Never patch their ordered member
-- arrays in place or include runtime state in the persisted factory.
local function distributionSet(factory, id, value)
  factory.distributions = factory.distributions or {}
  local old = factory.distributions[id]
  factory.distributions[id] = value
  local delta = not value and {0, 0, 0} or old and {0, value} or {value}
  return {{distributions = {[id] = delta}}}
end

-- All cascading deletes (GroupDel, PeriphDel, etc.) pass through pipeDel.
-- Preserve member order; never delete or change the other pipes.
local function detachMember(factory, pipeId, diff)
  for id, d in pairs(factory.distributions or {}) do
    for index, member in ipairs(d.members) do
      if member.pipeId == pipeId then
        local replacement
        if #d.members > 2 then
          replacement = Utils.shallowCopy(d)
          if d.itemOrder then replacement.itemOrder = Utils.shallowCopy(d.itemOrder) end
          replacement.members = {}
          for i, m in ipairs(d.members) do
            -- A cascade can shrink the same distribution multiple times.
            -- CC's diff serializer rejects repeated table identities.
            if i ~= index then table.insert(replacement.members, Utils.shallowCopy(m)) end
          end
        end
        diff.distributions = distributionSet(factory, id, replacement)[1].distributions
        return
      end
    end
  end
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
  local oldPipe = factory.pipes[pipeId]
  factory.pipes[pipeId] = nil

  local diff = {
    pipes = {
      [pipeId] = { oldPipe, 0, 0 }
    }
  }
  detachMember(factory, pipeId, diff)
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
    if (k == 'nickname' and v == '') or (k == 'itemRules' and v == false) then
      -- Clear markers are edit-only; a deletion delta removes the field entirely.
      if pipe[k] ~= nil then
        diff.pipes[pipe.id][k] = {pipe[k], 0, 0}
        pipe[k] = nil
      end
    else
      -- jsondiffpatch uses [newValue] for additions and [oldValue, newValue] for edits.
      local oldValue = pipe[k]
      diff.pipes[pipe.id][k] = oldValue == nil and {v} or {oldValue, v}
      pipe[k] = v
    end
  end

  if next(diff.pipes[pipe.id]) == nil then return { {} } end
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
    local oldValue = machine[k]
    diff.machines[machineId][k] = oldValue == nil and {v} or {oldValue, v}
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
  local oldMachine = factory.machines[machineId]
  factory.machines[machineId] = nil

  local diff = {
    machines = {
      [machineId] = { oldMachine, 0, 0 }
    }
  }
  return {diff}
end

-- Forward declaration: machineMerge needs groupEdit/groupDel, which are
-- defined further down.
local groupEdit
local groupDel

local function sameArray (a, b)
  if #a ~= #b then return false end
  for index = 1, #a do
    if a[index] ~= b[index] then return false end
  end
  return true
end

---Merge every group of one machine into another machine.
---
---Only the `groups` relationship moves. Group ids, slots, pipes, coordinates
---and both machines' own fields are untouched, and the source machine is
---deleted afterwards, so no group is ever left without exactly one owner.
---
---D1 order: extend the target when its group list changed, fold host slots,
---delete the folded source containers, then remove the source machine.
---machines[S] edits cascaded by groupDel are absorbed by the final delete.
---
---Callers must validate existence, self-merge, the empty-source rule and
---slotKey conflicts before this runs (see BatchValidation): it trusts its
---arguments.
---@param factory Factory Factory the machines are in
---@param sourceMachineId string Machine whose groups move, then disappear
---@param targetMachineId string Machine that keeps the groups
---@return table diffs List of jsondiffpatch Deltas for the factory
local function machineMerge (factory, sourceMachineId, targetMachineId)
  local target = factory.machines[targetMachineId]
  local plan = MachineMergePlan.plan(factory, sourceMachineId, targetMachineId)

  local diffs = {}
  if not sameArray(target.groups or {}, plan.mergedGroups) then
    diffs = Utils.concatArrays(diffs,
      machineEdit(factory, targetMachineId, { groups = plan.mergedGroups }))
  end

  for _, hostGroupId in ipairs(plan.hostOrder) do
    diffs = Utils.concatArrays(diffs,
      groupEdit(factory, hostGroupId, Capacity.mergeEdits(factory, plan, hostGroupId)))
  end

  local function collectGroupDel (groupId)
    for _, delta in ipairs(groupDel(factory, groupId)) do
      local sourceDelta = delta.machines and delta.machines[sourceMachineId]
      if sourceDelta == nil then
        diffs[#diffs + 1] = delta
      elseif sourceDelta[2] == 0 and sourceDelta[3] == 0 then
        -- groupDel already removed the machine that lost its last container;
        -- keep that single delete marker and skip the extra machineDel below.
        diffs[#diffs + 1] = delta
      end
      -- Any other machines[S] delta is an intermediate edit cascaded by
      -- groupDel; the machines[S] delete below absorbs it.
    end
  end
  for _, entry in ipairs(plan.entries) do
    if entry.hostGroupId ~= nil then collectGroupDel(entry.groupId) end
  end

  if factory.machines[sourceMachineId] ~= nil then
    diffs = Utils.concatArrays(diffs, machineDel(factory, sourceMachineId))
  end
  return diffs
end

---Delete a group from the factory
---@param factory Factory Factory the group is in
---@param groupId string ID of group to remove
---@return table diffs List of jsondiffpatch Deltas for the factory
function groupDel (factory, groupId)
  local oldGroup = factory.groups[groupId]
  factory.groups[groupId] = nil

  local diff = {
    groups = {
      [groupId] = { oldGroup, 0, 0 }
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
        local updatedGroups = Utils.shallowCopy(machine.groups)
        table.remove(updatedGroups, groupIdxInMachine)
        if #updatedGroups == 0 then
          table.insert(machineUpdates, machineDel(factory, machineId))
        else
          table.insert(machineUpdates, machineEdit(factory, machineId, { groups = updatedGroups }))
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
function groupEdit (factory, groupId, edits)
  local group = factory.groups[groupId]
  edits = Capacity.manualEdits(group, edits)

  local diff = {
    groups = {
      [groupId] = {}
    }
  }

  for k, v in pairs(edits) do
    local oldValue = group[k]
    diff.groups[groupId][k] = oldValue == nil and {v} or {oldValue, v}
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
  local oldValue = factory.missing[periphId]
  factory.missing[periphId] = nil

  local diff = {
    missing = {
      [periphId] = { oldValue, 0, 0 }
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
  local oldValue = factory.available[periphId]
  factory.available[periphId] = nil

  local diff = {
    available = {
      [periphId] = { oldValue, 0, 0 }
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
local Atlas = require('sigils.atlas')
local function getPeripheralIds ()
  local periphs = {}
  for _, name in ipairs(peripheral.getNames()) do
    -- P0 verified each device. Registration, not discovery, reads capacity.
    if Atlas.allows(name) and peripheral.hasType(name, 'inventory') then
      periphs[#periphs + 1] = name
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
    distributions = {},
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
---@param changedId? string Single device event; nil on startup or coalesced changes.
local function updateWithPeriphChanges (factory, changedId)
  local diffs = {}
  -- Always enumerate the whole network. Only narrow the yielding capacity
  -- reads when the topology delta agrees with the event that woke us.
  local scope = type(changedId) == 'string' and Atlas.allows(changedId) and changedId or nil

  local currentPeriphSet = {}
  for i, periphId in ipairs(getPeripheralIds()) do
    currentPeriphSet[periphId] = true
  end

  local oldPeriphSet = getPeripheralIdsInFactory(factory)

  -- put disconnected peripherals in missing:
  -- (any periphId in oldPeriphSet that's not in currentPeriphSet goes into missing)
  for oldPeriphId, _ in pairs(oldPeriphSet) do
    if currentPeriphSet[oldPeriphId] == nil and not factory.missing[oldPeriphId] then
      if oldPeriphId ~= scope then scope = nil end
      table.insert(diffs, missingAdd(factory, oldPeriphId, true))
    end
  end

  -- put newly connected peripherals in available
  -- (any periphId in currentPeriphSet that's not in oldPeriphSet goes into available)
  for currentPeriphId, _ in pairs(currentPeriphSet) do
    if oldPeriphSet[currentPeriphId] == nil and not factory.available[currentPeriphId] then
      if currentPeriphId ~= scope then scope = nil end
      table.insert(diffs, availableAdd(factory, currentPeriphId, true))
    end
  end

  -- remove peripherals from missing peripheral list are connected now
  for periphId, _ in pairs(factory.missing) do
    if currentPeriphSet[periphId] then
      if periphId ~= scope then scope = nil end
      table.insert(diffs, missingDel(factory, periphId))
    end
  end

  -- remove peripherals from available peripheral list that are not longer connected
  for periphId, _ in pairs(factory.available) do
    if currentPeriphSet[periphId] == nil then
      if periphId ~= scope then scope = nil end
      table.insert(diffs, availableDel(factory, periphId))
    end
  end

  -- Reconcile only after missing/available reflect the current network.
  table.insert(diffs, Capacity.reconcile(factory, scope))
  return Utils.concatArrays(unpack(diffs))
end

return {
  distributionSet = distributionSet,
  pipeAdd = pipeAdd,
  pipeDel = pipeDel,
  pipeEdit = pipeEdit,
  machineAdd = machineAdd,
  machineDel = machineDel,
  machineEdit = machineEdit,
  machineMerge = machineMerge,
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
  loadFactory = loadFactory,
  isFactoryHealthy = isFactoryHealthy,
  backupFactory = backupFactory,
  recoverFactory = recoverFactory,
}
