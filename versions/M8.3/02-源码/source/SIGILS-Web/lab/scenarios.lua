-- One fixture VM per scene. These are virtual peripherals, not a second
-- scheduler: only the real SIGILS pipe runner transports between inventories.
return function(preset, state, sizes, contents, add, Factory)
  local iron = 'minecraft:iron_ingot'
  local source = 'create:item_vault_82'
  local presets = {
    default    ={name='示例线',mode='weighted', members='ABCD',limit=24,stock=1024,weights={2,2,1,1}},
    roundRobin ={name='轮询',members='ABCD',limit=16,stock=256},
    equal      ={name='平均',members='ABC',limit=0,stock=100},
    weighted   ={name='比例',members='ABC',limit=60,stock=600,weights={1,2,3}},
    balance    ={name='均衡',members='ABC',limit=16,stock=16},
    overflow   ={name='溢出',members='GH',limit=64,stock=64},
  }
  local plan = assert(presets[preset])
  local live = preset=='default'
  local targets, fractions = {}, {}
  local rates = {32,32,16,16,8,4,0,0}
  local capacity = {512,512,256,256,128,64,4096,8192}
  local names = {'高速','高速','中速','中速','低速','低速','主仓','备仓'}
  local levels, goals = {64,128,32}, {128,512,64}
  if preset=='weighted' then capacity[3]=512 end
  local supply, consuming = live and 96 or 0, live
  local previous,round=nil,0

  -- Always mutate in place: PeripheralCache may still own a wrapper.
  local function count(id)
    local total=0
    for _,v in pairs(contents[id]) do total=total+v.count end
    return total
  end
  local function inject(id,amount,slotCount)
    if amount<=0 then return end
    local slots=contents[id]
    for i=1,slotCount or sizes[id] do
      local n=math.min(amount,64-(slots[i] and slots[i].count or 0))
      if n>0 then
        slots[i]=slots[i] or {name=iron,count=0}
        slots[i].count=slots[i].count+n
        amount=amount-n
      end
      if amount==0 then break end
    end
  end
  local function drain(id,amount)
    if amount<=0 then return end
    local slots=contents[id]
    for i=1,sizes[id] do
      local v=slots[i]
      if v then
        local n=math.min(v.count,amount)
        v.count=v.count-n; amount=amount-n
        if v.count==0 then slots[i]=nil end
        if amount==0 then break end
      end
    end
  end
  local function device(id,slots,name,x,y,initial)
    sizes[id],contents[id]=slots,{}
    add(id,name,x,y)
    if initial>0 then inject(id,initial) end
  end
  device(source,63000,'原料仓 · 63000 格',-149,-188,plan.stock)
  local group={mode=plan.mode or preset,name=plan.name,enabled=true,limit=plan.limit,
    intervalTicks=live and 4 or 0,members={}}
  for i=1,8 do
    local key=string.char(64+i)
    local id='minecraft:barrel_'..i
    local name=key..' · '..names[i]
    local slots=capacity[i]//64
    local y=({-540,-260,40,360})[math.ceil(i/2)]
    local half=slots>=9 and 149 or (slots==8 and 135 or 120)
    local level=preset=='balance' and levels[i] or preset=='overflow' and key=='G' and capacity[i]-13 or 0
    device(id,slots,name,(i%2==1 and -680 or 680)-half,y,level)
    targets[key]={id=id,capacity=capacity[i],name=name,rate=rates[i],online=true}
    local index=plan.members:find(key,1,true)
    local pipe={id='lab:'..key,nickname=key..' 线',mode='natural',filter='',stockItem=iron,
      from=source..':g1',to=id..':g1',enabled=index~=nil,priority=0,limit=0}
    if index then
      if preset=='balance' then pipe.refillTo=goals[i]; pipe.refillBelow=goals[i]-1 end
      group.members[index]={pipeId=pipe.id,weight=plan.weights and plan.weights[index] or 1}
    end
    Factory.pipeAdd(state,pipe)
  end
  state.distributions['dist:demo']=group
  assert(require('sigils.distributionRules').validateFactory(state))

  local function accrued(id,rate,dt)
    local value=(fractions[id] or 0)+dt*rate
    local whole=math.floor(value+1e-9)
    fractions[id]=math.max(0,value-whole)
    return whole
  end
  local function tick(time)
    round=round+1
    -- No catch-up storm after suspension, no stored demand while offline.
    local dt=math.max(0,math.min(1,time-(previous or time)))
    previous=time
    if supply>0 then inject(source,accrued(source,supply,dt)) end
    for _,t in pairs(targets) do
      if consuming and t.online and t.rate>0 then drain(t.id,accrued(t.id,t.rate,dt)) end
    end
  end
  local function command(q,dispatch)
    if q.itemId then return {ok=false} end
    local t=targets[q.target]
    if q.action=='add' then
      if count(source)+q.amount>sizes[source]*64 then return {ok=false,error='原料仓剩余容量不足'} end
      inject(source,q.amount)
    elseif q.action=='supply' then supply=q.rate; fractions[source]=nil
    elseif q.action=='consume' then consuming=q.enabled
    elseif q.action=='rate' then t.rate=q.rate; fractions[t.id]=nil
    elseif q.action=='fill' then inject(t.id,t.capacity,t.capacity//64)
    elseif q.action=='clear' then
      local id=q.target=='source' and source or t.id
      for k in pairs(contents[id]) do contents[id][k]=nil end
    elseif q.action=='online' then
      if t.online~=q.enabled then
        t.online=q.enabled
        sizes[t.id]=t.online and t.capacity//64 or nil
        dispatch(t.online and 'peripheral' or 'peripheral_detach',t.id)
      end
    elseif q.action~='status' then return {ok=false,error='请先切换至多物品预设。'} end
    local function status(id,t)
      t.count,t.items=0,{[iron]=0}
      for _,v in pairs(contents[id]) do
        t.count=t.count+v.count
        t.items[v.name]=(t.items[v.name] or 0)+v.count
      end
      return t
    end
    for _,target in pairs(targets) do status(target.id,target) end
    return {ok=true,preset=preset,running=true,round=round,source=status(source,{rate=supply,capacity=sizes[source]*64}),
      targets=targets,consuming=consuming}
  end
  return {tick=tick,command=command}
end
