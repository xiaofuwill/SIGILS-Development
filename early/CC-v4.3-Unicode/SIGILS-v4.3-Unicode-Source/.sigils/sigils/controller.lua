local Factory = require('sigils.factory')
local Utils = require('sigils.utils')
local PeripheralCache = require('sigils.PeripheralCache')
local LOGGER = require('sigils.logging').LOGGER

local function handleFactoryGet(request, factory, sendMessage)
  local factoryGetRes = {
    type = 'ConfirmationResponse',
    respondingTo = 'FactoryGet',
    reqId = request.reqId,
    ok = true,
    factory = factory,
  }
  sendMessage(textutils.serializeJSON(factoryGetRes))
end

local function handlePipeAdd(request, factory)
  return Factory.pipeAdd(factory, request.pipe)
end

local function handlePipeDel(request, factory)
  return Factory.pipeDel(factory, request.pipeId)
end

local function handlePipeEdit(request, factory)
  return Factory.pipeEdit(factory, request.pipeId, request.edits)
end

local function handleMachineAdd(request, factory)
  return Factory.machineAdd(factory, request.machine)
end

local function handleMachineDel(request, factory)
  return Factory.machineDel(factory, request.machineId)
end

local function handleMachineEdit(request, factory)
  return Factory.machineEdit(factory, request.machineId, request.edits)
end

local function handleGroupAdd(request, factory)
  return Factory.groupAdd(factory, request.group, request.machineId)
end

local function handleGroupDel(request, factory)
  return Factory.groupDel(factory, request.groupId)
end

local function handleGroupEdit(request, factory)
  return Factory.groupEdit(factory, request.groupId, request.edits)
end

local function handlePeriphAdd(request, factory)
  return Factory.periphAdd(factory, request.periphId, request.options)
end

local function handlePeriphDel(request, factory)
  return Factory.periphDel(factory, request.periphId)
end

local function createConfirmationResponse(request, ok, diff)
  return {
    type = 'ConfirmationResponse',
    respondingTo = type(request) == 'table' and request.type or nil,
    reqId = type(request) == 'table' and request.reqId or nil,
    ok = ok,
    diff = diff or {},
  }
end

local function cloneValue(value, seen)
  if type(value) ~= 'table' then return value end
  seen = seen or {}
  if seen[value] then return seen[value] end

  local copy = {}
  seen[value] = copy
  for key, item in pairs(value) do
    copy[cloneValue(key, seen)] = cloneValue(item, seen)
  end
  return copy
end

---Commit a staged factory while retaining top-level map identities.
---In particular, the pipe runner retains a reference to factory.missing.
local function commitFactory(target, staged)
  for key, stagedMap in pairs(staged) do
    local targetMap = target[key]
    if type(targetMap) == 'table' and type(stagedMap) == 'table' then
      for mapKey in pairs(targetMap) do targetMap[mapKey] = nil end
      for mapKey, value in pairs(stagedMap) do targetMap[mapKey] = value end
    else
      target[key] = stagedMap
    end
  end

  for key in pairs(target) do
    if staged[key] == nil then target[key] = nil end
  end
end

local function sendConfirmation(sendMessage, request, ok, diff)
  local response = createConfirmationResponse(request, ok, diff)
  local encodeOk, encoded = pcall(textutils.serializeJSON, response)
  if not encodeOk or type(encoded) ~= 'string' then
    LOGGER:error('Unable to serialize confirmation response: ' .. tostring(encoded))
    return
  end
  sendMessage(encoded)
end

local function logRequestFailure(label, err)
  LOGGER:error('Controller rejected ' .. label .. ': ' .. tostring(err))
end

