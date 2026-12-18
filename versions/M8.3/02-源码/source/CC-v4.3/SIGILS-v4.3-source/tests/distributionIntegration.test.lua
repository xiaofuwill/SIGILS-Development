-- Offline CC integration. From the outer CC project root:
-- python -B -X utf8 tests/run_distribution.py Integration
-- Only the CC environment is simulated. Use the real scheduler, graph, stock
-- policy, distribution executor and monitor; never plan moves in the fixture.
package.path = './SIGILS-v4.3-source/?.lua;' .. package.path
unpack = unpack or table.unpack
local clock = os.clock -- host clock, independent of the deterministic CC tick
local tick, devices, calls, warnings
local ITEM = 'minecraft:iron_ingot'
package.loaded['cc.expect'] = {expect=function() end}
package.loaded['sigils.logging'] = {LOGGER={warn=function(_,msg) warnings[#warnings+1]=msg end}}
os.clock = function() return tick/20 end
os.epoch = function() return 1700000000000 + tick*50 end
os.sleep = function(delay) coroutine.yield('round',delay) end
os.queueEvent = function() end
os.pullEvent = function(event) coroutine.yield(); return event end
parallel = {waitForAll=function(...)
  -- Run a batch in reverse: a race must not pass by lucky insertion order.
  for i=select('#',...),1,-1 do local fn=select(i,...); fn() end
end}
peripheral = {
  wrap=function(id) return devices[id] end,
  getType=function(id) if devices[id] then return 'inventory' end end,
  isPresent=function(id) return devices[id] ~= nil end,
}
tick, devices, calls, warnings = 0, {}, {}, {}
local Pipe = require('sigils.pipe')
local Monitor = require('sigils.pipeMonitor')
local Cache = require('sigils.PeripheralCache')

local function eq(got,want,label)
  if got~=want then error(('%s: expected %s, got %s'):format(label or 'value',want,got),2) end
end
local function sum(d)
  local n=0
  for _,v in pairs(d.slots) do n=n+v end
  return n
end

-- Sparse backing store; each list() returns an independent CC-style copy.
local function inventory(f,id,size,slots)
  local d={slots=slots or {},lists=0,details=0,sizes=0,confirmed=0}
  devices[id]=d
  f.groups[id]={id=id,slots={runs={{id,1,size}}}}
  function d.size() d.sizes=d.sizes+1; return size end
  function d.list()
    d.lists=d.lists+1
    if d.failRead then error('list failed') end
    local list={}
    for i,n in pairs(d.slots) do
      if n>0 then list[i]={name=ITEM,count=n} end
    end
    return list
  end
  function d.getItemDetail(i)
    d.details=d.details+1
    if (d.slots[i] or 0)>0 then
      return {name=ITEM,count=d.slots[i],maxCount=64,displayName='Iron Ingot',tags={}}
    end
  end
  function d.pushItems(dest,slot,limit,target)
    local to=devices[dest]
    local call={dest=dest,limit=limit,moved=0}
    calls[#calls+1]=call
    local left=math.min(d.slots[slot] or 0,limit or 64,to.accept or 64)
    for i=target or 1,target or to.size() do
      if left==0 then break end
      local old=to.slots[i] or 0
      local n=math.min(left,64-old)
      to.slots[i],d.slots[slot]=old+n,d.slots[slot]-n
      left,call.moved=left-n,call.moved+n
    end
    if d.afterPush then d.afterPush() end
    if to.lostReply then error('reply lost after transfer') end
    to.confirmed=to.confirmed+call.moved
    return call.moved
  end
  return d
end

local function setup(n,mode,limit,slots,size)
  local f={groups={},pipes={},distributions={},missing={}}
  local src=inventory(f,'src',size or #slots,slots)
  local g={name='Iron',mode=mode,enabled=true,limit=limit,intervalTicks=0,members={}}
  if n>1 then f.distributions.iron=g end
  for i=1,n do
    local id,to='p'..i,'d'..i
    inventory(f,to,16)
    f.pipes[id]={id=id,from='src',to=to,enabled=true,priority=0,limit=0,mode='natural'}
    g.members[i]={pipeId=id,weight=1}
  end
  return f,src,g
end

local function loop(f)
  Cache.invalidate()
  local co=coroutine.create(function() Pipe.processAllPipesForever(f,0.05) end)
  return function(at)
    tick=at
    local start,peak=clock(),0
    for _=1,10000 do
      local before=clock()
      local ok,event,delay=coroutine.resume(co)
      local now=clock()
      peak=math.max(peak,now-before)
      assert(ok,event)
      if event=='round' then
        eq(delay,0.05,'cycle sleep')
        return now-start,peak
      end
    end
    error('scheduler failed to finish round')
  end
end

-- Check physical inventory and confirmed stats independently. The group must
-- exclude ordinary contenders and pushes for which the reply never arrived.
local function check(f,initial,expected,ordinary)
  local rows=Monitor.snapshot(f)
  local received,confirmed=0,0
  for i,n in ipairs(expected) do
    local d=devices['d'..i]
    eq(sum(d),n,'destination '..i..' at tick '..tick)
    eq(rows['p'..i].total,d.confirmed,'member '..i..' confirmed')
    received,confirmed=received+n,confirmed+d.confirmed
  end
  if ordinary then
    eq(sum(devices.other),ordinary,'ordinary received')
    eq(rows.q.total,ordinary,'ordinary confirmed')
  end
  eq(initial-sum(devices.src),received+(ordinary or 0),'source loss')
  if #expected>1 then
    local stats=require('sigils.distribution').snapshot(f)
    eq(stats.iron.total,confirmed,'group confirmed')
  end
end

local failures,cases={},0
local function test(name,fn)
  tick,devices,calls,warnings=0,{},{},{}
  cases=cases+1
  local ok,err=pcall(fn)
  if not ok then failures[#failures+1]=name..': '..tostring(err)..' '..table.concat(warnings,'; ') end
end

test('paused members cannot bypass; individual disable survives resume',function()
  local f,_,g=setup(3,'equal',12,{64})
  g.enabled=false; f.pipes.p2.enabled=false
  local round=loop(f)
  round(0); eq(#calls,0); check(f,64,{0,0,0})
  g.enabled=true
  round(1); check(f,64,{6,0,6}); eq(f.pipes.p2.enabled,false)
  g.enabled=false
  local before=#calls
  round(2); eq(#calls,before); check(f,64,{6,0,6})
end)

test('pause while push yields stops later calls',function()
  local f,src,g=setup(2,'overflow',16,{3,61})
  src.afterPush=function()
    coroutine.yield()
    local paused={}
    for k,v in pairs(g) do paused[k]=v end
    paused.enabled=false; f.distributions.iron=paused
  end
  local round=loop(f)
  round(0); eq(#calls,1); check(f,64,{3,0})
  round(1); eq(#calls,1); check(f,64,{3,0})
end)

for _,higher in ipairs({true,false}) do
  test('shared peripheral via alias, ordinary higher='..tostring(higher),function()
    local f=setup(2,'equal',12,{16})
    inventory(f,'other',1)
    f.groups.alias={id='alias',slots={runs={{'src',1,1}}}}
    f.pipes.q={id='q',from='alias',to='other',priority=higher and 1 or -1,limit=8}
    local round=loop(f)
    round(0)
    assert(calls[1],'no priority tier executed')
    eq(calls[1].dest=='other',higher,'first priority tier')
    if higher then check(f,16,{4,4},8) else check(f,16,{6,6},4) end
  end)
end

test('ordinary fill via physical target alias reduces group refill gap',function()
  local f,src=setup(2,'overflow',16,{32})
  inventory(f,'otherSrc',1,{10})
  f.groups.alias={id='alias',slots={runs={{'d1',1,16}}}}
  f.pipes.q={id='q',from='otherSrc',to='alias',priority=1,limit=10}
  for _,p in ipairs({f.pipes.p1,f.pipes.p2}) do
    p.stockItem,p.refillBelow,p.refillTo=ITEM,15,16
  end
  local round=loop(f)
  round(0)
  eq(sum(devices.otherSrc),0); eq(sum(src),16)
  eq(sum(devices.d1),16); eq(sum(devices.d2),10)
  local rows=Monitor.snapshot(f)
  eq(rows.q.total,10); eq(rows.p1.total,6); eq(rows.p2.total,10)
  eq(require('sigils.distribution').snapshot(f).iron.total,16)
end)

test('round robin rotates across rounds',function()
  local f=setup(4,'roundRobin',16,{64,64,64,64})
  local round=loop(f)
  for i=1,16 do
    round(i-1)
    eq(calls[i].dest,'d'..((i-1)%4+1),'next member')
  end
  check(f,256,{64,64,64,64})
end)

test('weighted actual receipts over consecutive cycles',function()
  local f,_,g=setup(3,'weighted',60,{64,64,64,64,64,64,64,64,64,24})
  g.members[2].weight,g.members[3].weight=2,3
  local round=loop(f)
  for i=1,10 do round(i-1); check(f,600,{10*i,20*i,30*i}) end
end)

test('weighted single items survive repeated blocked probes without starvation or debt',function()
  local f,src,g=setup(3,'weighted',1,{64,64,64,64,64,64,64,64,64,64})
  g.members[2].weight,g.members[3].weight=2,3
  devices.d3.accept=0
  local round=loop(f)
  for i=1,600 do round(i) end
  check(f,640,{200,400,0})
  devices.d3.accept=nil
  for i=601,636 do round(i) end
  check(f,640,{206,412,18})
  eq(sum(src),4)
end)

test('balance chooses lowest fulfillment, never an unreadable target',function()
  local f,src=setup(3,'balance',8,{64})
  local targets={128,512,64}
  for i,n in ipairs({64,128,32}) do
    local d=devices['d'..i]
    d.slots[1]=math.min(64,n)
    if n>64 then d.slots[2]=n-64 end
    local p=f.pipes['p'..i]
    p.stockItem,p.refillBelow,p.refillTo=ITEM,targets[i]-1,targets[i]
  end
  local round=loop(f)
  devices.d1.failRead=true
  round(0); eq(calls[1] and calls[1].dest,'d2'); eq(sum(src),56)
  devices.d1.failRead=false
  round(1); eq(sum(src),48); eq(sum(devices.d2),144)
  eq(sum(devices.d1),64); eq(sum(devices.d3),32)
  eq(require('sigils.distribution').snapshot(f).iron.total,16)
end)

test('one group budget each round; no independent second pass',function()
  local f=setup(4,'equal',128,{64,64,64,64,64})
  for _,p in pairs(f.pipes) do p.limit=64 end
  local round=loop(f)
  round(0); check(f,320,{32,32,32,32})
  round(1); check(f,320,{64,64,64,64})
end)

test('member limits span slots; shared reserve across members',function()
  local f=setup(2,'overflow',0,{3,5,12,64})
  for _,p in pairs(f.pipes) do p.stockItem=ITEM; p.reserve=70; p.limit=9 end
  local round=loop(f)
  round(0); check(f,84,{9,5})
  local before=#calls
  round(1); check(f,84,{9,5}); eq(#calls,before)
end)

test('group and member deadlines both apply',function()
  local f,_,g=setup(2,'equal',8,{64})
  g.intervalTicks=10
  for _,p in pairs(f.pipes) do p.intervalTicks=20 end
  local round=loop(f)
  round(0); check(f,64,{4,4})
  for _,at in ipairs({1,9,10,19}) do round(at); check(f,64,{4,4}) end
  round(20); check(f,64,{8,8})
  round(105); check(f,64,{12,12}) -- no catch-up burst
end)

test('group deadline alone gates unlimited members',function()
  local f,_,g=setup(2,'equal',8,{64})
  g.intervalTicks=10
  local round=loop(f)
  round(0); check(f,64,{4,4})
  round(9); check(f,64,{4,4})
  round(10); check(f,64,{8,8})
end)

test('equal leaves remainder at source and recomputes next round',function()
  local f,src=setup(3,'equal',0,{64,36})
  local round=loop(f)
  round(0); check(f,100,{33,33,33})
  round(1); check(f,100,{33,33,33})
  src.slots[1]=(src.slots[1] or 0)+2
  round(2); check(f,102,{34,34,34})
end)

test('zero receipt releases quota; all blocked bounded; recovery has no debt',function()
  local f=setup(3,'equal',12,{64})
  local round=loop(f)
  devices.d2.accept=0
  round(0); check(f,64,{6,0,6})
  devices.d1.accept,devices.d3.accept=0,0
  local before=#calls
  round(1); check(f,64,{6,0,6}); assert(#calls-before<=12,'busy retry on zero receipt')
  devices.d1.accept,devices.d2.accept,devices.d3.accept=nil,nil,nil
  round(2); check(f,64,{10,4,10})
end)

test('partial receipt settles before overflow; primary recovers',function()
  local f=setup(2,'overflow',64,{64,64})
  local round=loop(f)
  devices.d1.accept=13
  devices.src.afterPush=function() devices.d1.accept=0 end
  round(0); eq(calls[1].limit,64); check(f,128,{13,51})
  devices.src.afterPush,devices.d1.accept=nil,nil
  round(1); check(f,128,{77,51})
end)

test('lost reply stops the group; next round reads actual inventory',function()
  local f=setup(2,'overflow',16,{64})
  local round=loop(f)
  devices.d1.lostReply=true
  round(0); eq(#calls,1); check(f,64,{16,0})
  devices.d1.lostReply=false
  round(1); check(f,64,{32,0})
end)

test('lost second reply preserves only the confirmed prefix',function()
  local f,src=setup(2,'overflow',16,{3,40})
  src.afterPush=function() if #calls==2 then devices.d1.lostReply=true end end
  local round=loop(f)
  round(0); eq(#calls,2); check(f,43,{16,0})
  eq(devices.d1.confirmed,3,'only first push acknowledged')
  devices.d1.lostReply=false
  round(1); check(f,43,{32,0})
end)

test('missing primary skips to backup and re-enters on attach',function()
  local f=setup(2,'overflow',8,{32})
  local round=loop(f)
  f.missing.d1=true; Cache.invalidate('d1')
  round(0); check(f,32,{0,8})
  f.missing.d1=nil; Cache.invalidate('d1')
  round(1); check(f,32,{8,8})
end)

test('unreadable source fails closed and recovers',function()
  local f,src=setup(2,'equal',16,{64})
  local round=loop(f)
  src.failRead=true
  round(0); eq(#calls,0); check(f,64,{0,0})
  src.failRead=false
  round(1); check(f,64,{8,8})
end)

-- Same 128 items/round and same slots for ordinary and grouped runs. Include
-- list allocation and the first cold cycle; exclude fixture setup, assertions,
-- monitor reads and virtual sleep. max_pause measures one uninterrupted resume,
-- not the full round. No machine-dependent timing thresholds in regression CI.
local function benchmark(n,dense,itemCount)
  local size,rounds,quota=63000,5,128
  local slots={}
  for i=dense and 1 or size-15,size do slots[i]=64 end
  local f,src=setup(n,'equal',quota,slots,size)
  if n==1 then f.pipes.p1.limit=quota end
  if itemCount then
    local rows={}
    for i=1,itemCount do
      rows[i]={itemId=i==1 and ITEM or ('test:missing_'..i),enabled=true,
        refillBelow=0,refillTo=0,reserve=0,limit=0,match='all',
        conditions={{side='source',itemId=ITEM,op='ge',value=128}}}
    end
    f.pipes.p1.itemRules=rows
  end
  local round=loop(f)
  local initial=sum(src)
  local elapsed,peak,times=0,0,{}
  collectgarbage('collect')
  for i=1,rounds do
    local reads=src.lists
    local duration,pause=round(i-1)
    times[i]=('%.2f'):format(duration*1000)
    elapsed,peak=elapsed+duration,math.max(peak,pause)
    eq(src.lists-reads,1,'source list reads in round '..i)
    local expected={}
    for j=1,n do expected[j]=i*quota/n end
    check(f,initial,expected)
  end
  local total=initial-sum(src)
  local dstLists=0
  for i=1,n do dstLists=dstLists+devices['d'..i].lists end
  print(('vault=63000 occupied=%d targets=%d mode=%s rounds=%d src_list=%d src_detail=%d src_size=%d dst_list=%d pushes=%d '..
    'round_ms=[%s] mean_ms=%.2f moved=%d items_per_s=%.1f max_pause_ms=%.2f'):format(
    initial/64,n,itemCount and ('items'..itemCount) or n==1 and 'ordinary' or 'equal',rounds,src.lists,src.details,src.sizes,dstLists,#calls,
    table.concat(times,','),elapsed*1000/rounds,total,total/elapsed,peak*1000))
  eq(src.details,0,'unexpected per-slot detail reads')
end
for _,dense in ipairs({false,true}) do
  for _,count in ipairs({1,4,16}) do
    test(('vault itemRules=%d dense=%s'):format(count,tostring(dense)),function() benchmark(1,dense,count) end)
  end
  for _,n in ipairs({1,4,8}) do
    test(('vault targets=%d dense=%s'):format(n,tostring(dense)),function() benchmark(n,dense) end)
  end
end
assert(#failures==0,('%d/%d distribution scheduler failures:\n%s'):format(#failures,cases,table.concat(failures,'\n')))
print('Distribution scheduler tests passed: '..cases)
