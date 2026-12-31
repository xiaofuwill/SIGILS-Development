-- Policy adapter for an ordinary multi-item group. One physical transaction
-- spans every item; the legacy allocator sees a fresh eligible set per ID.
local Inventory = require('sigils.distributionInventory')
local Transport = require('sigils.distributionTransport')
local Items = require('sigils.itemSchedule')
local Monitor = require('sigils.pipeMonitor')
local Group = {}
local function quota(n) return (n or 0)>0 and n or math.huge end
local function clock() return os.epoch and os.epoch('utc') or math.floor(os.clock()*1000) end

local function prepare(factory,group,info,active,time)
  local inv=Inventory.new(factory,active)
  local tx={members={},source={},left=quota(group.limit)}
  local src,failure,enabled=nil,nil,{}
  for i,m in ipairs(group.members) do
    local p=factory.pipes[m.pipeId]
    local b={pipe=p,id=m.pipeId,remaining=quota(p.limit),rules={},state=Items.state(p),
      stats=Monitor.begin(factory,m.pipeId,p,'item'),available={},selection={},target={}}
    tx.members[i]=b
    local any=false
    for _,r in ipairs(p.itemRules) do
      b.rules[r.itemId]=r
      if r.enabled then any=true end
    end
    if not any or p.enabled==false then b.reason='disabled'
    elseif not Items.start(b.state,p,time) then b.reason='interval'
    else
      tx.attempted=true
      if not src and not failure then src,failure=inv.route(factory.groups[p.from],true) end
      if not src then b.reason=failure
      else
        b.dest,b.reason=inv.route(factory.groups[p.to])
        if b.dest then
          for _,r in ipairs(p.itemRules) do if r.enabled then enabled[r.itemId]=true end end
        end
      end
    end
  end
  if not next(enabled) then return tx end
  inv.fetch(info)
  local variants,total=inv.source(src,nil,tx.source,enabled)
  -- Build a shared by-ID view for each distinct filter. The variants point
  -- to the same mutable physical stacks; condition counts never mutate.
  local indexed={}
  local function bind(b)
    local targets,_,whole=inv.destination(b.dest,b.pipe,b.target)
    b.targets,b.whole=targets,whole
    local selected=inv.select(variants,b.pipe)
    local index=indexed[selected]
    if not index then
      index={selection={},available={}}
      for _,v in ipairs(selected) do
        local list=index.selection[v.name] or {}
        index.selection[v.name]=list
        list[#list+1]=v
        index.available[v.name]=(index.available[v.name] or 0)+v.count
      end
      indexed[selected]=index
    end
    b.selection,b.available=index.selection,index.available
  end
  for _,b in ipairs(tx.members) do
    if b.dest and not pcall(bind,b) then b.reason='error' end
  end
  assert(inv.valid(src))
  tx.execute=Transport.executor({available=math.min(total,tx.left)},factory,active,inv,src,true)
  return tx
end

local status={condition='waiting',unknown='error',groupLimit='waiting',pipeLimit='waiting',
  remainder='waiting',pushLimit='waiting',interval='waiting',disabled='idle',partial='moving'}
local function dispatch(tx,group,s,item,active,schedule)
  local state=s.items[item]
  local ctx={rows={},available=0}
  local included,stock={},tx.source[item] or 0
  for i,b in ipairs(tx.members) do
    local rule=b.rules[item]
    local r={pipeId=b.id,pipe=b.pipe,stats=b.stats,cap=0,budget=b,variant=1}
    ctx.rows[i]=r
    local reason=b.reason or tx.stop
    if not rule.enabled then reason='disabled' end
    if reason~='interval' then
      r.policy,r.obs=Items.annotate(b.state,rule,reason or 'waiting')
      if not reason then
        b.source=tx.source
        local cap,why,gap=Items.decide(r.policy,rule,b,b.remaining)
        reason=why
        if cap>0 and tx.left==0 then reason='groupLimit'; cap=0 end
        if cap>0 then
          r.cap,r.remaining,r.gap=cap,cap,gap
          r.dest,r.targets,r.whole=b.dest,b.targets,b.whole
          r.ratio=rule.refillTo>0 and r.obs.target/rule.refillTo or 0
          r.selection=b.selection[item]
          -- A variant selected by multiple members counts only once.
          if not included[r.selection] then
            included[r.selection]=true
            for _,v in ipairs(r.selection) do
              if not included[v] then included[v]=true; ctx.available=ctx.available+v.count end
            end
          end
        end
        r.obs.reason=reason or 'waiting'
      end
    end
    r.reason=reason
  end
  ctx.available=math.min(ctx.available,math.max(0,stock-tx.members[1].rules[item].reserve),tx.left)
  function ctx.send(r,want)
    r.obs.reason='pending'
    -- Reserve both outer balances before a peripheral is allowed to yield.
    local b=r.budget
    tx.left,b.remaining=tx.left-want,b.remaining-want
    local actual,extra=tx.execute(r,want)
    local n=actual or extra or 0
    if actual~=nil then
      tx.left,b.remaining=tx.left+(want-n),b.remaining+(want-n)
    end
    if n>0 then
      Monitor.moved(s.counter,n)
      Monitor.moved(s.members[r.index].counter,n)
      Monitor.moved(r.policy.counter,n)
      tx.first=tx.first or item
      r.moved=(r.moved or 0)+n
    end
    if actual==nil then ctx.stop='error'
    elseif extra=='pushLimit' then ctx.stop='pushLimit' end
    r.obs.reason=ctx.stop or (n==0 and 'blocked' or n<want and 'partial' or 'moving')
    return actual,extra
  end
  schedule(state,group,ctx,active)
  if ctx.stop then tx.stop=ctx.stop end
  if tx.stop=='error' then state.state='error' end
  for _,r in ipairs(ctx.rows) do
    local b=r.budget
    if not r.reason and r.obs.reason=='waiting' then
      if tx.stop then r.obs.reason=tx.stop
      elseif r.remainder then r.obs.reason='remainder' end
    end
    local reason=r.obs and r.obs.reason or r.reason
    if not r.reason and reason~='blocked' and reason~='error' then b.candidate=true end
    if reason=='blocked' then tx.blocked=true end
    if reason=='error' then
      tx.error=true
      if state.state=='unavailable' then state.state='error' end
    end
    Monitor.note(b,status[reason] or reason)
    if r.moved then Monitor.note(b,'moving') end
  end
end

function Group.run(factory,group,info,active,s,schedule,time)
  local ok,tx=pcall(prepare,factory,group,info,active,time)
  if not active() then return end
  if not ok then
    s.state,s.available='error',0
    for _,entry in pairs(s.items) do entry.state,entry.available='error',0 end
    for _,m in ipairs(s.members) do
      local p=factory.pipes[m.pipeId]
      if p.enabled~=false then
        m.state='error'
        Monitor.note({stats=Monitor.begin(factory,m.pipeId,p,'item')},'error')
        local state=Items.state(p)
        if not state.waiting then
          for _,r in ipairs(p.itemRules) do Items.annotate(state,r,'error') end
        end
      end
    end
    return
  end
  local order=s.order
  for offset=0,#order-1 do
    local item=order[(s.cursor-1+offset)%#order+1]
    dispatch(tx,group,s,item,active,schedule)
    if not active() then return end
  end
  -- A clock-only skip is not a zero-receipt opportunity. Advancing on
  -- those ticks would starve every other ID for a two-tick pipe interval.
  if tx.attempted then
    for i,item in ipairs(order) do if item==tx.first then s.cursor=i; break end end
    s.cursor=s.cursor%#order+1
  end
  s.available=0
  for i,b in ipairs(tx.members) do
    if b.candidate then s.available=s.available+1 end
    s.members[i].state=b.outcome or 'idle'
  end
  if tx.stop=='error' then s.state='error'
  elseif tx.first then s.state='moving'
  elseif tx.error then s.state='error'
  elseif tx.blocked then s.state='blocked'
  elseif s.available>0 then s.state='waiting'
  else s.state='unavailable' end
end

-- Group/member item totals share the group's epoch. Pipe details keep their
-- own lifetime across changes of group strategy or membership.
function Group.details(factory,id,group,s,itemId)
  if itemId and not s.items[itemId] then return nil end
  local rows={}
  for _,item in ipairs(s.order) do
    if not itemId or itemId==item then
      local entry=s.items[item]
      local row={itemId=item,state=entry.state,available=entry.available}
      row.total,row.recent5,row.recent60=Monitor.totals(entry.counter)
      if not group.enabled then row.state,row.available='paused',0
      elseif s.interval then row.state,row.available='waiting',0 end
      if itemId then
        row.members={}
        for i,m in ipairs(group.members) do
          local p=factory.pipes[m.pipeId]
          for _,rule in ipairs(p.itemRules) do
            if rule.itemId==item then
              local detail=Items.detail(p,rule,not group.enabled)
              detail.pipeId=m.pipeId
              if s.interval and group.enabled and detail.reason~='disabled' then detail.reason='interval' end
              detail.total,detail.recent5,detail.recent60=Monitor.totals(entry.members[i].counter)
              row.members[i]=detail
              break
            end
          end
        end
      end
      rows[#rows+1]=row
    end
  end
  return {distributionId=id,sampledAtMs=clock(),rows=rows}
end
return Group
         			
