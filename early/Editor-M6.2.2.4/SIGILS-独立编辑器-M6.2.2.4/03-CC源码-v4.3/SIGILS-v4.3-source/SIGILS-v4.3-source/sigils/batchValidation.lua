--- batchValidation.lua: strict schema validation for BatchRequest children.
--- Pure Lua (no CC APIs) so it can be unit-tested outside Minecraft.
---
--- Every request is validated before any Factory mutation. Unknown fields are
--- rejected; identity/relationship fields are not editable through generic
--- `edits` payloads.

local BatchValidation = {}

local MUTATION_TYPES = {
  PipeAdd = true,
  PipeEdit = true,
  PipeDel = true,
  MachineAdd = true,
  MachineEdit = true,
  MachineDel = true,
  GroupAdd = true,
  GroupEdit = true,
  GroupDel = true,
  PeriphAdd = true,
  PeriphDel = true,
}

local PIPE_MODES = { natural = true, spread = true }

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

local function checkSlotList(value, label, options)
  options = options or {}
  local count, err = countArray(value, label)
  if not count then return false, err end
  if options.nonEmpty and count == 0 then return false, label .. ' must not be empty' end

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

local function checkMode(value, label)
  if value ~= nil and not PIPE_MODES[value] then
    return false, label .. ' must be natural or spread'
  end
  return true
end

local requestKeys = {
  PipeAdd = { type = true, reqId = true, pipe = true },
  PipeEdit = { type = true, reqId = true, pipeId = true, edits = true },
  PipeDel = { type = true, reqId = true, pipeId = true },
  MachineAdd = { type = true, reqId = true, machine = true },
  MachineEdit = { type = true, reqId = true, machineId = true, edits = true },
  MachineDel = { type = true, reqId = true, machineId = true },
  GroupAdd = { type = true, reqId = true, group = true, machineId = true },
  GroupEdit = { type = true, reqId = true, groupId = true, edits = true },
  GroupDel = { type = true, reqId = true, groupId = true },
  PeriphAdd = { type = true, reqId = true, periphId = true, options = true },
  PeriphDel = { type = true, reqId = true, periphId = true },
}

local validators = {
  PipeAdd = function(request)
    local pipe = request.pipe
    if type(pipe) ~= 'table' then return false, 'pipe must be a table' end
    local keysOk, keysErr = checkAllowedKeys(pipe, {
      id = true, from = true, to = true, mode = true, nickname = true, filter = true,
    }, 'pipe')
    if not keysOk then return false, keysErr end
    if not isString(pipe.id) or not isString(pipe.from) or not isString(pipe.to) then
      return false, 'pipe requires non-empty id, from and to'
    end
    if not isOptionalString(pipe.nickname) or not isOptionalString(pipe.filter) then
      return false, 'pipe nickname/filter must be strings'
    end
    return checkMode(pipe.mode, 'pipe.mode')
  end,

  PipeEdit = function(request)
    if not isString(request.pipeId) then return false, 'pipeId is required' end
    local edits = request.edits
    if type(edits) ~= 'table' then return false, 'edits must be a table' end
    local keysOk, keysErr = checkAllowedKeys(edits, { mode = true, nickname = true, filter = true }, 'edits')
    if not keysOk then return false, keysErr end
    if not isOptionalString(edits.nickname) or not isOptionalString(edits.filter) then
      return false, 'edits nickname/filter must be strings'
    end
    return checkMode(edits.mode, 'edits.mode')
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
    return checkFiniteCoordinates(edits, 'edits')
  end,

  MachineDel = function(request)
    if not isString(request.machineId) then return false, 'machineId is required' end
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
function BatchValidation.validateRequests(requests)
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

local function findMachineOwningGroup(factory, groupId)
  for _, machine in pairs(factory.machines or {}) do
    for _, candidate in ipairs(machine.groups or {}) do
      if candidate == groupId then return machine end
    end
  end
  return nil
end

---Factory-dependent checks for one request, before its mutation.
---Existence and slot-number semantics only; cross-group ownership is checked
---after the whole batch has been applied to the staged Factory, because a
---legitimate split temporarily overlaps before the source group is edited.
---@param request table
---@param factory table Current (or staged) Factory state
---@return boolean ok
---@return string|nil err
function BatchValidation.validateFactoryIntegrity(request, factory)
  if type(request) ~= 'table' then return false, 'request must be a table' end
  if type(factory) ~= 'table' then return false, 'factory state is required for Group validation' end

  if request.type == 'GroupAdd' then
    local group = request.group
    if type(group) ~= 'table' then return false, 'group must be a table' end
    local machine = (factory.machines or {})[request.machineId]
    if not machine then return false, 'machine not found: ' .. tostring(request.machineId) end

    local fluid = group.fluid == true
    if not fluid then
      for index = 1, #(group.slots or {}) do
        if group.slots[index].slot == nil then
          return false, 'group.slots[' .. tostring(index) .. '].slot is required for item groups'
        end
      end
    end
    return true
  end

  if request.type == 'GroupEdit' then
    local edits = request.edits
    if type(edits) ~= 'table' or edits.slots == nil then return true end

    local group = (factory.groups or {})[request.groupId]
    if not group then return false, 'group not found: ' .. tostring(request.groupId) end

    local fluid = group.fluid == true
    if edits.fluid ~= nil then fluid = edits.fluid == true end
    if not fluid then
      for index = 1, #edits.slots do
        if edits.slots[index].slot == nil then
          return false, 'edits.slots[' .. tostring(index) .. '].slot is required for item groups'
        end
      end
    end
    return true
  end

  return true
end

---Collect the groups touched by a batch so ownership can be checked on the
---final staged state without scanning unrelated legacy data.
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
    end
  end
  return affected
end

---Reject two groups of the same Machine referencing the same (periphId, slot).
---Must run after all children have been applied to the staged Factory.
---@param factory table
---@param affectedGroupIds table<string, boolean>
---@return boolean ok
---@return string|nil err
function BatchValidation.validateSlotOwnership(factory, affectedGroupIds)
  if type(factory) ~= 'table' then return false, 'factory state is required for Group validation' end
  affectedGroupIds = affectedGroupIds or {}

  local machines = {}
  for groupId in pairs(affectedGroupIds) do
    local machine = findMachineOwningGroup(factory, groupId)
    if machine then machines[machine.id] = machine end
  end

  for _, machine in pairs(machines) do
    local seen = {}
    for _, groupId in ipairs(machine.groups or {}) do
      local group = (factory.groups or {})[groupId]
      if type(group) == 'table' then
        for _, slot in ipairs(group.slots or {}) do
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

  return true
end

BatchValidation.isMutationType = function(requestType)
  return MUTATION_TYPES[requestType] == true
end

return BatchValidation
