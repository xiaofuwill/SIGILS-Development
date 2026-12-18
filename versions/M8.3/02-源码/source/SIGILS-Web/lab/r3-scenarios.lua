-- Physical inventories and deterministic fixtures only. The same CC runner as
-- the legacy Lab owns scheduling, limits, conditions and confirmed receipts.
return function(preset,state,sizes,contents,add,Factory)
  local source='create:item_vault_82'
  local iron,coal='minecraft:iron_ingot','minecraft:coal'
  local plans={
    r3line={stock={200,80},n=1,pipe=32,initial={{12,4}}},
    r3equal={stock={100,5},n=3,mode='equal',name='平均'},
    r3weighted={stock={600,60},n=3,mode='weighted',name='比例'},
    r3roundRobin={stock={12,12},n=3,mode='roundRobin',name='轮询'},
    r3balance={stock={16,16},n=2,mode='balance',name='均衡',initial={{8,48},{48,8}}},
    r3overflow={stock={20,11},n=2,mode='overflow',name='溢出'},
    r3limit={stock={15,45},n=3,mode='overflow',name='共享限额',limit=30,pipe=12},
    r3fault={stock={15,15},n=3,mode='overflow',name='回执故障',limit=10,pipe=6},
  }
  local plan=assert(plans[preset])
  local targets,capacity={},{}
  local running,round=false,0
  local function device(id,slots,name,x,y,initial)
    contents[id],sizes[id],capacity[id]={},slots,slots
    add(id,name,x,y)
    local slot=1
    for j,item in ipairs({iron,coal}) do
      local n=initial and initial[j] or 0
      while n>0 do
        assert(slot<=slots)
        contents[id][slot]={name=item,count=math.min(64,n)}
        slot,n=slot+1,n-64
      end
    end
  end
  local function rules(i)
    local function row(itemId)
      return {itemId=itemId,enabled=true,refillBelow=0,refillTo=0,reserve=0,limit=0,match='all',conditions={}}
    end
    local a,b=row(iron),row(coal)
    if preset=='r3line' then
      a.refillBelow,a.refillTo,a.reserve,a.limit=16,64,128,24
      a.conditions={{side='target',itemId=coal,op='ge',value=8}}
      b.refillBelow,b.refillTo,b.reserve,b.limit=8,32,32,16
    elseif preset=='r3balance' then
      a.refillBelow,a.refillTo,b.refillBelow,b.refillTo=63,64,63,64
    elseif preset=='r3roundRobin' then
      a.enabled=i~=1
      a.limit,b.limit=4,4
    end
    return {a,b}
  end
  device(source,63000,'原料仓 · 63000 格',-869,-188,plan.stock)
  local group={name=plan.name,mode=plan.mode,enabled=true,limit=plan.limit or 0,
    intervalTicks=0,itemOrder={iron,coal},members={}}
  for i,slots in ipairs({8,8,preset=='r3weighted' and 8 or 4,4,2,1,64,128}) do
    local key,id=string.char(64+i),'minecraft:barrel_'..i
    local name=key..(i<=4 and ' · 主目标' or ' · 备用')
    local half=slots>=9 and 149 or (slots==8 and 135 or 120)
    local y=i<=4 and ({-540,-230,80,390})[i] or ({-540,-290,-40,390})[i-4]
    device(id,slots,name,(i<=4 and 20 or 660)-half,y,plan.initial and plan.initial[i])
    targets[key]={id=id,name=name,capacity=slots*64,online=true,rate=0}
    local pipe={id='lab:'..key,nickname=key..' 线',mode='natural',filter='',priority=0,
      from=source..':g1',to=id..':g1',enabled=i<=plan.n,limit=plan.pipe or 0,itemRules=rules(i)}
    Factory.pipeAdd(state,pipe)
    if i<=plan.n then group.members[i]={pipeId=pipe.id,weight=plan.mode=='weighted' and i or 1} end
  end
  if plan.mode then state.distributions['dist:demo']=group end
  assert(require('sigils.distributionRules').validateFactory(state))

  local function measure(id,t)
    local items,total={[iron]=0,[coal]=0},0
    for _,v in pairs(contents[id]) do
      items[v.name]=(items[v.name] or 0)+v.count
      total=total+v.count
    end
    t.items,t.count=items,total
    return t
  end
  -- Preflight by stack, not just aggregate count. Keep cached slot tables alive.
  local function adjust(id,item,action,amount)
    if type(item)~='string' or #item>256 or not item:match('^[a-z0-9_.-]+:[a-z0-9_./-]+$') then
      return '请输入有效的物品注册 ID。'
    end
    if action~='clear' and (type(amount)~='number' or amount%1~=0 or amount<1 or amount>100000) then
      return '操作件数须为 1–100000 的整数。'
    end
    local slots,held,used,room=contents[id],0,0,0
    for _,v in pairs(slots) do
      used=used+1
      if v.name==item then held=held+v.count; room=room+64-v.count end
    end
    if action=='clear' then amount=held end
    if action=='add' then
      if amount>room+64*(capacity[id]-used) then return '空格或堆叠空间不足。' end
      if held==0 then
        local ids,n={},0
        for _,v in pairs(slots) do if not ids[v.name] then ids[v.name]=true; n=n+1 end end
        if n>=64 then return '每个容器最多存放 64 种物品。' end
      end
    elseif amount>held then return '该 ID 的库存不足。' end
    for i=1,capacity[id] do
      if amount==0 then break end
      local v=slots[i]
      if v and v.name==item then
        local n=math.min(amount,action=='add' and 64-v.count or v.count)
        v.count=v.count+(action=='add' and n or -n)
        if v.count==0 then slots[i]=nil end
        amount=amount-n
      end
    end
    if action=='add' and amount>0 then
      for i=1,capacity[id] do
        if not slots[i] then
          local n=math.min(64,amount)
          slots[i]={name=item,count=n}; amount=amount-n
          if amount==0 then break end
        end
      end
    end
  end
  local function command(q,dispatch)
    local t=targets[q.target]
    if q.action=='step' then
      if running then return {ok=false,error='请先暂停连续运行。'} end
      labTick(nil,true)
    elseif q.action=='run' then running=true
    elseif q.action=='pause' then running=false
    elseif q.action=='online' and t then
      if t.online~=q.enabled then
        t.online=q.enabled
        sizes[t.id]=t.online and capacity[t.id] or nil
        dispatch(t.online and 'peripheral' or 'peripheral_detach',t.id)
      end
    elseif (q.action=='add' or q.action=='consume' or q.action=='clear') and q.itemId and (t or q.target=='source') then
      local problem=adjust(t and t.id or source,q.itemId,q.action,q.amount)
      if problem then return {ok=false,error=problem} end
    elseif q.action~='status' then return {ok=false,error='当前预设不支持此操作。'} end
    for _,target in pairs(targets) do measure(target.id,target) end
    return {ok=true,preset=preset,running=running,round=round,consuming=false,targets=targets,
      source=measure(source,{id=source,capacity=capacity[source]*64,rate=0})}
  end
  -- One timer event or one accepted manual step = one 100 ms simulation tick.
  -- Paused timers do not touch the runner, its clock or statistics.
  local function advance(manual)
    if not running and not manual then return nil end
    round=round+1
    return round/10
  end
  -- Fixed, first-round physical failures; no public fault injection API.
  local lost=false
  local function push(dest,item,limit)
    lost=preset=='r3fault' and round==1 and dest==targets.B.id and item==iron
    if preset=='r3overflow' and round==1 and dest==targets.A.id and item==iron then return 0 end
    return limit
  end
  local function receipt(moved)
    if not lost then return moved end
    return nil
  end
  return {advance=advance,command=command,push=push,receipt=receipt}
end
