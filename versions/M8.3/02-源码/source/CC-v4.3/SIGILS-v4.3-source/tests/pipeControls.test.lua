-- Offline controller integration: real validation, factory deltas and commit.
package.path = './SIGILS-v4.3-source/?.lua;' .. package.path
unpack = unpack or table.unpack
os.epoch = function() return 1700000000 end
local Validation = require('sigils.batchValidation')
local function add(fields)
  fields.id, fields.from, fields.to = 'p', 'a', 'b'
  return {type='PipeAdd', pipe=fields}
end
local function edit(fields)
  return {type='PipeEdit', pipeId='p', edits=fields}
end
for _, request in ipairs({add, edit}) do
  assert(Validation.validateRequests({request({})}))
  assert(Validation.validateRequests({request({enabled=false, priority=-1000, limit=0})}))
  assert(Validation.validateRequests({request({enabled=true, priority=1000, limit=2147483647})}))
  for key, values in pairs({
    enabled = {1, 0, 'true', 'false', {}},
    priority = {-1001, 1001, 0.25, 0/0, math.huge, '1', false},
    limit = {-1, 2147483648, 0.5, 0/0, math.huge, '0', false},
  }) do
    for _, value in ipairs(values) do
      local result, reason = Validation.validateRequests({request({[key]=value})}, true)
      assert(not result and reason:find(key, 1, true), tostring(reason))
    end
  end
end

local function clone(value)
  if type(value) ~= 'table' then return value end
  local copy = {}
  for key, item in pairs(value) do copy[key] = clone(item) end
  return copy
end
package.loaded['sigils.machine'] = {}
package.loaded['sigils.logging'] = { LOGGER = { warn=function() end, flush=function() end, error=function() end } }
local Utils = require('sigils.utils')
local Factory = require('sigils.factory')
local Controller = require('sigils.controller')
local state = {machines={m={id='m',groups={'a','b'}}}, groups={a={id='a',slots={{periphId='a',slot=1}}}, b={id='b',slots={{periphId='b',slot=1}}}}, pipes={}, missing={}, available={}}
local saved, saves, fail = nil, 0, false
local response
Utils.freezeTable = clone
Utils.serializeJson = function(value) response=clone(value); return true, '{}' end
Factory.saveFactory = function(staged)
  saves = saves + 1
  if fail then return false end
  saved = clone(staged)
  return true
end
os.pullEvent = coroutine.yield
local task = coroutine.create(function()
  Controller.listenForCcpipesEvents({ws={send=function() end}}, state)
end)
assert(coroutine.resume(task))
local function submit(request, success)
  response = nil
  local ok, err = coroutine.resume(task, 'ccpipes-' .. request.type, request)
  assert(ok, err)
  assert(response and response.ok == success, response and response.message or 'no response')
  return response.diff
end
submit(add({enabled=false, priority=800, limit=5}), true)
assert(saves == 1 and saved.pipes.p.enabled == false and saved.pipes.p.limit == 5)
local diff = submit(edit({enabled=true, priority=-1, limit=0}), true)
local change = diff[1].pipes.p
assert(change.enabled[1] == false and change.enabled[2] == true and change.priority[1] == 800)
assert(saved.pipes.p.limit == 0 and state.pipes.p.priority == -1)
submit({type='BatchRequest', requests={edit({limit=2}), edit({enabled=0})}}, false)
assert(saves == 2 and state.pipes.p.limit == 0)
submit({type='BatchRequest', requests={edit({enabled=false}), edit({priority=900,limit=7})}}, true)
assert(saves == 3 and not saved.pipes.p.enabled and saved.pipes.p.priority == 900 and saved.pipes.p.limit == 7)
submit({type='FactoryGet',stockPolicy=1,distributionPolicy=1,itemRules=1,itemDistribution=1}, true)
assert(response.v==2 and response.factory.groups.a.ranges[1][2]==1)
assert(response.factory.pipes.p.enabled == false and response.factory.pipes.p.limit == 7)
-- A legacy pipe remains sparse until edited; false/zero additions are not deletions.
state.pipes.p = add({}).pipe
local additions = submit(edit({enabled=false, priority=0, limit=0}), true)[1].pipes.p
assert(#additions.enabled == 1 and additions.enabled[1] == false and additions.limit[1] == 0)
fail = true
submit(edit({enabled=true}), false)
assert(state.pipes.p.enabled == false and saved.pipes.p.enabled == false)
print('Pipe control validation and controller tests passed')
