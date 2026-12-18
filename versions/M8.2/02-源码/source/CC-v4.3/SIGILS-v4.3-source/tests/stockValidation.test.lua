-- Offline only: real controller, validation, Factory and V2 codec, mock CC I/O.
package.path = './SIGILS-v4.3-source/?.lua;' .. package.path
unpack = unpack or table.unpack
local Rules = require('sigils.stockRules')
local Validation = require('sigils.batchValidation')
local function add(values)
  local pipe = {id='p', from='a', to='b'}
  for k,v in pairs(values) do pipe[k] = v end
  return {type='PipeAdd', pipe=pipe}
end
local function edit(values) return {type='PipeEdit', pipeId='p', edits=values} end
local function batch(...) return {type='BatchRequest', requests={...}} end
local item = 'mod.a_1-a:part/x.4_ingot-1'
local max = 2147483647
local off = {stockItem='', refillBelow=0, refillTo=0, reserve=0, intervalTicks=0}
local control = {stockItem=item, refillBelow=16, refillTo=64, reserve=512, intervalTicks=20}
local legacy = {}
assert(Rules.validate(legacy) and next(legacy) == nil)
assert(Rules.validate(off) and Rules.validate(control))
assert(Rules.validate({stockItem='a:' .. ('b'):rep(254)}))
assert(Rules.validate({intervalTicks=max}))
assert(Rules.validate({stockItem=item, refillBelow=max-1, refillTo=max, reserve=max}))
for key,values in pairs({
  stockItem={false, 1, {}, ' ', 'x', ':x', 'x:', 'X:y', 'x:Y', 'x:中', 'a/b:c', 'a:b:c',
    'a:b ', 'a:b\n', 'a:b\0', 'a:*', 'a:' .. ('b'):rep(255)},
  refillBelow={}, refillTo={}, reserve={}, intervalTicks={},
}) do
  if key ~= 'stockItem' then values = {-1, max+1, 1.5, 0/0, math.huge, -math.huge, false, '0', {}} end
  for _,v in ipairs(values) do
    local patch = {[key]=v}
    local ok, reason = Rules.validate(patch)
    assert(ok == false and reason:find(key, 1, true))
    for _,request in ipairs({add(patch), edit(patch)}) do
      local valid, err = Validation.validateRequests({request}, true)
      assert(not valid and err:find(key, 1, true), tostring(err))
    end
  end
end
for _,invalid in ipairs({{reserve=1}, {stockItem='', reserve=1}, {refillBelow=1,refillTo=2},
    {stockItem=item,refillBelow=1}, {stockItem=item,refillTo=2},
    {stockItem=item,refillBelow=2,refillTo=2}, {stockItem=item,refillBelow=3,refillTo=2}}) do
  assert(not Rules.validate(invalid) and not Validation.validateRequests({add(invalid)}))
end
assert(not Validation.validateRequests({edit({nextTick=20})}))
assert(Validation.validateRequests({edit({refillBelow=32})})) -- needs the current target
assert(not Validation.validateRequests({edit({refillBelow=32, refillTo=16})}))
assert(not Validation.validateRequests({edit({stockItem='', reserve=5})}))

local function copy(value)
  if type(value) ~= 'table' then return value end
  local out = {}
  for k,v in pairs(value) do out[k] = copy(v) end
  return out
end
local function noop() end
local function state()
  return {machines={m={id='m',groups={'a','b'}}}, pipes={}, missing={}, available={}, groups={
    a={id='a',slots={{periphId='source',slot=1},{periphId='source',slot=2}}},
    b={id='b',slots={{periphId='dest',slot=1}}},
  }}
end
-- A package may be hidden behind an arbitrary modem ID and an ordinary first slot.
peripheral = {
  wrap=function(id)
    if id=='alias' then return {getPackage=noop, size=noop} end
    if id=='fluidOnly' then return {tanks=noop} end
    return {size=noop, list=noop, tanks=noop}
  end,
  getType=function(id) if id=='alias2' then return 'inventory', 'create:re_packager' end end,
}
for _,kind in ipairs({'fluid', 'create:packager_0', 'Create_RE-Packager_8', 'alias', 'alias2', 'fluidOnly'}) do
  local f = state()
  if kind == 'fluid' then f.groups.a.fluid, f.groups.b.fluid = true, true
  else f.groups.a.slots[2].periphId = kind end
  assert(Validation.validateFactoryIntegrity(add({}), f))
  assert(Validation.validateFactoryIntegrity(add(off), f))
  f.pipes.p = add({}).pipe
  for _,fields in ipairs({control, {intervalTicks=1}, {stockItem=item}}) do
    assert(not Validation.validateFactoryIntegrity(edit(fields), f))
    f.pipes.p = nil
    assert(not Validation.validateFactoryIntegrity(add(fields), f))
    f.pipes.p = add({}).pipe
  end
