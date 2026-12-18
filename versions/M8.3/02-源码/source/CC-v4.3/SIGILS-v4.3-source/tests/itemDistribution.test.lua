-- Offline CC integration. The fixture implements only devices, time and events.
-- Exercise the real graph, group scheduler, physical transfers and monitors.
package.path='./SIGILS-v4.3-source/?.lua;'..package.path
unpack=unpack or table.unpack
local iron,coal,key='minecraft:iron_ingot','minecraft:coal','example:key'
local tick,devices,calls,warnings=0,{},{},{}
package.loaded['cc.expect']={expect=function() end}
package.loaded['sigils.logging']={LOGGER={warn=function(_,msg) warnings[#warnings+1]=msg end}}
os.clock=function() return tick/20 end
os.epoch=function() return 1700000000000+tick*50 end
os.sleep=function(delay) coroutine.yield('round',delay) end
os.queueEvent=function() end
os.pullEvent=function(event) coroutine.yield(); return event end
parallel={waitForAll=function(...)
  for i=select('#',...),1,-1 do local fn=select(i,...); fn() end
end}
peripheral={wrap=function(id) return devices[id] end,
  getType=function(id) if devices[id] then return 'inventory' end end,
  isPresent=function(id) return devices[id]~=nil end}
local Pipe=require('sigils.pipe')
local D=require('sigils.distribution')
local Items=require('sigils.itemSchedule')
local Monitor=require('sigils.pipeMonitor')
local Cache=require('sigils.PeripheralCache')
local function eq(got,want,label)
  if got~=want then error(('%s at tick %d: expected %s, got %s'):format(
    label or 'value',tick,tostring(want),tostring(got)),2) end
end
local function count(d,id)
  local n=0
  for _,v in pairs(d.slots) do if v.name==id then n=n+v.count end end
  return n
end
local function stock(d,id,n,stack)
  while n>0 do
    local k=math.min(n,stack or 64)
    assert(#d.slots<d.capacity)
    d.slots[#d.slots+1]={name=id,count=k}; n=n-k
  end
end
local function inventory(f,id,size)
  local d={slots={},capacity=size,reads=0,details=0,confirmed={},accept={}}
  devices[id]=d
  f.groups[id]={id=id,slots={runs={{id,1,size}}}}
  function d.size() return d.capacity end
  function d.list()
    d.reads=d.reads+1
    if d.failRead then error('inventory disconnected') end
    local list={}
    for i,v in pairs(d.slots) do list[i]={name=v.name,count=v.count} end
    return list
  end
  function d.getItemDetail(i)
    d.details=d.details+1
    local v=d.slots[i]
    if v then return {name=v.name,count=v.count,maxCount=64,tags={}} end
  end
  function d.getItemLimit() return 64 end
  function d.pushItems(dest,slot,amount,target)
    local to,v=assert(devices[dest]),assert(d.slots[slot])
    local call={dest=dest,id=v.name,amount=amount,moved=0}
    calls[#calls+1]=call
    local left=math.min(amount,v.count,to.accept[v.name] or 64)
    for i=target or 1,target or to.capacity do
      if left==0 then break end
      local t=to.slots[i] or {name=v.name,count=0}
      if t.name==v.name then
        local n=math.min(left,64-t.count)
        t.count,v.count=t.count+n,v.count-n
        to.slots[i]=t
        call.moved,left=call.moved+n,left-n
      end
    end
    if v.count==0 then d.slots[slot]=nil end
    if d.after then d.after(call) end
    -- Failure *after* movement: never confuse stock changes with receipts.
    if #calls==d.lose then error('reply lost') end
    to.confirmed[v.name]=(to.confirmed[v.name] or 0)+call.moved
    return call.moved
  end
  return d
end
local function group(f,name,n,mode,limit,order,priority)
  local g={name=name,mode=mode,enabled=true,limit=limit or 0,intervalTicks=0,
    members={},itemOrder=order or {iron,coal}}
  f.distributions[name]=g
  local rules,targets={},{}
  for i=1,n do
    local pid,dest=name..'p'..i,name..'d'..i
    targets[i]=inventory(f,dest,16)
    local p={id=pid,from='src',to=dest,enabled=true,priority=priority or 0,limit=0,
      intervalTicks=0,mode='natural',itemRules={}}
    f.pipes[pid]=p
    g.members[i]={pipeId=pid,weight=1}
    rules[i]={}
    -- The first member's local order deliberately disagrees with the group.
    for j,id in ipairs(g.itemOrder) do
      local r={itemId=id,enabled=true,refillBelow=0,refillTo=0,reserve=0,limit=0,match='all',conditions={}}
      rules[i][id]=r
      p.itemRules[i%2==1 and #g.itemOrder+1-j or j]=r
    end
  end
  return g,rules,targets
end
local function setup(n,mode,limit,a,b,order,size)
  Cache.invalidate()
  local f={groups={},pipes={},distributions={},missing={}}
  local src=inventory(f,'src',size or 160)
  stock(src,iron,a or 0); stock(src,coal,b or 0)
  local g,r,t=group(f,'g',n,mode,limit,order)
  local co=coroutine.create(function() Pipe.processAllPipesForever(f,0.05) end)
  local function round(at)
    tick=at
    for _=1,10000 do
      local ok,event,delay=coroutine.resume(co)
      assert(ok,event)
      if event=='round' then eq(delay,0.05,'cycle'); return end
    end
    error('scheduler did not finish')
  end
  return round,f,src,g,r,t
end
local function amounts(t,id,expected)
  for i,n in ipairs(expected) do eq(count(t[i],id),n,id..' target '..i) end
end
local function details(f,id,name)
  local view=assert(D.details(f,name or 'g',id))
  eq(view.distributionId,name or 'g'); eq(view.sampledAtMs,os.epoch('utc'))
  if not id then return view.rows end
  eq(#view.rows,1); eq(view.rows[1].itemId,id)
  return view.rows[1]
end
-- All counters start together in these fixtures. Reconcile against device
-- acknowledgements, not the controller's plans or the number of pushes.
local function audit(f,name)
  name=name or 'g'
  local g,summary,stats,pipes=f.distributions[name],details(f,nil,name),D.snapshot(f)[name],Monitor.snapshot(f)
  local grand=0
  eq(#summary,#g.itemOrder)
  for i,id in ipairs(g.itemOrder) do
    local row,full=summary[i],details(f,id,name)
    eq(row.itemId,id); eq(row.members,nil); eq(#full.members,#g.members)
    eq(type(row.state),'string'); eq(full.state,row.state); eq(full.available,row.available)
    assert(row.available>=0 and row.available<=#g.members and row.available%1==0)
    local total=0
    for j,m in ipairs(g.members) do
      local pid=m.pipeId
      local p=f.pipes[pid]
      local n=devices[p.to].confirmed[id] or 0
      local member=full.members[j]
      eq(member.pipeId,pid); eq(member.itemId,id); eq(member.total,n,pid..' '..id)
      local pipe=assert(Items.snapshot(f,pid))
      eq(pipe.pipeId,pid); eq(#pipe.rows,#p.itemRules)
      for k,r in ipairs(p.itemRules) do
        eq(pipe.rows[k].itemId,r.itemId)
        if r.itemId==id then
          eq(pipe.rows[k].total,n); eq(pipe.rows[k].reason,member.reason)
        end
      end
      total=total+n
    end
    eq(row.total,total,id); eq(full.total,total); grand=grand+total
  end
  for i,m in ipairs(g.members) do
    local n=0
    for _,k in pairs(devices[f.pipes[m.pipeId].to].confirmed) do n=n+k end
    eq(pipes[m.pipeId].total,n,m.pipeId); eq(stats.members[i].total,n)
  end
  eq(stats.total,grand,'group receipts')
end
local failures,cases={},0
local function test(label,fn)
  tick,devices,calls,warnings=0,{},{},{}
  cases=cases+1
  local ok,err=pcall(fn)
  if not ok then failures[#failures+1]=label..': '..tostring(err)..' '..table.concat(warnings,'; ') end
end

test('A05 equal: independent remainders, one read and expiring windows',function()
  local round,f,s,g,r,t=setup(3,'equal',0,100,5)
  round(0); amounts(t,iron,{33,33,33}); amounts(t,coal,{1,1,1})
  eq(count(s,iron),1); eq(count(s,coal),2); eq(calls[1].id,iron)
  audit(f); audit(f)
  for _,d in pairs(devices) do eq(d.reads,1); eq(d.details,0) end
  local row=details(f,iron)
  eq(row.available,3); eq(row.recent5,99); eq(row.recent60,99); eq(row.members[1].recent5,33)
  local before=#calls
  round(1); eq(#calls,before); eq(s.reads,2)
  eq(details(f,coal).members[2].reason,'remainder')
  tick=100; row=details(f,iron); eq(row.recent5,0); eq(row.recent60,99)
  tick=1200; row=details(f,iron); eq(row.recent60,0); eq(row.members[1].recent60,0); eq(row.total,99)
  eq(s.reads,2); eq(#calls,before)
end)

test('A05 weighted: weights apply separately to iron and coal',function()
  local round,f,s,g,r,t=setup(3,'weighted',0,600,60)
  g.members[2].weight,g.members[3].weight=2,3
  round(0); amounts(t,iron,{100,200,300}); amounts(t,coal,{10,20,30})
  eq(next(s.slots),nil); eq(s.reads,1); audit(f)
end)

test('weighted rounding and entry cursor are independent under group limit one',function()
  local round,f,s,g,r,t=setup(2,'weighted',1,32,32)
  for i=1,12 do
    round(i); eq(#calls,i); eq(calls[i].id,i%2==1 and iron or coal)
    audit(f) -- sampling between every pair must not advance either cursor
  end
  amounts(t,iron,{3,3}); amounts(t,coal,{3,3}); eq(s.reads,12)
end)

test('A06 round robin: independent member cursors and disabled iron only',function()
  local round,f,s,g,r,t=setup(3,'roundRobin',0,12,12)
  for _,rows in ipairs(r) do rows[iron].limit=1; rows[coal].limit=1 end
  r[1][iron].enabled=false
  round(0); amounts(t,iron,{0,1,0}); amounts(t,coal,{1,0,0})
  eq(details(f,iron).members[1].reason,'disabled'); eq(details(f,iron).available,2)
  round(1); amounts(t,iron,{0,1,1}); amounts(t,coal,{1,1,0})
  round(2); amounts(t,iron,{0,2,1}); amounts(t,coal,{1,1,1})
  eq(calls[3].id,coal); eq(calls[5].id,iron); audit(f)
end)

test('A06 balance: compare ratios, not raw counts or other IDs',function()
  local round,f,s,g,r,t=setup(3,'balance',0,3,3)
  for _,id in ipairs(g.itemOrder) do
    local low=id==iron and 1 or 2
    for i=1,2 do
      local goal=i==low and 40 or 10
      r[i][id].refillBelow,r[i][id].refillTo=goal-1,goal
      stock(t[i],id,i==low and 4 or 3)
    end
    r[3][id].enabled=false -- no refill target required
  end
  round(0); amounts(t,iron,{7,3,0}); amounts(t,coal,{3,7,0}); audit(f)
end)

test('A06 overflow: primary rejects iron but gets first chance at coal',function()
  local round,f,s,g,r,t=setup(2,'overflow',0,10,8)
  t[1].accept[iron]=0
  round(0); amounts(t,iron,{0,10}); amounts(t,coal,{8,0}); eq(#calls,3)
  eq(details(f,iron).members[1].reason,'blocked'); audit(f)
end)

test('A07 group 30, pipes 12, iron rows 5; later item cannot bypass group',function()
  local round,f,s,g,r,t=setup(3,'overflow',30,64,64,{iron,coal,key})
  stock(s,key,10)
  for i,m in ipairs(g.members) do f.pipes[m.pipeId].limit=12; r[i][iron].limit=5 end
  round(0); amounts(t,iron,{5,5,5}); amounts(t,coal,{7,7,1}); amounts(t,key,{0,0,0})
  eq(details(f,key).members[3].reason,'groupLimit'); eq(D.snapshot(f).g.total,30); audit(f)
end)

test('A07 partial receipt releases both group and pipe quota for coal',function()
  local round,f,s,g,r,t=setup(2,'overflow',9,20,20)
  f.pipes.gp1.limit=6; r[2][iron].enabled=false; t[1].accept[iron]=2
  round(0); eq(calls[1].amount,6); eq(calls[1].moved,2)
  amounts(t,iron,{2,0}); amounts(t,coal,{4,3})
  eq(details(f,iron).members[1].reason,'partial'); audit(f)
end)

test('A07 lost second reply: preserve prefix, freeze all items and members, reread',function()
  local round,f,s,g,r,t=setup(2,'overflow',0,0,7)
  stock(s,iron,3); stock(s,iron,12); f.pipes.gp1.limit=8; s.lose=2
  round(0); eq(#calls,2); amounts(t,iron,{8,0}); amounts(t,coal,{0,0})
  eq(count(s,iron),7); eq(D.snapshot(f).g.state,'error'); eq(details(f,iron).total,3)
  eq(details(f,iron).members[1].reason,'error'); audit(f)
  round(1); eq(s.reads,2); eq(count(s,iron),0); eq(count(s,coal),0)
  eq(details(f,iron).total,10); eq(details(f,coal).total,7); audit(f)
end)

test('128 attempted pushes shared by all members and IDs; next round resets',function()
  local round,f,s,g,r,t=setup(2,'equal')
  stock(s,iron,70,1); stock(s,coal,70,1)
  round(0); eq(#calls,128); amounts(t,iron,{35,35}); amounts(t,coal,{35,23})
  eq(details(f,coal).members[2].reason,'pushLimit'); eq(count(s,coal),12); audit(f)
  round(1); eq(#calls,140); amounts(t,coal,{41,29}); eq(s.reads,2); audit(f)
end)

test('zero receipts still consume the physical guard',function()
  local round,f,s,g,r,t=setup(2,'overflow',0,1,1)
  -- Strict ranges force individual pushItems calls rather than auto-placement.
  for i=1,2 do
    t[i].capacity=81; f.groups['gd'..i].slots.runs[1][3]=80
    t[i].accept[iron]=0; t[i].accept[coal]=0
  end
  round(0); eq(#calls,128); eq(count(s,iron),1); eq(count(s,coal),1); audit(f)
end)

test('zero-receipt round advances the group item entry once',function()
  local round,f,s,g,r,t=setup(2,'overflow',1,8,8)
  for _,d in ipairs(t) do d.accept[iron]=0; d.accept[coal]=0 end
  round(0); eq(D.snapshot(f).g.total,0); eq(calls[1].id,iron)
  for _,d in ipairs(t) do d.accept={} end
  round(1); amounts(t,iron,{0,0}); amounts(t,coal,{1,0}); audit(f)
end)

test('reserve once per ID across filtered candidates, never ship unlisted stock',function()
  local round,f,s,g,r,t=setup(3,'equal',0,130,50)
  stock(s,key,9); f.pipes.gp1.filter='coal'
  for _,rows in ipairs(r) do rows[iron].reserve=128; rows[coal].reserve=32 end
  round(0); amounts(t,iron,{0,1,1}); amounts(t,coal,{6,6,6})
  eq(count(s,iron),128); eq(count(s,coal),32); eq(count(s,key),9)
  local row=details(f,iron)
  eq(row.available,2); eq(row.members[1].reason,'filtered'); eq(row.members[2].available,2)
  round(1); eq(details(f,coal).members[1].reason,'reserved'); audit(f)
end)

test('condition snapshots: incoming coal opens A next round, outgoing coal still enables B',function()
  local round,f,s,g,r,t=setup(2,'overflow',0,32,10,{coal,iron})
  r[1][coal].limit=8; r[2][coal].enabled=false
  r[1][iron].conditions={{side='target',itemId=coal,op='ge',value=8}}
  r[2][iron].conditions={{side='source',itemId=coal,op='eq',value=10}}
  r[2][iron].limit=4
  round(0); amounts(t,coal,{8,0}); amounts(t,iron,{0,4})
  local m=details(f,iron).members
  eq(m[1].reason,'condition'); eq(m[1].checks[1].value,0); eq(m[1].checks[1].result,'false')
  eq(m[2].checks[1].value,10); eq(m[2].checks[1].result,'true')
  round(1); amounts(t,iron,{28,4}); eq(details(f,iron).members[1].checks[1].value,8)
  for _,d in pairs(devices) do eq(d.reads,2) end
  audit(f)
end)

test('refill latch survives condition closure, clears at actual target',function()
  local round,f,s,g,r,t=setup(2,'overflow',0,32,8)
  local a=r[1][iron]
  a.refillBelow,a.refillTo,a.limit=4,10,4
  a.conditions={{side='target',itemId=key,op='ge',value=1}}
  r[2][iron].enabled=false; r[1][coal].enabled=false
  stock(t[1],key,1); stock(t[1],iron,3)
  round(0); amounts(t,iron,{7,0}); amounts(t,coal,{0,8})
  t[1].slots[1]=nil; round(1); amounts(t,iron,{7,0}); eq(details(f,iron).members[1].reason,'condition')
  t[1].slots[1]={name=key,count=1}; round(2); amounts(t,iron,{10,0})
  t[1].slots[2].count=6; round(3); amounts(t,iron,{6,0}); eq(details(f,iron).members[1].reason,'satisfied')
  audit(f)
end)

test('group and member intervals gate the whole pass; no catch-up',function()
  local round,f,s,g,r,t=setup(2,'overflow',0,32,32)
  g.intervalTicks=10; f.pipes.gp1.intervalTicks=20
  for _,rows in ipairs(r) do rows[iron].limit=1; rows[coal].limit=1 end
  round(0); round(9); eq(s.reads,1); eq(#calls,4)
  round(10); round(19); eq(s.reads,2); eq(t[1].reads,1); eq(t[2].reads,2)
  for _,id in ipairs(g.itemOrder) do amounts(t,id,{1,2}) end
  round(20); round(105); eq(s.reads,4)
  for _,id in ipairs(g.itemOrder) do amounts(t,id,{3,4}) end
  audit(f)
end)

test('pause masks independent execution, disabled member stays off on resume',function()
  local round,f,s,g,r,t=setup(3,'equal',0,8,10)
  g.enabled=false; f.pipes.gp2.enabled=false
  round(0); eq(#calls,0); eq(s.reads,0); eq(D.snapshot(f).g.state,'paused')
  eq(details(f,iron).members[1].reason,'paused')
  g.enabled=true; round(1); amounts(t,iron,{4,0,4}); amounts(t,coal,{5,0,5})
  eq(f.pipes.gp2.enabled,false); eq(t[2].reads,0); audit(f)
end)

test('pause during yielding push prevents every subsequent physical call',function()
  local round,f,s,g,r,t=setup(2,'overflow',0,0,8)
  stock(s,iron,2); stock(s,iron,6)
  s.after=function() coroutine.yield(); g.enabled=false end
  round(0); round(1); eq(#calls,1); eq(D.snapshot(f).g.total,2)
  s.after=nil; g.enabled=true; round(2); amounts(t,iron,{8,0}); amounts(t,coal,{8,0}); audit(f)
end)

test('unreadable source fails closed; missing primary skips then returns',function()
  local round,f,s,g,r,t=setup(2,'overflow',0,16,16)
  for _,rows in ipairs(r) do rows[iron].limit=3; rows[coal].limit=2 end
  s.failRead=true; round(0); eq(#calls,0)
  s.failRead=false; f.missing.gd1=true; Cache.invalidate('gd1')
  round(1); amounts(t,iron,{0,3}); amounts(t,coal,{0,2}); eq(details(f,iron).members[1].reason,'missing')
  f.missing.gd1=nil; Cache.invalidate('gd1'); round(2)
  amounts(t,iron,{3,6}); amounts(t,coal,{2,4}); audit(f)
end)

test('competing groups: higher priority consumes first, alias rereads and respects reserve',function()
  local round,f,s,g,r,t=setup(2,'equal',0,20,10)
  local high,hr,ht=group(f,'z',2,'equal',12,{iron,coal},5)
  f.groups.alias={id='alias',slots={runs={{'src',1,s.capacity}}}}
  for _,m in ipairs(high.members) do f.pipes[m.pipeId].from='alias' end
  for _,rows in ipairs(r) do rows[iron].reserve=4 end
  round(0); eq(calls[1].dest,'zd1'); eq(s.reads,2)
  amounts(ht,iron,{6,6}); amounts(ht,coal,{0,0})
  amounts(t,iron,{2,2}); amounts(t,coal,{5,5}); eq(count(s,iron),4)
  eq(details(f,iron).members[1].source,8); audit(f,'z'); audit(f)
end)

test('first positive receipt, not first visited ID, chooses next entry',function()
  local round,f,s,g,r,t=setup(2,'overflow',1,8,8,{iron,coal,key})
  stock(s,key,8); t[1].accept[iron]=0; t[2].accept[iron]=0
  round(0); amounts(t,coal,{1,0}); amounts(t,iron,{0,0})
  t[1].accept={}; t[2].accept={}
  round(1); amounts(t,key,{1,0}); round(2); amounts(t,iron,{1,0}); audit(f)
end)

test('pending push is not confirmed in any monitor until the reply returns',function()
  local round,f,s,g,r,t=setup(2,'overflow',3,8,8)
  local pending,stats,pipe
  s.after=function()
    coroutine.yield()
    pending=details(f,iron); stats=D.snapshot(f).g; pipe=Monitor.snapshot(f).gp1
  end
  round(0); eq(pending.members[1].reason,'pending'); eq(pending.members[1].total,0)
  eq(pending.total,0); eq(stats.total,0); eq(pipe.total,0)
  eq(#calls,1); eq(s.reads,1); eq(details(f,iron).total,3); audit(f)
end)

test('two disjoint target ranges on one physical inventory read once',function()
  local round,f,s,g,r,t=setup(2,'equal',0,8,6)
  f.groups.gd1.slots.runs={{'gd1',1,2}}; f.groups.gd2.slots.runs={{'gd1',4,5}}
  t[1].slots[3]={name=iron,count=60}
  round(0); eq(s.reads,1); eq(t[1].reads,1); eq(t[2].reads,0)
  for _,i in ipairs({1,4}) do
    eq(t[1].slots[i].name,iron); eq(t[1].slots[i].count,4)
    eq(t[1].slots[i+1].name,coal); eq(t[1].slots[i+1].count,3)
  end
  eq(t[1].slots[3].count,60); eq(details(f,iron).members[2].target,0)
  eq(Monitor.snapshot(f).gp1.total,7); eq(Monitor.snapshot(f).gp2.total,7)
end)

test('weighted candidate loss and recovery: no fault debt, coal unaffected',function()
  local round,f,s,g,r,t=setup(3,'weighted',1,64,64)
  g.members[2].weight,g.members[3].weight=2,3; t[3].accept[iron]=0
  for i=1,24 do round(i) end
  amounts(t,iron,{4,8,0}); amounts(t,coal,{2,4,6})
  t[3].accept={}
  for i=25,48 do round(i) end
  amounts(t,iron,{6,12,6}); amounts(t,coal,{4,8,12}); audit(f)
end)

test('16 IDs, 64 members, 63000 slots: bounded read-only drilldown, no repeated lists',function()
  local order={}
  for i=1,16 do order[i]='example:item_'..i end
  local round,f,s,g,r,t=setup(64,'equal',0,0,0,order,63000)
  for i,id in ipairs(order) do s.slots[63001-i]={name=id,count=1} end
  round(0); eq(#calls,0)
  local rows=details(f); eq(#rows,16)
  for i,id in ipairs(order) do eq(rows[i].itemId,id); eq(rows[i].members,nil); eq(rows[i].available,64) end
  local row=details(f,order[16]); eq(#row.members,64); eq(row.members[64].source,1)
  eq(row.members[64].pipeId,'gp64'); eq(row.members[64].reason,'remainder')
  for _,d in pairs(devices) do eq(d.reads,1); eq(d.details,0) end
end)

test('all members cooling down must not consume the group entry turn',function()
  local round,f,s,g,r,t=setup(2,'overflow',1,16,16)
  for _,p in pairs(f.pipes) do p.intervalTicks=2 end
  for i=0,7 do round(i) end
  eq(s.reads,4); amounts(t,iron,{2,0}); amounts(t,coal,{2,0}); audit(f)
end)

test('group epoch resets on weight and item order changes, not layout or rename',function()
  local round,f,s,g,r,t=setup(2,'equal',4,16,16)
  round(0); eq(details(f,iron).total,4)
  g.name='renamed'; f.groups.src.x=200; D.prune(f)
  round(1); eq(details(f,coal).total,4); eq(D.snapshot(f).g.total,8)
  g.members[1].weight=3; D.prune(f)
  eq(details(f,coal).total,0); eq(D.snapshot(f).g.total,0)
  round(2); eq(details(f,iron).total,4)
  g.itemOrder={coal,iron}; D.prune(f); eq(details(f,iron).total,0)
  round(3); eq(details(f,coal).total,4); eq(Items.snapshot(f,'gp1').rows[1].total,4)
end)

test('a confirmed prefix consumes a round-robin turn at the physical limit',function()
  local round,f,s,g,r,t=setup(2,'roundRobin',0,0,0)
  stock(s,iron,130,1)
  round(0); eq(#calls,128); amounts(t,iron,{128,0}); eq(details(f,iron).members[1].reason,'pushLimit')
  round(1); amounts(t,iron,{128,2}); audit(f)
end)

assert(#failures==0,('%d/%d item distribution failures:\n%s'):format(#failures,cases,table.concat(failures,'\n')))
print('Item distribution scheduler tests passed: '..cases)
