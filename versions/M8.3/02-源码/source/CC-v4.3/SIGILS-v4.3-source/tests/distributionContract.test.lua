-- Offline only. Real CC handlers / V2 codec / save and recovery; in-memory I/O.
package.path = './SIGILS-v4.3-source/?.lua;' .. package.path
unpack = unpack or table.unpack
local function copy(value, seen)
  if type(value) ~= 'table' then return value end
  seen = seen or {}
  assert(not seen[value], 'repeated table in serialized data')
  seen[value] = true
  local out = {}
  for k, v in pairs(value) do out[k] = copy(v, seen) end
  return out
end
local function noop() end
local function dist(...)
  local d = {name='iron', mode='weighted', enabled=true, limit=0, intervalTicks=0, members={}}
  for i, pid in ipairs({...}) do d.members[i] = {pipeId=pid, weight=i} end
  return d
end
local function request(kind, d, id)
  return {type='Distribution' .. kind, distributionId=id or 'dist:iron', distribution=d}
end
local function batch(...) return {type='BatchRequest', requests={...}} end
local function edit(id, patch) return {type='PipeEdit', pipeId=id, edits=patch} end
local function remove(id) return {type='PipeDel', pipeId=id} end
local Validation = require('sigils.batchValidation')
local Rules = require('sigils.distributionRules')
local function valid(q) return Validation.validateRequests({q}, true) end
for _, mode in ipairs({'roundRobin','weighted','equal','balance','overflow'}) do
  local d = dist('a','b'); d.mode = mode
  d.limit, d.intervalTicks, d.members[1].weight = 2147483647, 72000, 10000
  assert(valid(request('Add', d)) and valid(request('Edit', d)))
end
for _, id in ipairs({'', '_t','constructor','prototype','__proto__',1}) do
  assert(not valid(request('Del', nil, id)))
end
for _, key in ipairs({'enabled','name','members','mode','limit','intervalTicks'}) do
  local d = dist('a','b'); d[key] = nil
  assert(not valid(request('Add',d)) and not valid(request('Edit',d)))
end
for key, values in pairs({name={'', 1, ('a'):rep(25), '仓📦'}, enabled={0,'true'}, mode={'other',{}},
    intervalTicks={-1,1.2,72001,'1'}, limit={0/0,math.huge,-1,1.2,2147483648},
    members={false,{},{{pipeId='a',weight=1}},dist('a','a').members}, id={'injected'}, cursor={5}}) do
  for _, value in ipairs(values) do
    local d = dist('a','b'); d[key]=value
    assert(not valid(request('Add',d)), key)
  end
end
for _, weight in ipairs({false, '1', 0, -1, 0.1, 10001}) do
  local d = dist('a','b'); d.members[1].weight=weight
  assert(not valid(request('Edit',d)))
end
local d64 = dist()
for i=1,64 do d64.members[i]={pipeId='p'..i,weight=1} end
assert(Rules.validate(d64))
d64.members[65]={pipeId='p65',weight=1}; assert(not Rules.validate(d64))
d64.members[65], d64.members[2] = nil, nil; assert(not Rules.validate(d64))
for _, extra in ipairs({{pipeId='a'}, {pipeId='a',weight=1,order=0}, {weight=1}}) do
  local d=dist('a','b'); d.members[1]=extra; assert(not Rules.validate(d))
end
assert(not valid(request('Del',dist('a','b'))))
assert(not valid({type='DistributionEdit',distributionId='d',edits={enabled=false}}))
local files, docs, writes, sent, serial = {}, {}, 0, nil, 0
local path = '//factory-v2.json'
os.epoch = function() return 1234 end
os.clock = function() return 0 end
os.pullEvent = coroutine.yield
shell = {dir=function() return '' end}
fs = {
  exists=function(p) return files[p] ~= nil end, isDir=function() return false end,
  delete=function(p) files[p]=nil end,
  copy=function(a,b) assert(not files[b]); files[b]=assert(files[a]) end,
  move=function(a,b) assert(not files[b]); files[b]=assert(files[a]); files[a]=nil end,
  open=function(p) return {close=noop, readAll=function() return files[p] end,
    write=function(value) files[p]=value; writes=writes+1 end} end,
}
textutils = {unserializeJSON=function(key) return copy(docs[key]) end}
package.loaded['sigils.logging'] = {LOGGER={warn=noop,error=noop,flush=noop}}
local Utils = require('sigils.utils')
Utils.freezeTable = copy
Utils.serializeJson = function(value)
  serial=serial+1
  local key = 'json-'..serial
  docs[key]=copy(value)
  return true,key
end
peripheral = {wrap=function(id)
    if id=='alias' then return {getPackage=noop,size=noop} end
    if id=='tank' then return {tanks=noop} end
    return {size=noop,list=noop}
  end, getType=noop}
