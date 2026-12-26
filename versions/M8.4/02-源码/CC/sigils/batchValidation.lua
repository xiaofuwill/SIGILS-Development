--- batchValidation.lua: strict schema validation for BatchRequest children.
--- Offline validation also works without an attached CC peripheral network.
---
--- Every request is validated before any Factory mutation. Unknown fields are
--- rejected; identity/relationship fields are not editable through generic
--- `edits` payloads.

local MachineMergePlan = require('sigils.machineMergePlan')
local StockRules = require('sigils.stockRules')
local DistributionRules = require('sigils.distributionRules')
local PeripheralCache = require('sigils.PeripheralCache')

local BatchValidation = {}

local MUTATION_TYPES = {
  PipeAdd = true,
  PipeEdit = true,
  PipeDel = true,
  DistributionAdd = true,
  DistributionEdit = true,
  DistributionDel = true,
  MachineAdd = true,
  MachineEdit = true,
  MachineDel = true,
  -- MachineMerge is a dedicated mutation: it is accepted as a standalone
  -- request but never as a BatchRequest child (the source machine has to
  -- disappear in the same step, which Batch cannot express safely).
  MachineMerge = true,
  GroupAdd = true,
  GroupEdit = true,
  GroupDel = true,
  PeriphAdd = true,
  PeriphDel = true,
}

local PIPE_MODES = { natural = true, spread = true, container = true }

local function isString(value)
  return type(value) == 'string' and value ~= ''
end

local function isOptionalString(value)
  return value == nil or type(value) == 'string'
end

local function isFiniteNumber(value)
  return type(value) == 'number' and value == value and value ~= math.huge and value ~= -math.huge
end

local function isPositiveInteger(value)
  return isFiniteNumber(value) and value >= 1 and value % 1 == 0
end

local Names = require('sigils.nameRules')
-- Set after probing textutils.serializeJSON at startup.
local unicodeSupported = false

---Check a nickname field, returning the validator's `false, message` contract.
---@param value string|nil
---@param label string
---@return boolean ok
---@return string|nil err
local function checkNickname(value, label)
  local problem = Names.problem(value, unicodeSupported)
  if problem then return false, label .. ' ' .. problem end
  return true
end

---Record whether this runtime can persist non-ASCII text in JSON.
---@param value boolean
function BatchValidation.setUnicodeSupported(value)
  unicodeSupported = value == true
end

---Reject unknown keys so callers cannot inject identity/relationship fields.
local function checkAllowedKeys(value, allowed, label)
  for key in pairs(value) do
    if not allowed[key] then
      return false, label .. ' contains unsupported field: ' .. tostring(key)
    end
  end
  return true
end

local function countArray(value, label)
  if type(value) ~= 'table' then return nil, label .. ' must be an array' end
  local count = 0
  local maxIndex = 0
  for key in pairs(value) do
    if type(key) ~= 'number' or key < 1 or key % 1 ~= 0 then
      return nil, label .. ' contains a non-array key'
    end
    count = count + 1
    if key > maxIndex then maxIndex = key end
  end
  if count ~= maxIndex then return nil, label .. ' must not contain holes' end
  return count
end

local function checkStringArray(value, label)
  local count, err = countArray(value, label)
  if not count then return false, err end
  for index = 1, count do
    if not isString(value[index]) then
      return false, label .. '[' .. tostring(index) .. '] must be a non-empty string'
    end
  end
  return true
end

---Normalized slot identity: item slots include the number, fluid slots use `fluid`.
local function slotKey(slot)
  if slot.slot ~= nil then return tostring(slot.periphId) .. '#' .. tostring(slot.slot) end
  return tostring(slot.periphId) .. '#fluid'
end

---Reject slotKey collisions that folding would create, before the handler runs.
---This is the Plan-stage half of MachineMerge validation; the post-handler
---validateFactoryReferences call remains as a safety net.
local function validateMachineMergeSlots (factory, plan, targetMachineId)
  local seen = {}
  for _, hostGroupId in ipairs(plan.hostOrder) do
    local keys = {}
    local hostGroup = factory.groups[hostGroupId]
    for _, slot in ipairs((hostGroup and hostGroup.slots) or {}) do
      keys[slotKey(slot)] = true
    end
    seen[hostGroupId] = keys
  end
  for _, entry in ipairs(plan.entries) do
    if entry.hostGroupId ~= nil then
      local incoming = factory.groups[entry.groupId]
      local keys = seen[entry.hostGroupId]
      for _, slot in ipairs((incoming and incoming.slots) or {}) do
        local key = slotKey(slot)
        if keys[key] then
          return false, 'slot ' .. key .. ' in group ' .. tostring(entry.groupId) ..
            ' conflicts with a slot in group ' .. tostring(entry.hostGroupId) ..
            ' on target machine ' .. tostring(targetMachineId),
            'MachineMergeSlotConflict'
        end
        keys[key] = true
      end
    end
  end
  return true
end

