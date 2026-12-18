-- Physical adapter only: no scheduler, policy, or protocol fixtures required.
package.path='./SIGILS-v4.3-source/?.lua;'..package.path
local devices,calls,live
local iron,coal,key='minecraft:iron_ingot','minecraft:coal','example:key'
package.loaded['cc.expect']={expect=function() end}
os.epoch=function() return 1000 end
os.queueEvent=function() end
os.pullEvent=function(name) return name end
peripheral={wrap=function(id) return devices[id] end,isPresent=function(id) return devices[id]~=nil end}
local Cache=require('sigils.PeripheralCache')
local Info=require('sigils.ItemDetailAndLimitCache')
local Monitor=require('sigils.pipeMonitor')
local Transport=require('sigils.itemTransport')
local function eq(got,want)
  if got~=want then error('expected '..tostring(want)..', got '..tostring(got),2) end
end
local function stack(name,count,nbt) return {name=name,count=count,nbt=nbt} end
local function range(id,a,b) return {slots={runs={{id,a,b}}}} end
local function rule(name)
  return {itemId=name,enabled=true,refillBelow=0,refillTo=0,reserve=0,limit=0,match='all',conditions={}}
end
local function device(id,n,items)
  local d={items=items,reads=0,details=0,sizes=0,limits=0}
  devices[id]=d
  function d.size() d.sizes=d.sizes+1; return n end
  function d.list() d.reads=d.reads+1; return d.items end
  function d.getItemDetail(i)
    d.details=d.details+1
    local it=d.items[i]
    return {name=it.name,nbt=it.nbt,tags={['test:allowed']=it.nbt~='blue'}}
  end
  function d.getItemLimit(i) d.limits=d.limits+1; return 64 end
  function d.pushItems(dest,i,amount,j)
    local it=d.items[i]
    local to=devices[dest]
    calls[#calls+1]={from=i,to=j,name=it.name,amount=amount}
    if d.reply then return d.reply(it,amount,j) end
    local moved=0
    for k=j or 1,j or to.size() do
      local t=to.items[k] or stack(it.name,0,it.nbt)
      if t.name==it.name and t.nbt==it.nbt then
        local received=math.min(it.count,amount-moved,64-t.count,to.accept or 64)
        if received>0 then
          t.count,it.count=t.count+received,it.count-received
          to.items[k]=t
          moved=moved+received
          if it.count==0 then d.items[i]=nil end
        end
      end
      if moved==amount then break end
    end
    if d.after then d.after() end
    return moved
  end
  return d
end
local function setup(items,n,m)
  Cache.invalidate()
  devices,calls,live={},{},true
  n,m=n or #items,m or 4
  local s,d=device('s',n,items),device('d',m,{})
  local p={from='src',to='dst',itemRules={rule(iron),rule(coal)}}
  local f={pipes={p=p},groups={src=range('s',1,n),dst=range('d',1,m)},missing={}}
  local info=Info.new(f.missing)
  local stats=Monitor.begin(f,'p',p,'item')
  local function prepare() return Transport.prepare(f,'p',p,info,function() return live end,stats) end
  return prepare,f,p,s,d,stats
end
local function send(tx,id,n,want,reason)
  local actual,why=tx.send(id,n)
  eq(actual,want); eq(why,reason)
end
local cases=0
local function test(label,fn)
  local ok,err=pcall(fn)
  assert(ok,label..': '..tostring(err))
  cases=cases+1
end

test('snapshot counts are static, independent of enabled rows, tags and NBT',function()
  local prepare,f,p,s,d,stats=setup({stack(iron,4),stack(iron,2,'blue'),stack(iron,6),stack(coal,1),stack(key,7)})
  p.filter='$test:allowed'; p.itemRules[2].enabled=false
  p.itemRules[1].reserve=9 -- caller owns reserve and per-row decisions
  p.itemRules[1].conditions={{side='target',itemId=key,op='ge',value=2}}
  d.items[1],d.items[2]=stack(key,2),stack(iron,3,'green')
  local tx=assert(prepare())
  eq(tx.source[iron],12); eq(tx.source[coal],1); eq(tx.source[key],7)
  eq(tx.target[iron],3); eq(tx.target[key],2); eq(tx.available[iron],10)
  eq(tx.available[key] or 0,0); eq(tx.available[coal] or 0,0)
  send(tx,key,1,0,'blocked'); send(tx,coal,1,0,'blocked'); send(tx,iron,20,10)
  eq(#calls,2); eq(calls[1].from,1); eq(calls[2].from,3)
  eq(s.details,2); eq(d.details,0); eq(s.reads,1); eq(d.reads,1)
  eq(tx.source[iron],12); eq(tx.target[iron],3); eq(tx.available[iron],10)
  eq(stats.total,10); eq(stats.recent5,10); eq(stats.recent60,10)
  tx=assert(prepare()); eq(tx.source[iron],2); eq(tx.target[iron],13); eq(s.reads,2)
  eq(tx.available[iron] or 0,0); eq(s.details,3)
end)

test('shared physical source and target read once; respect strict slot ownership',function()
  local prepare,f,p,s=setup({stack(iron,3),stack(coal,5),stack(key,40),stack(iron,63)},6)
  f.groups.src={slots={{periphId='s',slot=1},{periphId='s',slot=2}}}
  f.groups.dst={slots={runs={{'s',5,6},{raw={periphId='s',slot=4}}}}}
  local tx=assert(prepare())
  eq(s.reads,1); eq(s.sizes,1); eq(tx.source[iron],3); eq(tx.target[iron],63)
  eq(tx.source[key] or 0,0); eq(tx.target[key] or 0,0)
  send(tx,iron,3,3); send(tx,coal,5,5)
  eq(calls[1].to,4); eq(calls[2].to,5); eq(calls[3].to,6)
  eq(s.items[5].name,iron); eq(s.items[6].name,coal); eq(s.limits,3)
end)

test('spread merges slots in original order, excludes newly occupied slots and wrong NBT',function()
  local prepare,f,p,s,d=setup({stack(iron,3,'red'),stack(iron,1,'blue'),stack(coal,8)},3,5)
  p.mode='spread'; d.items[2]=stack(iron,2,'red'); d.items[4]=stack(iron,3,'blue')
  local tx=assert(prepare())
  send(tx,iron,4,4); send(tx,coal,8,8)
  for i=1,5 do eq(calls[i].to,i) end
  eq(d.items[4].count,4); eq(d.items[5].name,coal); eq(d.items[5].count,8)
end)

test('positive partial receipt does not retry on another slot, releases pipe quota',function()
  local prepare,f,p,s,d,stats=setup({stack(iron,10),stack(coal,10)})
  f.groups.dst=range('d',2,4); d.accept=2; p.limit=7
  local tx=assert(prepare())
  send(tx,iron,7,2); eq(#calls,1); send(tx,iron,5,0,'blocked'); eq(#calls,1)
  d.accept=nil; send(tx,coal,8,5); eq(calls[2].to,3); eq(stats.total,7)
end)

test('confirmed zero does not consume quota, claim an empty slot or set pipe note',function()
  local prepare,f,p,s,d,stats=setup({stack(iron,3),stack(coal,4)})
  f.groups.dst=range('d',2,2); p.limit=4; d.accept=0
  local tx=assert(prepare()); send(tx,iron,3,0,'blocked')
  eq(stats.state,'idle'); eq(stats.total,0)
  d.accept=nil; send(tx,coal,4,4); eq(calls[2].to,2); eq(d.limits,1)
end)

test('invalid or unknown response freezes all rows and preserves prefix',function()
  for _,bad in ipairs({-1,3,1.5,'2',false,0/0,'nil','throw'}) do
    local prepare,f,p,s,d,stats=setup({stack(iron,1),stack(iron,2),stack(coal,5)})
    s.reply=function(it,amount)
      if #calls==1 then return amount end
      if bad=='nil' then return nil end
      if bad=='throw' then error('peripheral detached') end
      return bad
    end
    local tx=assert(prepare()); send(tx,iron,3,1,'error'); send(tx,coal,5,0,'error')
    eq(#calls,2); eq(stats.total,1); eq(Monitor.snapshot(f).p.total,1)
  end
end)

test('stale route before or during push freezes all rows',function()
  for _,event in ipairs({'source','target','cancel','replace'}) do
    local prepare,f,p,s,d,stats=setup({stack(iron,3),stack(coal,8)})
    local tx=assert(prepare())
    if event=='replace' then f.pipes.p={}
    else s.after=function()
      if event=='cancel' then live=false else Cache.invalidate(event=='target' and 'd' or 's') end
    end end
    local n=event=='replace' and 0 or 3
    send(tx,iron,3,n,'error'); send(tx,coal,1,0,'error'); eq(stats.total,n)
  end
end)

test('unavailable, malformed, fluid or package routes do not become empty stock',function()
  for _,fault in ipairs({'missing','list','slot','fluid','package','detail','generation'}) do
    local prepare,f,p,s,d=setup({stack(iron,8)})
    if fault=='missing' then f.missing.d=true
    elseif fault=='list' then d.list=function() return {[1]=stack(iron,-1)} end
    elseif fault=='slot' then f.groups.src=range('s',1,2)
    elseif fault=='fluid' then f.groups.dst.fluid=true
    elseif fault=='package' then s.getPackage=function() end
    elseif fault=='detail' then p.filter='$tag'; s.getItemDetail=function() return stack(coal,2) end
    else d.list=function() Cache.invalidate('d'); return {} end end
    local tx,why=prepare(); eq(tx,nil); eq(why,fault=='missing' and 'missing' or 'error'); eq(#calls,0)
  end
end)

test('one shared 128-push guard across fragmented IDs, resets only on next prepare',function()
  local items={}
  for i=1,140 do items[i]=stack(i<=90 and iron or coal,1) end
  items[141]=stack(key,1)
  local prepare,f,p,s,d,stats=setup(items)
  p.itemRules[3]=rule(key)
  local tx=assert(prepare()); send(tx,iron,90,90); send(tx,coal,50,38,'pushLimit')
  send(tx,key,1,0,'pushLimit'); eq(#calls,128); eq(stats.total,128)
  tx=assert(prepare()); send(tx,coal,12,12); eq(stats.total,140); eq(s.reads,2)
end)

test('rejected pushes also consume the shared guard',function()
  local prepare,f,p,s,d=setup({stack(iron,8),stack(coal,8)},2,140)
  f.groups.dst=range('d',1,139); d.accept=0
  local tx=assert(prepare()); send(tx,iron,8,0,'pushLimit'); send(tx,coal,8,0,'pushLimit')
  eq(#calls,128); eq(d.limits,128)
end)

test('63k occupied source and spread target: one list per physical inventory for 1/4/16 rows',function()
  for _,n in ipairs({1,4,16}) do
    local items={}
    for i=1,63000 do items[i]=stack('test:item'..((i-1)%16+1),1) end
    local prepare,f,p,s,d=setup(items,63000,63000)
    p.mode='spread'; p.itemRules={}; p.filter='@test'
    for i=1,n do p.itemRules[i]=rule('test:item'..i) end
    local tx=assert(prepare())
    for i=1,n do
      local id='test:item'..i
      eq(tx.available[id],i<=8 and 3938 or 3937)
      send(tx,id,1,1); eq(calls[i].to,i)
    end
    eq(s.reads,1); eq(d.reads,1); eq(s.sizes,1); eq(d.sizes,1)
    eq(s.details,0); eq(d.details,0); eq(d.limits,n); eq(#calls,n)
  end
end)
print('Item transport tests passed: '..cases)
