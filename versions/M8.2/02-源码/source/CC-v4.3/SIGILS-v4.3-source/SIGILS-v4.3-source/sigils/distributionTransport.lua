-- Ordinary items only. The caller owns policy, group quota and reservations
-- on row.cap; our independent physical ledger only settles confirmed moves.
local Inventory = require('sigils.distributionInventory')
local Cache = require('sigils.PeripheralCache')
local Pool = require('sigils.concurrencyPool')
local Monitor = require('sigils.pipeMonitor')
local Policy = require('sigils.stockPolicy')
local Transport = {}
local MAX_PUSHES = 128

local function skip(r,reason)
  r.reason=reason
  if r.stats then Monitor.note(r,reason) end
end

local function candidates(r,v)
  if r.lastVariant==v then return r.candidates end
  if r.whole then
    r.lastVariant,r.candidates,r.first=v,r.targets,1
    return r.targets
  end
  local spread = r.pipe.mode=='spread'
  local targets,empty={},{}
  for _,t in ipairs(r.targets) do
    if not t.name then
      local list = spread and targets or empty
      list[#list+1]=t
    elseif t.name==v.name and t.nbt==v.nbt then
      targets[#targets+1]=t
    end
  end
  for _,t in ipairs(empty) do targets[#targets+1]=t end
  r.lastVariant,r.candidates,r.first=v,targets,1
  return targets
end

local function executor(ctx,factory,active,inv,src)
  local free,busy,stopped=ctx.available,false,false
  return function(r,amount)
    if stopped or busy then return nil,0 end
    if type(amount)~='number' or amount%1~=0 then return nil,0 end
    if amount<=0 or free<=0 or not r.remaining or r.remaining<=0 then return 0 end
    local left=math.min(amount,r.remaining,free)
    local confirmed,attempts=0,0
    local function current()
      return active() and factory.pipes[r.pipeId]==r.pipe and r.pipe.enabled~=false
        and inv.valid(src) and inv.valid(r.dest)
    end
    local function push(v,s,t,n)
      local started=false
      local ok,moved=pcall(Pool.run,function()
        if not current() then return end
        started=true
        return s.dev.dev.pushItems(t.dev.id,s.slot,n,t.slot)
      end)
      if not ok or type(moved)~='number' or moved<0 or moved>n or moved%1~=0 then
        stopped=true
        if started then
          Cache.invalidate(s.dev.id)
          Cache.invalidate(t.dev.id)
        end
        return nil
      end
      attempts=attempts+1
      if moved>0 then
        s.count,v.count=s.count-moved,v.count-moved
        if s.count==0 then v.head=v.head+1 end
        if t.slot then
          t.name,t.nbt,t.count=v.name,v.nbt,t.count+moved
        end
        confirmed,left=confirmed+moved,left-moved
        free,r.remaining=free-moved,r.remaining-moved
        if r.gap then
          r.gap=r.gap-moved
          if r.gap==0 then r.policy.filling=false end
        end
        Monitor.moved(r,moved)
      end
      -- The device can disappear while pushItems yields. Preserve its
      -- receipt but never hand a stale snapshot to the next member.
      if active() and not current() then stopped=true; return nil end
      return moved
    end
    local function transfer()
      while left>0 and attempts<MAX_PUSHES and r.variant<=#r.selection do
        if not active() then return end
        if not current() then stopped=true; return end
        local v=r.selection[r.variant]
        if v.count==0 then
          r.variant=r.variant+1
        else
          local targets=candidates(r,v)
          local s=v.stacks[v.head]
          local spread=r.pipe.mode=='spread'
          local share=spread and math.max(1,math.floor(math.min(left,s.count)/math.max(1,#targets)))
          local before=confirmed
          for index=r.first,#targets do
            local t=targets[index]
            if not active() then return end
            if attempts>=MAX_PUSHES or left==0 or s.count==0 then break end
            local n=math.min(left,s.count,share or left)
            if t.slot and t.dev.dev.getItemLimit then
              if not t.limit then
                t.limit=inv.call(t.dev,t.dev.dev.getItemLimit,t.slot)
                assert(type(t.limit)=='number' and t.limit>=0 and t.limit%1==0)
              end
              n=math.min(n,t.limit-t.count)
            end
            if n>0 then
              local moved=push(v,s,t,n)
              if not moved then return end
              -- A partial receipt is not an invitation to retry the same
              -- physical destination. Return the remainder to the caller.
              if moved>0 and moved<n and #targets==1 then return end
              if not spread and moved==0 then r.first=index+1 end
            elseif not spread then r.first=index+1 end
          end
          if confirmed==before then
            r.variant=r.variant+1 -- no compatible destination for this variant
          elseif s.count>0 and not spread then return end
        end
      end
    end
    busy=true
    local ok=pcall(transfer)
    busy=false
    if stopped or not ok then
      stopped=true
      skip(r,'error')
      return nil,confirmed
    end
    if confirmed==0 then skip(r,'blocked') end
    return confirmed
  end
end

function Transport.prepare(factory,group,info,active)
  local ctx={available=0,rows={},send=function() return 0 end}
  local inv=Inventory.new(factory,active)
  local first,src,sourceFailure
  local ready={}
  local now=os.clock()
  for _,member in ipairs(group.members) do
    local id=member.pipeId
    local p=factory.pipes[id]
    local r={pipeId=id,cap=0,ratio=0,pipe=p,variant=1}
    ctx.rows[#ctx.rows+1]=r
    if not p then r.reason='missing'
    elseif p.enabled==false then Policy.reset(p); r.reason='disabled'
    elseif not active() then r.reason='waiting'
    else
      r.stats=Monitor.begin(factory,id,p,'item')
      if Policy.configured(p) then r.policy=Policy.start(p,now) else r.policy={} end
      if not r.policy then skip(r,'waiting')
      else
        if not first then
          first=p
          src,sourceFailure=inv.route(factory.groups[p.from],true)
        end
        if not src then skip(r,sourceFailure)
        else
          local dest,reason=inv.route(factory.groups[p.to])
          if not dest then skip(r,reason)
          else
            r.dest=dest
            ready[#ready+1]=r
          end
        end
      end
    end
  end
  if #ready==0 then return ctx end
  local ok,variants,total,stock=pcall(function()
    inv.fetch(info)
    return inv.source(src,first.stockItem)
  end)
  if not ok then
    for _,r in ipairs(ready) do skip(r,'error') end
    return ctx
  end
  local reserve=first.reserve or 0
  local free=reserve>0 and math.max(0,stock-reserve) or total
  local function prepareRow(r)
    local p=r.pipe
    local targets,dest,whole=inv.destination(r.dest,p)
    if (p.refillTo or 0)>0 then r.ratio=dest/p.refillTo end
    local cap,filling,reason,gap=Policy.decide(p,r.policy.filling,stock,dest)
    r.policy.filling=filling
    if reason then return skip(r,reason) end
    if total==0 then return skip(r,'empty') end
    local selection=inv.select(variants,p)
    if selection.count==0 then return skip(r,'filtered') end
    r.targets,r.whole,r.gap,r.selection=targets,whole,gap,selection
    r.cap=math.min(cap or free,free,selection.count)
    r.remaining=r.cap
    if not selection.included then
      selection.included=true
      for _,v in ipairs(selection) do
        if not v.included then
          ctx.available=ctx.available+v.count
          v.included=true
        end
      end
    end
    Monitor.finish(r)
  end
  for _,r in ipairs(ready) do
    if not pcall(prepareRow,r) then skip(r,'error') end
  end
  ctx.available=math.min(ctx.available,free)
  ctx.send=executor(ctx,factory,active,inv,src)
  return ctx
end
return Transport
