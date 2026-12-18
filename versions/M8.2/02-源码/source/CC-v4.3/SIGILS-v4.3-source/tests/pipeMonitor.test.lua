-- Real scheduler, modes, cache, package dispatch and compact groups. No game.
package.path = './SIGILS-v4.3-source/?.lua;' .. package.path
unpack = unpack or table.unpack
local ms, calls, warnings = 100000, 0, {}
local devices = {}
package.loaded['cc.expect'] = { expect=function() end }
package.loaded['sigils.logging'] = {LOGGER={warn=function(_, msg) warnings[#warnings+1]=msg end}}
os.epoch = function() return ms end
os.clock = function() return 0 end
os.sleep = function() coroutine.yield('round') end
os.queueEvent = function() end
os.pullEvent = function(event) return event end
peripheral = {
  wrap=function(id) calls=calls+1; return devices[id] end,
  getType=function() calls=calls+1; return 'inventory' end,
  isPresent=function(id) calls=calls+1; return devices[id] ~= nil end,
}
parallel = { waitForAll=function(...)
  for i=1,select('#', ...) do local fn=select(i, ...); fn() end
end }
local Pipe = require('sigils.pipe')
local Monitor = require('sigils.pipeMonitor')
local Cache = require('sigils.PeripheralCache')
local Runtime = require('sigils.slotRuntime')
local function route(fluid)
  return {groups={a={fluid=fluid,slots={{periphId='src',slot=1}}},
                  b={fluid=fluid,slots={{periphId='dst',slot=1}}}},
          pipes={p={id='p',from='a',to='b'}},missing={}}
end
local function loop(f)
  Cache.invalidate()
  Runtime.compact(f)
  local co = coroutine.create(function() Pipe.processAllPipesForever(f, 1) end)
  return function()
    for _=1,100 do
      local ok, status = coroutine.resume(co)
      assert(ok, status)
      if status == 'round' then return end
    end
    error('no round')
  end
end
local function check(f, state, total, last, age, five, sixty, unit)
  local before = calls
  local r = Monitor.snapshot(f).p
  assert(calls==before, 'snapshot probed devices')
  assert(r.state==state, r.state..' not '..state)
  assert(r.unit==(unit or 'item'),r.unit)
  assert(r.total==total and r.last==last and r.ageMs==age, r.total..'/'..r.last..'/'..r.ageMs)
  assert(r.recent5==five and r.recent60==sixty, r.recent5..'/'..r.recent60)
  r.total=9999 -- the next snapshot must be independent
end
local function inventory(counts, push)
  local function detail(i)
    calls=calls+1
    if counts[i] then return {name='iron',displayName='Iron',maxCount=64,count=counts[i]} end
  end
  return {size=function() calls=calls+1; return 1 end,
    list=function() calls=calls+1; local t={}; for i in pairs(counts) do t[i]=detail(i) end; return t end,
    getItemDetail=detail, pushItems=push}
end
local counts, moved, pushes = {10}, 3, 0
devices.src=inventory(counts,function(dest,slot,n,target)
  assert(dest=='dst' and slot==1 and n==10 and target==nil)
  pushes=pushes+1; return moved
end)
devices.dst=inventory({})
local f=route(); local round=loop(f)
check(f,'idle',0,0,-1,0,0)
round(); check(f,'moving',3,3,0,3,3)
ms=ms+4000; moved=2; round(); check(f,'moving',5,2,0,5,5)
ms=ms+999; check(f,'moving',5,2,999,5,5)
ms=ms+1; check(f,'moving',5,2,1000,2,5)
ms=ms+4000; check(f,'idle',5,2,5000,0,5)
ms=ms+51000; check(f,'idle',5,2,56000,0,2)
ms=ms+4000; check(f,'idle',5,2,60000,0,0)
-- A controller clone and a zero return must preserve history and last success.
f.pipes.p={id='p',from='a',to='b'}; moved=0; round(); check(f,'blocked',5,2,60000,0,0)
f.pipes.p.filter='copper'; round(); check(f,'filtered',5,2,60000,0,0)
counts[1]=nil; round(); check(f,'empty',5,2,60000,0,0)
f.pipes.p.enabled=false; local before=calls; round(); check(f,'disabled',5,2,60000,0,0)
assert(calls==before and pushes==3 and not f.pipes.p.stats)
f.pipes.p.enabled=true; f.groups.b=nil; check(f,'missing',5,2,60000,0,0)
f.pipes.p=nil; assert(not next(Monitor.snapshot(f)))
-- Partial success, thrown push, then fallback. Count actual values exactly once.
devices.src=inventory({4,1},function(_,i,n,target)
  if target then assert(n==2); return 1 end
  if i==2 then error('unknown effect') end
  return 2
end)
f=route(); f.groups.a.slots[2]={periphId='src',slot=2}; f.pipes.p.limit=5
loop(f)(); check(f,'moving',3,1,0,3,3)
-- Slow path: filter, destination saturation, empty, invalid return, missing.
counts={8}; local stock={64}
devices.src=inventory(counts,function(_,_,n,target) assert(target==1); return n+1 end)
devices.dst=inventory(stock)
f=route(); f.pipes.p.mode='spread'; round=loop(f)
round(); check(f,'blocked',0,0,-1,0,0)
f.pipes.p.filter='copper'; round(); check(f,'filtered',0,0,-1,0,0)
f.pipes.p.filter=nil; counts[1]=nil; round(); check(f,'empty',0,0,-1,0,0)
counts[1]=8; stock[1]=nil; round(); check(f,'error',0,0,-1,0,0)
f.missing.src=true; round(); check(f,'missing',0,0,-1,0,0)
-- Fluid: sparse, partial, zero, empty, filtered and thrown reads.
local tanks={[7]={name='lava',amount=500}}
devices.src={tanks=function() return tanks end,pushFluid=function(dest,n,name)
  assert(dest=='dst' and n==100 and name=='lava'); return moved
end}
f=route(true); f.pipes.p.limit=100; round=loop(f)
moved=42; round(); check(f,'moving',42,42,0,42,42,'fluid')
moved=0; round(); check(f,'blocked',42,42,0,42,42,'fluid')
f.pipes.p.filter='water'; round(); check(f,'filtered',42,42,0,42,42,'fluid')
tanks={}; round(); check(f,'empty',42,42,0,42,42,'fluid')
devices.src.tanks=function() error('read failed') end; round(); check(f,'error',42,42,0,42,42,'fluid')
f.missing.src=true; round(); check(f,'missing',42,42,0,42,42,'fluid')
-- Package: write and make requests never count as physical transfers.
local made, labelled, held=0,0,nil
devices.src={getPackage=function() return held end,
  list=function() return {{name='iron',count=1}} end,
  makePackage=function() made=made+1; return true end,
  pushPackage=function(dest,slot) assert(dest=='dst' and slot==1); return moved end}
devices.dst={getAddress=function() return 'A' end}
f=route(); round=loop(f); round(); check(f,'idle',0,0,-1,0,0,'package'); assert(made==1)
held={address='B'}; round(); check(f,'filtered',0,0,-1,0,0,'package')
held.address='A'; moved=0; round(); check(f,'blocked',0,0,-1,0,0,'package')
moved=1; round(); check(f,'moving',1,1,0,1,1,'package')
moved=false; round(); check(f,'error',1,1,0,1,1,'package')
devices.src.pushPackage=nil; held={address='',setAddress=function(a) assert(a=='A'); labelled=labelled+1 end}
round(); check(f,'idle',1,1,0,1,1,'package'); assert(labelled==1)
devices.src=nil; round(); check(f,'missing',1,1,0,1,1,'package')
-- Inventory -> packager uses pullPackage, with an occupied target reporting blocked.
local box={name='create:cardboard_package',count=1,package={address='A'}}
devices.src={list=function() return {box} end,getItemDetail=function() return box end}
devices.dst={getPackage=function() return held end,pullPackage=function(id,n)
  assert(id=='src' and n==1); return 1
end}
f=route(); round=loop(f); round(); check(f,'blocked',0,0,-1,0,0,'package')
held=nil; round(); round(); check(f,'moving',2,1,0,2,2,'package')
ms=ms+5000; check(f,'idle',2,1,5000,0,2,'package')
ms=ms+55000; check(f,'idle',2,1,60000,0,0,'package')
-- Another controller commit clones the pipe while a physical push is pending.
f=route(); devices.dst=inventory({})
devices.src=inventory({6},function()
  coroutine.yield(); f.pipes.p={id='p',from='a',to='b',enabled=false}; return 4
end)
loop(f)(); check(f,'disabled',4,4,0,4,4)
assert(#warnings==0,table.concat(warnings,';'))
print('Pipe monitor tests passed')
