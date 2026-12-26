local Factory = require('sigils.factory')
local Utils = require('sigils.utils')
local Wire = require('sigils.wire')
local Frames = require('sigils.frames')
local Runtime = require('sigils.slotRuntime')
local function encodeV2(message)
  local ok, result = pcall(Wire.response, message)
  if not ok then return false, result end
  return Utils.serializeJson(result)
end
local PeripheralCache = require('sigils.PeripheralCache')
local Capacity = require('sigils.capacity')
local BatchValidation = require('sigils.batchValidation')
local LOGGER = require('sigils.logging').LOGGER

local function handleFactoryGet(request, factory, sendMessage)
  local factoryGetRes = {
    type = 'ConfirmationResponse',
    respondingTo = 'FactoryGet', stockPolicy = 1, distributionPolicy = 1, itemRules = 1, itemDistribution = 1,
    reqId = request.reqId,
    ok = true,
    factory = factory,
  }
  local encodeOk, encoded = encodeV2(factoryGetRes)
  if not encodeOk or type(encoded) ~= 'string' then
    LOGGER:error('Unable to serialize factory snapshot: ' .. tostring(encoded))
    return
  end
  sendMessage(encoded, request.reqId)
end

local function handleDistribution(request, factory)
  return Factory.distributionSet(factory, request.distributionId, request.distribution)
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

local function handleMachineMerge(request, factory)
  return Factory.machineMerge(factory, request.sourceMachineId, request.targetMachineId)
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

local function createConfirmationResponse(request, ok, diff, message, code)
  local response = {
    type = 'ConfirmationResponse',
    respondingTo = type(request) == 'table' and request.type or nil,
    reqId = type(request) == 'table' and request.reqId or nil,
    ok = ok,
    diff = diff or {},
  }
  if not ok then
    -- Existing v4.3 ErrorType; the browser only uses it for diagnostics.
    response.error = code or 'UnknownError'
    response.message = message or 'Request failed'
  end
  return response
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

local function sendConfirmation(sendMessage, request, ok, diff, message, code)
  local response = createConfirmationResponse(request, ok, diff, message, code)
  local encodeOk, encoded = encodeV2(response)
  if not encodeOk or type(encoded) ~= 'string' then
    LOGGER:error('Unable to serialize confirmation response: ' .. tostring(encoded))
    return
  end
  sendMessage(encoded, request.reqId)
end

local function logRequestFailure(label, err, request, childIndex, level)
  local fields = {
    reqId = type(request) == 'table' and request.reqId or nil,
    type = type(request) == 'table' and request.type or label,
    child = childIndex,
    reason = tostring(err),
  }
  if level == 'error' then
    LOGGER:error('Controller failed ' .. label, fields)
  else
    LOGGER:warn('Controller rejected ' .. label, fields)
  end
end

