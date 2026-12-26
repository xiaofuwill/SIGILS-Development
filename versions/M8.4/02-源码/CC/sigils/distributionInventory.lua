-- Per-round physical snapshot. No monitor data, persistent slot mutations or
-- per-member scans of the source. The scheduler serializes FetchInvLists.
local Runtime = require('sigils.slotRuntime')
local Cache = require('sigils.PeripheralCache')
local Pool = require('sigils.concurrencyPool')
local Filter = require('sigils.filter')
local Inventory = {}

local function positive(n)
  return type(n)=='number' and n>0 and n<=2147483647 and n%1==0
end

-- A compact run is a range, not just its first slot. Avoid materializing
-- thousands of temporary slot tables for an empty or sparse vault.
local function each(group, devices, visit)
  local function range(id, first, last)
    local d = devices[id]
    assert(positive(first) and positive(last) and first<=last and last<=d.size)
    for i=first,last do visit(d,i,d.list[i]) end
  end
  if group.slots.runs then
    for _,r in ipairs(group.slots.runs) do
      if r.raw then range(r.raw.periphId,r.raw.slot,r.raw.slot)
      else range(r[1],r[2],r[3]) end
    end
  else
    for _,s in ipairs(group.slots) do range(s.periphId,s.slot,s.slot) end
  end
end

function Inventory.new(factory, active)
  local devices, requests = {}, {}
  local inv = {}
  function inv.current(d)
    return active() and not factory.missing[d.id] and Cache.getGeneration(d.id)==d.gen
  end
  function inv.call(d,fn,...)
    local args = table.pack(...)
    local result = Pool.run(function()
      assert(inv.current(d))
      local ok,value=pcall(fn,table.unpack(args,1,args.n))
      if not ok or value==nil then require('sigils.safety').fault(d.id,'read');error('inventory read') end
      return value
    end)
    assert(inv.current(d))
    return result
  end
  local function inspect(d)
    if factory.missing[d.id] or not active() then return 'missing' end
    d.dev = Cache.wrap(d.id)
    if not d.dev then return 'missing' end
    if Cache.isPackageEndpoint(d.id,d.dev) or type(d.dev.list)~='function' then return 'error' end
    d.size = inv.call(d,d.dev.size)
    assert(positive(d.size))
    requests[#requests+1]={slots={{periphId=d.id,slot=1}}}
  end
  function inv.route(group, source)
    if not group then return nil,'missing' end
    if group.fluid or not Runtime.any(group.slots) then return nil,'error' end
    local ids, seen = {}, {}
    for _,s in Runtime.blocks(group.slots) do
      local id = s.periphId
      if not seen[id] then
        local d = devices[id]
        if not d then
          d = {id=id,gen=Cache.getGeneration(id)}
          devices[id]=d
          local ok,reason = pcall(inspect,d)
          if ok then d.reason=reason else require('sigils.safety').fault(id,'read');d.reason='error' end
        end
        if d.reason then return nil,d.reason end
        if source and type(d.dev.pushItems)~='function' then return nil,'error' end
        seen[id]=true
        ids[#ids+1]=d
      end
    end
    return {group=group,devices=ids}
  end
  function inv.fetch(info)
    if not active() then return end
    local lists,gens=info:FetchInvLists(requests)
    for id,d in pairs(devices) do
      if lists[id] and gens[id]==d.gen and inv.current(d) then
        d.list=lists[id] -- FetchInvLists already checks entry shapes.
        for i,item in pairs(d.list) do
          if i>d.size or not positive(item.count) then require('sigils.safety').fault(id,'read');d.list=nil; break end
        end
      end
    end
  end
  function inv.valid(route)
    for _,d in ipairs(route.devices) do
      if not d.list or not inv.current(d) then return false end
    end
    return true
  end
  -- Optional item-rule snapshot: count every ID (including condition-only
  -- items), but only build stacks and fetch filter details for enabled IDs.
  function inv.source(route,stockItem,counts,enabled)
    assert(inv.valid(route))
    local variants, byName, total, stock = {}, {}, 0, 0
    each(route.group, devices, function(d,i,item)
      if not item then return end
      if counts then counts[item.name]=(counts[item.name] or 0)+item.count end
      if enabled and not enabled[item.name] then return end
      local byNbt = byName[item.name] or {}
      byName[item.name]=byNbt
      local key = item.nbt or false
      local v = byNbt[key]
      if not v then
        v={name=item.name,nbt=item.nbt,count=0,head=1,stacks={}}
        byNbt[key]=v
        variants[#variants+1]=v
      end
      v.stacks[#v.stacks+1]={dev=d,slot=i,count=item.count}
      v.count=v.count+item.count
      total=total+item.count
      if item.name==stockItem then stock=stock+item.count end
    end)
    return variants,total,stock
  end
  function inv.destination(route,pipe,counts)
    assert(inv.valid(route))
    local whole = pipe.mode~='spread' and Runtime.whole(route.group.slots,function(id) return devices[id].size end)
    local stock,targets=0,{}
    if whole then
      for _,d in ipairs(route.devices) do targets[#targets+1]={dev=d} end
    end
    if counts and not whole then
      -- Keep one ordered index for the entire transaction. Empty slots are
      -- shared, not copied once per requested ID or NBT variant.
      targets.byName,targets.empty,targets.free={},{},0
    end
    if counts or not whole or (pipe.refillTo or 0)>0 then
      each(route.group,devices,function(d,i,item)
        if item and item.name==pipe.stockItem then stock=stock+item.count end
        if counts and item then counts[item.name]=(counts[item.name] or 0)+item.count end
        if not whole then
          local t={dev=d,slot=i,name=item and item.name,nbt=item and item.nbt,
            count=item and item.count or 0}
          if not counts then
            targets[#targets+1]=t
          elseif item then
            local byNbt=targets.byName[item.name] or {}
            targets.byName[item.name]=byNbt
            local key=item.nbt or false
            local list=byNbt[key] or {}
            byNbt[key]=list
            -- Number of preceding empty slots preserves spread order even
            -- across device boundaries and non-contiguous ranges.
            t.before=targets.free
            list[#list+1]=t
          else
            targets.free=targets.free+1
            targets.empty[targets.free]=t
          end
        end
      end)
    end
    return targets,stock,whole
  end
  -- Cache one decision per filter and registry ID/NBT, never a per-pipe
  -- copy of all source stacks. Detail-dependent filters fail closed.
  local selections = {}
  function inv.select(variants,pipe)
    local expr = pipe.filter or ''
    local item = ((pipe.reserve or 0)>0 or (pipe.refillTo or 0)>0) and pipe.stockItem or ''
    local cache = selections[item] or {}
    selections[item]=cache
    if cache[expr] then return cache[expr] end
    -- Use the same ID vs. real display-name decision as ordinary item pipes.
    local matches, detailed = Filter.compileItem(expr)
    local selection = {count=0}
    for _,v in ipairs(variants) do
      if item=='' or v.name==item then
        local ok
        if detailed then
          if not v.detail then
            local s=v.stacks[1]
            local dev=s.dev.dev
            local detail=inv.call(s.dev,dev.getItemDetail or dev.getItemMeta,s.slot)
            if type(detail)~='table' or detail.name~=v.name or detail.nbt~=v.nbt then
              require('sigils.safety').fault(s.dev.id,'read');error('invalid item detail')
            end
            v.detail=detail
          end
          ok=matches(v.detail)
        else
          ok=matches(v)
        end
        if ok then
          selection[#selection+1]=v
          selection.count=selection.count+v.count
        end
      end
    end
    cache[expr]=selection
    return selection
  end
  return inv
end
return Inventory