local Factory = require('sigils.factory')
local Controller = require('sigils.controller')
local Wire = require('sigils.wire')
local Runtime = require('sigils.slotRuntime')
local f={groups={},machines={},distributions={},pipes={},missing={},available={}}
for _, id in ipairs({'s','a','b','c','d','x'}) do
  f.machines[id]={id=id,groups={id}}
  f.groups[id]={id=id,slots={{periphId=id,slot=1}}}
  if id~='s' then f.pipes[id]={id=id,from='s',to=id} end
end
f.pipes.a.filter, f.pipes.b.filter, f.pipes.c.enabled='a','b',false
f.pipes.dup={id='dup',from='s',to='a'}
f.pipes.other={id='other',from='x',to='a'}
f.pipes.self={id='self',from='s',to='s'}
Runtime.compact(f)
local state = f.distributions
local task = coroutine.create(function()
  Controller.listenForCcpipesEvents({nativeSlotRanges=true,ws={send=function(key) sent=docs[key] end}},f)
end)
assert(coroutine.resume(task))
local function submit(q, expected, reason)
  local before = writes
  sent=nil; q=copy(q); q.reqId='test'; q.v=2
  Wire.request(q)
  local ok, err = coroutine.resume(task,'ccpipes-' .. q.type,q)
  assert(ok,err)
  assert(sent and sent.v==2 and sent.reqId=='test' and sent.respondingTo==q.type)
  assert(sent.ok==expected, sent.message or 'unexpected success')
  if reason then assert(sent.message:find(reason,1,true),sent.message) end
  if not expected then assert(#sent.diff==0 and not sent.dissolvedDistributionIds) end
  assert(f.distributions==state and writes==before + (expected and q.type~='FactoryGet' and 1 or 0))
  return sent
end
local get={type='FactoryGet',stockPolicy=1,distributionPolicy=1,itemRules=1,itemDistribution=1}
for _,key in ipairs({'stockPolicy','distributionPolicy','itemRules','itemDistribution'}) do
  local missing=copy(get); missing[key]=nil
  assert(not submit(missing,false,key).factory)
end
Validation.setUnicodeSupported(true)
local named=dist('a','b'); named.name=('仓'):rep(24); assert(valid(request('Add',named)))
local snapshot=submit(get,true)
assert(snapshot.stockPolicy==1 and snapshot.distributionPolicy==1 and snapshot.itemRules==1 and snapshot.itemDistribution==1 and not next(snapshot.factory.distributions))
local id='dist:iron'
local d=dist('a','b','c')
d.name='铁矿石粉碎'
submit(request('Edit', d),false,'not found')
submit(request('Del'),false,'not found')
submit(request('Add',dist('a','absent')),false,'absent')
submit(request('Add',dist('a','dup')),false,'target')
submit(request('Add',dist('a','self')),false,'target')
submit(request('Add',dist('other','b')),false,'source')
local added=submit(request('Add',d),true).diff[1].distributions[id]
assert(#added==1 and added[1].members[3].pipeId=='c' and not added[1].id)
submit(request('Add',d),false,'already exists')
submit(request('Add',dist('b','d'),'another'),false,'already belongs')
submit(edit('a',{priority=2}),false,'priority')
submit(batch(edit('a',{priority=2}),edit('b',{priority=2}),edit('c',{priority=2})),true)
submit(edit('a',{stockItem='m:x',reserve=2}),false,'reserve')
for _, name in ipairs({'create:packager_5','alias','tank'}) do
  submit({type='GroupEdit',groupId='s',edits={ranges={{name,1,2}}}},false)
end
local bad=Factory.loadFactory(); bad.groups.s.fluid=true
assert(not Rules.validateFactory(bad))
assert(f.groups.s.slots.runs[1][1]=='s' and not f.pipes.a.stockItem)
d.mode='balance'; d.enabled=false
submit(request('Edit',d),false,'refill')
local stock={stockItem='m:x',reserve=3,refillBelow=2,refillTo=10}
local edited=submit(batch(request('Edit',d),edit('a',copy(stock)),edit('b',copy(stock)),edit('c',copy(stock))),true)
local change=edited.diff[1].distributions[id]
assert(change[1]==0 and change[2].enabled==false and f.pipes.a.enabled==nil and f.pipes.c.enabled==false)
submit(edit('c',{reserve=1}),false,'reserve')
d.enabled=true; d.members[2].weight=10000
submit(request('Edit',d),true)
assert(not f.pipes.c.enabled and f.pipes.a.filter=='a' and f.pipes.b.filter=='b')
local full=submit(get,true).factory
assert(full.groups.s.ranges[1][3]==1 and full.distributions[id].members[2].weight==10000)
assert(Factory.loadFactory().distributions[id].members[2].weight==10000)
-- A split can overlap temporarily; references still point to the original
-- container at commit. A subsequent machine merge must retain the pipe IDs.
submit(batch({type='GroupAdd',machineId='s',group={id='spare',ranges={{'s',1,1}}}},
             {type='GroupEdit',groupId='s',edits={ranges={{'s',2,3}}}}),true)
submit({type='MachineMerge',sourceMachineId='b',targetMachineId='c'},true)
assert(f.pipes.b.to=='b' and f.distributions[id].members[2].pipeId=='b')
assert(Factory.backupFactory())
local corrupt=docs[files[path]].factory
local original=copy(corrupt.distributions)
for _, mutate in ipairs({function(g) g.members[1].weight=0 end,
    function(g) g.members[2].pipeId='absent' end, function(g) g.cursor=1 end,
    function(g) g.name=('仓'):rep(25) end}) do
  mutate(corrupt.distributions[id]); assert(not Factory.isFactoryHealthy() and not pcall(Factory.loadFactory))
  corrupt.distributions=copy(original)
end
files[path]='corrupt'
assert(Factory.recoverFactory().recovered and Factory.loadFactory().distributions[id].mode=='balance')
local shrunk=submit(remove('b'),true)
local replacement=shrunk.diff[1].distributions[id][2]
assert(not shrunk.dissolvedDistributionIds and #replacement.members==2 and replacement.members[2].weight==3)
submit(batch(remove('a'),edit('absent',{limit=3})),false,'absent')
assert(f.pipes.a and f.distributions[id] and Factory.loadFactory().distributions[id])
local dissolved=submit({type='GroupDel',groupId='a'},true,'Automatically dissolved')
-- GroupDel also deletes the ungrouped duplicate-target pipe, in pairs() order.
local removed
for _, delta in ipairs(dissolved.diff) do
  if delta.pipes and delta.pipes.a then removed=delta.distributions[id] end
end
assert(dissolved.dissolvedDistributionIds[1]==id and removed[3]==0)
assert(not f.distributions[id] and not f.pipes.a and f.pipes.c.enabled==false and not f.machines.a)
submit(request('Add',dist('x','d')),true)
local deleted=submit(request('Del'),true)
assert(deleted.diff[1].distributions[id][3]==0 and not deleted.dissolvedDistributionIds)
assert(f.pipes.x and f.pipes.d and not next(Factory.loadFactory().distributions))
submit(request('Add',dist('x','d')),true)
local detached=submit({type='PeriphDel',periphId='d'},true)
assert(detached.dissolvedDistributionIds[1]==id and not f.distributions[id] and f.pipes.x)
-- Failed persistence cannot expose a successful auto-dissolution response.
submit(request('Add',dist('c','x')),false,'priority')
submit(batch(edit('x',{priority=2,stockItem='m:x',reserve=3}),request('Add',dist('c','x'))),true)
Factory.saveFactory=function() return false end
submit(remove('x'),false,'save failed')
assert(f.distributions[id] and f.pipes.x and Factory.loadFactory().distributions[id])

-- Exercise the real session and rejoin path with a local socket double only.
local WebSocket=require('sigils.websocket')
local function handshake(cap, items, grouped, rejoin, downgrade)
  local attempts, entered=0,false
  local ws={close=noop,send=function(key)
    local q=docs[key]
    attempts=attempts+1
    assert(q.type==(entered and 'SessionRejoin' or 'SessionCreate'))
    assert(q.v==2 and q.stockPolicy==1 and q.distributionPolicy==1 and q.itemRules==1 and q.itemDistribution==1)
  end,receive=function() return 'reply' end}
  docs.reply={v=2,ok=true,stockPolicy=1,distributionPolicy=cap,itemRules=items,itemDistribution=grouped,ccReconnectToken='token'}
  http={websocket=function() return ws end}; os.sleep=noop
  parallel={waitForAny=function(receive)
    if rejoin and not entered then
      entered=true
      if downgrade then docs.reply[downgrade]=nil end
      ws.receive=function() return nil end
      local original=http.websocket
      http.websocket=function()
        attempts=0
        ws.receive=function() return 'reply' end
        return original()
      end
      receive()
      if downgrade then return end
    end
    coroutine.yield('connected')
  end}
  local context={}
  local co=coroutine.create(function() WebSocket.doWebSocket(context) end)
  assert(coroutine.resume(co))
  local ok, state=coroutine.resume(co,'char','e')
  assert(ok,state)
  if cap==1 and items==1 and grouped==1 and not downgrade then assert(state=='connected' and context.reconnectToken=='token' and attempts==1)
  else assert(state=='char' and context.ws==nil and attempts>0) end
end
handshake(nil,1,1,false)
handshake(1,nil,1,false)
handshake(1,true,1,false)
handshake(1,1,nil,false)
handshake(1,1,true,false)
handshake(1,1,1,false)
handshake(1,1,1,true)
handshake(1,1,1,true,'itemRules')
handshake(1,1,1,true,'itemDistribution')
print('Distribution contract: handshake, strict shapes, ordered mutations, cascades, rollback, V2 snapshots and recovery passed')