-- Exact proof for the common whole-inventory case. Only after countArray
-- verifies the keys: one device, slot == index, no extra slot fields. Any
-- other shape uses the general checker, including its diagnostic messages.
local function wholeInventory(value, count)
  if count < 256 or type(value[1]) ~= 'table' then return false end
  local id = value[1].periphId
  if not isString(id) then return false end
  for i = 1, count do
    local s = value[i]
    if type(s) ~= 'table' or s.periphId ~= id or s.slot ~= i then return false end
    for k in pairs(s) do if k ~= 'periphId' and k ~= 'slot' then return false end end
  end
  return true
end

local function checkSlotList(value, label, options)
  options = options or {}
  local count, err = countArray(value, label)
  if not count then return false, err end
  if options.nonEmpty and count == 0 then return false, label .. ' must not be empty' end
  if wholeInventory(value, count) then return true end

  local seen = {}
  for index = 1, count do
    local slot = value[index]
    local slotLabel = label .. '[' .. tostring(index) .. ']'
    if type(slot) ~= 'table' then return false, slotLabel .. ' must be a table' end
    local keysOk, keysErr = checkAllowedKeys(slot, { periphId = true, slot = true }, slotLabel)
    if not keysOk then return false, keysErr end
    if not isString(slot.periphId) then return false, slotLabel .. '.periphId must be a non-empty string' end
    if slot.slot ~= nil then
      if not isPositiveInteger(slot.slot) then
        return false, slotLabel .. '.slot must be a positive integer'
      end
    elseif options.requireSlot then
      return false, slotLabel .. '.slot is required for item groups'
    end

    local key = slotKey(slot)
    if seen[key] then return false, label .. ' duplicates slot ' .. key end
    seen[key] = true
  end
  return true
end

local function checkFiniteCoordinates(value, label)
  for _, field in ipairs({ 'x', 'y' }) do
    if value[field] ~= nil and not isFiniteNumber(value[field]) then
      return false, label .. '.' .. field .. ' must be a finite number'
    end
  end
  return true
end

local function checkPipeOptions(pipe, label)
  if pipe.mode ~= nil and not PIPE_MODES[pipe.mode] then
    return false, label .. '.mode must be natural, spread, or container'
  end
  if pipe.enabled ~= nil and type(pipe.enabled) ~= 'boolean' then
    return false, label .. '.enabled must be a boolean'
  end
  local priority = pipe.priority
  if priority ~= nil and (not isFiniteNumber(priority) or priority % 1 ~= 0 or priority < -1000 or priority > 1000) then
    return false, label .. '.priority must be an integer from -1000 to 1000'
  end
  local limit = pipe.limit
  if limit ~= nil and (not isFiniteNumber(limit) or limit % 1 ~= 0 or limit < 0 or limit > 2147483647) then
    return false, label .. '.limit must be an integer from 0 to 2147483647'
  end
  return true
end

local function validateDistribution(request)
  if not DistributionRules.validId(request.distributionId) then return false, 'invalid distributionId' end
  if request.type == 'DistributionDel' then return true end
  local ok, reason = DistributionRules.validate(request.distribution)
  if not ok then return false, reason end
  if not unicodeSupported and Names.hasNonAscii(request.distribution.name) then
    return false, 'distribution.name contains non-ASCII text but this CC:T version cannot store it'
  end
  return true
end

local requestKeys = {
  DistributionAdd = { type=true, reqId=true, distributionId=true, distribution=true },
  DistributionEdit = { type=true, reqId=true, distributionId=true, distribution=true },
  DistributionDel = { type=true, reqId=true, distributionId=true },
  PipeAdd = { type = true, reqId = true, pipe = true },
  PipeEdit = { type = true, reqId = true, pipeId = true, edits = true },
  PipeDel = { type = true, reqId = true, pipeId = true },
  MachineAdd = { type = true, reqId = true, machine = true },
  MachineEdit = { type = true, reqId = true, machineId = true, edits = true },
  MachineDel = { type = true, reqId = true, machineId = true },
  MachineMerge = {
    type = true, reqId = true, sourceMachineId = true, targetMachineId = true,
  },
  GroupAdd = { type = true, reqId = true, group = true, machineId = true },
  GroupEdit = { type = true, reqId = true, groupId = true, edits = true },
  GroupDel = { type = true, reqId = true, groupId = true },
  PeriphAdd = { type = true, reqId = true, periphId = true, options = true },
  PeriphDel = { type = true, reqId = true, periphId = true },
}

