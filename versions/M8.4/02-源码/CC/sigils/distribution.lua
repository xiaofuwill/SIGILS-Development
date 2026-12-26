-- One owner per group; nothing in this module is saved on the factory.
local Monitor = require('sigils.pipeMonitor')
local D = {}
local histories = setmetatable({}, {__mode='k'})

local function sameOrder(a,b)
  if not a or not b then return a==b end
  if #a~=#b then return false end
  for i,id in ipairs(a) do if b[i]~=id then return false end end
  return true
end

local function runtime(factory,id,group)
  local all = histories[factory] or {}
  histories[factory] = all
  local s = all[id]
  -- Layout commits clone all records. Compare ordered membership, not table identity.
  local reset = not s or group.mode ~= s.mode or #group.members ~= #s.members
    or not sameOrder(group.itemOrder,s.order)
  if not reset then
    for i,m in ipairs(group.members) do
      local old,p = s.members[i],factory.pipes[m.pipeId]
      if old.pipeId ~= m.pipeId or old.weight ~= m.weight or
         old.from ~= p.from or old.to ~= p.to then reset=true; break end
    end
  end
  if reset then
    s = {cursor=1, carries={}, mode=group.mode, members={}, counter=Monitor.counter(), state='idle', available=0}
    if group.itemOrder then
      s.order,s.items={},{}
      for i,item in ipairs(group.itemOrder) do
        s.order[i]=item
        local entry={cursor=1,carries={},members={},counter=Monitor.counter(),state='idle',available=0}
        for j,m in ipairs(group.members) do
          entry.members[j]={weight=m.weight,counter=Monitor.counter(),state='idle'}
        end
        s.items[item]=entry
      end
    end
    all[id] = s
    for i,m in ipairs(group.members) do
      local p = factory.pipes[m.pipeId]
      s.members[i] = {pipeId=m.pipeId, weight=m.weight, from=p.from, to=p.to,
        counter=Monitor.counter(), state='idle'}
    end
  end
  return s
end

function D.snapshot(factory)
  local result = {}
  for id,group in pairs(factory.distributions or {}) do
    local s = runtime(factory,id,group)
    local total,five,minute = Monitor.totals(s.counter)
    local current = s.observed == group
    local view = {enabled=group.enabled, state=group.enabled and (current and s.state or 'idle') or 'paused',
      previousState=current and s.previousState or (s.observed and not current and s.state or nil),
      available=group.enabled and current and s.available or 0, total=total, recent5=five, recent60=minute, members={}}
    local enabled=0
    for i,m in ipairs(s.members) do
      if factory.pipes[m.pipeId].enabled~=false then enabled=enabled+1 end
      local n,f,t = Monitor.totals(m.counter)
      local state = current and m.state or 'idle'
      if factory.pipes[m.pipeId].enabled==false then state='disabled'
      elseif not group.enabled then state='paused' end
      view.members[i]={pipeId=m.pipeId,state=state,
        previousState=current and m.previousState or (s.observed and not current and m.state or nil),total=n,recent5=f,recent60=t}
    end
    view.available=math.min(view.available,enabled)
    if enabled==0 and group.enabled then view.state='unavailable' end
    result[id]=view
  end
  return result
end

