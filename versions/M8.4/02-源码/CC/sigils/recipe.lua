-- One scheduler barrier per explicit recipe. Nothing here is persisted.
-- Consumption can race the snapshots: repair physical imbalance, never pull
-- back a confirmed delivery or replay a push whose outcome is unknown.
local R=require('sigils.slotRuntime')
local Cache=require('sigils.PeripheralCache')
local Pool=require('sigils.concurrencyPool')
local M=require('sigils.pipeMonitor')
local Rules=require('sigils.stockRules')
local Pack=require('sigils.packageTransport')
local min,max,ceil,floor=math.min,math.max,math.ceil,math.floor
local function run(f,ids,state,current,owners,budget,target,valid,execute)
  table.sort(ids)
  local all,parts={},{}
  local function stop(reason)
    for _,v in ipairs(parts) do M.note(v.b,reason) end
  end
  local enabled=#ids>=2
  for i,id in ipairs(ids) do
    local p=f.pipes[id]
    all[id]=p
    if p.enabled==false then enabled=false end
    local b=budget(f,id,p)
    b.stats=M.begin(f,id,p,'item')
    parts[i]={p=p,b=b,item=p.stockItem,r=p.recipeRatio,orders={},free=0}
  end
  if not enabled then return stop('waiting') end
  if not Rules.recipes(all) then return stop('error') end
  local lead=parts[1].p
  local dst=target(lead,f.groups,f.missing)
  if not R.any(dst.slots) then return stop('missing') end
  local names,slots,gen,sizes,lists={},{},{},{},{}
  for _,s in R.iter(dst.slots) do
    local id=s.periphId
    if not slots[id] then names[#names+1]=id;slots[id]={} end
    table.insert(slots[id],s.slot)
  end
  local topology=lead.to..'/'..table.concat(names,',')
  for i,v in ipairs(parts) do
    local p,b=v.p,v.b
    if owners[ids[i]] or not Rules.validateRoute(p,f.groups) or
        Pack.isApplicable(f.groups[p.from],dst,b) then return stop('error') end
    if b.missingEndpoint then return stop('missing') end
    for _,s in R.blocks(f.groups[p.from].slots) do
      if slots[s.periphId] then return stop('error') end
    end
    for k in pairs(b.endpoints) do gen[k]=Cache.getGeneration(k) end
    b.container,b.cappedFeed,b.generations=true,true,gen
    b.current=current
    topology=topology..'/'..ids[i]..':'..p.from..':'..v.item..':'..v.r
  end
  if state.topology~=topology then state.next,state.topology=1,topology end
  local interval=lead.intervalTicks or 0
  if state.interval~=interval then state.due,state.interval=nil,interval end
  if state.unknown then
    for _,v in ipairs(parts) do v.b.stats.feedResult='unknown' end
    return stop('error')
  end
  local now=os.clock()
  if state.due and now<state.due then return stop('waiting') end
  state.due=now+(lead.intervalTicks or 0)/20
  local function live()
    if not current() then return false end
    for id,g in pairs(gen) do
      if f.missing[id] or Cache.getGeneration(id)~=g then return false end
    end
    return true
  end
  -- Snapshot every numbered inventory once before the first write. A failed
  -- read is not zero supply. Check all slot bounds after a detach or resize.
  local tasks,failed={},false
  local function bad(k) require('sigils.safety').fault(k,'read');failed=true end
  local function read(k)
    if not live() then return end
    local d=Cache.wrap(k)
    -- Cache only fixed basin destination sizes, never source bounds or stock.
    local fixed=slots[k] and k:match('^basin_%d+$')
    local n=Cache.getInventorySize(k,not fixed)
    if not n or not d or not live() then bad(k);return end
    local ok,a=pcall(Pool.run,d.list)
    if not ok or not valid(a) then bad(k);return end
    for slot,x in pairs(a) do if slot>n or x.count>2147483647 then bad(k);return end end
    sizes[k],lists[k]=n,a
  end
  for k in pairs(gen) do
    tasks[#tasks+1]=function() read(k) end
    if #tasks==16 then parallel.waitForAll(unpack(tasks));tasks={} end
  end
  if #tasks>0 then parallel.waitForAll(unpack(tasks)) end
  if not live() then return stop('missing') end
  if failed then return stop('error') end
  local function positive(n)
    return type(n)=='number' and n>0 and n<=2147483647 and n%1==0
  end
  local function query(k,method,n)
    local d=Cache.wrap(k)
    if not d or not live() then return end
    local ok,x=pcall(Pool.run,function() if live() then return d[method](n) end end)
    if ok and live() then return x end
  end
  for _,v in ipairs(parts) do
    for _,s in R.iter(f.groups[v.p.from].slots) do
      local k,n=s.periphId,s.slot
      if n>sizes[k] then return stop('error') end
      local x=lists[k][n]
      -- Registry-only recipes do not substitute tagged variants.
      if x and x.name==v.item and not x.nbt then
        if not v.stack then
          local d=query(k,'getItemDetail',n)
          if type(d)~='table' or d.name~=v.item or d.nbt or not positive(d.maxCount) then bad(k);return stop('error') end
          v.stack=d.maxCount
        end
        local key=k:match('^create:item_vault_%d+$') and k or nil
        v.orders[#v.orders+1]={from=s,limit=x.count,vault=key,ingredient=v.item,stack=v.stack}
        v.free=v.free+x.count
      end
    end
  end
  local repair,fresh={},{}
  local first=lead.rotate==false and 1 or state.next
  for off=0,#names-1 do
    local i=(first+off-1)%#names+1
    local k=names[i]
    local t={id=k,next=i%#names+1,have={},sets=0,room={},empty={},limits={}}
    local basin=k:match('^basin_%d+$')
    t.basin=basin
    local a,owned={},{}
    for _,n in ipairs(slots[k]) do
      if n>sizes[k] or owned[n] then return stop('error') end
      owned[n]=true
      local x=lists[k][n]
      if (not basin or n<=9) and x and not x.nbt then
        a[x.name]=(a[x.name] or 0)+x.count
        local room=t.room[x.name] or {};t.room[x.name]=room;room[#room+1]=n
      elseif not basin and not x then t.empty[#t.empty+1]=n end
    end
    -- Create only takes the first empty input and never allows a second
    -- stack of the same type. An unowned hole blocks all later empty slots.
    if basin then
      local hole=false
      for n=1,min(9,sizes[k]) do
        local x=lists[k][n]
        if not x then
          if not owned[n] then hole=true end
          if not hole then t.empty[#t.empty+1]=n end
        elseif not x.nbt and not owned[n] then t.room[x.name]={} end
      end
    end
    for j,v in ipairs(parts) do
      t.have[j]=a[v.item] or 0
      t.sets=max(t.sets,ceil(t.have[j]/v.r))
    end
    local list=fresh
    for j,v in ipairs(parts) do
      local deficit=max(0,t.sets*v.r-t.have[j])
      if deficit>0 then list=repair end
      M.need(v.b,k,v.item,deficit)
    end
    list[#list+1]=t
  end

  local function clearNeeds(t)
    for _,v in ipairs(parts) do M.need(v.b,t.id,v.item,0) end
  end
  local function publishNeeds(t)
    local high=0
    for j,v in ipairs(parts) do high=max(high,ceil(t.have[j]/v.r)) end
    for j,v in ipairs(parts) do M.need(v.b,t.id,v.item,max(0,high*v.r-t.have[j])) end
  end
  local function offer(t,isRepair)
    local sets=isRepair and t.sets or math.huge
    for _,v in ipairs(parts) do
      v.cap=min(v.p.perContainerLimit,v.b.remaining or math.huge,v.free)
      if not isRepair then sets=min(sets,floor(v.cap/v.r)) end
    end
    local function limit(n)
      if not t.limits[n] then
        local x=query(t.id,'getItemLimit',n)
        if x~=0 and not positive(x) then bad(t.id);return 0 end
        t.limits[n]=x
      end
      return t.limits[n]
    end
    local function makePlan(want)
      local plans,remaining={},{}
      for j,v in ipairs(parts) do
        local rem=min(v.cap,max(0,want*v.r-(isRepair and t.have[j] or 0)))
        local plan,existing={},t.room[v.item];plans[j]=plan
        for _,n in ipairs(existing or {}) do
          if rem==0 or failed then break end
          local take=min(rem,min(v.stack,limit(n))-lists[t.id][n].count)
          if take>0 then plan[#plan+1]={slot=n,amount=take};rem=rem-take end
        end
        if t.basin and existing and rem>0 then return end
        remaining[j]=rem
      end
      -- Common case: consume the first available slots. This is exact for
      -- uniform capacities; basin insertions must also obey physical order.
      local cursor=1
      local function assign(order)
        for j,v in ipairs(parts) do
          local rem=remaining[j]
          local plan=plans[j]
          while rem>0 and not failed do
            local n=order[cursor];if not n then return false end
            cursor=cursor+1
            local take=min(rem,v.stack,limit(n))
            if take>0 then plan[#plan+1]={slot=n,amount=take};rem=rem-take end
            if t.basin and rem>0 then return false end
          end
        end
        return not failed
      end
      local base={};for j,p in ipairs(plans) do base[j]=#p end
      if assign(t.empty) then return plans end
      if failed or t.basin then return end
      -- Heterogeneous slots: first try best fit, then a bounded search for
      -- small mixed inventories. No I/O inside sort or branching recursion.
      local free={}
      for _,n in ipairs(t.empty) do
        local c=limit(n);if failed then return end
        if c>0 then free[#free+1]={n=n,c=c} end
      end
      if #free==0 then return end
      table.sort(free,function(a,b) return a.c>b.c or a.c==b.c and a.n<b.n end)
      if free[1].c==free[#free].c then return end
      for j,p in ipairs(plans) do for i=#p,base[j]+1,-1 do p[i]=nil end end
      local used,steps={},0
      local function solve(j,rem,start)
        steps=steps+1
        if steps>2048 then return false end
        if rem==0 then
          if j==#parts then return true end
          return solve(j+1,remaining[j+1],1)
        end
        local prev
        for i=start,#free do
          local x=free[i]
          if not used[i] and x.c~=prev then
            prev=x.c
            local p=plans[j];local take=min(rem,parts[j].stack,x.c)
            used[i]=true;p[#p+1]={slot=x.n,amount=take}
            if solve(j,rem-take,i+1) then return true end
            used[i]=nil;p[#p]=nil
            if steps>2048 then return false end
          end
        end
        return false
      end
      if #free<=32 then
        if solve(1,remaining[1],1) then return plans end
      else
        -- Large mixed inventories: bound stack depth and favor the smallest
        -- sufficient slot; decline this size if a placement is not proven.
        local order={};for i=#free,1,-1 do order[#order+1]=free[i].n end
        cursor=1;if assign(order) then return plans end
      end
    end
    local plans=makePlan(sets)
    if not plans and not failed then
      local lo,hi=0,sets
      while lo<hi and not failed do
        local n=ceil((lo+hi)/2);if makePlan(n) then lo=n else hi=n-1 end
      end
      sets=lo;if not failed then plans=makePlan(lo) end
    end
    if failed or not live() then clearNeeds(t);return false end
    if sets<1 or not plans then publishNeeds(t);return true end
    for j,v in ipairs(parts) do
      local b,n=v.b,min(v.cap,sets*v.r-(isRepair and t.have[j] or 0))
      if n>0 then
        local moved=0;b.vaultFeed=t.id:match('^create:depot_%d+$') or t.basin
        for _,segment in ipairs(plans[j]) do
          if moved>=n then break end
          if not live() then clearNeeds(t);return false end
          local amount=min(n-moved,segment.amount);b.deviceLeft,b.targetSlot=amount,segment.slot
          local ok=execute(v.orders,b,t.id)
          local delta=max(0,amount-b.deviceLeft);moved=moved+delta
          if delta>0 then v.free=v.free-delta;t.have[j]=t.have[j]+delta;state.next=t.next end
          if b.uncertain then state.unknown=true;clearNeeds(t);return false end
          if not ok or not live() then clearNeeds(t);return false end
          if b.deviceLeft>0 then break end
        end
        if not isRepair then sets=min(sets,floor(moved/v.r)) end
      end
    end
    publishNeeds(t);return true
  end
  for _,t in ipairs(repair) do if not offer(t,true) then return stop('error') end end
  for _,t in ipairs(fresh) do if not offer(t,false) then return stop('error') end end
  for _,v in ipairs(parts) do M.finish(v.b) end
end
return {run=run}