local validators = {
  DistributionAdd = validateDistribution,
  DistributionEdit = validateDistribution,
  DistributionDel = validateDistribution,
  PipeAdd = function(request)
    local pipe = request.pipe
    if type(pipe) ~= 'table' then return false, 'pipe must be a table' end
    local keysOk, keysErr = checkAllowedKeys(pipe, {
      id = true, from = true, to = true, mode = true, nickname = true, filter = true,
      enabled = true, priority = true, limit = true,
      perContainerLimit = true, rotate = true, skipOffline = true, recipeId = true, recipeRatio = true,
      stockItem = true, refillBelow = true, refillTo = true, reserve = true, intervalTicks = true, itemRules = true,
    }, 'pipe')
    if not keysOk then return false, keysErr end
    if not isString(pipe.id) or not isString(pipe.from) or not isString(pipe.to) then
      return false, 'pipe requires non-empty id, from and to'
    end
    if not isOptionalString(pipe.nickname) or not isOptionalString(pipe.filter) then
      return false, 'pipe nickname/filter must be strings'
    end
    local nicknameOk, nicknameErr = checkNickname(pipe.nickname, 'pipe.nickname')
    if not nicknameOk then return false, nicknameErr end
    local ok, reason = checkPipeOptions(pipe, 'pipe')
    if not ok then return false, reason end
    local valid, err = StockRules.validate(pipe)
    if not valid then return false, 'pipe ' .. pipe.id .. ': ' .. err end
    return true
  end,

  PipeEdit = function(request)
    if not isString(request.pipeId) then return false, 'pipeId is required' end
    local edits = request.edits
    if type(edits) ~= 'table' then return false, 'edits must be a table' end
    local keysOk, keysErr = checkAllowedKeys(edits, {
      mode = true, nickname = true, filter = true, enabled = true, priority = true, limit = true,
      perContainerLimit = true, rotate = true, skipOffline = true, recipeId = true, recipeRatio = true,
      stockItem = true, refillBelow = true, refillTo = true, reserve = true, intervalTicks = true, itemRules = true,
    }, 'edits')
    if not keysOk then return false, keysErr end
    if not isOptionalString(edits.nickname) or not isOptionalString(edits.filter) then
      return false, 'edits nickname/filter must be strings'
    end
    local nicknameOk, nicknameErr = checkNickname(edits.nickname, 'edits.nickname')
    if not nicknameOk then return false, nicknameErr end
    local ok, reason = checkPipeOptions(edits, 'edits')
    if not ok then return false, reason end
    local valid, err = StockRules.validatePatch(edits)
    if not valid then return false, 'pipe ' .. request.pipeId .. ': ' .. err end
    return true
  end,

  PipeDel = function(request)
    if not isString(request.pipeId) then return false, 'pipeId is required' end
    return true
  end,

  MachineAdd = function(request)
    local machine = request.machine
    if type(machine) ~= 'table' then return false, 'machine must be a table' end
    local keysOk, keysErr = checkAllowedKeys(machine, {
      id = true, groups = true, nickname = true, x = true, y = true,
    }, 'machine')
    if not keysOk then return false, keysErr end
    if not isString(machine.id) then return false, 'machine.id is required' end
    local groupsOk, groupsErr = checkStringArray(machine.groups, 'machine.groups')
    if not groupsOk then return false, groupsErr end
    if not isOptionalString(machine.nickname) then return false, 'machine.nickname must be a string' end
    local nicknameOk, nicknameErr = checkNickname(machine.nickname, 'machine.nickname')
    if not nicknameOk then return false, nicknameErr end
    return checkFiniteCoordinates(machine, 'machine')
  end,

  MachineEdit = function(request)
    if not isString(request.machineId) then return false, 'machineId is required' end
    local edits = request.edits
    if type(edits) ~= 'table' then return false, 'edits must be a table' end
    -- groups / id / periph identity are relationship fields and are not editable here.
    local keysOk, keysErr = checkAllowedKeys(edits, { nickname = true, x = true, y = true }, 'edits')
    if not keysOk then return false, keysErr end
    if not isOptionalString(edits.nickname) then return false, 'edits.nickname must be a string' end
    local nicknameOk, nicknameErr = checkNickname(edits.nickname, 'edits.nickname')
    if not nicknameOk then return false, nicknameErr end
    return checkFiniteCoordinates(edits, 'edits')
  end,

  MachineDel = function(request)
    if not isString(request.machineId) then return false, 'machineId is required' end
    return true
  end,

  MachineMerge = function(request)
    if not isString(request.sourceMachineId) then return false, 'sourceMachineId is required' end
    if not isString(request.targetMachineId) then return false, 'targetMachineId is required' end
    return true
  end,

  GroupAdd = function(request)
    local group = request.group
    if type(group) ~= 'table' then return false, 'group must be a table' end
    local keysOk, keysErr = checkAllowedKeys(group, {
      id = true, slots = true, nickname = true, x = true, y = true, fluid = true,
    }, 'group')
    if not keysOk then return false, keysErr end
    if not isString(group.id) then return false, 'group.id is required' end
    if not isString(request.machineId) then
      return false, 'machineId is required for GroupAdd'
    end
    local fluid = group.fluid == true
    local slotsOk, slotsErr = checkSlotList(group.slots, 'group.slots', {
      nonEmpty = true,
      requireSlot = not fluid,
    })
    if not slotsOk then return false, slotsErr end
    if not isOptionalString(group.nickname) then return false, 'group.nickname must be a string' end
    local nicknameOk, nicknameErr = checkNickname(group.nickname, 'group.nickname')
    if not nicknameOk then return false, nicknameErr end
    if group.fluid ~= nil and type(group.fluid) ~= 'boolean' then return false, 'group.fluid must be a boolean' end
    local coordinatesOk, coordinatesErr = checkFiniteCoordinates(group, 'group')
    if not coordinatesOk then return false, coordinatesErr end
    return true
  end,

  GroupEdit = function(request)
    if not isString(request.groupId) then return false, 'groupId is required' end
    local edits = request.edits
    if type(edits) ~= 'table' then return false, 'edits must be a table' end
    -- id / owning-machine identity are not editable through GroupEdit.
    local keysOk, keysErr = checkAllowedKeys(edits, {
      nickname = true, x = true, y = true, fluid = true, slots = true,
    }, 'edits')
    if not keysOk then return false, keysErr end
    if not isOptionalString(edits.nickname) then return false, 'edits.nickname must be a string' end
    local nicknameOk, nicknameErr = checkNickname(edits.nickname, 'edits.nickname')
    if not nicknameOk then return false, nicknameErr end
    if edits.fluid ~= nil and type(edits.fluid) ~= 'boolean' then return false, 'edits.fluid must be a boolean' end
    if edits.slots ~= nil then
      -- When edits.fluid is absent the existing group decides whether a slot
      -- number is required; that check runs in validateFactoryIntegrity.
      local slotsOk, slotsErr = checkSlotList(edits.slots, 'edits.slots', {
        nonEmpty = true,
        requireSlot = edits.fluid == false,
      })
      if not slotsOk then return false, slotsErr end
    end
    return checkFiniteCoordinates(edits, 'edits')
  end,

  GroupDel = function(request)
    if not isString(request.groupId) then return false, 'groupId is required' end
    return true
  end,

  PeriphAdd = function(request)
    if not isString(request.periphId) then return false, 'periphId is required' end
    local options = request.options
    if options == nil then return true end
    if type(options) ~= 'table' then return false, 'options must be a table' end
    -- PeriphAdd initialises a Machine from the peripheral; only presentation /
    -- placement fields are safe. id/groups/peripheral identity are forbidden.
    local keysOk, keysErr = checkAllowedKeys(options, { nickname = true, x = true, y = true }, 'options')
    if not keysOk then return false, keysErr end
    if not isOptionalString(options.nickname) then return false, 'options.nickname must be a string' end
    local nicknameOk, nicknameErr = checkNickname(options.nickname, 'options.nickname')
    if not nicknameOk then return false, nicknameErr end
    return checkFiniteCoordinates(options, 'options')
  end,

  PeriphDel = function(request)
    if not isString(request.periphId) then return false, 'periphId is required' end
    return true
  end,
}

