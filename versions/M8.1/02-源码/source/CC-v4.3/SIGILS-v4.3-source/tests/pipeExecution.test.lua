-- Runs actual scheduler, pipe loop, filters, cache, modes and transfer APIs.
-- Only CC devices, event/timer delivery and logging are mocked.
package.path = './SIGILS-v4.3-source/?.lua;' .. package.path
unpack = unpack or table.unpack
os.epoch = function() return 1700000000 end
local devices, touched = {}, {}
local warnings = {}
package.loaded['cc.expect'] = {expect=function() end}
package.loaded['sigils.logging'] = {LOGGER={warn=function(_, msg) warnings[#warnings+1] = msg end}}
os.queueEvent = function() end
os.pullEvent = function(event) return event end
os.clock = function() return 0 end
os.sleep = function() coroutine.yield('round') end
peripheral = {
  wrap = function(id) touched[id]=true; return devices[id] end,
  getType = function(id) touched[id]=true; return 'inventory' end,
}
parallel = {waitForAll=function(...)
  -- Reverse execution deliberately: contention must not rely on launch order.
  for i=select('#', ...),1,-1 do local fn=select(i, ...); fn() end
end}
local Pipe = require('sigils.pipe')
local Cache = require('sigils.PeripheralCache')
local Batcher = require('sigils.pipeBatcher')
local function loop(factory)
  Cache.invalidate()
  touched = {}
  if NATIVE_TEST then require('sigils.slotRuntime').compact(factory) end
  local co = coroutine.create(function() Pipe.processAllPipesForever(factory, 1) end)
  return function()
    for step=1,100 do
      local ok, status = coroutine.resume(co)
      assert(ok, status)
      if status == 'round' then return end
    end
    error('cycle did not finish')
  end
end
local function group(id, n)
  local g = {slots={}}
  for i=1,n or 1 do g.slots[i]={periphId=id,slot=i} end
  return g
end
local function pipe(id, source, dest, limit, priority)
  return {id=id,from=source,to=dest,limit=limit,priority=priority}
end
local function factory(source, dest, limit)
  return {groups={a=source,b=dest},pipes={p=pipe('p','a','b',limit)},missing={}}
end
local function inventory(id, size, counts, push)
  local function detail(i)
    if counts[i] and counts[i]>0 then return {name='iron',displayName='Iron',count=counts[i],maxCount=64} end
  end
  devices[id] = {
    size=function() return size end,
    list=function() local t={}; for i=1,size do t[i]=detail(i) end; return t end,
    getItemDetail=detail,
    pushItems=push,
  }
end

-- DSatur-style coloring can run a later contender first. Conflicts include
-- alias groups and chains; independent routes must still share a batch.
local f = factory(group('source'), group('target'))
f.groups.alias, f.groups.other, f.groups.c, f.groups.d = group('source'), group('other'), group('c'), group('d')
f.pipes = {a=pipe('a','a','b'), b=pipe('b','alias','other'), c=pipe('c','other','b'),
  d=pipe('d','c','d'), disabled=pipe('disabled','c','b',1,999)}
f.pipes.disabled.enabled = false
local batches=Batcher.batchPipes(f)
assert(#batches == 3 and table.concat(batches[1], ',') == 'a,d' and batches[2][1]=='b' and batches[3][1]=='c')

-- Three pipes sharing scarce stock. Exercise cached live edits and failure fallback.
local counts, trace = {5}, {}
inventory('source',1,counts,function(dest, slot, amount)
  local moved=math.min(amount,counts[slot]); counts[slot]=counts[slot]-moved
  trace[#trace+1]=dest..':'..moved; return moved
end)
for _,id in ipairs({'low','high','tie'}) do inventory(id,1,{}) end
f=factory(group('source'),group('low'))
f.groups.high,f.groups.tie,f.groups.alias=group('high'),group('tie'),group('source')
f.pipes={a=pipe('a','a','b'),z=pipe('z','alias','high',2,10),m=pipe('m','a','tie',1,10)}
local round=loop(f)
round(); assert(table.concat(trace,',')=='tie:1,high:2,low:2',table.concat(trace,','))
f.pipes.m.enabled=false; f.pipes.a.priority=11; f.pipes.a.limit=3
counts[1],trace=5,{}; round(); assert(table.concat(trace,',')=='low:3,high:2')
f.pipes.m.enabled=true; f.pipes.m.priority=20
counts[1],trace=5,{}; round(); assert(table.concat(trace,',')=='tie:1,low:3,high:1')
local batch=Batcher.batchPipes
Batcher.batchPipes=function() error('simulated graph error') end
counts[1],trace=5,{}; loop(f)(); assert(table.concat(trace,',')=='tie:1,low:3,high:1')
Batcher.batchPipes=batch
assert(#warnings==1 and warnings[1]:find('simulated graph error')); warnings={}

-- Independent pipes have independent budgets. Replacing slots with a
-- same-length alias must invalidate the cached parallel schedule.
trace={}
for _, id in ipairs({'one','two'}) do
  inventory(id,1,{10},function(dest,slot,amount)
    trace[#trace+1]=dest..':'..amount; return amount
  end)
end
f=factory(group('one'),group('low'),2)
f.groups.alt, f.groups.high=group('two'),group('high')
f.pipes.z=pipe('z','alt','high',3)
round=loop(f); round(); assert(table.concat(trace,',')=='high:3,low:2')
f.groups.alt.slots=group('one').slots
trace={}; round(); assert(table.concat(trace,',')=='low:2,high:3')

-- Simulate a controller replacing the pipe record while pushItems yields.
local pushes=0
inventory('replaced',2,{2,3},function(dest,slot,amount)
  pushes=pushes+1; coroutine.yield()
  f.pipes.p={id='p',from='a',to='b',enabled=false}
  return amount
end)
f=factory(group('replaced',2),group('low'),4)
round=loop(f); round(); round(); assert(pushes==1)

-- Disabled package, item and fluid pipes must not probe either endpoint.
f = factory(group('dead'),group('unused'))
f.groups.fluid={fluid=true,slots={{periphId='tank'}}}
f.pipes.q=pipe('q','fluid','fluid'); f.pipes.r=pipe('r','dead','dead'); f.pipes.r.mode='spread'
for _,p in pairs(f.pipes) do p.enabled=false end
loop(f)(); assert(not next(touched))

-- More than a chunk of sources; partial and rejected pushes, two destinations.
local total=0
counts={}; for i=1,40 do counts[i]=2 end
inventory('many',40,counts,function(dest,slot,amount,target)
  local moved=dest=='first' and (slot%2) or amount
  total=total+moved; return moved
end)
inventory('first',1,{}); inventory('second',1,{})
f=factory(group('many',40),group('first'),47)
f.groups.b.slots[2]={periphId='second',slot=1}
round=loop(f); round(); assert(total==47,total); round(); assert(total==94)
f.pipes.p.limit=0; total=0; round(); assert(total==80,total)

-- Full path natural, limited over multiple slots; spread must actually split.
local received={}
inventory('input',2,{2,40},function(dest,slot,amount,target)
  received[target]=(received[target] or 0)+amount; return amount
end)
inventory('partial',5,{})
f=factory(group('input',2),group('partial',4),6)
loop(f)(); assert(received[1]==6 and not received[2])
received={}; f.pipes.p.mode='spread'; f.pipes.p.limit=4; f.groups.a=group('input'); f.groups.a.slots[1].slot=2
loop(f)(); assert(received[1]==1 and received[2]==1 and received[3]==1 and received[4]==1)

-- Partial fast success followed by a failed push. The effect is unknown; do
-- not spend the failed reservation again, even when re-reading the full path.
local fast, full=0,0
inventory('unstable',2,{4,1},function(dest,slot,amount,target)
  if target then full=full+amount; return amount end
  if slot==2 then error('unknown transfer outcome') end
  fast=fast+2; return 2
end)
f=factory(group('unstable',2),group('first'),5)
loop(f)(); assert(fast==2 and full==2,fast..'/'..full)

-- Sparse tanks, partial success and zero results share one mB budget.
trace={}
devices.tank={tanks=function() return {[5]={name='lava'},[2]={name='water'}} end,
  pushFluid=function(dest,amount,name)
    trace[#trace+1]=dest..':'..name..':'..tostring(amount)
    if dest=='t1' then return name=='water' and 100 or 0 end
    return amount or 500
  end}
f=factory({fluid=true,slots={{periphId='tank'}}},{fluid=true,slots={{periphId='t1'},{periphId='t2'}}},250)
round=loop(f); round(); assert(table.concat(trace,',')=='t1:water:250,t1:lava:150,t2:water:150',table.concat(trace,','))
trace={}; f.pipes.p.limit=nil; round(); assert(#trace==4 and trace[1]:find(':nil'))

-- Real package dispatcher: a single allowance across multiple source devices.
trace={}
for _,id in ipairs({'packA','packB'}) do
  devices[id]={getPackage=function() return {getAddress=function() return 'A' end} end,
    pushPackage=function() trace[#trace+1]=id; return 1 end}
end
f=factory(group('packA'),group('first'),1); f.groups.a.slots[2]={periphId='packB',slot=1}
f.pipes.p.enabled=false; round=loop(f); round(); assert(not next(touched) and #trace==0)
f.pipes.p.enabled=true; round(); assert(#trace==1 and trace[1]=='packA')
f.pipes.p.limit=0; round(); assert(#trace==3)
assert(#warnings==0,table.concat(warnings,';'))
print('Pipe execution and scheduler tests passed')