---Forever listens for events that require a factory update.
---All edits are staged and persisted before they become visible to the pipe runner.
local function listenForCcpipesEvents(wsContext, factory)
  -- A move assigns only scalar coordinates. All records and maps are still
  -- private to this transaction, but their read-only slot arrays need no copy.
  -- Never share for mixed batches, peripheral changes or range expansion.
  local function positionsOnly(requests)
    if not requests or wsContext.nativeSlotRanges then return false end
    for _,q in ipairs(requests) do
      if type(q) ~= 'table' or (q.type ~= 'MachineEdit' and q.type ~= 'GroupEdit') or type(q.edits) ~= 'table' then return false end
      for key in pairs(q.edits) do
        if key ~= 'x' and key ~= 'y' then return false end
      end
    end
    return true
  end
  local function stage(requests)
    local seen = {}
    if positionsOnly(requests) then
      for _,g in pairs(factory.groups or {}) do
        if type(g) == 'table' and type(g.slots) == 'table' then seen[g.slots] = g.slots end
      end
    end
    local copy=cloneValue(factory, seen)
    if wsContext.nativeSlotRanges then Runtime.expand(copy) end
    return copy
  end
  local function publish(staged)
    if wsContext.nativeSlotRanges then Runtime.compact(staged) end
    require('sigils.stockPolicy').commit(factory.pipes,staged.pipes)
    require('sigils.itemSchedule').commit(factory.pipes,staged.pipes)
    commitFactory(factory,staged)
    -- Dissolve then recreate (before the next tick) must not reuse totals.
    if factory.distributions then require('sigils.distribution').prune(factory) end
  end
  local function sendMessage(message, reqId)
    if wsContext.ws then
      local socket = wsContext.ws
      local ok, err = pcall(Frames.send,message,reqId,function(frame) socket.send(frame) end,Utils.serializeJson)
      if not ok then pcall(function() socket.close() end) end
      if not ok then LOGGER:error('Error while sending WebSocket message: ' .. tostring(err)) end
    else
      LOGGER:warn('Attempted to send a WebSocket message on a closed channel.')
    end
  end

  -- Serialize the exact successful acknowledgement *before* persistence.
  -- A representability error is a rejected request, not a committed timeout.
  local function prepareAck(request, diff)
    local response = createConfirmationResponse(request, true, diff)
    -- Cascades carry the pipe and distribution changes together. A later
    -- explicit re-add in this batch supersedes an earlier auto-dissolution.
    local dissolved, ids = {}, {}
    for _, delta in ipairs(diff or {}) do
      for id, change in pairs(delta.distributions or {}) do
        dissolved[id] = delta.pipes ~= nil and change[3] == 0 or nil
      end
    end
    for id in pairs(dissolved) do ids[#ids + 1] = id end
    if #ids > 0 then
      table.sort(ids)
      response.dissolvedDistributionIds = ids
      response.message = 'Automatically dissolved distributions: ' .. table.concat(ids, ', ')
    end
    local ok, encoded=encodeV2(response)
    if not ok or type(encoded)~='string' or #encoded>Frames.MAX then
      sendConfirmation(sendMessage,request,false,{},'V2 acknowledgement exceeds codec limits')
      return nil
    end
    return encoded
  end
  local handlers = {
    ['ccpipes-FactoryGet'] = handleFactoryGet,
    ['ccpipes-DistributionAdd'] = handleDistribution,
    ['ccpipes-DistributionEdit'] = handleDistribution,
    ['ccpipes-DistributionDel'] = handleDistribution,
    ['ccpipes-PipeAdd'] = handlePipeAdd,
    ['ccpipes-PipeDel'] = handlePipeDel,
    ['ccpipes-PipeEdit'] = handlePipeEdit,
    ['ccpipes-MachineAdd'] = handleMachineAdd,
    ['ccpipes-MachineDel'] = handleMachineDel,
    ['ccpipes-MachineEdit'] = handleMachineEdit,
    ['ccpipes-MachineMerge'] = handleMachineMerge,
    ['ccpipes-GroupAdd'] = handleGroupAdd,
    ['ccpipes-GroupDel'] = handleGroupDel,
    ['ccpipes-GroupEdit'] = handleGroupEdit,
    ['ccpipes-PeriphAdd'] = handlePeriphAdd,
    ['ccpipes-PeriphDel'] = handlePeriphDel,
  }

  ---Once a save fails, the on-disk factory.json is not confirmed. Refuse all
  ---further mutations until SIGILS is restarted and recovers a known-good file.
  local persistenceFailed = false
  local function blockPersistence()
    persistenceFailed = true
    require('sigils.safety').persistenceFailed()
  end

  local function rejectUnhealthyPersistence(request, label)
    logRequestFailure(label, 'previous factory save failed; restart SIGILS', request, nil, 'error')
    sendConfirmation(sendMessage, request, false, {}, 'Factory persistence failed earlier; restart SIGILS before editing')
  end

  ---Shape and factory-dependent validation shared by single and batch entry.
  local function validateRequestForFactory(request, state)
    local validated, validationErr = BatchValidation.validateRequests({ request })
    if not validated then return nil, validationErr end
    local integrityOk, integrityErr, integrityCode =
      BatchValidation.validateFactoryIntegrity(request, state)
    if not integrityOk then return nil, integrityErr, integrityCode end
    return request
  end

  local function mergeSets(target, source)
    for key in pairs(source or {}) do target[key] = true end
  end

  ---Affected Groups, Machines and Pipes for one request, based on real
  ---Factory side effects. PeriphDel additionally scans every Group slot.
  local function collectScope(state, request)
    local ok, groups, machines, pipes = pcall(function()
      local collectedGroups, collectedMachines, collectedPipes
      if request.type == 'PeriphDel' then
        local scopeErr
        collectedGroups, collectedMachines, collectedPipes, scopeErr =
          BatchValidation.collectPeriphDelScope(state, request.periphId)
        if scopeErr then error(scopeErr) end
      elseif request.type == 'MachineMerge' then
        collectedGroups = {}
        for _, machineId in ipairs({ request.sourceMachineId, request.targetMachineId }) do
          local machine = state.machines[machineId]
          for _, groupId in ipairs((machine and machine.groups) or {}) do
            collectedGroups[groupId] = true
          end
        end
        collectedMachines = {
          [request.sourceMachineId] = true,
          [request.targetMachineId] = true,
        }
        collectedPipes = BatchValidation.collectAffectedPipeIds({ request })
      else
        collectedGroups = BatchValidation.collectAffectedGroupIds({ request })
        collectedPipes = BatchValidation.collectAffectedPipeIds({ request })
        collectedMachines = BatchValidation.collectAffectedMachineIds(state, collectedGroups)
        if request.type == 'MachineAdd' and type(request.machine) == 'table' then
          collectedMachines[request.machine.id] = true
        elseif request.type == 'MachineDel' then
          collectedMachines[request.machineId] = true
        elseif request.type == 'PeriphAdd' then
          -- Machine.fromPeriphId uses the peripheral id as the Machine id.
          collectedMachines[request.periphId] = true
        end
      end
      return collectedGroups, collectedMachines, collectedPipes
    end)
    if not ok then
      return nil, nil, nil, 'Unable to determine affected Factory scope: ' .. tostring(groups)
    end
    return groups, machines, pipes
  end

  local function rejectOverwrittenGroup(request, groupId)
    local message = 'periph add would overwrite group id: ' .. tostring(groupId)
    logRequestFailure(request.type or 'request', message, request)
    sendConfirmation(sendMessage, request, false, {}, message)
  end

  local function applySingleRequest(event, request)
    local handler = handlers[event]
    if not handler then return end

    if event == 'ccpipes-FactoryGet' then
      if persistenceFailed then
        rejectUnhealthyPersistence(request, event)
        return
      end
      if request.stockPolicy ~= 1 or request.distributionPolicy ~= 1 or request.itemRules ~= 1 or request.itemDistribution ~= 1 then
        sendConfirmation(sendMessage, request, false, {}, 'FactoryGet requires stockPolicy:1, distributionPolicy:1, itemRules:1 and itemDistribution:1')
        return
      end
      local ok, err = pcall(handler, request, factory, sendMessage)
      if not ok then logRequestFailure(event, err, request, nil, 'error') end
      return
    end

    if persistenceFailed then
      rejectUnhealthyPersistence(request, event)
      return
    end

    local staged = stage({request})
    local validated, validationErr, validationCode = validateRequestForFactory(request, staged)
    if not validated then
      logRequestFailure(event, validationErr, request)
      sendConfirmation(sendMessage, request, false, {}, tostring(validationErr), validationCode)
      return
    end

    local affectedGroups, affectedMachines, affectedPipes, scopeErr = collectScope(staged, request)
    if scopeErr then
      logRequestFailure(event .. ' scope', scopeErr, request)
      sendConfirmation(sendMessage, request, false, {}, scopeErr)
      return
    end
    local groupsBefore = request.type == 'PeriphAdd' and BatchValidation.captureGroupTables(staged) or nil

    local handlerOk, diff = pcall(handler, request, staged)
    if not handlerOk then
      logRequestFailure(event, diff, request, nil, 'error')
      sendConfirmation(sendMessage, request, false, {}, 'Request handler failed')
      return
    end

    if groupsBefore then
      local overwritten = BatchValidation.findOverwrittenGroup(groupsBefore, staged)
      if overwritten then
        rejectOverwrittenGroup(request, overwritten)
        return
      end
    end

    local ownershipOk, ownershipErr = BatchValidation.validateFactoryReferences(
      staged, affectedGroups, affectedPipes, affectedMachines)
    if not ownershipOk then
      logRequestFailure(event, ownershipErr, request)
      sendConfirmation(sendMessage, request, false, {}, tostring(ownershipErr))
      return
    end

    if diff ~= nil then
      local freezeOk, frozen = pcall(Utils.freezeTable, diff)
      if not freezeOk then
        logRequestFailure(event .. ' diff', frozen, request, nil, 'error')
        sendConfirmation(sendMessage, request, false, {}, 'Unable to freeze factory diff')
        return
      end
      diff = frozen
    end

    if diff then Capacity.afterSlotEdits(staged, {request}, diff) end
    local ack=prepareAck(request,diff)
    if not ack then return end
    local saveOk, savedOrErr = pcall(Factory.saveFactory, staged)
    -- saveFactory must explicitly return true; pcall success alone is not proof.
    if not saveOk or savedOrErr ~= true then
      blockPersistence()
      logRequestFailure(event .. ' save', savedOrErr, request, nil, 'error')
      sendConfirmation(sendMessage, request, false, {}, 'Factory save unconfirmed; transport stopped. Reconcile before restart; do not replay')
      return
    end

    publish(staged)
    sendMessage(ack, request.reqId)
  end

  local function applyBatchRequest(message)
    if persistenceFailed then
      rejectUnhealthyPersistence(message, 'ccpipes-BatchRequest')
      return
    end

    local requests = type(message) == 'table' and message.requests or nil
    local validated, validationErr = BatchValidation.validateRequests(requests, true)
    if not validated then
      logRequestFailure('ccpipes-BatchRequest', validationErr, message)
      sendConfirmation(sendMessage, message, false, {}, tostring(validationErr))
      return
    end

    local staged = stage(validated)
    local diffs = {}
    local affectedGroups, affectedMachines, affectedPipes = {}, {}, {}

    -- Ordered execution: the array was validated as contiguous 1..n.
    for index, request in ipairs(validated) do
      local integrityOk, integrityErr = BatchValidation.validateFactoryIntegrity(request, staged, true)
      if not integrityOk then
        local label = 'request ' .. tostring(index) .. ' (' .. tostring(request.type) .. ')'
        logRequestFailure('ccpipes-BatchRequest', label .. ': ' .. tostring(integrityErr), message, tostring(index) .. ':' .. tostring(request.type))
        sendConfirmation(sendMessage, message, false, {}, label .. ': ' .. tostring(integrityErr))
        return
      end

      local childGroups, childMachines, childPipes, scopeErr = collectScope(staged, request)
      if scopeErr then
        local label = 'request ' .. tostring(index) .. ' (' .. tostring(request.type) .. ')'
        logRequestFailure('ccpipes-BatchRequest scope', label .. ': ' .. tostring(scopeErr), message, tostring(index) .. ':' .. tostring(request.type))
        sendConfirmation(sendMessage, message, false, {}, label .. ': ' .. tostring(scopeErr))
        return
      end
      mergeSets(affectedGroups, childGroups)
      mergeSets(affectedMachines, childMachines)
      mergeSets(affectedPipes, childPipes)

      local groupsBefore = request.type == 'PeriphAdd' and BatchValidation.captureGroupTables(staged) or nil
      local handlerName = 'ccpipes-' .. request.type
      local handler = handlers[handlerName]
      local ok, diff = pcall(handler, request, staged, sendMessage)
      if not ok then
        logRequestFailure(handlerName, diff, message, tostring(index) .. ':' .. tostring(request.type), 'error')
        sendConfirmation(sendMessage, message, false, {}, 'Batch item failed: ' .. tostring(request.type))
        return
      end

      if groupsBefore then
        local overwritten = BatchValidation.findOverwrittenGroup(groupsBefore, staged)
        if overwritten then
          local label = 'request ' .. tostring(index) .. ' (' .. tostring(request.type) .. ')'
          local overwriteErr = label .. ': periph add would overwrite group id: ' .. tostring(overwritten)
          logRequestFailure('ccpipes-BatchRequest', overwriteErr, message, tostring(index) .. ':' .. tostring(request.type))
          sendConfirmation(sendMessage, message, false, {}, overwriteErr)
          return
        end
      end

      if diff ~= nil then
        local freezeOk, frozen = pcall(Utils.freezeTable, diff)
        if not freezeOk then
          logRequestFailure(handlerName .. ' diff', frozen, message, tostring(index) .. ':' .. tostring(request.type), 'error')
          sendConfirmation(sendMessage, message, false, {}, 'Unable to freeze batch diff')
          return
        end
        table.insert(diffs, frozen)
      end
    end

    local flattenedDiffs = #diffs > 0 and Utils.concatArrays(unpack(diffs)) or {}

    local ownershipOk, ownershipErr = BatchValidation.validateFactoryReferences(
      staged, affectedGroups, affectedPipes, affectedMachines)
    if not ownershipOk then
      logRequestFailure('ccpipes-BatchRequest', ownershipErr, message)
      sendConfirmation(sendMessage, message, false, {}, tostring(ownershipErr))
      return
    end

    Capacity.afterSlotEdits(staged, validated, flattenedDiffs)
    local ack=prepareAck(message,flattenedDiffs)
    if not ack then return end
    local saveOk, savedOrErr = pcall(Factory.saveFactory, staged)
    -- Success is acknowledged only after persistence explicitly succeeds.
    if not saveOk or savedOrErr ~= true then
      blockPersistence()
      logRequestFailure('ccpipes-BatchRequest save', savedOrErr, message, nil, 'error')
      sendConfirmation(sendMessage, message, false, {}, 'Factory save unconfirmed; transport stopped. Reconcile before restart; do not replay')
      return
    end

    publish(staged)
    sendMessage(ack, message.reqId)
  end

  local function applyPeripheralChange(event, periphId)
    if persistenceFailed then
      LOGGER:warn('Ignoring ' .. event .. ': factory persistence is unhealthy until restart')
      return
    end

    if type(periphId) == 'string' then
      PeripheralCache.invalidate(periphId)
    else
      PeripheralCache.invalidate()
    end

    local staged = stage()
    local ok, diff = pcall(Factory.updateWithPeriphChanges, staged, periphId)
    if not ok then
      logRequestFailure(event, diff, nil, nil, 'error')
      return
    end

    if type(diff) ~= 'table' or #diff == 0 then return end

    local saveOk, savedOrErr = pcall(Factory.saveFactory, staged)
    if not saveOk or savedOrErr ~= true then
      blockPersistence()
      logRequestFailure(event .. ' save', savedOrErr, nil, nil, 'error')
      return
    end

    publish(staged)
    local encodeOk, encoded = encodeV2({
      type = 'CcUpdatedFactory',
      diff = diff,
    })
    if encodeOk and type(encoded) == 'string' then
      sendMessage(encoded)
    else
      LOGGER:error('Unable to serialize CcUpdatedFactory response: ' .. tostring(encoded))
    end
  end

  -- CC discards non-matching events for a coroutine waiting on a host call.
  -- Keep a non-yielding intake path even while a transaction waits for size().
  -- Only the worker below may stage, save or publish a factory revision.
  local inbox, wake = {}, 'sigils-atlas-controller-ready'
  local MAX_PENDING = 16
  local function enqueue(event, message, socket)
    local empty = #inbox == 0
    inbox[#inbox+1] = {event=event, message=message, socket=socket}
    if empty then os.queueEvent(wake) end
  end
  local function intake()
    while true do
      local event, message = os.pullEvent()
      if event == 'ccpipes-BatchRequest' or handlers[event] then
        if wsContext.ws then
          if #inbox >= MAX_PENDING then
            sendConfirmation(sendMessage, message, false, {}, 'Controller busy; synchronize before editing')
          else
            enqueue(event, message, wsContext.ws)
          end
        end
      elseif event == 'peripheral' or event == 'peripheral_detach' then
        -- Invalidate immediately, even when a previous reconciliation is blocked.
        PeripheralCache.invalidate(message)
        local tail = inbox[#inbox]
        if tail and tail.event == 'network' then
          tail.message = nil -- coalesce a burst; rescan the current network once
        else
          enqueue('network', message)
        end
      end
    end
  end
  local function worker()
    while true do
      while #inbox == 0 do os.pullEvent(wake) end
      local job = table.remove(inbox, 1)
      local event, message = job.event, job.message
      if event == 'network' then
        applyPeripheralChange(event, message)
      elseif event == 'capacity' then
        local group = factory.groups[message.group]
        if group and group.autoFull and group.autoFull[message.id] == message.previous
            and not factory.missing[message.id] then
          applyPeripheralChange(event, message.id)
        end
      elseif job.socket == wsContext.ws then
        if event == 'ccpipes-BatchRequest' then applyBatchRequest(message)
        else applySingleRequest(event, message) end
      end
      LOGGER:flush()
    end
  end
  local function probeSizes()
    if persistenceFailed then return end
    local groups = factory.groups
    for groupId, group in pairs(groups) do
      for id, previous in pairs(group.autoFull or {}) do
        if groups ~= factory.groups then return end
        if not factory.missing[id] then
          local ok, n = pcall(PeripheralCache.getInventorySize, id)
          if groups ~= factory.groups then return end
          if ok and n and n > 0 and n ~= previous then
            enqueue('capacity', {group=groupId, id=id, previous=previous})
            return
          end
        end
      end
    end
  end
  local function probes()
    while true do
      os.sleep(10)
      probeSizes()
    end
  end
  parallel.waitForAll(intake, worker, probes)
end

return {
  listenForCcpipesEvents = listenForCcpipesEvents,
}