---Forever listens for events that require a factory update.
---All edits are staged and persisted before they become visible to the pipe runner.
local function listenForCcpipesEvents(wsContext, factory)
  local function sendMessage(message, binary)
    if wsContext.ws then
      local ok, err = pcall(function() wsContext.ws.send(message, binary) end)
      if not ok then LOGGER:error('Error while sending WebSocket message: ' .. tostring(err)) end
    else
      LOGGER:warn('Attempted to send a WebSocket message on a closed channel.')
    end
  end

  local handlers = {
    ['ccpipes-FactoryGet'] = handleFactoryGet,
    ['ccpipes-PipeAdd'] = handlePipeAdd,
    ['ccpipes-PipeDel'] = handlePipeDel,
    ['ccpipes-PipeEdit'] = handlePipeEdit,
    ['ccpipes-MachineAdd'] = handleMachineAdd,
    ['ccpipes-MachineDel'] = handleMachineDel,
    ['ccpipes-MachineEdit'] = handleMachineEdit,
    ['ccpipes-GroupAdd'] = handleGroupAdd,
    ['ccpipes-GroupDel'] = handleGroupDel,
    ['ccpipes-GroupEdit'] = handleGroupEdit,
    ['ccpipes-PeriphAdd'] = handlePeriphAdd,
    ['ccpipes-PeriphDel'] = handlePeriphDel,
  }

  local function applySingleRequest(event, request)
    local handler = handlers[event]
    if not handler then return end

    if event == 'ccpipes-FactoryGet' then
      local ok, err = pcall(handler, request, factory, sendMessage)
      if not ok then logRequestFailure(event, err) end
      return
    end

    local staged = cloneValue(factory)
    local handlerOk, diff = pcall(handler, request, staged)
    if not handlerOk then
      logRequestFailure(event, diff)
      sendConfirmation(sendMessage, request, false, {})
      return
    end

    if diff ~= nil then
      local freezeOk, frozen = pcall(Utils.freezeTable, diff)
      if not freezeOk then
        logRequestFailure(event .. ' diff', frozen)
        sendConfirmation(sendMessage, request, false, {})
        return
      end
      diff = frozen
    end

    local saveOk, saveErr = pcall(Factory.saveFactory, staged)
    if not saveOk then
      logRequestFailure(event .. ' save', saveErr)
      sendConfirmation(sendMessage, request, false, {})
      return
    end

    commitFactory(factory, staged)
    if diff ~= nil then sendConfirmation(sendMessage, request, true, diff) end
  end

  local function applyBatchRequest(message)
    if type(message) ~= 'table' or type(message.requests) ~= 'table' then
      logRequestFailure('ccpipes-BatchRequest', 'message.requests must be an array')
      sendConfirmation(sendMessage, message, false, {})
      return
    end

    local requestCount = 0
    for key in pairs(message.requests) do
      if type(key) ~= 'number' or key < 1 or key % 1 ~= 0 then
        logRequestFailure('ccpipes-BatchRequest', 'requests contains a non-array key')
        sendConfirmation(sendMessage, message, false, {})
        return
      end
      requestCount = requestCount + 1
    end
    for index = 1, requestCount do
      if message.requests[index] == nil then
        logRequestFailure('ccpipes-BatchRequest', 'requests contains a missing array entry')
        sendConfirmation(sendMessage, message, false, {})
        return
      end
    end

    local staged = cloneValue(factory)
    local diffs = {}

    for index = 1, requestCount do
      local request = message.requests[index]
      if type(request) ~= 'table' or type(request.type) ~= 'string' then
        logRequestFailure('ccpipes-BatchRequest item ' .. tostring(index), 'request type is invalid')
        sendConfirmation(sendMessage, message, false, {})
        return
      end

      local handlerName = 'ccpipes-' .. request.type
      local handler = handlers[handlerName]
      if handler then
        local ok, diff = pcall(handler, request, staged, sendMessage)
        if not ok then
          logRequestFailure(handlerName, diff)
          sendConfirmation(sendMessage, message, false, {})
          return
        end

        if diff ~= nil then
          local freezeOk, frozen = pcall(Utils.freezeTable, diff)
          if not freezeOk then
            logRequestFailure(handlerName .. ' diff', frozen)
            sendConfirmation(sendMessage, message, false, {})
            return
          end
          table.insert(diffs, frozen)
        end
      end
      -- Unknown request types remain ignored for compatibility with older editors.
    end

    local flattenedDiffs = Utils.concatArrays(unpack(diffs))
    local saveOk, saveErr = pcall(Factory.saveFactory, staged)
    if not saveOk then
      logRequestFailure('ccpipes-BatchRequest save', saveErr)
      sendConfirmation(sendMessage, message, false, {})
      return
    end

    commitFactory(factory, staged)
    sendConfirmation(sendMessage, message, true, flattenedDiffs)
  end

  local function applyPeripheralChange(event, periphId)
    if type(periphId) == 'string' then
      PeripheralCache.invalidate(periphId)
    else
      PeripheralCache.invalidate()
    end

    local staged = cloneValue(factory)
    local ok, diff = pcall(Factory.updateWithPeriphChanges, staged)
    if not ok then
      logRequestFailure(event, diff)
      return
    end

    if type(diff) ~= 'table' or #diff == 0 then return end

    local saveOk, saveErr = pcall(Factory.saveFactory, staged)
    if not saveOk then
      logRequestFailure(event .. ' save', saveErr)
      return
    end

    commitFactory(factory, staged)
    local encodeOk, encoded = pcall(textutils.serializeJSON, {
      type = 'CcUpdatedFactory',
      diff = diff,
    })
    if encodeOk and type(encoded) == 'string' then
      sendMessage(encoded)
    else
      LOGGER:error('Unable to serialize CcUpdatedFactory response: ' .. tostring(encoded))
    end
  end

  while true do
    local event, message = os.pullEvent()

    if event == 'ccpipes-BatchRequest' then
      applyBatchRequest(message)
    elseif handlers[event] then
      applySingleRequest(event, message)
    elseif event == 'peripheral' or event == 'peripheral_detach' then
      applyPeripheralChange(event, message)
    end
  end
end

return {
  listenForCcpipesEvents = listenForCcpipesEvents,
}
