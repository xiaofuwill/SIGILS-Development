local scriptPath = debug.getinfo(1, 'S').source:sub(2)
local workRoot = scriptPath:match('^(.*)/tests/test_controller.lua$')
assert(workRoot, 'cannot resolve test root')
unpack = table.unpack
package.path = workRoot .. '/.sigils/?.lua;' .. workRoot .. '/.sigils/?/init.lua;' .. package.path

local function deepCopy(value)
  if type(value) ~= 'table' then return value end
  local result = {}
  for key, item in pairs(value) do result[deepCopy(key)] = deepCopy(item) end
  return result
end

local saveAttempts = 0
local Factory = {}
function Factory.pipeAdd(factory, pipe)
  if type(pipe) ~= 'table' or type(pipe.id) ~= 'string' then error('invalid pipe') end
  factory.pipes[pipe.id] = pipe
  return {{ pipes = {[pipe.id] = {pipe}} }}
end
function Factory.pipeEdit(factory, pipeId, edits)
  if not factory.pipes[pipeId] then error('pipe not found') end
  factory.pipes[pipeId].edits = edits
  return {{ pipes = {[pipeId] = {edits}} }}
end
function Factory.saveFactory()
  saveAttempts = saveAttempts + 1
  if saveAttempts == 2 then error('disk full') end
end
function Factory.updateWithPeriphChanges() return {} end

local Utils = {
  freezeTable = deepCopy,
  concatArrays = function(...)
    local result = {}
    for _, array in ipairs({...}) do
      if type(array) == 'table' then
        for _, item in ipairs(array) do result[#result + 1] = item end
      end
    end
    return result
  end,
}
local invalidated = {}
local PeripheralCache = { invalidate = function(id) invalidated[#invalidated + 1] = id or '*' end }
local logs = {}
local LOGGER = {
  error = function(_, message) logs[#logs + 1] = message end,
  warn = function(_, message) logs[#logs + 1] = message end,
}
package.preload['sigils.factory'] = function() return Factory end
package.preload['sigils.utils'] = function() return Utils end
package.preload['sigils.PeripheralCache'] = function() return PeripheralCache end
package.preload['sigils.logging'] = function() return { LOGGER = LOGGER } end

local responses = {}
textutils = {
  serializeJSON = function(value)
    return 'ok=' .. tostring(value.ok) .. ';to=' .. tostring(value.respondingTo) .. ';diff=' .. tostring(type(value.diff) == 'table' and #value.diff or 0)
  end,
}

local events = {
  {'ccpipes-BatchRequest', {type = 'BatchRequest', reqId = 'bad', requests = {
    {type = 'PipeAdd', pipe = {id = 'partial'}},
    {type = 'PipeEdit', pipeId = 'missing', edits = {x = 1}},
  }}},
  {'ccpipes-BatchRequest', {type = 'BatchRequest', reqId = 'good', requests = {
    {type = 'PipeAdd', pipe = {id = 'committed'}},
  }}},
  {'ccpipes-PipeAdd', {type = 'PipeAdd', reqId = 'bad-single', pipe = {}}},
  {'ccpipes-PipeAdd', {type = 'PipeAdd', reqId = 'save-fail', pipe = {id = 'not-committed'}}},
  {'peripheral_detach', 'inv1'},
}
local eventIndex = 0
os.pullEvent = function()
  eventIndex = eventIndex + 1
  local event = events[eventIndex]
  if not event then error('TEST_DONE') end
  return event[1], event[2]
end

local Controller = require('sigils.controller')
local factory = {machines = {}, groups = {}, pipes = {}, missing = {}, available = {}}
local pipesReference = factory.pipes
local missingReference = factory.missing
local wsContext = {ws = {send = function(message) responses[#responses + 1] = message end}}
local ok, err = pcall(Controller.listenForCcpipesEvents, wsContext, factory)
assert(not ok and tostring(err):find('TEST_DONE'), 'controller should exit only at test sentinel; got: ' .. tostring(err))
assert(factory.pipes == pipesReference, 'top-level pipes map identity must be retained')
assert(factory.missing == missingReference, 'missing map identity must be retained')
assert(factory.pipes.partial == nil, 'failed batch must roll back all staged edits')
assert(factory.pipes.committed ~= nil, 'valid batch must commit')
assert(factory.pipes['not-committed'] == nil, 'failed persistence must not commit')
assert(saveAttempts == 2, 'only valid batch and single edit should attempt persistence')
assert(#responses == 4, 'each request should receive a confirmation')
assert(responses[1]:find('ok=false'), 'failed batch should be rejected')
assert(responses[2]:find('ok=true'), 'valid batch should be accepted')
assert(responses[3]:find('ok=false'), 'invalid single request should be rejected without stopping the controller')
assert(responses[4]:find('ok=false'), 'failed persistence should be rejected')
assert(invalidated[1] == 'inv1', 'peripheral detach should invalidate shared cache')
print('controller isolation tests: PASS')
