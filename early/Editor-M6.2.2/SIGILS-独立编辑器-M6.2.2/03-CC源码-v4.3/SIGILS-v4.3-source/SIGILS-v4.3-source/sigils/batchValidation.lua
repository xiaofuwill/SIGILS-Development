--- batchValidation.lua: strict schema validation for BatchRequest children.
--- Pure Lua (no CC APIs) so it can be unit-tested outside Minecraft.
---
--- The protocol requires `requests` to be a non-empty, contiguous array.
--- Every child must be a known factory-mutation request with its required
--- fields present. Validation runs before any Factory mutation.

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

local function isString(value)
  return type(value) == 'string' and value ~= ''
end

local function isTable(value)
  return type(value) == 'table'
end

local function isOptionalString(value)
  return value == nil or isString(value)
end

local function isSlotList(slots)
  if not isTable(slots) then return false end
  for _, slot in ipairs(slots) do
    if not isTable(slot) or not isString(slot.periphId) then return false end
    if slot.slot ~= nil then
      if type(slot.slot) ~= 'number' or slot.slot < 1 or slot.slot % 1 ~= 0 then return false end
    end
  end
  return true
end

local function isStringList(values)
  if not isTable(values) then return false end
  for _, value in ipairs(values) do
    if not isString(value) then return false end
  end
  return true
end

local validators = {
  PipeAdd = function(request)
    local pipe = request.pipe
    if not isTable(pipe) then return false, 'pipe must be a table' end
    if not isString(pipe.id) or not isString(pipe.from) or not isString(pipe.to) then
      return false, 'pipe requires id, from and to'
    end
    if not isOptionalString(pipe.mode) or not isOptionalString(pipe.nickname) or not isOptionalString(pipe.filter) then
      return false, 'pipe optional fields must be strings'
    end
    return true
  end,

  PipeEdit = function(request)
    if not isString(request.pipeId) then return false, 'pipeId is required' end
    if not isTable(request.edits) then return false, 'edits must be a table' end
    return true
  end,

  PipeDel = function(request)
    if not isString(request.pipeId) then return false, 'pipeId is required' end
    return true
  end,

  MachineAdd = function(request)
    local machine = request.machine
    if not isTable(machine) then return false, 'machine must be a table' end
    if not isString(machine.id) then return false, 'machine.id is required' end
    if not isStringList(machine.groups) then return false, 'machine.groups must be a string array' end
    if not isOptionalString(machine.nickname) then return false, 'machine.nickname must be a string' end
    return true
  end,

  MachineEdit = function(request)
    if not isString(request.machineId) then return false, 'machineId is required' end
    if not isTable(request.edits) then return false, 'edits must be a table' end
    return true
  end,

  MachineDel = function(request)
    if not isString(request.machineId) then return false, 'machineId is required' end
    return true
  end,

  GroupAdd = function(request)
    local group = request.group
    if not isTable(group) then return false, 'group must be a table' end
    if not isString(group.id) then return false, 'group.id is required' end
    if not isSlotList(group.slots) then return false, 'group.slots must be a slot array' end
    if not isOptionalString(group.nickname) then return false, 'group.nickname must be a string' end
    if not isOptionalString(request.machineId) then return false, 'machineId must be a string' end
    return true
  end,

  GroupEdit = function(request)
    if not isString(request.groupId) then return false, 'groupId is required' end
    if not isTable(request.edits) then return false, 'edits must be a table' end
    return true
  end,

  GroupDel = function(request)
    if not isString(request.groupId) then return false, 'groupId is required' end
    return true
  end,

  PeriphAdd = function(request)
    if not isString(request.periphId) then return false, 'periphId is required' end
    if request.options ~= nil and not isTable(request.options) then return false, 'options must be a table' end
    return true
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
  if not isTable(requests) then return nil, 'requests must be an array' end

  local count = 0
  local maxIndex = 0
  for key in pairs(requests) do
    if type(key) ~= 'number' or key < 1 or key % 1 ~= 0 then
      return nil, 'requests contains a non-array key'
    end
    count = count + 1
    if key > maxIndex then maxIndex = key end
  end

  if count == 0 then return nil, 'requests must not be empty' end
  if count ~= maxIndex then return nil, 'requests must not contain holes' end

  for index = 1, count do
    local request = requests[index]
    if not isTable(request) then
      return nil, 'request ' .. tostring(index) .. ' must be a table'
    end
    local requestType = request.type
    if not isString(requestType) then
      return nil, 'request ' .. tostring(index) .. ' is missing a string type'
    end
    if not MUTATION_TYPES[requestType] then
      return nil, 'request ' .. tostring(index) .. ' has unsupported type: ' .. requestType
    end
    local validator = validators[requestType]
    local ok, err = validator(request)
    if not ok then
      return nil, 'request ' .. tostring(index) .. ' (' .. requestType .. '): ' .. tostring(err)
    end
  end

  return requests
end

BatchValidation.isMutationType = function(requestType)
  return MUTATION_TYPES[requestType] == true
end

return BatchValidation