end

-- Use distinct document keys in place of CC's JSON library. Copy both ways to
-- prevent an in-memory mutation from silently changing a previously saved file.
local files, docs, writes, response = {}, {}, 0, nil
os.epoch = function() return 1 end
os.pullEvent = coroutine.yield
shell = {dir=function() return '' end}
fs = {
  exists=function(p) return files[p] ~= nil end, isDir=function() return false end,
  delete=function(p) files[p]=nil end,
  copy=function(a,b) files[b]=assert(files[a]) end,
  move=function(a,b) files[b]=assert(files[a]); files[a]=nil end,
  open=function(p) return {close=noop, readAll=function() return files[p] end,
    write=function(value) files[p]=value; writes=writes+1 end} end,
}
textutils = {unserializeJSON=function(key) return copy(docs[key]) end}
package.loaded['sigils.logging'] = {LOGGER={warn=noop, error=noop, flush=noop}}
local Utils = require('sigils.utils')
Utils.freezeTable = copy
Utils.serializeJson = function(value)
  if value.formatVersion == 2 then
    local key = 'doc-' .. (writes+1)
    docs[key] = copy(value)
    return true, key
  end
  response = copy(value)
  return true, '{}'
end
local Factory = require('sigils.factory')
local Controller = require('sigils.controller')
local f = state()
local task = coroutine.create(function()
  Controller.listenForCcpipesEvents({ws={send=noop}}, f)
end)
assert(coroutine.resume(task))
local function submit(request, success)
  response = nil
  local before = writes
  local ok, err = coroutine.resume(task, 'ccpipes-' .. request.type, request)
  assert(ok, err)
  assert(response and response.ok == success, response and response.message or 'bad acknowledgement')
  assert(writes == before + (success and 1 or 0))
  return response.diff
end
submit(add({reserve=4}), false)
submit(add({filter='$forge:ingots', mode='spread'}), true)
assert(Factory.loadFactory().pipes.p.stockItem == nil)
submit(edit({reserve=3}), false)
local deltas = submit(edit(control), true)
assert(deltas[1].pipes.p.reserve[1] == 512 and deltas[1].pipes.p.reserve[2] == nil)
local loaded = Factory.loadFactory()
for k,v in pairs(control) do assert(loaded.pipes.p[k] == v) end
assert(loaded.pipes.p.filter == '$forge:ingots' and loaded.pipes.p.mode == 'spread')
assert(loaded.groups.a.slots[2].slot == 2 and Factory.isFactoryHealthy())
submit(edit({stockItem=''}), false)
submit(edit({refillBelow=64}), false)
submit(edit({refillTo=0}), false)
submit(batch(edit({refillTo=18}), edit({refillBelow=19})), false)
assert(f.pipes.p.refillTo == 64 and Factory.loadFactory().pipes.p.refillTo == 64)
submit(batch(edit({refillTo=128}), edit({refillBelow=65})), true)
assert(f.pipes.p.refillBelow == 65 and f.pipes.p.refillTo == 128)
submit({type='GroupEdit',groupId='b',edits={slots={{periphId='alias',slot=1}}}}, false)
submit(batch({type='GroupEdit',groupId='a',edits={fluid=true}},
             {type='GroupEdit',groupId='b',edits={fluid=true}}), false)
assert(not f.groups.a.fluid and f.groups.b.slots[1].periphId == 'dest')
local clear = submit(edit(off), true)[1].pipes.p
assert(clear.stockItem[1] == item and clear.stockItem[2] == '' and clear.reserve[2] == 0)
local cleared = Factory.loadFactory().pipes.p
for k,v in pairs(off) do assert(cleared[k] == v) end
submit(batch({type='PipeDel',pipeId='p'}, add({stockItem=item}), edit({reserve=4})), true)
assert(Factory.loadFactory().pipes.p.reserve == 4)
-- Invalid configuration must not replace a good file or pass startup checks.
loaded.pipes.p.reserve = -1
assert(not pcall(Factory.saveFactory, loaded) and Factory.isFactoryHealthy())
local live = files['//factory-v2.json']
docs[live].factory.pipes.p.stockItem = ''
assert(not Factory.isFactoryHealthy() and not pcall(Factory.loadFactory))
docs[live].factory.pipes.p.stockItem = item
docs[live].factory.groups.b.ranges[1][1] = 'create:re_packager_1'
assert(not Factory.isFactoryHealthy() and not pcall(Factory.loadFactory))
print('Stock validation, controller transactions and V2 persistence passed')
