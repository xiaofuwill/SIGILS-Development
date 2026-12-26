-- Item, fluid and package transport. Runtime budgets never enter saved pipes.
local Safety=require('sigils.safety')
local Runtime = require('sigils.slotRuntime')

local ItemDetailAndLimitCache = require('sigils.ItemDetailAndLimitCache')
local PipeModeFluid = require('sigils.pipeModes.fluid')
local Filter = require('sigils.filter')
local PipeBatcher = require('sigils.pipeBatcher')
local LOGGER = require('sigils.logging').LOGGER
local ConcurrencyPool = require('sigils.concurrencyPool')
local PeripheralCache = require('sigils.PeripheralCache')
local PackageTransport = require('sigils.packageTransport')
local Monitor = require('sigils.pipeMonitor')
local Policy = require('sigils.stockPolicy')
local Rules = require('sigils.stockRules')
local Snapshot = require('sigils.stockSnapshot')

local ITEM_PIPE_MODES = {
  natural = require('sigils.pipeModes.natural'),
  spread = require('sigils.pipeModes.spread'),
}

-- Minimum sleep time between pipe processing cycles (in seconds).
-- Overridable via the "minCycleInterval" key in sigils-config.json (default 0.05).
local DEFAULT_MIN_CYCLE_INTERVAL = 0.05 -- 1 tick = 0.05s in CC

-- Maximum number of push operations queued into one local chunk.
-- Actual simultaneous peripheral calls across all logistics paths are capped
-- globally by ConcurrencyPool (16 by default).
local MAX_PUSH_OPS_PER_CHUNK = 30

-- Track consecutive error count for backoff
local consecutiveErrors = 0
local MAX_CONSECUTIVE_ERRORS = 10
local ERROR_BACKOFF_TIME = 2 -- seconds to wait after many errors

local function getPeripheral(periphId)
  return PeripheralCache.wrap(periphId)
end

local function getInvSize(periphId)
  return PeripheralCache.getInventorySize(periphId)
end

local function invalidatePeripheralCache(periphId)
  PeripheralCache.invalidate(periphId)
end

local function isWholeInventoryGroup(group)
  return Runtime.whole(group.slots,getInvSize)
end

local function isValidFastInventoryList(list)
  if type(list) ~= 'table' then return false end
  for slotNumber, item in pairs(list) do
    if type(slotNumber) ~= 'number' or slotNumber < 1 or slotNumber % 1 ~= 0 or
       type(item) ~= 'table' or type(item.name) ~= 'string' or item.name == '' or
       type(item.count) ~= 'number' or item.count ~= item.count or
       item.count < 1 or item.count % 1 ~= 0 or
       (item.nbt ~= nil and type(item.nbt) ~= 'string') then
      return false
    end
  end
  return true
end

-- One budget per pipe per round. Never store mutable runtime state on the
-- persisted pipe. Keep the same budget through a fast -> full fallback.
local function newBudget(factory, id, pipe)
  local budget = { missing = factory.missing }
  if (pipe.limit or 0) > 0 then budget.remaining = pipe.limit end
  function budget:current()
    -- Controller commits replace pipe records. Do not continue stale work
    -- after a disable/delete/edit while a peripheral call was yielding.
    return factory.pipes[id] == pipe and pipe.enabled ~= false
  end
  function budget:active()
    if not self:current() or self.remaining == 0 or self.uncertain then return false end
    if self.generations then
      for name,generation in pairs(self.generations) do
        if self.missing[name] or PeripheralCache.getGeneration(name) ~= generation then
          Monitor.note(self,'missing'); return false
        end
      end
    end
    return true
  end
  return budget
end

-- A fast order has no target slot and may be retried against the next
-- inventory. Full orders specify a slot, fluid orders specify a fluid name.
-- Local, opt-in Atlas pacing. Never reuse a stock snapshot or infer a receipt.
-- A depot cools only after an explicit refusal of plain iron; the next
-- attempt always reads the source again. Reconnects discard the cooldown.
local drain=false
local function paceDepot(b,order,k,moved)
  local p=b.pacing
  if not p or not p.cool or not order.iron or not k:match('^create:depot_%d+$') then return false end
  local now=os.clock()
  if moved~=nil then
    p.cool[k]=moved==0 and {untilTime=now+0.5,generation=PeripheralCache.getGeneration(k)} or nil
    return false
  end
  local t=p.cool[k]
  if t and t.generation==PeripheralCache.getGeneration(k) and now<t.untilTime then
    b.stats.paced=true;Monitor.note(b,'waiting');return true
  end
  return false
end

