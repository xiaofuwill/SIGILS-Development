local Runtime = require('sigils.slotRuntime')
--- pipe.lua: Functions for making pipes in the factory actually
--- transfer items

---A data structure for a Pipe matching `/server/src/types/core-types.ts#Pipe`
---@class Pipe
---@field enabled? boolean Defaults to true.
---@field priority? integer Higher runs first, default 0.
---@field limit? integer Aggregate items, mB or packages per cycle. Zero or absent is unlimited.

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

---Use the shared peripheral cache so every logistics path observes the same
---wrapper lifetime, inventory-size TTL, and attach/detach invalidation.
local function getPeripheral(periphId)
  return PeripheralCache.wrap(periphId)
end

local function getInvSize(periphId)
  return PeripheralCache.getInventorySize(periphId)
end

local function invalidatePeripheralCache(periphId)
  PeripheralCache.invalidate(periphId)
end

---Check if a filter can be evaluated using only list() results
---(i.e., plain name-based matching, no tags / NBT / mod / item-id data)
---If true, we can skip the expensive getItemDetail calls entirely
---@param filterString string|nil The pipe filter string
---@return boolean canUseFastPath True if fast path is usable
local function canUseFastPath(filterString)
  if filterString == nil or filterString == '' then return true end

  -- Fast path is only usable for simple name/NBT filters
  -- Complex filters (@mod, $tag, ~nbt) need getItemDetail
  local simpleFilter = string.lower(string.gsub(filterString, '%s', ''))

  -- Check each OR-separated fragment
  for orFragment in string.gmatch(simpleFilter, '[^|]+') do
    -- Check each AND-separated fragment within the OR group
    for andFragment in string.gmatch(orFragment, '[%S]+') do
      -- Strip leading ! if present (negation)
      local fragment = andFragment
      if string.sub(fragment, 1, 1) == '!' then
        fragment = string.sub(fragment, 2)
      end

      -- These prefixes require getItemDetail:
      -- @ = mod name, $ = tags, ~ = NBT hash, & = item ID (let's be conservative)
      -- # / addr: = package address (requires Create's package object from getItemDetail)
      if string.find(fragment, '^@') or
         string.find(fragment, '^%$') or
         string.find(fragment, '^~') or
         string.find(fragment, '^&') or
         string.find(fragment, '^#') or
         string.find(fragment, '^addr:') then
        return false
      end

      -- Plain text filter: matched against item.name (e.g. "create:package")
      -- plus a humanized guess (underscores -> spaces) via fastFilterMatch.
    end
  end

  return true
end

---Check if a group covers entire inventories (all slots of each inventory in the group)
---If true, fast path is safe. If false, items might end up in wrong slots.
---@param group Group Group to check
---@return boolean isWholeInv True if group covers all slots of its inventories
local function isWholeInventoryGroup(group)
  return Runtime.whole(group.slots,getInvSize)
end

---Match a list() item against a pipe filter using only name data.
---Primary match is against the registry name (e.g. "minecraft:copper_ingot"),
---with a fallback to a humanized guess ("copper ingot") so plain English
---keyword filters keep working on the fast path without getItemDetail.
---@param filter function Filter function returned by Filter.getFilterFn
---@param item table list() entry {name, nbt, count}
---@return boolean matches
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

local function fastFilterMatch (filter, item)
  local filterItem = {
    name = item.name,
    nbt = item.nbt,
    count = item.count,
    displayName = item.name,
    tags = {},
  }

  if filter(filterItem) then
    return true
  end

  local guessedName = string.gsub(item.name, '_', ' ')
  if guessedName ~= item.name then
    filterItem.displayName = guessedName
    if filter(filterItem) then
      return true
    end
  end

  return false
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
local function executeOrders(orders, budget, fastDestination)
  local failed = false
  local function push(order)
    if not budget:active() or order.limit == 0 then return end
    local sourceId = order.from.periphId
    local destId = fastDestination or order.to.periphId
    local source = getPeripheral(sourceId)
    if not source then Monitor.note(budget, 'missing'); failed = true; return end
    local amount = order.limit
    if budget.remaining then amount = math.min(amount or budget.remaining, budget.remaining) end
    local ok, moved = pcall(ConcurrencyPool.run, function()
      if not budget:active() then return nil end
      -- Reserve before yielding. On an exception or invalid return value
      -- the effect is unknown, so never spend that reservation twice.
      if budget.remaining then budget.remaining = budget.remaining - amount end
      if order.fluidName then return source.pushFluid(destId, amount, order.fluidName) end
      if fastDestination then return source.pushItems(destId, order.from.slot, amount) end
      return source.pushItems(destId, order.from.slot, amount, order.to.slot)
    end)
    local valid = ok and type(moved) == 'number' and moved >= 0 and moved % 1 == 0 and (not amount or moved <= amount)
    -- A controller commit may replace the record during a successful push.
    -- Keep confirmed movement on the old route, but never resume its budget.
    if valid and moved > 0 then
      Monitor.moved(budget, moved)
      if budget.gap then
        budget.gap = budget.gap - moved
        if budget.gap <= 0 then budget.policy.filling = false end
      end
    end
    if not budget:current() then return end
    if valid then
      if moved == 0 then Monitor.note(budget, 'blocked') end
      if budget.remaining then budget.remaining = budget.remaining + (amount - moved) end
      if fastDestination then order.limit = order.limit - moved end
    else
      Monitor.note(budget, 'error')
      failed = true
      if budget.policy then budget.uncertain = true end
      PeripheralCache.invalidate(sourceId)
      PeripheralCache.invalidate(destId)
    end
  end

  if budget.remaining or budget.policy then
    -- Serialize just this capped pipe so partial/zero pushes free budget for
    -- the very next order. Independent pipes still run concurrently.
    for _, order in ipairs(orders) do
      if not budget:active() then break end
      push(order)
    end
  else
    local coros = {}
    for _, order in ipairs(orders) do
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

---Fast path item transfer - uses only list() and pushItems, no getItemDetail
---Much faster for unstackable items (packages, buckets, tools, etc.)
---and for simple name-based filters with whole-inventory groups
---Optimized for parallel transfers in one-to-many and many-to-one scenarios
---@param pipe Pipe Pipe to transfer items across
---@param groupMap table<string, Group> A table mapping Group IDs to Groups
---@param filter function Filter function for list-level filtering
local function processPipeFast (pipe, groupMap, filter, budget)
  local fromGroup = groupMap[pipe.from]
  local toGroup = groupMap[pipe.to]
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
    if not seenDests[slot.periphId] then
      seenDests[slot.periphId] = true
      table.insert(destInvs, slot.periphId)
    end
  end

  if #destInvs == 0 then return end

  -- Check if destination group covers whole inventories
  local destIsWholeInv = budget.lists or isWholeInventoryGroup(toGroup)
  if not destIsWholeInv then
    return false  -- signal caller to fall back to full path
  end

  -- Step 1: Parallel list() on all source inventories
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
  if listFailed then return false end

  -- Source group order, not hash-table or asynchronous list completion order.
  local pendingItems, occupied = {}, false
  for _, slot in Runtime.iter(fromGroup.slots) do
    local item = sourceContents[slot.periphId][slot.slot]
    if item then occupied = true end
    if item and (not budget.item or item.name == budget.item) and fastFilterMatch(filter, item) then
      pendingItems[#pendingItems + 1] = { from = slot, limit = item.count }
    end
  end

  if #pendingItems == 0 and #sourceNames > 0 then
    Monitor.note(budget, occupied and 'filtered' or 'empty')
  end

  -- A full destination must not block later ones. Reuse the same budget
  -- and the per-slot remainder for every destination and chunk.
  local handled = true
  for _, destName in ipairs(destInvs) do
    if not budget:active() then break end
    if not executeOrders(pendingItems, budget, destName) then handled = false end
  end
  return handled
end

---Transfer fluids across a single fluid pipe
---@param pipe Pipe Pipe to transfer fluids across
---@param groupMap table<string, Group> A table mapping Group IDs to Groups
---@param missingPeriphs table Set of missing peripheral IDs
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

---Transfer items across a single item pipe using the full (slow) path
---with getItemDetail and transfer order computation
---@param pipe Pipe Pipe to transfer items across
---@param groupMap table<string, Group> A table mapping Group IDs to Groups
---@param inventoryInfo ItemDetailAndLimitCache Item detail and limit cache for entire network
local function processPipeFull (pipe, groupMap, inventoryInfo, budget)
  local matches = Filter.getFilterFn(pipe.filter)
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

---Process all pipes for one batch
---@param batchedPipeIds string[] List of pipe IDs in this batch
---@param factory Factory The factory data structure
---@param inventoryInfo ItemDetailAndLimitCache Item detail and limit cache
local function processBatch (batchedPipeIds, factory, inventoryInfo, revision)
  local itemPipesFull = {}  -- Pipes that need full getItemDetail path
  local itemPipesFast = {}  -- Pipes that can use the fast path
  local itemPipesPackage = {} -- Create 6.0.8 package endpoints use dedicated APIs
  local pipeCoros, budgets = {}, {}

  for _, pipeId in ipairs(batchedPipeIds) do
    if Policy.revision(factory.pipes) ~= revision then return end
    local pipe = factory.pipes[pipeId]
    if pipe and pipe.enabled ~= false then
      local budget = newBudget(factory, pipeId, pipe)
      budgets[pipe] = budget
      if factory.groups[pipe.from] and factory.groups[pipe.to] then
        local fluid = factory.groups[pipe.from].fluid
        local packageRoute = not fluid and PackageTransport.isApplicable(factory.groups[pipe.from], factory.groups[pipe.to], budget)
        local unit = fluid and 'fluid' or packageRoute and 'package' or 'item'
        budget.stats = Monitor.begin(factory, pipeId, pipe, unit, budget.missingEndpoint)
        if budget.missingEndpoint then Monitor.note(budget, 'missing') end
        if Policy.configured(pipe) then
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
              -- The shared detail runner is non-reentrant. Prepare snapshots
              -- before launching independent writes, never in the fallback list.
              local ok, ready = pcall(Snapshot.prepare,pipe,factory.groups,inventoryInfo,budget,canUseFastPath(pipe.filter))
              if not ok then Monitor.note(budget,'error')
              elseif ready then
                table.insert(pipeCoros,function()
                  if not budget:active() then return end
                  local success = pcall(function()
                    if budget.lists then
                      processPipeFast(pipe,factory.groups,Filter.getFilterFn(pipe.filter),budget)
                    else
                      processPipeFull(pipe,factory.groups,inventoryInfo,budget)
                    end
                  end)
                  if not success then Monitor.note(budget,'error') end
                  Monitor.finish(budget)
                end)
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
          -- - simple filter (no @/$/~/&/#/addr: prefixes)
          -- - destination group is whole inventories (pushItems won't misroute)
          local useFastPath = (pipe.mode == nil or pipe.mode == "natural") and
                              canUseFastPath(pipe.filter) and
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
    local filter = Filter.getFilterFn(pipe.filter)
    table.insert(pipeCoros, function()
      local budget = budgets[pipe]
      if not budget:active() then return end
      local ok, handled = pcall(processPipeFast, pipe, factory.groups, filter, budget)
      Monitor.finish(budget)
      if not ok then
        Monitor.note(budget, 'error')
        LOGGER:warn('Fast path failed for pipe ' .. tostring(pipe.id) .. ': ' .. tostring(handled))
      end
      if (not ok or not handled) and budget:active() then
        table.insert(fastFallbackPipes, pipe)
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

---Main pipe processing loop
---@param factory Factory The factory data structure
---@param minCycleInterval number|nil Minimum seconds between cycles (from config)
local function processAllPipesForever (factory, minCycleInterval)
  local inventoryInfo = ItemDetailAndLimitCache.new(factory.missing)

  local minCycleInterval = minCycleInterval or DEFAULT_MIN_CYCLE_INTERVAL

  -- Cached batch results to avoid recalculating every cycle
  local cachedBatches = nil
  local cachedInputs = nil
  local cycleCount = 0

  -- Only graph inputs matter. Group edits replace slot tables even when
  -- the size is unchanged. Avoid hashing each slot of large vaults.
  local function slots(groupId)
    return factory.groups[groupId] and factory.groups[groupId].slots
  end

  local function scheduleUnchanged()
    if not cachedInputs then return false end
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

  ---Get batched pipes, using cache if possible
  local function getBatches()
    if cachedBatches and scheduleUnchanged() then
      -- Cache is still valid
      return cachedBatches
    end

    -- Need to recalculate batches
    local ok, batches = pcall(function() return PipeBatcher.batchPipes(factory) end)
    if ok then
      cachedBatches = batches
      cachedInputs = { count = 0, pipes = {} }
      for id, pipe in pairs(factory.pipes) do
        if pipe.enabled ~= false then
          cachedInputs.pipes[id] = { priority = pipe.priority, from = pipe.from, to = pipe.to,
            source = slots(pipe.from), destination = slots(pipe.to) }
          cachedInputs.count = cachedInputs.count + 1
        end
      end
      return batches
    else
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
    cycleCount = cycleCount + 1

    -- Update missing periphs in cache periodically
    if cycleCount % 60 == 0 then -- every ~3 seconds at 0.05s/cycle
      inventoryInfo:updateMissingPeriphs(factory.missing)
      -- Also invalidate peripheral cache for missing devices
      for periphId, _ in pairs(factory.missing) do
        invalidatePeripheralCache(periphId)
      end
    end

    local ok, err = pcall(function ()
      for _,pipe in pairs(factory.pipes) do
        if pipe.enabled == false or not Policy.configured(pipe) then Policy.reset(pipe) end
      end
      local pipes = factory.pipes
      local revision = Policy.revision(pipes)
      local batches = getBatches()
      local distributions = factory.distributions
      local owners, seen = {}, {}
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

      for _, batchedPipeIds in ipairs(batches) do
        if not current() then break end
        local ordinary, ranGroup = {}, false
        for _, pipeId in ipairs(batchedPipeIds) do
          local id = owners[pipeId]
          local pipe=pipes[pipeId]
          if not id and pipe and pipe.itemRules~=nil then
            -- Serialize shared inventoryInfo reads and never fall through to
            -- unguarded stock/fast paths, including on a graph fallback.
            ranGroup=true
            local success,reason=require('sigils.itemSchedule').run(factory,pipeId,pipe,inventoryInfo,current)
            if success==false then LOGGER:warn('Item schedule '..pipeId..': '..tostring(reason)) end
          elseif not id then ordinary[#ordinary + 1] = pipeId
          elseif not seen[id] and current() then
            seen[id] = true
            local group = distributions[id]
            if group.enabled then
              ranGroup = true
              require('sigils.distribution').run(factory, id, group, inventoryInfo, current)
            end
          end
        end
        if #ordinary > 0 and current() then processBatch(ordinary, factory, inventoryInfo, revision) end
        -- Masked members often occupy a whole batch. Do not wait an event
        -- per skipped member (or per paused route) after the group ran.
        if ranGroup or #ordinary > 0 then coroutine.yield() end
      end
    end)

    if not ok then
      consecutiveErrors = consecutiveErrors + 1
      LOGGER:warn("pipe.lua#processAllPipesForever() caught error " .. tostring(err))

      -- If we've had many consecutive errors, back off to avoid log spam and CPU waste
      if consecutiveErrors >= MAX_CONSECUTIVE_ERRORS then
        LOGGER:warn("pipe.lua: Too many consecutive errors (" .. consecutiveErrors .. "), backing off for " .. ERROR_BACKOFF_TIME .. "s")
        os.sleep(ERROR_BACKOFF_TIME)
        consecutiveErrors = 0
        -- Invalidate cache in case the error was cache-related
        cachedBatches = nil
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
  processAllPipesForever = processAllPipesForever,
}