---Validate the request array and every child request without touching Factory.
---@param requests table|nil
---@return table|nil validated The same array when valid
---@return string|nil err
function BatchValidation.validateRequests(requests, batch)
  if type(requests) ~= 'table' then return nil, 'requests must be an array' end

  local count, err = countArray(requests, 'requests')
  if not count then return nil, err end
  if count == 0 then return nil, 'requests must not be empty' end

  for index = 1, count do
    local request = requests[index]
    local prefix = 'request ' .. tostring(index)
    if type(request) ~= 'table' then
      return nil, prefix .. ' must be a table'
    end
    local requestType = request.type
    if not isString(requestType) then
      return nil, prefix .. ' is missing a string type'
    end
    prefix = prefix .. ' (' .. requestType .. ')'
    if not MUTATION_TYPES[requestType] then
      return nil, prefix .. ' has unsupported type: ' .. requestType
    end
    if batch and requestType == 'MachineMerge' then
      return nil, prefix .. ' cannot be merged inside a BatchRequest'
    end

    local keysOk, keysErr = checkAllowedKeys(request, requestKeys[requestType], prefix)
    if not keysOk then return nil, keysErr end
    if request.reqId ~= nil and not isString(request.reqId) then
      return nil, prefix .. ': reqId must be a non-empty string'
    end

    local validator = validators[requestType]
    local ok, validationErr = validator(request)
    if not ok then
      return nil, prefix .. ': ' .. tostring(validationErr)
    end
  end

  return requests
end