local function executeOrders(orders, budget, fastDestination)
  local failed = false
  -- A refusal is evidence only for this destination and invocation. Never
  -- spend a skipped order's budget. Any positive receipt invalidates it.
  local rejected
  local function push(order)
    if order.limit == 0 then return end
    local sourceId = order.from.periphId
    local destId = fastDestination or order.to.periphId
    if not PeripheralCache.canReceive(destId) then Monitor.note(budget, 'blocked'); failed = true; return end
    local amount = order.limit
    if budget.remaining then amount = math.min(amount or budget.remaining, budget.remaining) end
    if budget.deviceLeft then amount = math.min(amount,budget.deviceLeft) end
    local key = order.equivalent or (budget.vaultFeed and order.vault)
    if key and rejected and rejected[key] and rejected[key][amount] then return end
    if not budget:active() or paceDepot(budget,order,destId) then return end
    local source = getPeripheral(sourceId)
    if not source then Monitor.note(budget, 'missing'); failed = true; return end
    local issued = false
    local ok, moved = pcall(ConcurrencyPool.run, function()
      if not budget:active() then return nil end
      if order.ingredient then
        -- Recipe sources are exclusively owned. Recheck after pool waits and
        -- earlier legs, before issuing a write; CC has no atomic compare/push.
        local x=source.getItemDetail(order.from.slot)
        if type(x)~='table' or type(x.name)~='string' or type(x.count)~='number' or type(x.maxCount)~='number' then
          Safety.fault(sourceId,'read');return nil
        end
        if not budget:active() or x.name~=order.ingredient or x.nbt or
            x.count~=order.limit or x.maxCount~=order.stack then return nil end
      end
      if not Safety.allowed(sourceId,destId) then return end
      -- Reserve before yielding. On an exception or invalid return value
      -- the effect is unknown, so never spend that reservation twice.
      if budget.remaining then budget.remaining = budget.remaining - amount end
      issued = true
      if order.fluidName then return source.pushFluid(destId, amount, order.fluidName) end
      if budget.targetSlot then return source.pushItems(destId, order.from.slot, amount, budget.targetSlot) end
      if fastDestination then return source.pushItems(destId, order.from.slot, amount) end
      return source.pushItems(destId, order.from.slot, amount, order.to.slot)
    end)
    local valid = ok and type(moved) == 'number' and moved >= 0 and moved % 1 == 0 and (not amount or moved <= amount)
    if valid then paceDepot(budget,order,destId,moved) end
    if issued and not valid then Safety.fault(sourceId,'unknown',destId) end
    if not issued and not ok then Safety.fault(sourceId,'read') end
    -- A controller commit may replace the record during a successful push.
    -- Keep confirmed movement on the old route, but never resume its budget.
    if issued and not order.fluidName then Monitor.receipt(budget, sourceId, destId, valid and moved or nil) end
    if valid and moved > 0 then
      Monitor.moved(budget, moved)
      if order.basin then
        local v=budget.pacing.batch[sourceId]
        if v then
          v.n=v.n-moved
          if v.n<=0 then budget.pacing.batch[sourceId]=nil end
        end
      end
      if budget.deviceLeft then
        budget.deviceLeft = budget.deviceLeft - moved
        if budget.cursor then budget.cursor.next = budget.successor end
      end
      if budget.plan then budget.plan:received(budget.routeId) end
      if budget.gap then
        budget.gap = budget.gap - moved
        if budget.gap <= 0 then budget.policy.filling = false end
      end
    end
    -- A stale revision can cancel future work, not erase an issued unknown.
    -- Any issued invalid result may have consumed items. Never retry it via
    -- another destination or full-path fallback; only an unissued cancellation
    -- is safe to treat as a normal stale-round stop.
    if not issued then failed=true; return end
    if not valid then budget.uncertain = true end
    if not budget:current() then return end
    if budget.cappedFeed and budget.stats then
      budget.stats.feedResult = not valid and 'unknown' or moved == 0 and 'zero' or
        moved < amount and 'partial' or 'accepted'
    end
    if valid then
      if moved == 0 then
        Monitor.note(budget, 'blocked')
        if key then
          rejected = rejected or {}
          rejected[key] = rejected[key] or {}
          rejected[key][amount] = true
        end
      else
        rejected = nil
      end
      if budget.remaining then budget.remaining = budget.remaining + (amount - moved) end
      if fastDestination then order.limit = order.limit - moved end
    else
      Monitor.note(budget, 'error')
      failed = true
      PeripheralCache.invalidate(sourceId)
      PeripheralCache.invalidate(destId)
    end
  end

  if budget.remaining or budget.policy or budget.container or budget.cappedFeed then
    -- Serialize just this capped pipe so partial/zero pushes free budget for
    -- the very next order. Independent pipes still run concurrently.
    local first = budget.firstOrder or 1
    for i=first,#orders do
      local order = orders[i]
      if budget.deviceLeft == 0 or budget.remaining == 0 or budget.uncertain or not budget:current() then break end
      if order.limit ~= 0 then push(order) end
      if failed and order.ingredient then break end
      if order.limit == 0 and first == i then first = i+1 end
    end
    if fastDestination and not failed then budget.firstOrder = first end
  else
    local coros = {}
    for _, order in ipairs(orders) do
      if budget.uncertain or not budget:current() then break end
      if order.limit ~= 0 then
        coros[#coros + 1] = function() push(order) end
        if #coros == MAX_PUSH_OPS_PER_CHUNK then
          parallel.waitForAll(unpack(coros))
          coros = {}
        end
      end
    end
    if #coros > 0 then parallel.waitForAll(unpack(coros)) end
  end
  return not failed
end

-- Freeze the entire route before even probing endpoint types: a wrap/size
-- call may yield. A fallback must never refresh a stale round's generations.
local function pinEndpoints(budget, source, destination)
  local generations = {}
  for _,group in ipairs({source,destination}) do
    for _,slot in Runtime.blocks(group.slots) do
      local id = slot.periphId
      generations[id] = generations[id] or PeripheralCache.getGeneration(id)
    end
  end
  budget.generations = generations
end

-- Timer-only, single whole inventories. Keep the normal timer latch, limits,
-- filtering and write accounting. Any other policy stays on Snapshot.prepare.
local function timerPair(pipe, groups, budget)
  if (pipe.intervalTicks or 0) <= 0 or (pipe.reserve or 0) ~= 0 or
      (pipe.refillTo or 0) ~= 0 or (pipe.refillBelow or 0) ~= 0 or
      pipe.itemRules or (pipe.stockItem or '') ~= '' or (pipe.mode and pipe.mode ~= 'natural') or
      (pipe.filter or '') ~= '' then return false end
  local function single(group)
    local id, size = next(group.autoFull or {})
    if not id or next(group.autoFull,id) or not budget.endpoints[id] then return end
    if Runtime.whole(group.slots,function(k) if k == id then return size end end) then return id,size end
  end
  local a,n = single(groups[pipe.from])
  local z,m = single(groups[pipe.to])
  if not a or not z or a == z then return false end
  budget.timerSizes = {[a]=n,[z]=m}
  return true
end

-- Only explicit whole basin -> vault alloy returns. Each source is decided
-- once per list, independent of scan order; a short push forces a fresh scan.
local function batchBasin(pipe,b,names,dests,from,contents)
  local p=b.pacing
  if not p or not p.batch or b.container or b.policy or b.remaining or #dests~=1 or
      dests[1]~='create:item_vault_6' or pipe.filter~='^create:andesite_alloy$' or
      (pipe.mode or 'natural')~='natural' then return end
  for _,k in ipairs(names) do
    if not k:match('^basin_%d+$') or not from.autoFull or from.autoFull[k]~=18 then return end
  end
  if not Runtime.whole(from.slots,function() return 18 end) then return end
  local now=os.clock();local hold={}
  for _,k in ipairs(names) do
    local n=0
    for i,x in pairs(contents[k]) do
      if x.name=='create:andesite_alloy' and not x.nbt and i>=10 and i<=18 then n=n+x.count end
    end
    local v=p.batch[k];local gen=PeripheralCache.getGeneration(k)
    if n==0 then p.batch[k]=nil
    else
      if not v or v.gen~=gen or n<v.n then v={at=now,last=now,gen=gen} end
      if n~=v.n then v.last=now end
      v.n=n;p.batch[k]=v
      if drain or v.release or n>=7 or now-v.at>=3 or now-v.last>=1 then v.release=true
      else hold[k]=true;b.stats.held=(b.stats.held or 0)+n end
    end
  end
  if next(hold) then Monitor.note(b,'waiting') end
  return hold
end

local function processPipeFast (pipe, groupMap, filter, budget)
  local fromGroup = groupMap[pipe.from]
  local toGroup = budget.online or groupMap[pipe.to]
  if not fromGroup or not toGroup then return end

  local sourceNames, seenSources = {}, {}
  for _, slot in Runtime.blocks(fromGroup.slots) do
    if not seenSources[slot.periphId] then
      seenSources[slot.periphId] = true
      sourceNames[#sourceNames + 1] = slot.periphId
    end
  end

  -- Collect unique destination inventories
  local destInvs = {}
  local seenDests = {}
  for _, slot in Runtime.blocks(toGroup.slots) do
    if budget.container and seenSources[slot.periphId] then Monitor.note(budget,'error'); return true end
    if not seenDests[slot.periphId] then
      seenDests[slot.periphId] = true
      table.insert(destInvs, slot.periphId)
    end
  end

  if #destInvs == 0 then return end

  -- Check if destination group covers whole inventories
  if budget.timerSizes then
    for id,n in pairs(budget.timerSizes) do
      if not budget:active() then return true end
      -- A vault can change shape in place. Only fixed-size devices may
      -- reuse the generation-bound size cache on this lane.
      local fresh = id:match('^create:item_vault_%d+$') ~= nil
      if PeripheralCache.getInventorySize(id,fresh) ~= n then Safety.fault(id,'read'); Monitor.note(budget,'error'); return true end
    end
  end
  local destIsWholeInv
  if budget.container then
    local sizes = budget.sizes or {}
    for id in pairs(budget.endpoints) do
      if not budget:active() then return true end
      local fixed = id:match('^create:depot_%d+$') or id:match('^basin_%d+$')
      sizes[id] = sizes[id] or PeripheralCache.getInventorySize(id, not fixed)
      if not sizes[id] then Safety.fault(id,'read'); Monitor.note(budget,'missing'); return true end
    end
    budget.sizes = sizes
    destIsWholeInv = Runtime.whole(toGroup.slots,function(id) return sizes[id] end)
  else
    destIsWholeInv = budget.lists or budget.timerSizes or isWholeInventoryGroup(toGroup)
  end
  if not destIsWholeInv and not budget.container then
    return false  -- signal caller to fall back to full path
  end

  -- A refusal is local to one whole physical target. Only vault slots can
  -- be interchangeable; never infer that a different vault also refused.
  local feed = #sourceNames > 0 and #destInvs > 0
  for _,id in ipairs(sourceNames) do
    if not id:match('^create:item_vault_%d+$') then feed=false; break end
  end
  for _,id in ipairs(destInvs) do
    if not (id:match('^create:depot_%d+$') or id:match('^basin_%d+$')) then feed=false; break end
  end
  local aggregate = #sourceNames > 1 or #destInvs > 1
  local reservedFeed = budget.lists and ((pipe.reserve or 0) > 0 or aggregate) and not budget.gap
  if feed and destIsWholeInv and (budget.container or
      budget.remaining and (not budget.policy or budget.timerSizes or reservedFeed)) then
    budget.cappedFeed = true
  end

  -- Aggregate returns share one destination. Keep the global I/O semaphore,
  -- but never replay an uncertain chunk through a full-path fallback.
  if #sourceNames > 1 then budget.aggregateReturn = true end
  local sourceContents = budget.lists or {}
  local listCoros = {}
  local listFailed = false
  for _, sourceName in ipairs(sourceNames) do
    local source = getPeripheral(sourceName)
    if sourceContents[sourceName] then
      -- Already read this inventory for stock control.
    elseif source then
      table.insert(listCoros, function()
        local ok, contents = pcall(function()
          return ConcurrencyPool.run(function() return source.list() end)
        end)
        if ok and isValidFastInventoryList(contents) then
          sourceContents[sourceName] = contents
        else
          Monitor.note(budget, 'error')
          listFailed = true
          Safety.fault(sourceName,'read')
          PeripheralCache.invalidate(sourceName)
        end
      end)
    else
      Monitor.note(budget, 'missing')
      listFailed = true
    end
  end

  if #listCoros > 0 then
    parallel.waitForAll(unpack(listCoros))
  end
  if not budget:active() then return true end
  if listFailed then return false end
  if budget.container or budget.timerSizes then
    local checked = budget.sizes or budget.timerSizes
    for id,items in pairs(sourceContents) do
      for slot,item in pairs(items) do
        if slot > checked[id] or item.count > 2147483647 then Safety.fault(id,'read'); Monitor.note(budget,'error'); return true end
      end
    end
  end

  -- Source group order, not hash-table or asynchronous list completion order.
  local cool=budget.pacing and budget.pacing.cool and not budget.policy and feed
    and (pipe.filter or '')=='' and not pipe.skipOffline and budget.remaining
    and (destIsWholeInv or (budget.container and Runtime.whole(toGroup.slots,function() return 1 end)))
  local hold=batchBasin(pipe,budget,sourceNames,destInvs,fromGroup,sourceContents)
  local pendingItems, occupied = {}, false
  for _, slot in Runtime.iter(fromGroup.slots) do
    local item = sourceContents[slot.periphId][slot.slot]
    if item then occupied = true end
    if budget.container and slot.slot> budget.sizes[slot.periphId] then Monitor.note(budget,'error'); return true end
    if item and (not budget.item or item.name == budget.item) then
      local accepted
      if budget.detail then -- actual tags, NBT or package address required
        if not budget:active() then return true end
        local source = getPeripheral(slot.periphId)
        local detail = ConcurrencyPool.run(function() return (source.getItemDetail or source.getItemMeta)(slot.slot) end)
        assert(detail and detail.name == item.name and detail.nbt == item.nbt)
        accepted = filter(detail)
      else accepted = filter(item) end
      if accepted and not (hold and hold[slot.periphId] and slot.slot>=10 and not item.nbt and item.name=='create:andesite_alloy') then
        local key
        if budget.cappedFeed and item.nbt == nil then key = slot.periphId .. '/' .. item.name end
        pendingItems[#pendingItems + 1] = {from=slot,limit=item.count,equivalent=key,
          basin=hold and slot.slot>=10 and slot.slot<=18 and item.name=='create:andesite_alloy' and not item.nbt,
          iron=cool and not item.nbt and item.name=='minecraft:iron_ingot' and slot.periphId=='create:item_vault_1'}
      end
    end
  end

  if #pendingItems == 0 and #sourceNames > 0 and not (hold and next(hold)) then
    Monitor.note(budget, occupied and 'filtered' or 'empty')
  end

  -- A full destination must not block later ones. Reuse the same budget
  -- and the per-slot remainder for every destination and chunk.
  local handled, first, ranges = true, 1
  if budget.container then
    if pipe.rotate ~= false and budget.plan then
      budget.cursor = budget.plan:cursor(budget.routeId,pipe,destInvs)
      first = budget.cursor.next
    end
    if not destIsWholeInv then
      -- Preserve declared slots, including interleaved segments of one device.
      -- Never send an unnumbered push to a partially owned inventory.
      ranges = {}
      for _,slot in Runtime.iter(toGroup.slots) do
        local id,n = slot.periphId,slot.slot
        if n > budget.sizes[id] then Monitor.note(budget,'error'); return true end
        local list = ranges[id] or {}; ranges[id] = list
        local last = list[#list]
        if last and last[2]+1 == n then last[2]=n else list[#list+1]={n,n} end
      end
    end
  end
  for offset=0,#destInvs-1 do
    if (budget.firstOrder or 1)>#pendingItems or not budget:active() then break end
    local index = (first+offset-1)%#destInvs+1
    local destName = destInvs[index]
    if budget.container then
      budget.deviceLeft = pipe.perContainerLimit
      budget.successor = index%#destInvs+1
    end
    if ranges then
      for _,range in ipairs(ranges[destName]) do
        for slot=range[1],range[2] do
          if budget.deviceLeft == 0 or (budget.firstOrder or 1)>#pendingItems or not budget:active() then break end
          budget.targetSlot = slot
          if not executeOrders(pendingItems,budget,destName) then return false end
        end
      end
    elseif not executeOrders(pendingItems,budget,destName) then handled = false end
  end
  return handled
end

local function processFluidPipe (pipe, groupMap, missingPeriphs, budget)
  local filter = Filter.getFilterFn(pipe.filter)

  local ok, transferOrders = pcall(
    function ()
      return PipeModeFluid.getTransferOrders(groupMap[pipe.from], groupMap[pipe.to], missingPeriphs, filter, budget)
    end
  )

  if ok then
    executeOrders(transferOrders, budget)
    Monitor.finish(budget)
  else
    Monitor.note(budget, 'error')
    LOGGER:warn("pipe.lua#processFluidPipe() caught error " .. tostring(transferOrders))
  end
end

local function processPipeFull (pipe, groupMap, inventoryInfo, budget)
  local matches = budget.matches
  local occupied, matched = false, false
  -- Modes already evaluate this predicate for each occupied source slot.
  local function filter(item)
    occupied = true
    local accepted = (not budget.item or item.name == budget.item) and matches(item)
    if accepted then matched = true end
    return accepted
  end

  local ok, transferOrders = pcall(
    function ()
      local pipeMode = ITEM_PIPE_MODES[pipe.mode] or ITEM_PIPE_MODES["natural"]
      return pipeMode.getTransferOrders(groupMap[pipe.from], groupMap[pipe.to], inventoryInfo, filter, budget.remaining)
    end
  )

  if ok then
    if #transferOrders == 0 then
      -- Never traverse slots or the batch failure map to diagnose a route.
      -- If multiple reads failed and attribution is unclear, stay idle.
      local failed = inventoryInfo.unavailablePeriphs
      local id = next(failed)
      if id and budget.endpoints[id] then Monitor.note(budget, 'error')
      elseif id and next(failed, id) then Monitor.note(budget, 'idle')
      elseif matched then Monitor.note(budget, 'blocked')
      elseif occupied then Monitor.note(budget, 'filtered')
      elseif Runtime.any(groupMap[pipe.from].slots) then Monitor.note(budget, 'empty') end
    end
    executeOrders(transferOrders, budget)
    Monitor.finish(budget)
  else
    Monitor.note(budget, 'error')
    LOGGER:warn("pipe.lua#processPipe() caught error " .. tostring(transferOrders))
  end
end

-- Only proven whole vanilla barrel pairs enter this lane. Never share a
-- mutable detail cache or a runner between concurrent snapshots. The graph
-- already serializes physical conflicts, even across distinct group IDs.
local function wholeBarrel(group)
  if not group.autoFull or group.fluid then return nil end
  local id, n = next(group.autoFull)
  if type(id) ~= 'string' or not id:match('^minecraft:barrel_%d+$') or n ~= 27 or next(group.autoFull,id) then return nil end
  if Runtime.whole(group.slots,function(name) if name == id then return 27 end end) then return id end
end

local function isolatedStock(pipe, groups, budget)
  if pipe.mode and pipe.mode ~= 'natural' or (pipe.filter or '') ~= '' then return false end
  local a,z = wholeBarrel(groups[pipe.from]),wholeBarrel(groups[pipe.to])
  if not a or not z or a == z or not budget.endpoints[a] or not budget.endpoints[z] then return false end
  return true
end

local function runStock(pipe, groups, info, budget)
  if not budget:active() then return end
  if budget.lists then
    processPipeFast(pipe,groups,budget.matches,budget)
  else
    processPipeFull(pipe,groups,info,budget)
  end
end

-- Project only known absent targets. Never reinterpret an unread source or
-- use a partial view for a reserve/refill decision. No saved group is edited.
local function onlineTarget(p, groups, missing)
  local target = groups[p.to]
  if not p.skipOffline or (p.reserve or 0)>0 or (p.refillTo or 0)>0 or (p.refillBelow or 0)>0 then return target end
  local slots = target.slots
  local kept = {}
  for _,s in ipairs(slots.runs or slots) do
    if not missing[s[1] or s.periphId] then kept[#kept+1]=s end
  end
  if #kept == #(slots.runs or slots) then return target end
  return {slots=slots.runs and {runs=kept} or kept}
end

local function processBatch (batchedPipeIds, factory, inventoryInfo, revision, plan, pacing)
  local itemPipesFull = {}  -- Pipes that need full getItemDetail path
  local itemPipesFast = {}  -- Pipes that can use the fast path
  local itemPipesPackage = {} -- Create 6.0.8 package endpoints use dedicated APIs
  local pipeCoros, budgets = {}, {}

  for _, pipeId in ipairs(batchedPipeIds) do
    if Policy.revision(factory.pipes) ~= revision then return end
    local pipe = factory.pipes[pipeId]
    if pipe and pipe.enabled ~= false and (pipe.recipeId or '')=='' then
      local budget = newBudget(factory, pipeId, pipe)
      budgets[pipe] = budget
      if factory.groups[pipe.from] and factory.groups[pipe.to] then
        local fluid = factory.groups[pipe.from].fluid
        if pipe.mode=='container' and pipe.skipOffline then
          budget.online=onlineTarget(pipe,factory.groups,factory.missing)
          if not Runtime.any(budget.online.slots) then budget.missingEndpoint=true end
        end
        local src,dst = factory.groups[pipe.from],budget.online or factory.groups[pipe.to]
        pinEndpoints(budget,src,dst)
        local packageRoute = not fluid and PackageTransport.isApplicable(src,dst,budget)
        local unit = fluid and 'fluid' or packageRoute and 'package' or 'item'
        if unit == 'item' then
          budget.plan, budget.routeId = plan, pipeId
          budget.matches, budget.detail = Filter.compileItem(pipe.filter)
        end
        budget.stats = Monitor.begin(factory, pipeId, pipe, unit, budget.missingEndpoint)
        budget.stats.held,budget.stats.paced=nil,nil
        if pacing and unit=='item' then
          local memo=pacing.rows[pipe]
          if not memo then
            memo={cool=pacing.cool and {} or nil,batch=pacing.batch and {} or nil}
            pacing.rows[pipe]=memo
          end
          budget.pacing=memo
        end
        budget.stats.starRank = plan and plan.starRank and plan:starRank(pipeId) or nil
        if budget.missingEndpoint then Monitor.note(budget, 'missing') end
        if pipe.mode == 'container' then
          -- Never fall through to natural, package or fluid transport, even
          -- on an incomplete read or indeterminate peripheral receipt.
          if unit ~= 'item' or not Rules.validateRoute(pipe,factory.groups) then
            Monitor.note(budget,'error')
          elseif not budget.missingEndpoint then
            budget.container = true
            if Policy.configured(pipe) then budget.policy = Policy.start(pipe,os.clock()) end
            if Policy.configured(pipe) and not budget.policy then Monitor.note(budget,'waiting')
            elseif (pipe.reserve or 0)>0 or (pipe.refillTo or 0)>0 then
              local ok,ready = pcall(Snapshot.prepare,pipe,factory.groups,inventoryInfo,budget,true)
              if not ok then Monitor.note(budget,'error')
              elseif ready then table.insert(itemPipesFast,pipe) end
            else table.insert(itemPipesFast,pipe) end
          end
        elseif Policy.configured(pipe) then
          if not Rules.validate(pipe) or fluid or factory.groups[pipe.to].fluid or packageRoute then
            Monitor.note(budget,'error')
          elseif not budget.missingEndpoint then
            budget.policy = Policy.start(pipe, os.clock())
            if not budget.policy then
              local last = budget.stats.state
              if last ~= 'error' and last ~= 'satisfied' and last ~= 'reserved' then
                Monitor.note(budget,'waiting')
              end
            else
              local groups = factory.groups
              if timerPair(pipe,groups,budget) then
                table.insert(itemPipesFast,pipe)
              elseif isolatedStock(pipe,groups,budget) then
                table.insert(pipeCoros,function()
                  if not budget:active() then return end
                  local ok = pcall(function()
                    local runner = require('sigils.concurrent').create_runner(2)
                    local info = ItemDetailAndLimitCache.new(budget.missing,nil,runner)
                    if Snapshot.prepare(pipe,groups,info,budget,true) then
                      runStock(pipe,groups,info,budget)
                    end
                  end)
                  if not ok then Monitor.note(budget,'error') end
                  Monitor.finish(budget)
                end)
              else
                -- Precise slot/complex routes keep the shared, serial detail runner.
                local ok, ready = pcall(Snapshot.prepare,pipe,groups,inventoryInfo,budget,not budget.detail)
                if not ok then Monitor.note(budget,'error')
                elseif ready then
                  table.insert(pipeCoros,function()
                    local success = pcall(runStock,pipe,groups,inventoryInfo,budget)
                    if not success then Monitor.note(budget,'error') end
                    Monitor.finish(budget)
                  end)
                end
              end
            end
          end
        elseif fluid then
          table.insert(pipeCoros, function ()
            if budget:active() then processFluidPipe(pipe, factory.groups, factory.missing, budget) end
          end)
        elseif packageRoute then
          table.insert(itemPipesPackage, pipe)
        else
          -- Decide whether to use fast path:
          -- - natural mode (spread mode needs precise slot allocation)
          -- - list alone proves every filter term
          -- - destination group is whole inventories (pushItems won't misroute)
          local useFastPath = (pipe.mode == nil or pipe.mode == "natural") and
                              not budget.detail and
                              isWholeInventoryGroup(factory.groups[pipe.to])

          if useFastPath then
            table.insert(itemPipesFast, pipe)
          else
            table.insert(itemPipesFull, pipe)
          end
        end
      end
    end
  end

  -- Create package peripherals in 6.0.8 are not ordinary inventories. Route
  -- them through pushPackage/pullPackage before either generic transfer path.
  for _, pipe in ipairs(itemPipesPackage) do
    table.insert(pipeCoros, function()
      if not budgets[pipe]:active() then return end
      local ok, err = pcall(PackageTransport.process, pipe, factory.groups, budgets[pipe])
      Monitor.finish(budgets[pipe])
      if not ok then
        Monitor.note(budgets[pipe], 'error')
        LOGGER:warn('Create package transfer failed for pipe ' .. tostring(pipe.id) .. ': ' .. tostring(err))
      end
    end)
  end

  -- Process fast-path pipes. Failed fast-path reads/pushes are queued for a
  -- full-path re-read after this batch finishes, avoiding concurrent mutation
  -- of the shared inventoryInfo cache.
  local fastFallbackPipes = {}
  for _, pipe in ipairs(itemPipesFast) do
    table.insert(pipeCoros, function()
      local budget = budgets[pipe]
      if not budget:active() then return end
      local ok, handled = pcall(processPipeFast, pipe, factory.groups, budget.matches, budget)
      Monitor.finish(budget)
      if not ok then
        Monitor.note(budget, 'error')
        LOGGER:warn('Fast path failed for pipe ' .. tostring(pipe.id) .. ': ' .. tostring(handled))
      end
      if (not ok or not handled) and budget:active() then
        if budget.timerSizes or budget.container or budget.cappedFeed or budget.aggregateReturn then Monitor.note(budget,'error')
        else table.insert(fastFallbackPipes, pipe) end
      end
    end)
  end

  -- Process full-path pipes (need inventoryInfo fulfillment)
  if #itemPipesFull > 0 then
    inventoryInfo:FulfillPipes(itemPipesFull, factory.groups)
    for _, pipe in ipairs(itemPipesFull) do
      table.insert(pipeCoros, function ()
        if budgets[pipe]:active() then processPipeFull(pipe, factory.groups, inventoryInfo, budgets[pipe]) end
      end)
    end
  end

  if #pipeCoros > 0 then
    parallel.waitForAll(unpack(pipeCoros))
  end

  if #fastFallbackPipes > 0 then
    inventoryInfo:FulfillPipes(fastFallbackPipes, factory.groups)
    local fallbackCoros = {}
    for _, pipe in ipairs(fastFallbackPipes) do
      table.insert(fallbackCoros, function()
        if not budgets[pipe]:active() then return end
        local ok, err = pcall(processPipeFull, pipe, factory.groups, inventoryInfo, budgets[pipe])
        if not ok then
          Monitor.note(budgets[pipe], 'error')
          LOGGER:warn('Full-path fallback failed for pipe ' .. tostring(pipe.id) .. ': ' .. tostring(err))
        end
      end)
    end
    if #fallbackCoros > 0 then
      parallel.waitForAll(unpack(fallbackCoros))
    end
  end
end

local function processAllPipesForever (factory, minCycleInterval, starFair, options)
  local pacing
  if options and (options.depotPace==true or options.basinBatch==true) then
    pacing={cool=options.depotPace==true,batch=options.basinBatch==true,rows=setmetatable({},{__mode='k'})}
  end
  local lease=Safety.epoch()
  local inventoryInfo = ItemDetailAndLimitCache.new(factory.missing)

  local minCycleInterval = minCycleInterval or DEFAULT_MIN_CYCLE_INTERVAL

  -- Cached batch results to avoid recalculating every cycle
  local recipes = {}
  local cachedPlan = nil
  local cachedInputs = nil
  local cycleCount = 0

  -- Controller commits preserve map identity. A policy revision also
  -- covers eligibility edits and distribution membership changes.
  local function slots(groupId)
    return factory.groups[groupId] and factory.groups[groupId].slots
  end

  local function scheduleUnchanged()
    if not cachedInputs or cachedInputs.map ~= factory.pipes or
        cachedInputs.revision ~= Policy.revision(factory.pipes) then return false end
    local count = 0
    for id, pipe in pairs(factory.pipes) do
      if pipe.enabled ~= false then
        local prev = cachedInputs.pipes[id]
        if not prev or prev.priority ~= pipe.priority or prev.from ~= pipe.from or prev.to ~= pipe.to or
            prev.source ~= slots(pipe.from) or prev.destination ~= slots(pipe.to) then
          return false
        end
        count = count + 1
      end
    end
    return count == cachedInputs.count
  end

  local function getBatches()
    local ok, batches, plan = pcall(function()
      local schedule = cachedPlan
      if not schedule or not scheduleUnchanged() then
        schedule = PipeBatcher.compile(factory, cachedPlan, starFair == true)
      end
      return schedule:batches(), schedule
    end)
    if ok and plan == cachedPlan then return batches, plan end
    if ok then
      cachedPlan = plan
      cachedInputs = { count = 0, pipes = {}, map = factory.pipes,
        revision = Policy.revision(factory.pipes) }
      for id, pipe in pairs(factory.pipes) do
        if pipe.enabled ~= false then
          cachedInputs.pipes[id] = { priority = pipe.priority, from = pipe.from, to = pipe.to,
            source = slots(pipe.from), destination = slots(pipe.to) }
          cachedInputs.count = cachedInputs.count + 1
        end
      end
      return batches, plan
    else
      cachedPlan, cachedInputs = nil, nil
      LOGGER:warn("pipe.lua: Failed to batch pipes: " .. tostring(batches))
      -- Never race contenders when graph construction fails.
      local fallback = {}
      for _, id in ipairs(PipeBatcher.orderedPipeIds(factory)) do
        fallback[#fallback + 1] = { id }
      end
      return fallback
    end
  end

  while true do
    local cycleStart = os.clock()
    if lease~=Safety.epoch() then
      lease=Safety.epoch();recipes={};cachedPlan=nil;cachedInputs=nil
      if pacing then pacing.rows=setmetatable({},{__mode='k'}) end
      inventoryInfo=ItemDetailAndLimitCache.new(factory.missing)
      for _,p in pairs(factory.pipes) do Policy.reset(p) end
    end
    cycleCount = cycleCount + 1

    -- Update missing periphs in cache periodically
    if cycleCount % 60 == 0 then -- every ~3 seconds at 0.05s/cycle
      inventoryInfo:updateMissingPeriphs(factory.missing)
      -- Also invalidate peripheral cache for missing devices
      for periphId, _ in pairs(factory.missing) do
        invalidatePeripheralCache(periphId)
      end
    end

    local entered=Safety.enter(factory,lease)
    local ok, err = pcall(function ()
      if not entered then return end
      for _,pipe in pairs(factory.pipes) do
        if pipe.enabled == false or not Policy.configured(pipe) then Policy.reset(pipe) end
      end
      local pipes = factory.pipes
      local revision = Policy.revision(pipes)
      local batches, plan = getBatches()
      local distributions = factory.distributions
      local owners, seen = {}, {}
      local grouped, ran = {}, {}
      for id,p in pairs(pipes) do
        local key=p.recipeId
        if key and key~='' then
          grouped[key]=grouped[key] or {}
          table.insert(grouped[key],id)
        end
      end
      for k in pairs(recipes) do if not grouped[k] then recipes[k]=nil end end
      if distributions then require('sigils.distribution').prune(factory) end
      -- Mask every member, even in paused groups and the serial graph fallback.
      -- A group is a barrier at the first enabled member in its priority tier:
      -- no independent operation can race any of its source/destination devices.
      for id, group in pairs(distributions or {}) do
        for _, member in ipairs(group.members) do owners[member.pipeId] = id end
      end
      local function current()
        return factory.pipes == pipes and factory.distributions == distributions and
          Policy.revision(pipes) == revision
      end

      local sinceYield = 0
      for _, batchedPipeIds in ipairs(batches) do
        if not current() then break end
        local ordinary, ranGroup = {}, false
        for _, pipeId in ipairs(batchedPipeIds) do
          local id = owners[pipeId]
          local pipe=pipes[pipeId]
          local key=pipe and pipe.recipeId
          if key and key~='' then
            if not ran[key] and current() then
              ran[key],ranGroup=true,true
              Safety.clear()
              if Safety.bind(factory,grouped[key]) then
                recipes[key]=recipes[key] or {}
                require('sigils.recipe').run(factory,grouped[key],recipes[key],current,owners,
                  newBudget,onlineTarget,isValidFastInventoryList,executeOrders)
              end
            end
          elseif not id and pipe and pipe.itemRules~=nil then
            -- Serialize shared inventoryInfo reads and never fall through to
            -- unguarded stock/fast paths, including on a graph fallback.
            ranGroup=true
            Safety.clear()
            if Safety.bind(factory,{pipeId}) then
              local success,reason=require('sigils.itemSchedule').run(factory,pipeId,pipe,inventoryInfo,current)
              if success==false then LOGGER:warn('Item schedule '..pipeId..': '..tostring(reason)) end
            end
          elseif not id then ordinary[#ordinary + 1] = pipeId
          elseif not seen[id] and current() then
            seen[id] = true
            local group = distributions[id]
            Safety.clear()
            -- Keep owners and the allocator's row indices intact. Only an
            -- explicitly disabled pipe is exempt from the safety checks.
            local bind = {}
            for _,member in ipairs(group.members) do
              local p = pipes[member.pipeId]
              if not p or p.enabled ~= false then bind[#bind+1] = member end
            end
            if group.enabled and #bind > 0 and Safety.bind(factory,bind,group.intervalTicks) then
              ranGroup = true
              require('sigils.distribution').run(factory, id, group, inventoryInfo, current)
            end
          end
        end
        if #ordinary > 0 and current() then
          Safety.clear()
          local ready={}
          for _,id in ipairs(ordinary) do
            if Safety.bind(factory,{id}) then ready[#ready+1]=id end
          end
          if #ready>0 then processBatch(ready,factory,inventoryInfo,revision,plan,pacing) end
        end
        -- Single sinks create long chains of singleton batches. The physical
        -- calls already yield. Bound extra event waits without overlapping
        -- any conflicting writes or changing the order within a tier.
        sinceYield = sinceYield + #ordinary
        if ranGroup or sinceYield >= 8 then
          sinceYield = 0
          coroutine.yield()
        end
      end
    end)

    if entered then Safety.leave(ok) end
    if not ok then
      consecutiveErrors = consecutiveErrors + 1
      LOGGER:warn("pipe.lua#processAllPipesForever() caught error " .. tostring(err))

      -- If we've had many consecutive errors, back off to avoid log spam and CPU waste
      if consecutiveErrors >= MAX_CONSECUTIVE_ERRORS then
        LOGGER:warn("pipe.lua: Too many consecutive errors (" .. consecutiveErrors .. "), backing off for " .. ERROR_BACKOFF_TIME .. "s")
        os.sleep(ERROR_BACKOFF_TIME)
        consecutiveErrors = 0
        -- Invalidate cache in case the error was cache-related
        cachedPlan = nil
        cachedInputs = nil
      end
    else
      -- Reset error counter on success
      if consecutiveErrors > 0 then
        consecutiveErrors = 0
      end
    end

    -- Rate limiting: ensure we don't spin too fast
    local cycleElapsed = os.clock() - cycleStart
    if cycleElapsed < minCycleInterval then
      os.sleep(minCycleInterval - cycleElapsed)
    else
      -- Still yield to let other coroutines run
      coroutine.yield()
    end
  end
end

return {
  setDrain = function(on) drain=on==true end,
  processAllPipesForever = processAllPipesForever,
}
