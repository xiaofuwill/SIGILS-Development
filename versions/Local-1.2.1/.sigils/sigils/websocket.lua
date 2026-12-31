local Utils = require('sigils.utils')
local LOGGER = require('sigils.logging').LOGGER

---CC: Tweaked WebSocket handle (https://tweaked.cc/module/http.html#ty:Websocket)
---@class Websocket

-- This is a table with message type names as keys and not an array
-- so it's easy to check if a string is in the list of message types
local MESSAGE_TYPES = {
  BatchRequest = true,
  ConfirmationResponse = true,
  SessionCreate = true,
  SessionJoin = true,
  FactoryGet = true,
  MonitorGet = true,
  SafetyAction = true,
  FactoryGetResponse = true,
  PipeAdd = true,
  PipeEdit = true,
  PipeDel = true,
  DistributionAdd = true,
  DistributionEdit = true,
  DistributionDel = true,
  MachineAdd = true,
  MachineEdit = true,
  MachineDel = true,
  GroupAdd = true,
  GroupEdit = true,
  GroupDel = true,
  PeriphAdd = true,
  PeriphDel = true,
  -- M7.2: machine-level merge is a single mutation, never a BatchRequest.
  MachineMerge = true
}

-- Reconnection backoff parameters
local INITIAL_RECONNECT_DELAY = 1    -- seconds
local MAX_RECONNECT_DELAY = 30       -- seconds
local RECONNECT_BACKOFF_FACTOR = 1.5 -- exponential backoff multiplier

---Close the editor session
---@param wsContext table WebSocket context
local function closeSession (wsContext)
  if not wsContext.ws then return end

  local req = {
    type = 'SessionClose',
    reqId = Utils.randomString(20),
  }

  req.v = 2
  local encodeOk, encoded = Utils.serializeJson(req)
  if encodeOk and type(encoded) == 'string' then
    pcall(function() wsContext.ws.send(encoded) end)
  end
end

---Request a session from the editor session server once, or reconnect if
---there's a reconnect token
---@param wsContext table WebSocket context
---@return table|nil response ConfirmationResponse as a Lua table, or nil on failure
local function requestSessionOnce (wsContext)
  local req

  if wsContext.reconnectToken then
    req = {
      type = 'SessionRejoin',
      reqId = Utils.randomString(20),
      ccReconnectToken = wsContext.reconnectToken,
      sessionId = wsContext.sessionId, stockPolicy = 1, distributionPolicy = 1, itemRules = 1, itemDistribution = 1,
    }
  else
    wsContext.sessionId = Utils.randomString(4)
    req = {
      type = 'SessionCreate',
      reqId = Utils.randomString(20),
      sessionId = wsContext.sessionId, stockPolicy = 1, distributionPolicy = 1, itemRules = 1, itemDistribution = 1,
    }
  end

  req.v = 2
  local encodeOk, encoded = Utils.serializeJson(req)
  local sendOk = false
  if encodeOk and type(encoded) == 'string' then
    sendOk = pcall(function() wsContext.ws.send(encoded) end)
  end
  if not sendOk then
    return nil
  end

  local ok, res = pcall(function() return wsContext.ws.receive(8) end)
  if not ok or res == nil then
    return nil
  end

  local parseOk, parsed = pcall(function() return textutils.unserializeJSON(res) end)
  if not parseOk or type(parsed) ~= 'table' or parsed.v ~= 2 or type(parsed.ok) ~= 'boolean' then
    LOGGER:warn('Ignoring malformed session response: expected an object with a boolean ok field')
    return nil
  end
  if parsed.ok and (parsed.stockPolicy ~= 1 or parsed.distributionPolicy ~= 1 or parsed.itemRules ~= 1 or parsed.itemDistribution ~= 1) then
    LOGGER:warn('M8.3 relay required: missing stockPolicy, distributionPolicy, itemRules or itemDistribution capability')
    return nil
  end
  return parsed
end

---Connect to the editor session server and request a session, retrying if needed
---Uses exponential backoff to avoid hammering the server
---@param wsContext table Shared WebSocket context
---@param maxAttempts number Max attempts to connect and get a session
---@return string|boolean ccReconnectToken A reconnect token, or false on failure
local function connectAndRequestSession (wsContext, maxAttempts)
  local attempts = 1
  local reconnectDelay = INITIAL_RECONNECT_DELAY

  print("Trying to connect to editor session server...")

  -- Connect WebSocket with retries
  local ws, err = http.websocket(wsContext.wsUrl, nil, 10)
  while not ws do
    if attempts > maxAttempts then
      LOGGER:error(
        'Failed to create session for editor... pipes will continue to run but you cannot edit them.\n' ..
        'Reason: ' .. tostring(err)
      )
      return false
    end

    print('Trying to connect. Attempt', attempts, '/', maxAttempts)
    os.sleep(reconnectDelay)
    reconnectDelay = math.min(reconnectDelay * RECONNECT_BACKOFF_FACTOR, MAX_RECONNECT_DELAY)

    ws, err = http.websocket(wsContext.wsUrl, nil, 10)
    attempts = attempts + 1
  end
  wsContext.ws = ws

  -- Request session with retries
  local res = requestSessionOnce(wsContext)
  local sessionAttempts = attempts
  while res == nil or not res.ok do
    if sessionAttempts > maxAttempts then
      local reason = type(res) == 'table' and type(res.message) == 'string' and res.message or
        'received empty or malformed response after requesting session.'
      LOGGER:error(
        'Failed to create session for editor... pipes will continue to run but you cannot edit them.\n' ..
        'Reason: ' .. reason
      )
      -- Clean up the websocket we opened
      pcall(function() ws.close() end)
      wsContext.ws = nil
      return false
    end
    print('Trying to create session. Attempt', sessionAttempts, '/', maxAttempts)
    os.sleep(reconnectDelay)
    reconnectDelay = math.min(reconnectDelay * RECONNECT_BACKOFF_FACTOR, MAX_RECONNECT_DELAY)

    res = requestSessionOnce(wsContext)
    sessionAttempts = sessionAttempts + 1
  end

  if type(res.ccReconnectToken) ~= 'string' or res.ccReconnectToken == '' then
    LOGGER:error('Session response did not contain a valid reconnect token')
    pcall(ws.close)
    wsContext.ws=nil
    return false
  end

  print()
  print('Connection to editor server successful!')
  print('Press E again to end the session.')
  print('**')
  print('** Insert code', wsContext.sessionId, 'into web editor to edit pipes.')
  print('**')
  return res.ccReconnectToken
end

---Queue an OS event for a given message. The event name will always be in the
---format `ccpipes-{message.type}` and have the message body as its data.
---
---The purpose of this is to notify the factory controller of user edits.
---@param message table Any message from the session server
---@return boolean intentionalDisconnect Whether the message caused an intentional disconnect
local Wire = require('sigils.wire')
local Frames = require('sigils.frames')
local function queueEventFromMessage(message, ws)
  local decoded, reason=pcall(Wire.request,message)
  if not decoded then
    LOGGER:warn('Invalid V2 request: '..tostring(reason))
    -- A malformed rule must be rejected, not silently dropped or treated as
    -- unconditional after the event queue has copied its empty tables.
    if type(message)=='table' and type(message.reqId)=='string' and
        (message.type=='PipeAdd' or message.type=='PipeEdit' or message.type=='BatchRequest' or message.type=='GroupEdit' or message.type=='GroupAdd' or message.type=='SafetyAction') then
      local ok, reply=Utils.serializeJson(Wire.response({type='ConfirmationResponse',
        respondingTo=message.type,reqId=message.reqId,ok=false,diff={},error='UnknownError',message=tostring(reason)}))
      if ok then pcall(Frames.send,reply,message.reqId,ws.send,Utils.serializeJson) end
    end
    return false
  end
  if type(message) ~= 'table' then
    LOGGER:warn('Ignoring malformed WebSocket message: expected a JSON object')
    return false
  end

  local messageType = message.type
  if type(messageType) ~= 'string' then
    LOGGER:warn('Ignoring malformed WebSocket message: missing string type')
    return false
  end

  if messageType=='SafetyDetach' then
    require('sigils.safety').resync()
    return false
  end
  if MESSAGE_TYPES[messageType] then
    os.queueEvent('ccpipes-' .. messageType, message)
    return false
  elseif messageType == 'IdleTimeout' then
    print('Disconnected due to idling: ' .. tostring(message.message))
    print('Press E to create a new factory editing session.')
    return true
  else
    LOGGER:warn('Unhandled message type in websocket.lua: ' .. tostring(messageType))
    return false
  end
end

---Safely close the websocket and clean up context
---@param wsContext table Shared WebSocket context
local function cleanupWebSocket(wsContext)
  require('sigils.safety').resync()
  if wsContext.ws then
    pcall(function() wsContext.ws.close() end)
    wsContext.ws = nil
  end
end

---Start the WebSocket runner.
---The runner has three states:
--- * WAIT-FOR-USER: Wait for the user to press `E` to enter the START-CONNECT state
--- * START-CONNECT: Attempt to connect to the editor session server.
---                  Will enter CONNECTED on success or WAIT-FOR-USER on fail.
--- * CONNECTED: Wait for messages from WS server and dispatch events for the controller.
---              Will enter WAIT-FOR-USER on disconnect or fail.
---@param wsContext table Shared WebSocket context
local function doWebSocket (wsContext)
  local state = 'WAIT-FOR-USER'

  print('Press E to create a factory editing session.')
  while true do
    if state == 'WAIT-FOR-USER' then
      wsContext.reconnectToken = nil
      local event, char = os.pullEvent('char')
      if char == 'e' then
        state = 'START-CONNECT'
      end
    elseif state == 'START-CONNECT' then
      local reconnectToken = connectAndRequestSession(wsContext, 5)
      if reconnectToken then
        state = 'CONNECTED'
        wsContext.reconnectToken = reconnectToken
      else
        print()
        print(
          'Press E to try to create a factory editing session again ' ..
          'or press Q to stop all pipes and quit.'
        )
        wsContext.reconnectToken = nil
        wsContext.ws = nil
        state = 'WAIT-FOR-USER'
      end
    elseif state == 'CONNECTED' then
      local disconnected = false
      local rx = Frames.receiver()

      while state == 'CONNECTED' and not disconnected do
        -- Listen for messages from server
        local listenForMessage = function()
          local ok, res, isBinary = pcall(function() return wsContext.ws.receive(rx.timeout()) end)
          if not ok or res==nil or isBinary then
            rx=Frames.receiver()
            -- Connection lost, attempt to reconnect
            print()
            print('Lost connection to editor session server. Attempting to reconnect.')
            cleanupWebSocket(wsContext)

            local reconnectToken = connectAndRequestSession(wsContext, 3)
            if reconnectToken then
              wsContext.reconnectToken = reconnectToken
              print('Reconnected successfully!')
            else
              print()
              print('Lost connection to editor session server.')
              print('Press E to try to create a factory editing session again.')
              wsContext.reconnectToken = nil
              wsContext.ws = nil
              state = 'WAIT-FOR-USER'
              disconnected = true
            end
          elseif res ~= nil and not isBinary then
            -- Keep explicit null members/fields invalid instead of dropping them.
            local parseOk, message = pcall(rx.read, res, function(bytes)
              return textutils.unserializeJSON(bytes, {parse_null=true, parse_empty_array=true})
            end)
            if parseOk and message==nil then return end
            if parseOk and type(message) == 'table' then
              if queueEventFromMessage(message, wsContext.ws) then
                cleanupWebSocket(wsContext)
                state = 'WAIT-FOR-USER'
                disconnected = true
              end
            else
              LOGGER:warn('Invalid V2 stream: ' .. tostring(message))
              rx=Frames.receiver()
              pcall(function() wsContext.ws.close() end)
            end
          end
        end

        -- Listen for the E key to stop editing
        local listenForStopEditingKey = function()
          local event, char = os.pullEvent('char')
          if char == 'e' then
            print()
            print(
              'Editor session closed. Press E to create a new editing session ' ..
              'or press Q to stop all pipes and quit.'
            )
            closeSession(wsContext)
            cleanupWebSocket(wsContext)
            wsContext.reconnectToken = nil
            state = 'WAIT-FOR-USER'
            disconnected = true
          end
        end

        if not disconnected then
          parallel.waitForAny(listenForMessage, listenForStopEditingKey)
        end
      end
    end
  end
end

return {
  doWebSocket = doWebSocket,
}
       	 	  
                                                                                                                                   		