---All Machines that list `groupId` in `machine.groups`.
local function collectGroupOwners(factory, groupId)
  local owners = {}
  for machineId, machine in pairs(factory.machines or {}) do
    for _, candidate in ipairs(machine.groups or {}) do
      if candidate == groupId then
        if not owners[machineId] then owners[#owners + 1] = machineId end
        break
      end
    end
  end
  return owners
end

local function joinOwners(owners)
  local parts = {}
  for _, owner in ipairs(owners) do parts[#parts + 1] = tostring(owner) end
  return table.concat(parts, ', ')
end

---First duplicated group id inside `machine.groups`, if any.
local function duplicateMachineGroup(machine)
  local seen = {}
  for _, groupId in ipairs(machine.groups or {}) do
    if seen[groupId] then return groupId end
    seen[groupId] = true
  end
  return nil
end

---Machine ids that reference at least one of `groupIds`.
local function collectMachineIdsForGroups(factory, groupIds)
  local machines = {}
  for machineId, machine in pairs(factory.machines or {}) do
    for _, groupId in ipairs(machine.groups or {}) do
      if groupIds[groupId] then
        machines[machineId] = true
        break
      end
    end
  end
  return machines
end

---Snapshot Group table identities so PeriphAdd overwrites can be detected.
---@param factory table
---@return table<string, table>
function BatchValidation.captureGroupTables(factory)
  local snapshot = {}
  for groupId, group in pairs(factory.groups or {}) do snapshot[groupId] = group end
  return snapshot
end

---Return the first pre-existing Group id whose table was replaced.
---@param before table<string, table>
---@param factory table
---@return string|nil
function BatchValidation.findOverwrittenGroup(before, factory)
  for groupId, previous in pairs(before) do
    if (factory.groups or {})[groupId] ~= previous then return groupId end
  end
  return nil
end

---Machine ids owning any affected Group, collected before a mutation.
---@param factory table
---@param groupIds table<string, boolean>
---@return table<string, boolean>
function BatchValidation.collectAffectedMachineIds(factory, groupIds)
  return collectMachineIdsForGroups(factory, groupIds)
end

---Groups, Machines and Pipes touched by Factory.periphDel.
---Mirrors the real deletion path: scan every Group slot for the peripheral,
---then Machines owning those Groups, then Pipes connected to those Groups.
---@param factory table
---@param periphId string
---@return table<string, boolean> groups
---@return table<string, boolean> machines
---@return table<string, boolean> pipes
function BatchValidation.collectPeriphDelScope(factory, periphId)
  if type(factory) ~= 'table' then
    return nil, nil, nil, 'factory state is required for PeriphDel scope collection'
  end
  if type(factory.groups) ~= 'table' then
    return nil, nil, nil, 'factory.groups must be a table for PeriphDel scope collection'
  end
  if type(factory.machines) ~= 'table' then
    return nil, nil, nil, 'factory.machines must be a table for PeriphDel scope collection'
  end
  if type(factory.pipes) ~= 'table' then
    return nil, nil, nil, 'factory.pipes must be a table for PeriphDel scope collection'
  end

  local groups = {}
  for groupId, group in pairs(factory.groups) do
    if not isString(groupId) then
      return nil, nil, nil, 'factory.groups contains an invalid Group id'
    end
    if type(group) ~= 'table' then
      return nil, nil, nil, 'group ' .. tostring(groupId) .. ' must be a table'
    end
    local slotCount, slotErr = countArray(group.slots, 'group ' .. tostring(groupId) .. '.slots')
    if not slotCount then return nil, nil, nil, slotErr end
    for index = 1, slotCount do
      local slot = group.slots[index]
      if type(slot) ~= 'table' then
        return nil, nil, nil, 'group ' .. tostring(groupId) .. '.slots[' .. tostring(index) .. '] must be a table'
      end
      if not isString(slot.periphId) then
        return nil, nil, nil, 'group ' .. tostring(groupId) .. '.slots[' .. tostring(index) .. '].periphId must be a non-empty string'
      end
      if slot.periphId == periphId then
        groups[groupId] = true
        break
      end
    end
  end

  local machines = {}
  for machineId, machine in pairs(factory.machines) do
    if not isString(machineId) then
      return nil, nil, nil, 'factory.machines contains an invalid Machine id'
    end
    if type(machine) ~= 'table' then
      return nil, nil, nil, 'machine ' .. tostring(machineId) .. ' must be a table'
    end
    local groupCount, groupErr = countArray(machine.groups, 'machine ' .. tostring(machineId) .. '.groups')
    if not groupCount then return nil, nil, nil, groupErr end
    for index = 1, groupCount do
      local groupId = machine.groups[index]
      if not isString(groupId) then
        return nil, nil, nil, 'machine ' .. tostring(machineId) .. '.groups[' .. tostring(index) .. '] must be a non-empty string'
      end
      if groups[groupId] then
        machines[machineId] = true
        break
      end
    end
  end

  local pipes = {}
  for pipeId, pipe in pairs(factory.pipes) do
    if not isString(pipeId) then
      return nil, nil, nil, 'factory.pipes contains an invalid Pipe id'
    end
    if type(pipe) ~= 'table' then
      return nil, nil, nil, 'pipe ' .. tostring(pipeId) .. ' must be a table'
    end
    if not isString(pipe.from) or not isString(pipe.to) then
      return nil, nil, nil, 'pipe ' .. tostring(pipeId) .. ' must have valid from/to Group ids'
    end
    if groups[pipe.from] or groups[pipe.to] then pipes[pipeId] = true end
  end

  return groups, machines, pipes
end

---Validate the final fluid flag and slot list of a Group (after edits).
local function validateGroupFinalSlots(group, edits, label)
  local fluid = group.fluid == true
  local slots = group.slots

  if type(edits) == 'table' then
    if edits.fluid ~= nil then fluid = edits.fluid == true end
    if edits.slots ~= nil then slots = edits.slots end
  end

  if type(slots) ~= 'table' then return false, label .. '.slots must be an array' end
  return checkSlotList(slots, label .. '.slots', {
    nonEmpty = true,
    requireSlot = not fluid,
  })
end

-- A renamed packager can expose an inventory; a dual-purpose machine can
-- also expose tanks. Detached devices are rechecked at dispatch, not guessed.
local function checkStockDevice(id, container)
  if not peripheral then return true end
  local device = PeripheralCache.wrap(id)
  if not device then return true end
  if PeripheralCache.isPackageEndpoint(id, device) then
    return false, 'stock settings do not support package endpoints: ' .. id
  end
  if type(device.tanks) == 'function' and type(device.size) ~= 'function' then
    return false, 'stock settings do not support fluid endpoints: ' .. id
  end
  if container and type(device.size) ~= 'function' then
    return false, 'container mode requires inventory endpoints: ' .. id
  end
  return true
end

local function validatePipeEndpoints(factory, pipe, checked)
  local from = (factory.groups or {})[pipe.from]
  local to = (factory.groups or {})[pipe.to]
  if not from then return false, 'pipe ' .. tostring(pipe.id) .. ' from group not found: ' .. tostring(pipe.from) end
  if not to then return false, 'pipe ' .. tostring(pipe.id) .. ' to group not found: ' .. tostring(pipe.to) end
  for _, slot in require('sigils.slotRuntime').blocks(to.slots or {}) do
    if not PeripheralCache.canReceive(slot.periphId) then
      return false, 'ATLAS: unregistered target: ' .. tostring(slot.periphId)
    end
  end
  if (from.fluid == true) ~= (to.fluid == true) then
    return false, 'pipe ' .. tostring(pipe.id) .. ' endpoints must have the same fluid type'
  end
  local ok, reason = StockRules.validateRoute(pipe, factory.groups, checkStockDevice, checked)
  if not ok then return false, 'pipe ' .. tostring(pipe.id) .. ': ' .. reason end
  return true
end

---Factory-dependent checks for one request, before its mutation.
---Cross-object reference integrity is checked after the whole batch has been
---applied to the staged Factory, because a legitimate split temporarily
---overlaps before the source group is edited.
---@param request table
---@param factory table Current (or staged) Factory state
---@param batch boolean|nil True when a final reference check will follow all children
---@return boolean ok
---@return string|nil err
function BatchValidation.validateFactoryIntegrity(request, factory, batch)
  if type(request) ~= 'table' then return false, 'request must be a table' end
  if type(factory) ~= 'table' then return false, 'factory state is required for Factory validation' end

  if request.type == 'DistributionAdd' or request.type == 'DistributionEdit' or request.type == 'DistributionDel' then
    local id = request.distributionId
    local exists = (factory.distributions or {})[id] ~= nil
    if request.type == 'DistributionAdd' then
      if exists then return false, 'distribution already exists: ' .. id end
    elseif not exists then return false, 'distribution not found: ' .. id end
    if request.type ~= 'DistributionDel' then
      for _, member in ipairs(request.distribution.members) do
        if not factory.pipes[member.pipeId] then return false, 'pipe not found: ' .. member.pipeId end
      end
    end
    return true
  end

  if request.type == 'PipeDel' and not factory.pipes[request.pipeId] then
    return false, 'pipe not found: ' .. request.pipeId
  end

  if request.type == 'GroupAdd' then
    local group = request.group
    if type(group) ~= 'table' then return false, 'group must be a table' end
    if not (factory.machines or {})[request.machineId] then
      return false, 'machine not found: ' .. tostring(request.machineId)
    end
    if (factory.groups or {})[group.id] ~= nil then
      return false, 'group id already exists: ' .. tostring(group.id)
    end
    return validateGroupFinalSlots(group, nil, 'group')
  end

  if request.type == 'GroupEdit' then
    local group = (factory.groups or {})[request.groupId]
    if not group then return false, 'group not found: ' .. tostring(request.groupId) end

    local owners = collectGroupOwners(factory, request.groupId)
    if #owners ~= 1 then
      return false, 'group ' .. tostring(request.groupId) .. ' must have exactly one owner, got: ' .. joinOwners(owners)
    end
    local machine = (factory.machines or {})[owners[1]]
    local duplicate = duplicateMachineGroup(machine)
    if duplicate then
      return false, 'machine ' .. tostring(machine.id) .. ' lists group twice: ' .. tostring(duplicate)
    end

    return validateGroupFinalSlots(group, request.edits, 'group')
  end

  if request.type == 'GroupDel' then
    local group = (factory.groups or {})[request.groupId]
    if not group then return false, 'group not found: ' .. tostring(request.groupId) end

    local owners = collectGroupOwners(factory, request.groupId)
    if #owners ~= 1 then
      return false, 'group ' .. tostring(request.groupId) .. ' must have exactly one owner, got: ' .. joinOwners(owners)
    end
    local machine = (factory.machines or {})[owners[1]]
    local duplicate = duplicateMachineGroup(machine)
    if duplicate then
      return false, 'machine ' .. tostring(machine.id) .. ' lists group twice: ' .. tostring(duplicate)
    end
    return true
  end

  if request.type == 'PipeAdd' then
    local pipe = request.pipe
    if type(pipe) ~= 'table' then return false, 'pipe must be a table' end
    if (factory.pipes or {})[pipe.id] ~= nil then
      return false, 'pipe id already exists: ' .. tostring(pipe.id)
    end
    return validatePipeEndpoints(factory, pipe)
  end

  if request.type == 'PipeEdit' then
    local pipe = (factory.pipes or {})[request.pipeId]
    if not pipe then return false, 'pipe not found: ' .. tostring(request.pipeId) end
    -- A batch can switch modes with two edits in either order. Each patch
    -- has passed schema validation. Check the resulting pipe exactly once
    -- in validateFactoryReferences, before preparing the acknowledgement.
    local edits = request.edits
    if batch and (pipe.itemRules ~= nil or edits.itemRules ~= nil or
        pipe.mode == 'container' or edits.mode == 'container' or pipe.skipOffline or
        (pipe.recipeId or '') ~= '' or (pipe.recipeRatio or 0) > 0 or
        edits.perContainerLimit ~= nil or edits.rotate ~= nil or edits.skipOffline ~= nil or
        edits.recipeId ~= nil or edits.recipeRatio ~= nil) then return true end
    -- Merge against this child's staged state, not the initial batch snapshot.
    local merged = {}
    for k, v in pairs(pipe) do merged[k] = v end
    for k, v in pairs(request.edits) do merged[k] = v end
    if request.edits.itemRules == false then merged.itemRules = nil end
    return validatePipeEndpoints(factory, merged)
  end

  if request.type == 'MachineAdd' then
    local machine = request.machine
    if type(machine) ~= 'table' then return false, 'machine must be a table' end
    if (factory.machines or {})[machine.id] ~= nil then
      return false, 'machine id already exists: ' .. tostring(machine.id)
    end

    local duplicate = duplicateMachineGroup(machine)
    if duplicate then
      return false, 'machine ' .. tostring(machine.id) .. ' lists group twice: ' .. tostring(duplicate)
    end
    for _, groupId in ipairs(machine.groups or {}) do
      if not (factory.groups or {})[groupId] then
        return false, 'machine ' .. tostring(machine.id) .. ' references missing group: ' .. tostring(groupId)
      end
      local owners = collectGroupOwners(factory, groupId)
      if #owners > 0 then
        return false, 'machine ' .. tostring(machine.id) .. ' references group already owned by ' .. joinOwners(owners) ..
          ': ' .. tostring(groupId)
      end
    end
    return true
  end

  if request.type == 'MachineMerge' then
    local sourceId = request.sourceMachineId
    local targetId = request.targetMachineId
    if sourceId == targetId then
      return false, 'cannot merge a machine into itself: ' .. tostring(sourceId), 'MachineMergeSelf'
    end
    local source = (factory.machines or {})[sourceId]
    if not source then
      return false, 'source machine not found: ' .. tostring(sourceId), 'MachineNotFound'
    end
    local target = (factory.machines or {})[targetId]
    if not target then
      return false, 'target machine not found: ' .. tostring(targetId), 'MachineNotFound'
    end
    if #(source.groups or {}) == 0 then
      return false, 'source machine owns no groups: ' .. tostring(sourceId),
        'MachineMergeEmptySource'
    end
    local plan = MachineMergePlan.plan(factory, sourceId, targetId)
    return validateMachineMergeSlots(factory, plan, targetId)
  end

  if request.type == 'MachineDel' then
    local machine = (factory.machines or {})[request.machineId]
    if not machine then return false, 'machine not found: ' .. tostring(request.machineId) end
    if #(machine.groups or {}) > 0 then
      return false, 'machine still owns groups: ' .. joinOwners(machine.groups)
    end
    return true
  end

  if request.type == 'PeriphAdd' then
    -- Machine.fromPeriphId uses the peripheral id as the Machine id.
    if (factory.machines or {})[request.periphId] ~= nil then
      return false, 'machine id already exists: ' .. tostring(request.periphId)
    end
    return true
  end

  return true
end

---Collect the groups touched by a batch so reference checks run on the final
---staged state without scanning unrelated legacy data.
---@param requests table
---@return table<string, boolean>
function BatchValidation.collectAffectedGroupIds(requests)
  local affected = {}
  if type(requests) ~= 'table' then return affected end
  for _, request in ipairs(requests) do
    if request.type == 'GroupAdd' and type(request.group) == 'table' and isString(request.group.id) then
      affected[request.group.id] = true
    elseif (request.type == 'GroupEdit' or request.type == 'GroupDel') and isString(request.groupId) then
      affected[request.groupId] = true
    elseif request.type == 'MachineAdd' and type(request.machine) == 'table' then
      for _, groupId in ipairs(request.machine.groups or {}) do
        if isString(groupId) then affected[groupId] = true end
      end
    end
  end
  return affected
end

---Collect pipes whose references are touched by the batch.
---@param requests table
---@return table<string, boolean>
function BatchValidation.collectAffectedPipeIds(requests)
  local affected = {}
  if type(requests) ~= 'table' then return affected end
  for _, request in ipairs(requests) do
    if request.type == 'PipeAdd' and type(request.pipe) == 'table' and isString(request.pipe.id) then
      affected[request.pipe.id] = true
    elseif request.type == 'PipeEdit' and isString(request.pipeId) then
      affected[request.pipeId] = true
    end
  end
  return affected
end

---Final reference integrity on the staged Factory.
---Must run after all children have been applied and before save/commit.
---@param factory table
---@param affectedGroupIds table<string, boolean>
---@param affectedPipeIds table<string, boolean>|nil
---@param affectedMachineIds table<string, boolean>|nil
---@return boolean ok
---@return string|nil err
function BatchValidation.validateFactoryReferences(factory, affectedGroupIds, affectedPipeIds, affectedMachineIds)
  if type(factory) ~= 'table' then return false, 'factory state is required for Factory validation' end
  affectedGroupIds = affectedGroupIds or {}
  affectedPipeIds = affectedPipeIds or {}
  affectedMachineIds = affectedMachineIds or {}

  local machines = {}
  for groupId in pairs(affectedGroupIds) do
    local group = (factory.groups or {})[groupId]
    if group ~= nil then
      local owners = collectGroupOwners(factory, groupId)
      if #owners ~= 1 then
        return false, 'group ' .. tostring(groupId) .. ' must have exactly one owner, got: ' .. joinOwners(owners)
      end
      local machine = (factory.machines or {})[owners[1]]
      machines[machine.id] = machine
    end
  end
  for machineId in pairs(affectedMachineIds) do
    local machine = (factory.machines or {})[machineId]
    if machine ~= nil then machines[machineId] = machine end
  end

  local checkedPipes, checkedStockGroups = {}, {}
  local function checkPipe(pipeId)
    if checkedPipes[pipeId] then return true end
    checkedPipes[pipeId] = true
    local pipe = (factory.pipes or {})[pipeId]
    if pipe == nil then return true end
    return validatePipeEndpoints(factory, pipe, checkedStockGroups)
  end

  for pipeId in pairs(affectedPipeIds) do
    local ok, err = checkPipe(pipeId)
    if not ok then return false, err end
  end
  for pipeId, pipe in pairs(factory.pipes or {}) do
    if affectedGroupIds[pipe.from] or affectedGroupIds[pipe.to] then
      local ok, err = checkPipe(pipeId)
      if not ok then return false, err end
    end
  end

  for _, machine in pairs(machines) do
    local duplicate = duplicateMachineGroup(machine)
    if duplicate then
      return false, 'machine ' .. tostring(machine.id) .. ' lists group twice: ' .. tostring(duplicate)
    end
    for _, ownedGroupId in ipairs(machine.groups or {}) do
      if (factory.groups or {})[ownedGroupId] == nil then
        return false, 'machine ' .. tostring(machine.id) .. ' references missing group: ' .. tostring(ownedGroupId)
      end
    end

    local seen = {}
    for _, groupId in ipairs(machine.groups or {}) do
      local group = (factory.groups or {})[groupId]
      if type(group) == 'table' then
        -- A single group cannot overlap a sibling. Prove internal uniqueness
        -- directly before allocating a large string-keyed ownership map.
        local slots = group.slots or {}
        if #machine.groups == 1 and #slots >= 256 and slots[#slots+1] == nil then
          local sequential = true
          for i = 1, #slots do
            if type(slots[i]) ~= 'table' or slots[i].slot ~= i then sequential = false; break end
          end
          if sequential then break end
        end
        for _, slot in ipairs(slots) do
          local key = slotKey(slot)
          if seen[key] then
            return false, 'slot ' .. key .. ' on machine ' .. tostring(machine.id) ..
              ' is referenced by both ' .. tostring(seen[key]) .. ' and ' .. tostring(groupId)
          end
          seen[key] = groupId
        end
      end
    end
  end

  local ok, err = StockRules.recipes(factory.pipes or {})
  if not ok then return false, err end
  return DistributionRules.validateFactory(factory, checkStockDevice, checkedStockGroups)
end

---Backward-compatible wrapper: slot ownership only.
function BatchValidation.validateSlotOwnership(factory, affectedGroupIds)
  return BatchValidation.validateFactoryReferences(factory, affectedGroupIds, {})
end

---Exposed for tests: the transport whitelist in websocket.lua must cover every key here.
BatchValidation.MUTATION_TYPES = MUTATION_TYPES

BatchValidation.isMutationType = function(requestType)
  return MUTATION_TYPES[requestType] == true
end

return BatchValidation
