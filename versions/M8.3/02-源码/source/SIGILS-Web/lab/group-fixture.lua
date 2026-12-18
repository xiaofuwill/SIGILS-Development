-- Loaded only by the private group replay. Never expose these controls over WebSocket.
-- The mock knows physical stacks and push outcomes only. No distribution logic here.
return function(setup,state,sizes,contents,add,Factory)
  local lists,calls,failSave={}, {}, false
  local fault={}
  local capacity={}
  local function device(id,size,x,y)
    capacity[id],sizes[id],contents[id]=size,size,{}
    add(id,id,x,y)
  end
  local source='minecraft:chest_0'
  device(source,setup.sourceSlots or 256,0,0)
  for i=1,setup.targets do device('minecraft:barrel_'..i,27,480,i*240) end
  local function fill(q)
    local slots=assert(contents[q.id])
    for _,stack in ipairs(q.stacks) do
      local n=stack.count
      while n>0 do
        local i=1
        while slots[i] do i=i+1 end
        assert(i<=capacity[q.id],'fixture is full')
        local amount=math.min(n,stack.chunk or 64)
        slots[i]={name=stack.itemId,count=amount}
        n=n-amount
      end
    end
  end
  for _,q in ipairs(setup.stock) do fill(q) end
  Factory.saveFactory=function() return not failSave end
  local function tick()
    calls,lists={},{}
  end
  local function list(id)
    lists[id]=(lists[id] or 0)+1
    if id==fault.unreadable then error('simulated list failure') end
  end
  local function push(dest,name,limit)
    local call={dest=dest,itemId=name,request=limit}
    calls[#calls+1]=call
    if fault.dest==dest and fault.itemId==name then
      if fault.max then limit=math.min(limit,fault.max) end
      if fault.unknown then call.unknown=true end
    end
    return limit
  end
  local function receipt(moved)
    -- A lost ACK may have moved physical stock. Never fake a zero receipt.
    local call=calls[#calls]
    call.moved=moved
    if call.unknown then return nil end
    return moved
  end
  local function command(q,dispatch)
    if q.action=='fault' then fault=q
    elseif q.action=='add' then fill(q)
    elseif q.action=='failSave' then failSave=true
    elseif q.action=='inspect' then
      return {ok=true,factory=require('sigils.slotCodec').encodeFactory(state).factory}
    elseif q.action=='online' then
      sizes[q.id]=q.enabled and assert(capacity[q.id]) or nil
      dispatch(q.enabled and 'peripheral' or 'peripheral_detach',q.id)
    else assert(q.action=='status') end
    return {ok=true,calls=calls,lists=lists}
  end
  return {tick=tick,list=list,push=push,receipt=receipt,command=command}
end