-- Weighted largest remainders with signed carry. Pay down actual receipts only.
-- Keep carry for successive rounds with the same eligible set. A failed
-- probe must not erase the surviving subset's credit on every single item.
-- Slots are bounded by the number of members; rejected shares create no debt.
local function weighted(s,rows,left)
  local weight, signature = 0, {}
  for _,r in ipairs(rows) do
    weight=weight+r.member.weight
    signature[#signature+1]=r.index
  end
  local key=table.concat(signature,',')
  local carry=s.carries[#rows]
  if not carry or carry.key~=key then
    carry={key=key}
    s.carries[#rows]=carry
  end
  local count=0
  for _,r in ipairs(rows) do
    local exact=left*r.member.weight/weight+(carry[r.index] or 0)
    r.plan=math.max(0,math.floor(exact))
    r.rest=exact-r.plan
    count=count+r.plan
  end
  -- Only rounding errors remain, never iterate over inventory units.
  while count~=left do
    local best
    local direction=count<left and 1 or -1
    for _,r in ipairs(rows) do
      if (direction==1 or r.plan>0) and (not best or (r.rest-best.rest)*direction>0) then best=r end
    end
    best.plan=best.plan+direction
    best.rest=best.rest-direction
    count=count+direction
  end
  return weight,carry
end

local function schedule(s,group,ctx,active)
  local left=ctx.available
  if group.limit>0 then left=math.min(left,group.limit) end
  local rows={}
  local mode=group.mode
  for i,r in ipairs(ctx.rows) do
    r.member=s.members[i]; r.index=i
    r.member.state=r.reason or 'waiting'
    if r.cap>0 then rows[#rows+1]=r end
  end
  s.available=#rows
  s.state=#rows==0 and 'unavailable' or 'waiting'
  if #rows==0 or left==0 then return end

  local function send(r,want)
    if not active() then return false end
    local amount=math.min(left,r.cap,want)
    if amount<=0 then return true end
    -- Reserve before an external call can yield. Unknown effects end this group cycle.
    left,r.cap=left-amount,r.cap-amount
    local actual,confirmed=ctx.send(r,amount)
    local n=actual or confirmed or 0
    if type(n)~='number' or n%1~=0 or n<0 or n>amount then actual,n=nil,0 end
    if n>0 then
      Monitor.moved(s.counter,n); Monitor.moved(r.member.counter,n)
      s.state='moving'; r.member.state='moving'
    end
    if ctx.stop and mode=='roundRobin' and n>0 then
      -- A confirmed prefix is still a turn, even when the next physical
      -- call failed or the shared push guard ended this dispatch.
      s.cursor=r.index%#ctx.rows+1
    end
    if ctx.stop=='pushLimit' then return false end
    if actual==nil then s.state='error'; r.member.state='error'; return false end
    left=left+amount-n
    if n<amount then
      r.cap=0 -- partial or zero: no further retries on this member in this cycle
      if n==0 then
        r.member.state=r.reason or 'blocked'
        if s.state~='moving' then s.state='blocked' end
        s.available=s.available-1
      end
    end
    r.received=(r.received or 0)+n
    return true
  end

  if mode=='roundRobin' then
    for offset=0,#ctx.rows-1 do
      local i=(s.cursor-1+offset)%#ctx.rows+1
      local r=ctx.rows[i]
      if r.cap>0 then
        if not send(r,left) then return end
        if r.received>0 then s.cursor=i%#ctx.rows+1; return end
      end
    end
  elseif mode=='overflow' or mode=='balance' then
    if mode=='balance' then
      table.sort(rows,function(a,b)
        if a.ratio==b.ratio then return a.index<b.index end
        return a.ratio<b.ratio
      end)
    end
    for _,r in ipairs(rows) do
      if left<=0 or not send(r,left) then return end
    end
  elseif mode=='equal' or mode=='weighted' then
    -- Each redistribution removes at least one constrained member. Equal never
    -- assigns a remainder, not even when the source contains a single item.
    while #rows>0 and left>0 do
      local weight,carry
      if mode=='equal' then
        local share=math.floor(left/#rows)
        if share==0 then
          for _,r in ipairs(rows) do r.remainder=true end
          break
        end
        left=share*#rows -- keep indivisible stock for the next controller cycle
        for _,r in ipairs(rows) do r.plan=share end
      else weight,carry=weighted(s,rows,left) end
      local nextRows={}
      local before=left
      for _,r in ipairs(rows) do
        r.received=0
        if not send(r,r.plan) then return end
        if r.cap>0 then nextRows[#nextRows+1]=r end
      end
      if weight and left==0 then
        for _,r in ipairs(rows) do
          carry[r.index]=(carry[r.index] or 0)+before*r.member.weight/weight-r.received
        end
      end
      if #nextRows==#rows then break end
      rows=nextRows
    end
  else error('unsupported distribution mode') end
end

function D.run(factory,id,group,info,current)
  local s=runtime(factory,id,group)
  local function active()
    return current() and factory.distributions[id]==group and group.enabled
  end
  if not active() then return end
  -- Only observations are generation-local. Preserve quota clocks, weighted
  -- carries, rotation cursors and all counters across layout-only commits.
  if s.observed ~= group then
    s.previousState,s.state,s.available=s.observed and s.state or nil,'idle',0
    for _,m in ipairs(s.members) do m.previousState,m.state=s.observed and m.state or nil,'idle' end
    for _,entry in pairs(s.items or {}) do entry.state,entry.available='idle',0 end
    s.observed=group
  end
  local time=os.clock()
  s.interval=false
  if s.at and time+1e-9<s.at+group.intervalTicks/20 then
    s.state='waiting'
    s.interval=true
    if group.itemOrder then s.available=0 end
    for _,m in ipairs(s.members) do m.state='waiting' end
    return
  end
  s.at=time
  if group.itemOrder then
    return require('sigils.itemDistribution').run(factory,group,info,active,s,schedule,time)
  end
  -- Never send a rule pipe through the unfiltered legacy fallback.
  for _,m in ipairs(group.members) do
    if factory.pipes[m.pipeId].itemRules then s.state='error'; s.available=0; return end
  end
  local ctx=require('sigils.distributionTransport').prepare(factory,group,info,active)
  if not ctx then s.state='error'; s.available=0; return end
  if active() then schedule(s,group,ctx,active) end
end

function D.details(factory,id,itemId)
  local group=factory.distributions and factory.distributions[id]
  if not group or not group.itemOrder then return nil end
  local s=runtime(factory,id,group)
  local details=require('sigils.itemDistribution').details(factory,id,group,s,itemId)
  if details and group.enabled and s.observed~=group then
    for _,row in ipairs(details.rows) do
      row.state,row.available='idle',0
      for _,m in ipairs(row.members or {}) do if m.reason=='interval' then m.reason='idle' end end
    end
  end
  return details
end

function D.prune(factory)
  for id in pairs(histories[factory] or {}) do
    local g=factory.distributions and factory.distributions[id]
    if not g then histories[factory][id]=nil
    else runtime(factory,id,g) end
  end
end
return D
