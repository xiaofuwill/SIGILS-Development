-- Offline integration tests: only CC peripherals, clock/event delivery and logging are mocked.
-- Run from the CC project root: python tests/run_pipe_controls.py stockSchedule.test.lua
package.path = './SIGILS-v4.3-source/?.lua;' .. package.path
unpack = unpack or table.unpack
local IRON, OTHER = 'minecraft:iron_ingot', 'example:iron_ingot'
local devices, pushes, warnings, seconds = {}, {}, {}, 0
package.loaded['cc.expect'] = {expect=function() end}
package.loaded['sigils.logging'] = {LOGGER={warn=function(_, msg) warnings[#warnings+1]=msg end}}
os.clock = function() return seconds end -- game seconds, independent of wall time
os.epoch = function() return 1700000000000 end
os.queueEvent = function() end
os.pullEvent = function(event) return event end
os.sleep = function(delay) coroutine.yield('round', delay) end
peripheral = {
  wrap=function(id) return devices[id] end,
  getType=function(id) if devices[id] then return devices[id].kind or 'inventory' end end,
  isPresent=function(id) return devices[id] ~= nil end,
}
parallel = {waitForAll=function(...)
  -- A shared resource must serialize contenders, not rely on launch order.
  for i=select('#', ...),1,-1 do local fn=select(i, ...); fn() end
end}
local Pipe = require('sigils.pipe')
local Monitor = require('sigils.pipeMonitor')
local Cache = require('sigils.PeripheralCache')
local Runtime = require('sigils.slotRuntime')

local function eq(actual, expected, label, level)
  if actual ~= expected then
    error((label or 'value')..': expected '..tostring(expected)..', got '..tostring(actual), level or 2)
  end
end

-- Counts are live device state. list/detail return snapshots, never the backing tables.
-- No knowledge of routes, filters, budgets, priorities or timers in the mock.
local function inventory(id, counts, names)
  local d = {counts=counts, names=names or {}, reads=0}
  devices[id] = d
  function d.size() return #counts end
  function d.list()
    d.reads = d.reads + 1
    if d.readError then error('inventory offline') end
    if d.malformed then return {[1]={name=IRON, count='unknown'}} end
    local result = {}
    for i,n in ipairs(counts) do
      if n>0 then result[i]={name=d.names[i] or IRON, count=n} end
    end
    return result
  end
  function d.getItemDetail(i)
    if counts[i] and counts[i]>0 then
      return {name=d.names[i] or IRON, count=counts[i], maxCount=64, displayName='Iron Ingot',
        tags={['forge:ingots/iron']=true}}
    end
  end
  function d.pushItems(dest, slot, amount, target)
    local name = d.names[slot] or IRON
    local call = {source=id, dest=dest, slot=slot, amount=amount, target=target, name=name, moved=0}
    pushes[#pushes+1] = call
    local to = devices[dest]
    local left = math.min(counts[slot], amount or 64, d.receipt or 64)
    for i=target or 1,target or to.size() do
      local n = to.counts[i]
      if n==0 or (to.names[i] or IRON)==name then
        local moved = math.min(left, 64-n)
        if moved>0 then
          to.names[i], to.counts[i] = name, n+moved
          counts[slot], left = counts[slot]-moved, left-moved
          call.moved = call.moved+moved
        end
      end
      if left==0 then break end
    end
    if d.afterPush then d.afterPush() end
    if d.lostReply then error('reply lost after transfer') end
    return call.moved
  end
  return d
end

local function group(id, first, last)
  local g = {slots={}}
  for i=first or 1,last or devices[id].size() do g.slots[#g.slots+1]={periphId=id,slot=i} end
  return g
end
local function route(source, target, options, names)
  local src, dst = inventory('src',source,names), inventory('dst',target)
  local p = options or {stockItem=IRON,refillBelow=16,refillTo=64,limit=32}
  p.id, p.from, p.to = 'p', 'a', 'b'
  return {groups={a=group('src'),b=group('dst')},pipes={p=p},missing={}}, src, dst, p
end
local function loop(f)
  Cache.invalidate()
  Runtime.compact(f)
  local co = coroutine.create(function() Pipe.processAllPipesForever(f, 0.05) end)
  return function(tick)
    seconds = tick/20
    for _=1,100 do
      local ok, event, delay = coroutine.resume(co)
      assert(ok, event)
      if event=='round' then
        eq(delay,0.05,'global sleep')
        return Monitor.snapshot(f)
      end
    end
    error('scheduler did not complete a cycle')
  end
end
local function sample(row, state, total)
  eq(row.state,state,'state',3)
  eq(row.total,total,'confirmed total',3)
end

-- Keep independent regressions visible even when one case fails.
local failures, cases = {}, 0
local function test(name, fn)
  devices, pushes, warnings, seconds = {}, {}, {}, 0
  cases = cases+1
  local ok, err = pcall(fn)
  if not ok then failures[#failures+1] = name..': '..tostring(err)..' '..table.concat(warnings,'; ') end
end

test('strict start, latched refill and immediate stop at 64', function()
  local f, src, dst = route({64},{16})
  local round = loop(f)
  sample(round(0).p,'satisfied',0); eq(#pushes,0)
  dst.counts[1]=15
  sample(round(1).p,'moving',32); eq(pushes[1].amount,32); eq(dst.counts[1],47)
  sample(round(2).p,'moving',49); eq(pushes[2].amount,17); eq(dst.counts[1],64)
  -- Consume before the next read: a later observation of 64 cannot be required.
  dst.counts[1]=40
  sample(round(3).p,'satisfied',49); eq(#pushes,2); eq(src.counts[1],15)
  dst.counts[1]=15
  sample(round(4).p,'moving',64); eq(#pushes,3)
end)

test('active at 40; disable and re-enable clear the latch', function()
  local f, src, dst, p = route({64},{15})
  p.limit=5
  local round = loop(f)
  sample(round(0).p,'moving',5)
  dst.counts[1]=40
  sample(round(1).p,'moving',10); eq(dst.counts[1],45)
  p.enabled=false
  local reads=src.reads+dst.reads
  sample(round(2).p,'disabled',10); eq(src.reads+dst.reads,reads)
  p.enabled=true
  sample(round(3).p,'satisfied',10); eq(#pushes,2)
end)

test('new endpoint in middle band starts idle', function()
  local f, _, _, p = route({64},{15})
  inventory('new',{40}); f.groups.new=group('new')
  local round=loop(f)
  sample(round(0).p,'moving',32)
  p.to='new'
  sample(round(1).p,'satisfied',0); eq(#pushes,1)
end)

test('520 minus 512 across source slots, then resume when replenished', function()
  local f, src, dst, p = route({3,5,64,64,64,64,64,64,64,64},{15})
  p.reserve=512
  local round=loop(f)
  sample(round(0).p,'moving',8); eq(dst.counts[1],23); eq(#pushes,2)
  sample(round(1).p,'reserved',8); eq(#pushes,2)
  src.counts[1]=4
  sample(round(2).p,'moving',12); eq(dst.counts[1],27)
end)

test('shared physical source: higher priority first, residual only', function()
  local f, src, dst = route({16},{0},{stockItem=IRON,reserve=8})
  local high=inventory('high',{0})
  f.groups.alias, f.groups.high = group('src'), group('high')
  f.pipes.z={id='z',from='alias',to='high',priority=10,limit=3,stockItem=IRON,reserve=8}
  local round=loop(f)
  local rows=round(0)
  eq(pushes[1].dest,'high'); eq(high.counts[1],3); eq(dst.counts[1],5); eq(src.counts[1],8)
  sample(rows.z,'moving',3); sample(rows.p,'moving',5)
  rows=round(1); sample(rows.z,'reserved',3); sample(rows.p,'reserved',5); eq(#pushes,2)
end)

test('shared physical target: settle partial receipt before next contender', function()
  local f, _, dst = route({64},{15},{stockItem=IRON,refillBelow=23,refillTo=24})
  local high=inventory('high',{64}); high.receipt=3
  f.groups.high, f.groups.alias=group('high'), group('dst')
  f.pipes.z={id='z',from='high',to='alias',priority=10,limit=7,stockItem=IRON,refillBelow=23,refillTo=24}
  local round=loop(f)
  local rows=round(0)
  eq(pushes[1].source,'high'); eq(pushes[1].amount,7); eq(pushes[2].amount,6)
  eq(dst.counts[1],24); sample(rows.z,'moving',3); sample(rows.p,'moving',6)
  rows=round(1); sample(rows.z,'satisfied',3); sample(rows.p,'satisfied',6); eq(#pushes,2)
end)

test('fast path intersects exact ID and simple filter; counts owned slots only', function()
  local f, _, dst, p = route({64,32,10,32},{0,40},{stockItem=IRON,reserve=6,refillBelow=16,refillTo=64,
    filter='copper'}, {[2]=OTHER,[4]=IRON..'_plate'})
  f.groups.a=group('src',2,4)
  dst.names[2]=OTHER
  local round=loop(f)
  sample(round(0).p,'filtered',0); eq(#pushes,0)
  p.filter='iron'
  sample(round(1).p,'moving',4); eq(#pushes,1)
  eq(pushes[1].slot,3); eq(pushes[1].target,nil); eq(pushes[1].amount,4)
  sample(round(2).p,'reserved',4); eq(#pushes,1)
end)

test('full spread intersects exact ID and tags; ignore unowned target slots', function()
  local f, _, dst, p = route({32,20},{64,0,0,40},{stockItem=IRON,refillBelow=4,refillTo=8,
    mode='spread',filter='$forge:ingots/gold',limit=0}, {OTHER,IRON})
  f.groups.b=group('dst',2,3)
  local round=loop(f)
  sample(round(0).p,'filtered',0); eq(#pushes,0)
  p.filter='$forge:ingots/iron'
  sample(round(1).p,'moving',8); eq(#pushes,2)
  for i,call in ipairs(pushes) do eq(call.name,IRON); eq(call.target,i+1); eq(call.amount,4) end
  eq(dst.counts[2],4); eq(dst.counts[3],4); sample(round(2).p,'satisfied',8)
end)

test('zero receipt still starts interval; no blocking, drift or catch-up burst', function()
  local f, src = route({20},{0},{stockItem=IRON,intervalTicks=20,limit=2},{OTHER})
  src.receipt=0
  inventory('other',{20}); inventory('free',{0})
  f.groups.other, f.groups.free=group('other'), group('free')
  f.pipes.q={id='q',from='other',to='free',limit=1}
  local round=loop(f)
  local ticks={0,1,19,20,105,106,124,125}
  local states={'blocked','waiting','waiting','moving','moving','waiting','waiting','moving'}
  local totals={0,0,0,2,4,4,4,6}
  for i,tick in ipairs(ticks) do
    local rows=round(tick)
    sample(rows.p,states[i],totals[i]); sample(rows.q,'moving',i)
    eq(#pushes,i+1+totals[i]/2,'calls at tick '..tick)
    src.receipt=nil
  end
end)

test('all off: stockItem alone neither filters nor throttles', function()
  local f, _, dst, p = route({20},{0},{stockItem=IRON,refillBelow=0,refillTo=0,reserve=0,intervalTicks=0,
    limit=3,filter='iron'},{OTHER})
  local round=loop(f)
  sample(round(0).p,'moving',3); eq(dst.names[1],OTHER)
  p.stockItem=''; sample(round(1).p,'moving',6); eq(#pushes,2)
end)

test('unreadable, malformed or missing stock never becomes zero', function()
  local f, src, dst = route({64},{15})
  local round=loop(f)
  dst.readError=true
  sample(round(0).p,'error',0); eq(#pushes,0)
  dst.readError, dst.malformed=false,true
  sample(round(1).p,'error',0); eq(#pushes,0)
  dst.malformed=false; dst.counts[1]=40
  sample(round(2).p,'satisfied',0); eq(#pushes,0)
  dst.counts[1]=15; f.missing.src=true
  sample(round(3).p,'missing',0); eq(#pushes,0)
  f.missing.src=nil; src.readError=true
  sample(round(4).p,'error',0); eq(#pushes,0)
  src.readError=false
  sample(round(5).p,'moving',32); eq(#pushes,1)
end)

test('one failed device invalidates an entire multi-device stock count', function()
  local f, _, dst = route({64},{0})
  local second=inventory('second',{48})
  f.groups.b.slots[2]={periphId='second',slot=1}
  second.readError=true
  local round=loop(f)
  sample(round(0).p,'error',0); eq(#pushes,0)
  second.readError=false
  sample(round(1).p,'satisfied',0); eq(#pushes,0)
  second.counts[1]=10
  sample(round(2).p,'moving',32); eq(dst.counts[1]+second.counts[1],42)
  sample(round(3).p,'moving',54); eq(dst.counts[1]+second.counts[1],64)
end)

test('zero receipt frees allowance for the next destination', function()
  local f, src, dst = route({20},{64},{stockItem=IRON,reserve=12})
  local second=inventory('second',{0})
  f.groups.b.slots[2]={periphId='second',slot=1}
  local round=loop(f)
  sample(round(0).p,'moving',8); eq(#pushes,2)
  eq(pushes[1].moved,0); eq(pushes[2].amount,8); eq(src.counts[1],12)
  eq(dst.counts[1],64); eq(second.counts[1],8)
  sample(round(1).p,'reserved',8); eq(#pushes,2)
end)

test('lost reply cannot be counted or spent again', function()
  local f, src, dst = route({64},{15},{stockItem=IRON,refillBelow=16,refillTo=24})
  src.lostReply=true
  local round=loop(f)
  sample(round(0).p,'error',0); eq(#pushes,1); eq(dst.counts[1],24)
  src.lostReply=false
  sample(round(1).p,'satisfied',0); eq(#pushes,1)
  dst.counts[1]=14
  sample(round(2).p,'moving',10); eq(#pushes,2); eq(dst.counts[1],24)
end)

test('disable during push preserves its receipt but stops later slots', function()
  local f, src, dst = route({2,30},{15})
  src.afterPush=function()
    coroutine.yield()
    f.pipes.p={id='p',from='a',to='b',stockItem=IRON,refillBelow=16,refillTo=64,enabled=false}
  end
  local round=loop(f)
  sample(round(0).p,'disabled',2); sample(round(1).p,'disabled',2)
  eq(#pushes,1); eq(dst.counts[1],17)
end)

test('non-item routes reject active controls, not legacy traffic', function()
  local fluid, packages=0,0
  devices.tank={kind='fluid_storage',tanks=function() return {{name='minecraft:water',amount=500}} end,
    pushFluid=function() fluid=fluid+1; return 10 end}
  devices.out={kind='fluid_storage'}
  devices.pack={kind='create:packager',getPackage=function() return {getAddress=function() return 'A' end} end,
    pushPackage=function() packages=packages+1; return 1 end}
  inventory('box',{0})
  local f={groups={a={fluid=true,slots={{periphId='tank'}}},b={fluid=true,slots={{periphId='out'}}},
    c=group('pack',1,1),d=group('box')},missing={},pipes={
    p={id='p',from='a',to='b',intervalTicks=20},q={id='q',from='c',to='d',intervalTicks=20}}}
  local round=loop(f)
  local rows=round(0)
  eq(fluid,0); eq(packages,0); eq(rows.p.total,0); eq(rows.q.total,0)
  f.pipes.p.intervalTicks, f.pipes.q.intervalTicks=0,0
  rows=round(20)
  eq(fluid,1); eq(packages,1); sample(rows.p,'moving',10); sample(rows.q,'moving',1)
end)

-- M8.3: real dispatcher, stock policy, physical receipts and row diagnostics.
local Items=require('sigils.itemSchedule')
local COAL='minecraft:coal'
local function rule(id,below,goal,reserve,limit)
  return {itemId=id,enabled=true,refillBelow=below or 0,refillTo=goal or 0,
    reserve=reserve or 0,limit=limit or 0,match='all',conditions={}}
end
local function when(id,op,n,side)
  return {itemId=id,op=op,value=n,side=side or 'target'}
end
local function items(a,b,limit)
  return {itemRules={a or rule(IRON),b or rule(COAL)},limit=limit or 0}
end
local function details(f) return Items.snapshot(f,'p').rows end

test('three-valued comparisons: all operators, missing reads vs known zero',function()
  local r=rule(IRON)
  for op,expect in pairs({lt=false,le=true,eq=true,ne=false,ge=true,gt=false}) do
    r.conditions={when(COAL,op,8)}
    eq(Items.evaluate(r,{},{[COAL]=8}),expect,op)
  end
  r.conditions={when(COAL,'eq',0),when(IRON,'gt',1,'source')}
  eq(Items.evaluate(r,nil,{}),nil);eq(Items.evaluate(r,nil,{[COAL]=9}),false)
  r.match='any';eq(Items.evaluate(r,nil,{}),true);eq(Items.evaluate(r,nil,{[COAL]=9}),nil)
  r.conditions={};eq(Items.evaluate(r,nil,nil),true)
end)

test('A01: independent latches, one physical read and a shared pipe limit',function()
  local iron=rule(IRON,16,64,128,24)
  iron.conditions={when(COAL,'ge',8)}
  local f,src,dst=route({64,64,64,8,64,16},{12,4},items(iron,rule(COAL,8,32,32,16),32),{[5]=COAL,[6]=COAL})
  dst.names[2]=COAL
  local round=loop(f)
  for i,expected in ipairs({{12,20,0,16},{36,28,24,24},{60,32,48,28},{64,32,52,28}}) do
    local summary=round(i).p
    local a,b=table.unpack(details(f))
    eq(src.reads,i);eq(dst.reads,i);eq(dst.counts[1],expected[1]);eq(dst.counts[2],expected[2])
    eq(a.total,expected[3]);eq(b.total,expected[4]);eq(summary.total,a.total+b.total)
    if i==1 then eq(a.reason,'condition');eq(a.checks[1].value,4);eq(a.checks[1].result,'false') end
    eq(details(f)[1].total,a.total);eq(src.reads,i);eq(dst.reads,i)
    print('A01 round '..i..' target '..dst.counts[1]..'/'..dst.counts[2]..' receipts '..a.total..'/'..b.total)
  end
  eq(src.counts[1]+src.counts[2]+src.counts[3]+src.counts[4],148)
  eq(src.counts[5]+src.counts[6],52)
end)

test('A02: condition pause preserves refill, layout preserves state, changed row resets only itself',function()
  local iron=rule(IRON,16,64,0,16);iron.conditions={when(COAL,'ge',8)}
  local f,src,dst,p=route({64,64},{16,8},items(iron));dst.names[2]=COAL
  local round=loop(f);round(0);eq(#pushes,0)
  dst.counts[1]=15;round(1);eq(dst.counts[1],31)
  dst.counts[2]=4;round(2);eq(dst.counts[1],31);eq(details(f)[1].reason,'condition')
  local function commit(a,b)
    local q=items(a,b);q.id,q.from,q.to='p','a','b'
    local pipes={p=q};Items.commit(f.pipes,pipes);f.pipes=pipes
  end
  local copy=rule(IRON,16,64,0,16);copy.conditions={when(COAL,'ge',8)}
  commit(copy,rule(COAL,2,4));dst.counts[2]=8;round(3);eq(dst.counts[1],47)
  eq(details(f)[1].total,32)
  round(4);round(5);eq(dst.counts[1],64);eq(details(f)[1].total,49)
  dst.counts[1]=40;round(6);eq(dst.counts[1],40)
  commit(rule(IRON,16,60),rule(COAL,2,4));eq(details(f)[1].total,0)
  round(7);eq(dst.counts[1],40)
end)

test('A04: per-item reserves, whitelist, and total limit 1 rotates after first success',function()
  local f,src,dst=route({64,64,2,50},{0,0},items(rule(IRON,0,0,128),rule(COAL,0,0,32)),{[4]=COAL})
  local round=loop(f);round(0);eq(details(f)[1].total,2);eq(details(f)[2].total,18)
  round(1);eq(details(f)[1].reason,'reserved');eq(details(f)[2].reason,'reserved')
  local p=items();p.filter='coal'
  f,src,dst=route({32,32},{0,0},p,{IRON,COAL});loop(f)(0)
  eq(details(f)[1].reason,'filtered');eq(details(f)[2].total,32)
  f,src,dst=route({32,32,64},{0,0},items(nil,nil,1),{IRON,COAL,OTHER})
  round=loop(f)
  for i=1,10 do eq(round(i).p.total,i) end
  eq(details(f)[1].total,5);eq(details(f)[2].total,5);eq(src.counts[3],64)
end)

test('lost receipt freezes pipe; known partial only consumes actual; shared interval',function()
  local f,src,dst,p=route({32,32},{0,0},items(nil,nil,7),{IRON,COAL});p.intervalTicks=20
  src.receipt=3;local round=loop(f);eq(round(0).p.total,6);eq(details(f)[1].reason,'partial')
  eq(round(19).p.total,6);eq(src.reads,1);eq(details(f)[2].reason,'interval')
  src.lostReply=true;round(20);eq(#pushes,3);eq(details(f)[2].reason,'error');eq(details(f)[1].reason,'error')
  eq(details(f)[1].total+details(f)[2].total,6)
end)

test('no unguarded fallback on malformed/unreadable target; recovery and disable',function()
  local f,src,dst,p=route({32,32},{0,0},items(nil,nil,1),{IRON,COAL})
  dst.readError=true;local round=loop(f);round(0);eq(#pushes,0);eq(details(f)[1].reason,'error')
  dst.readError=false;dst.malformed=true;round(1);eq(#pushes,0)
  dst.malformed=false;round(2);eq(#pushes,1)
  p.enabled=false;round(3);eq(#pushes,1);eq(details(f)[2].reason,'disabled')
end)

test('all disabled avoids scans; sampling in flight reports no premature receipt',function()
  local p=items(nil,nil,2)
  for _,r in ipairs(p.itemRules) do r.enabled=false end
  local f,src,dst=route({32,32},{0,0},p,{IRON,COAL})
  local round=loop(f);round(0);eq(src.reads+dst.reads,0);eq(details(f)[1].reason,'disabled')
  local observed
  src.afterPush=function() observed=details(f)[1] end
  p.itemRules[1].enabled=true;round(1)
  eq(observed.reason,'pending');eq(observed.total,0);eq(details(f)[1].total,2)
end)

test('higher priority legacy pipe first; reserve enforced from fresh residual',function()
  local f,src,dst=route({16},{0},items(rule(IRON,0,0,8)))
  local high=inventory('high',{0});f.groups.alias,f.groups.high=group('src'),group('high')
  f.pipes.z={id='z',from='alias',to='high',priority=10,limit=3,stockItem=IRON,reserve=8}
  loop(f)(0);eq(pushes[1].dest,'high');eq(src.counts[1],8);eq(details(f)[1].total,5)
end)

assert(#failures==0, #failures..'/'..cases..' stock scheduler failures:'..'\n'..table.concat(failures,'\n'))
print('Stock scheduler tests passed: '..cases)
