-- Physical transport only; deliberately bypass group selection and scheduling.
package.path='./SIGILS-v4.3-source/?.lua;'..package.path
local devices,calls,now,live
local IRON,GOLD='minecraft:iron_ingot','minecraft:gold_ingot'
package.loaded['cc.expect']={expect=function() end}
os.clock=function() return now or 0 end
os.epoch=function() return (now or 0)*1000 end
os.queueEvent=function() end
os.pullEvent=function(event) return event end
peripheral={wrap=function(id) return devices[id] end,isPresent=function(id) return devices[id]~=nil end}
local Cache=require('sigils.PeripheralCache')
local Info=require('sigils.ItemDetailAndLimitCache')
local Transport=require('sigils.distributionTransport')
local Monitor=require('sigils.pipeMonitor')
local function eq(got,want)
  if got~=want then error('got '..tostring(got)..', expected '..tostring(want),2) end
end
local function inventory(id,counts)
  local d={counts=counts,reads=0,details=0,names={},nbt={}}
  devices[id]=d
  function d.size() return #counts end
  function d.list()
    d.reads=d.reads+1
    local items={}
    for i,n in ipairs(counts) do
      if n>0 then items[i]={name=d.names[i] or IRON,count=n,nbt=d.nbt[i]} end
    end
    return items
  end
  function d.getItemDetail(i)
    d.details=d.details+1
    return {name=d.names[i] or IRON,count=counts[i],nbt=d.nbt[i],maxCount=64,
      displayName='Iron Ingot',tags={['forge:iron']=true}}
  end
  function d.pushItems(dest,i,n,j)
    local to=devices[dest]
    calls[#calls+1]={dest=dest,slot=i,amount=n,target=j}
    local moved=0
    for k=j or 1,j or to.size() do
      local take=math.min(counts[i],n-moved,64-to.counts[k],to.accept or 64)
      if take>0 then
        counts[i]=counts[i]-take
        to.counts[k]=to.counts[k]+take
        moved=moved+take
      end
    end
    if d.after then d.after() end
    return moved
  end
  return d
end
local function range(id,a,b) return {slots={runs={{id,a,b}}}} end
local function setup(counts)
  devices,calls,now,live={},{},0,true
  Cache.invalidate()
  local src=inventory('s',counts)
  local a,b=inventory('a',{0}),inventory('b',{0})
  local f={groups={s=range('s',1,#counts),a=range('a',1,1),b=range('b',1,1)},missing={},pipes={}}
  local g={enabled=true,members={{pipeId='a'},{pipeId='b'}}}
  for _,m in ipairs(g.members) do f.pipes[m.pipeId]={id=m.pipeId,from='s',to=m.pipeId} end
  local info=Info.new(f.missing)
  local function prepare() return Transport.prepare(f,g,info,function() return live end) end
  return prepare,f,src,a,b
end
local cases=0
local function test(name,fn)
  local ok,err=pcall(fn)
  assert(ok,name..': '..tostring(err))
  cases=cases+1
end

test('shared reserve, repeat row, strict source ranges and policy-owned caps',function()
  local prepare,f,s=setup({64,4,64,8})
  f.groups.s.slots.runs={{'s',2,2},{raw={periphId='s',slot=4}}}
  for _,p in pairs(f.pipes) do p.reserve=4; p.stockItem=IRON end
  f.pipes.a.limit=6
  local c=prepare(); local a,b=c.rows[1],c.rows[2]
  eq(s.reads,1); eq(c.available,8); eq(a.cap,6); eq(b.cap,8)
  a.cap=0 -- caller has reserved this share before entry
  eq(c.send(a,3),3); eq(c.send(a,3),3); eq(c.send(a,1),0); eq(c.send(b,2),2)
  eq(c.available,8); eq(b.cap,8); eq(c.send(b,2),0)
  eq(s.counts[1],64); eq(s.counts[3],64); eq(s.counts[4],4)
  eq(Monitor.snapshot(f).a.total,6); eq(Monitor.snapshot(f).b.total,2)
  eq(prepare().rows[2].reason,'reserved')
end)

test('complex filters share detail by NBT, mismatched IDs excluded',function()
  local prepare,f,s=setup({8,9,5,4})
  s.names[2]=GOLD; s.nbt[3]='red'; s.nbt[4]='red'
  for _,p in pairs(f.pipes) do p.stockItem=IRON; p.reserve=1 end
  f.pipes.a.filter='$forge:iron ~red'; f.pipes.b.filter='$forge:iron !~red'
  local c=prepare(); eq(s.reads,1); eq(s.details,2)
  eq(c.available,16); eq(c.rows[1].cap,9); eq(c.rows[2].cap,8)
  eq(c.send(c.rows[1],9),9); eq(c.send(c.rows[2],7),7)
  eq(s.counts[2],9); eq(s.counts[1],1)
end)

test('disjoint ordinary filters union once, not sum or total unrelated stock',function()
  local prepare,f,s=setup({5,6,10})
  s.names[2]=GOLD; s.names[3]='example:stone'
  f.pipes.a.filter='iron'; f.pipes.b.filter='&gold'
  local c=prepare(); eq(c.available,11); eq(c.rows[1].cap,5); eq(c.rows[2].cap,6)
  eq(c.send(c.rows[2],6),6); eq(c.send(c.rows[1],5),5); eq(s.counts[3],10)
  eq(prepare().rows[1].reason,'filtered')
end)

test('shared physical target, explicit slots, spread, stock and latch',function()
  local prepare,f,s,a=setup({40})
  a.counts[1],a.counts[2],a.counts[3],a.counts[4]=55,1,1,40
  f.groups.a=range('a',2,3); f.groups.b={slots={{periphId='a',slot=4}}}
  for _,p in pairs(f.pipes) do p.stockItem=IRON; p.refillBelow=4; p.refillTo=10 end
  f.pipes.a.mode='spread'
  local c=prepare(); local r=c.rows[1]
  eq(a.reads,1); eq(r.ratio,0.2); eq(r.cap,8); eq(c.rows[2].reason,'satisfied')
  eq(c.send(r,4),4); eq(calls[1].target,2); eq(calls[2].target,3)
  c=prepare(); eq(c.rows[1].cap,4); eq(c.send(c.rows[1],4),4)
  eq(a.counts[1],55); eq(a.counts[2],5); eq(a.counts[3],5); eq(a.counts[4],40)
  a.counts[3]=1; eq(prepare().rows[1].reason,'satisfied')
end)

test('strict target with zero capacity skips slot, partial receipt updates gap',function()
  local prepare,f,s,a=setup({40})
  a.counts[2],a.counts[3]=0,0; f.groups.a=range('a',2,3)
  a.getItemLimit=function(i) return i==2 and 0 or 8 end
  a.accept=3; local p=f.pipes.a; p.stockItem=IRON; p.refillBelow=1; p.refillTo=8
  local c=prepare(); local r=c.rows[1]
  eq(c.send(r,8),3); eq(calls[1].target,3); eq(a.counts[2],0)
  eq(c.send(r,5),3); eq(c.send(r,2),2); eq(Monitor.snapshot(f).a.total,8)
  eq(prepare().rows[1].reason,'satisfied')
end)

test('waiting and disabled rows ordered, zero receipt consumes interval',function()
  local prepare,f,s,a,b=setup({10})
  f.pipes.a.intervalTicks=20; f.pipes.b.enabled=false; a.accept=0
  local c=prepare(); eq(c.rows[2].pipeId,'b'); eq(c.rows[2].reason,'disabled')
  eq(c.send(c.rows[1],5),0); eq(c.rows[1].reason,'blocked'); eq(#calls,1)
  now=0.95; eq(prepare().rows[1].reason,'waiting'); eq(s.reads,1); eq(b.reads,0)
  now=1; a.accept=nil; c=prepare(); eq(c.send(c.rows[1],5),5)
end)

test('invalid lists and out-of-bounds ranges fail closed',function()
  local prepare,f,s,a=setup({12})
  a.list=function() return {[2]={name=IRON,count=5}} end
  local c=prepare(); eq(c.rows[1].cap,0); eq(c.rows[1].reason,'error'); eq(c.rows[2].cap,12)
  f.groups.s=range('s',1,2); eq(prepare().available,0)
  f.groups.s=range('s',1,1); s.list=function() return {[1]={name=IRON,count=-1}} end
  eq(prepare().available,0); eq(#calls,0)
end)

test('package and fluid devices never reach pushItems',function()
  local prepare,f,s,a,b=setup({12})
  a.getPackage=function() end; f.groups.b.fluid=true
  local c=prepare(); eq(c.rows[1].reason,'error'); eq(c.rows[2].reason,'error'); eq(#calls,0)
end)

test('generation change during source push aborts further use',function()
  local prepare,f,s=setup({2,10})
  s.after=function() Cache.invalidate('s') end
  local c=prepare(); local n,prefix=c.send(c.rows[1],8)
  eq(n,nil); eq(prefix,2); eq(c.send(c.rows[2],5),nil); eq(#calls,1)
  eq(Monitor.snapshot(f).a.total,2)
end)

test('generation change during target list never becomes empty',function()
  local prepare,f,s,a=setup({12})
  a.list=function() Cache.invalidate('a'); return {} end
  local c=prepare(); eq(c.rows[1].cap,0); eq(c.rows[1].reason,'error'); eq(c.rows[2].cap,12)
end)

test('configuration change preserves already confirmed prefix',function()
  local prepare,f,s=setup({3,9})
  s.after=function() live=false end
  local c=prepare(); eq(c.send(c.rows[1],8),3); eq(#calls,1); eq(Monitor.snapshot(f).a.total,3)
end)

test('target replacement on final receipt freezes the entire snapshot',function()
  local prepare,f,s=setup({12})
  s.after=function() Cache.invalidate('a') end
  local c=prepare(); local n,prefix=c.send(c.rows[1],3)
  eq(n,nil); eq(prefix,3); eq(c.send(c.rows[2],5),nil); eq(#calls,1)
  eq(Monitor.snapshot(f).a.total,3)
end)

test('bounded work and carried source cursor for fragmented stock',function()
  local counts={}; for i=1,150 do counts[i]=1 end
  local prepare,f,s,a=setup(counts)
  a.counts[2],a.counts[3]=0,0; f.groups.a=range('a',1,3)
  local c=prepare(); eq(c.send(c.rows[1],200),128); eq(#calls,128)
  eq(c.send(c.rows[1],22),22); eq(c.send(c.rows[2],1),0); eq(#calls,150)
  eq(s.reads,1); eq(Monitor.snapshot(f).a.total,150)
end)

test('bad replies freeze all routes and never increment counters',function()
  for _,value in ipairs({-1,1.5,5,0/0,'4',false}) do
    local prepare,f,s=setup({12}); local attempts=0
    s.pushItems=function() attempts=attempts+1; return value end
    local c=prepare(); eq(c.send(c.rows[1],4),nil); eq(c.send(c.rows[2],4),nil)
    eq(attempts,1); eq(Monitor.snapshot(f).a.total,0); eq(c.rows[1].reason,'error')
  end
end)
print('Distribution transport tests passed: '..cases)
