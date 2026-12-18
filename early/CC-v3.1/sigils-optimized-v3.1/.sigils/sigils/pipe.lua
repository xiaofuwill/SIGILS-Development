--- pipe.lua: Functions for making pipes in the factory actually
--- transfer items

---A data structure for a Pipe matching `/server/src/types/core-types.ts#Pipe`
---@class Pipe

local ItemDetailAndLimitCache = require('sigils.ItemDetailAndLimitCache')
local PipeModeFluid = require('sigils.pipeModes.fluid')
local Filter = require('sigils.filter')
local PipeBatcher = require('sigils.pipeBatcher')
local LOGGER = require('sigils.logging').LOGGER

local ITEM_PIPE_MODES = {
  natural = require('sigils.pipeModes.natural'),
  spread = require('sigils.pipeModes.spread'),
}

-- Minimum sleep time between pipe processing cycles (in seconds)
local MIN_CYCLE_INTERVAL = 0.05 -- 1 tick = 0.05s in CC

-- Maximum number of parallel pushItems operations per batch
-- Limits server load while keeping transfer speed high.
-- For 30 interfaces with ~1 item per interface, 30 parallel ops is a good balance.
-- Set higher for more speed, lower to reduce server TPS impact.
local MAX_PARALLEL_PUSHES = 30

-- Track consecutive error count for backoff
local consecutiveErrors = 0
local MAX_CONSECUTIVE_ERRORS = 10
local ERROR_BACKOFF_TIME = 2 -- seconds to wait after many errors

-- Maximum number of drain passes per cycle for single-slot fast-refilling sources.
-- Each pass re-reads the source inventory and pushes new items to destinations.
-- This is critical when a single-slot source (e.g., chute) refills faster than
-- the cycle interval, allowing multiple stacks to be transferred per cycle.
local MAX_DRAIN_PASSES = 8

-- Cache for wrapped peripherals to avoid repeated peripheral.wrap() calls
local peripheralCache = {}
-- Cache for inventory sizes (used to detect whole-inventory groups)
local invSizeCache = {}

---Safely get a wrapped peripheral, using cache
---@param periphId string Peripheral ID
---@return table|nil wrappedPeriph Wrapped peripheral or nil if not available
local function getPeripheral(periphId)
  if peripheralCache[periphId] ~= nil then
    return peripheralCache[periphId]
  end
  local ok, periph = pcall(function() return peripheral.wrap(periphId) end)
  if ok and periph then
    peripheralCache[periphId] = periph
    return periph
  end
  return nil
end

---Get the size of an inventory, cached
---@param periphId string Peripheral ID
---@return number|nil size Inventory size or nil
local function getInvSize(periphId)
  if invSizeCache[periphId] ~= nil then
    return invSizeCache[periphId]
  end
  local periph = getPeripheral(periphId)
  if periph and periph.size then
    local ok, size = pcall(function() return periph.size() end)
    if ok and type(size) == "number" then
      invSizeCache[periphId] = size
      return size
    end
  end
  return nil
end

---Clear peripheral cache for a specific peripheral (call on disconnect)
---@param periphId string Peripheral ID
local function invalidatePeripheralCache(periphId)
  peripheralCache[periphId] = nil
  invSizeCache[periphId] = nil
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
      if string.find(fragment, '^@') or
         string.find(fragment, '^%$') or
         string.find(fragment, '^~') or
         string.find(fragment, '^&') then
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
  if not group.slots or #group.slots == 0 then return false end

  -- Build a map from periphId to count of slots in this group
  local slotCounts = {}
  for _, slot in ipairs(group.slots) do
    slotCounts[slot.periphId] = (slotCounts[slot.periphId] or 0) + 1
  end

  -- For each inventory, check if the group has all its slots
  for periphId, groupSlotCount in pairs(slotCounts) do
    local totalSize = getInvSize(periphId)
    if totalSize == nil or groupSlotCount ~= totalSize then
      return false
    end
  end

  return true
end

---Match a list() item against a pipe filter using only name data.
---Primary match is against the registry name (e.g. "minecraft:copper_ingot"),
---with a fallback to a humanized guess ("copper ingot") so plain English
---keyword filters keep working on the fast path without getItemDetail.
---@param filter function Filter function returned by Filter.getFilterFn
---@param item table list() entry {name, nbt, count}
---@return boolean matches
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

---Fast path item transfer - uses only list() and pushItems, no getItemDetail
---Much faster for unstackable items (packages, buckets, tools, etc.)
---and for simple name-based filters with whole-inventory groups
---Optimized for parallel transfers in one-to-many and many-to-one scenarios
---
---Multi-pass drain: after pushing, re-reads the source and pushes again,
---until the source is empty or all destinations are full (up to MAX_DRAIN_PASSES).
---This is critical for single-slot fast-refilling sources (e.g., chutes) that
---can supply multiple stacks per cycle but were previously limited to one.
---
---Round-robin rotation: destination order rotates each pass so all destinations
---get fair share, preventing dest #1 from monopolizing when it keeps accepting.
---@param pipe Pipe Pipe to transfer items across
---@param groupMap table<string, Group> A table mapping Group IDs to Groups
---@param filter function Filter function for list-level filtering
local function processPipeFast (pipe, groupMap, filter)
  local fromGroup = groupMap[pipe.from]
  local toGroup = groupMap[pipe.to]
  if not fromGroup or not toGroup then return end

  -- Build source slot index: periphId -> {slot1, slot2, ...}
  local sourceSlotsByInv = {}
  for _, slot in ipairs(fromGroup.slots) do
    if not sourceSlotsByInv[slot.periphId] then
      sourceSlotsByInv[slot.periphId] = {}
    end
    table.insert(sourceSlotsByInv[slot.periphId], slot.slot)
  end

  -- Collect unique destination inventories
  local destInvs = {}
  local seenDests = {}
  for _, slot in ipairs(toGroup.slots) do
    if not seenDests[slot.periphId] then
      seenDests[slot.periphId] = true
      table.insert(destInvs, slot.periphId)
    end
  end

  if #destInvs == 0 then return end

  -- Check if destination group covers whole inventories
  local destIsWholeInv = isWholeInventoryGroup(toGroup)
  if not destIsWholeInv then
    return false  -- signal caller to fall back to full path
  end

  local numDests = #destInvs

  -- Multi-pass drain loop
  for pass = 1, MAX_DRAIN_PASSES do
    -- Step 1: Parallel list() on all source inventories (re-read each pass)
    local sourceContents = {}  -- periphId -> list() result
    local listCoros = {}
    for sourceName, _ in pairs(sourceSlotsByInv) do
      local source = getPeripheral(sourceName)
      if source then
        table.insert(listCoros, function()
          local ok, contents = pcall(function() return source.list() end)
          if ok and contents then
            sourceContents[sourceName] = contents
          end
        end)
      end
    end

    if #listCoros > 0 then
      parallel.waitForAll(unpack(listCoros))
    end

    -- Step 2: Collect all items that need to be transferred
    local pendingItems = {}  -- Array of {sourceName, slotNum, count, remaining}
    for sourceName, sourceSlots in pairs(sourceSlotsByInv) do
      local contents = sourceContents[sourceName]
      if contents then
        for _, slotNum in ipairs(sourceSlots) do
          local item = contents[slotNum]
          if item and item.count and item.count > 0 then
            if fastFilterMatch(filter, item) then
              table.insert(pendingItems, {
                sourceName = sourceName,
                slotNum = slotNum,
                count = item.count,
                remaining = item.count,
              })
            end
          end
        end
      end
    end

    if #pendingItems == 0 then break end  -- source empty, all drained

    -- Build rotated destination list for this pass
    -- Pass 1 starts at dest #1, pass 2 starts at dest #2, etc.
    -- This ensures fair distribution across destinations over multiple passes.
    local rotatedDests = {}
    local startIdx = (pass - 1) % numDests  -- 0-based offset
    for i = 0, numDests - 1 do
      local idx = ((startIdx + i) % numDests) + 1
      table.insert(rotatedDests, destInvs[idx])
    end

    -- Step 3: Multi-round push with rotated destination order
    local totalTransferredThisPass = 0

    for destRound = 1, numDests do
      local destName = rotatedDests[destRound]

      -- Build batch of items still needing transfer for this destination round
      local batchOps = {}
      for _, item in ipairs(pendingItems) do
        if item.remaining and item.remaining > 0 then
          table.insert(batchOps, item)
        end
      end

      if #batchOps == 0 then break end  -- all done, exit early

      -- Execute push operations in parallel batches (respecting MAX_PARALLEL_PUSHES)
      local totalOps = #batchOps
      local batchStart = 1

      while batchStart <= totalOps do
        local batchEnd = math.min(batchStart + MAX_PARALLEL_PUSHES - 1, totalOps)
        local pushCoros = {}

        for i = batchStart, batchEnd do
          local item = batchOps[i]
          local source = getPeripheral(item.sourceName)
          if source then
            table.insert(pushCoros, function()
              local ok, moved = pcall(function()
                return source.pushItems(destName, item.slotNum, item.remaining)
              end)
              if ok and type(moved) == "number" and moved > 0 then
                item.remaining = item.remaining - moved
                totalTransferredThisPass = totalTransferredThisPass + moved
              end
            end)
          end
        end

        if #pushCoros > 0 then
          parallel.waitForAll(unpack(pushCoros))
        end

        batchStart = batchEnd + 1
      end
    end

    -- If nothing was transferred, all destinations are likely full
    if totalTransferredThisPass == 0 then break end

    -- Yield between passes to prevent "Too long without yielding"
    os.queueEvent("sigils_drain_yield")
    os.pullEvent("sigils_drain_yield")
  end

  return true  -- fast path handled successfully
end

---Transfer fluids across a single fluid pipe
---@param pipe Pipe Pipe to transfer fluids across
---@param groupMap table<string, Group> A table mapping Group IDs to Groups
---@param missingPeriphs table Set of missing peripheral IDs
local function processFluidPipe (pipe, groupMap, missingPeriphs)
  local filter = Filter.getFilterFn(pipe.filter)

  local ok, transferOrders = pcall(
    function ()
      return PipeModeFluid.getTransferOrders(groupMap[pipe.from], groupMap[pipe.to], missingPeriphs, filter)
    end
  )

  if ok then
    local coros = {}
    for _, order in ipairs(transferOrders) do
      local fromPeriph = getPeripheral(order.from.periphId)
      if fromPeriph then
        local coro = function ()
          pcall(function ()
            fromPeriph.pushFluid(order.to.periphId, nil, order.fluidName)
          end)
        end
        table.insert(coros, coro)
      end
    end
    if #coros > 0 then
      parallel.waitForAll(unpack(coros))
    end
  else
    LOGGER:warn("pipe.lua#processFluidPipe() caught error " .. tostring(transferOrders))
  end
end

---Transfer items across a single item pipe using the full (slow) path
---with getItemDetail and transfer order computation
---
---Multi-pass drain: after pushing, invalidates source/dest cache, re-fulfills,
---and pushes again until source is empty or all destinations are full.
---@param pipe Pipe Pipe to transfer items across
---@param groupMap table<string, Group> A table mapping Group IDs to Groups
---@param inventoryInfo ItemDetailAndLimitCache Item detail and limit cache for entire network
local function processPipeFull (pipe, groupMap, inventoryInfo)
  local filter = Filter.getFilterFn(pipe.filter)
  local fromGroup = groupMap[pipe.from]
  local toGroup = groupMap[pipe.to]

  for pass = 1, MAX_DRAIN_PASSES do
    -- Pass 1 uses the pre-fulfilled cache from processBatch.
    -- Subsequent passes invalidate and re-fulfill (source may have refilled,
    -- destinations may have received items from previous pass).
    if pass > 1 then
      local drainGroups = {fromGroup, toGroup}
      inventoryInfo:InvalidateSlots(drainGroups)
      inventoryInfo:FulfillPipes({pipe}, groupMap)
    end

    local ok, transferOrders = pcall(
      function ()
        local pipeMode = ITEM_PIPE_MODES[pipe.mode] or ITEM_PIPE_MODES["natural"]
        return pipeMode.getTransferOrders(fromGroup, toGroup, inventoryInfo, filter)
      end
    )

    if not ok then
      LOGGER:warn("pipe.lua#processPipeFull() caught error " .. tostring(transferOrders))
      break
    end

    if not transferOrders or #transferOrders == 0 then break end

    local totalTransferredThisPass = 0
    local coros = {}
    for _, order in ipairs(transferOrders) do
      local fromPeriph = getPeripheral(order.from.periphId)
      if fromPeriph then
        local coro = function ()
          local ok, moved = pcall(function ()
            return fromPeriph.pushItems(order.to.periphId, order.from.slot, order.limit, order.to.slot)
          end)
          if ok and type(moved) == "number" and moved > 0 then
            totalTransferredThisPass = totalTransferredThisPass + moved
          end
        end
        table.insert(coros, coro)
      end
    end
    if #coros > 0 then
      parallel.waitForAll(unpack(coros))
    end

    if totalTransferredThisPass == 0 then break end

    -- Yield between passes to prevent "Too long without yielding"
    os.queueEvent("sigils_drain_yield")
    os.pullEvent("sigils_drain_yield")
  end
end

---Process all pipes for one batch
---@param batchedPipeIds string[] List of pipe IDs in this batch
---@param factory Factory The factory data structure
---@param inventoryInfo ItemDetailAndLimitCache Item detail and limit cache
local function processBatch (batchedPipeIds, factory, inventoryInfo)
  local itemPipesFull = {}  -- Pipes that need full getItemDetail path
  local itemPipesFast = {}  -- Pipes that can use the fast path
  local pipeCoros = {}

  for _, pipeId in pairs(batchedPipeIds) do
    local pipe = factory.pipes[pipeId]
    if pipe then -- guard against pipes being deleted during iteration
      if factory.groups[pipe.from] and factory.groups[pipe.to] then
        if factory.groups[pipe.from].fluid then
          table.insert(pipeCoros, function () processFluidPipe(pipe, factory.groups, factory.missing) end)
        else
          -- Decide whether to use fast path:
          -- - natural mode (spread mode needs precise slot allocation)
          -- - simple filter (no @/$/~/& prefixes)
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

  -- Process fast-path pipes (no inventoryInfo needed, much faster)
  for _, pipe in ipairs(itemPipesFast) do
    local filter = Filter.getFilterFn(pipe.filter)
    table.insert(pipeCoros, function ()
      local ok = processPipeFast(pipe, factory.groups, filter)
      if not ok then
        -- Fast path failed (e.g. destination not whole inv), fall back to full path
        -- We add it to the full-path list - but we're already in the coroutine
        -- so we just run it inline
        processPipeFull(pipe, factory.groups, inventoryInfo)
      end
    end)
  end

  -- Process full-path pipes (need inventoryInfo fulfillment)
  if #itemPipesFull > 0 then
    inventoryInfo:FulfillPipes(itemPipesFull, factory.groups)
    for _, pipe in ipairs(itemPipesFull) do
      table.insert(pipeCoros, function ()
        processPipeFull(pipe, factory.groups, inventoryInfo)
      end)
    end
  end

  if #pipeCoros > 0 then
    parallel.waitForAll(unpack(pipeCoros))
  end
end

---Main pipe processing loop
---@param factory Factory The factory data structure
local function processAllPipesForever (factory)
  local inventoryInfo = ItemDetailAndLimitCache.new(factory.missing)

  -- Cached batch results to avoid recalculating every cycle
  local cachedBatches = nil
  local lastBatchHash = nil
  local cycleCount = 0

  -- Compute a simple hash of the pipe configuration to detect changes
  local function computePipeHash()
    local hashParts = {}
    for pipeId, pipe in pairs(factory.pipes) do
      table.insert(hashParts, pipeId .. ":" .. pipe.from .. "->" .. pipe.to .. ":" .. (pipe.mode or "natural") .. ":" .. tostring(pipe.filter or ""))
    end
    -- Also include group structure since it affects graph building
    for groupId, group in pairs(factory.groups) do
      table.insert(hashParts, groupId .. ":" .. #group.slots)
    end
    return table.concat(hashParts, ";")
  end

  ---Get batched pipes, using cache if possible
  local function getBatches()
    local currentHash = computePipeHash()

    if cachedBatches ~= nil and currentHash == lastBatchHash then
      -- Cache is still valid
      return cachedBatches
    end

    -- Need to recalculate batches
    local ok, batches = pcall(function() return PipeBatcher.batchPipes(factory) end)
    if ok then
      cachedBatches = batches
      lastBatchHash = currentHash
      return batches
    else
      LOGGER:warn("pipe.lua: Failed to batch pipes: " .. tostring(batches))
      -- Fallback: just run all pipes in one batch
      local fallback = {}
      local allPipes = {}
      for pipeId, _ in pairs(factory.pipes) do
        table.insert(allPipes, pipeId)
      end
      if #allPipes > 0 then
        table.insert(fallback, allPipes)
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
      local batches = getBatches()

      for _, batchedPipeIds in pairs(batches) do
        processBatch(batchedPipeIds, factory, inventoryInfo)
        -- Yield between batches to keep things responsive
        coroutine.yield()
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
        lastBatchHash = nil
      end
    else
      -- Reset error counter on success
      if consecutiveErrors > 0 then
        consecutiveErrors = 0
      end
    end

    -- Rate limiting: ensure we don't spin too fast
    local cycleElapsed = os.clock() - cycleStart
    if cycleElapsed < MIN_CYCLE_INTERVAL then
      os.sleep(MIN_CYCLE_INTERVAL - cycleElapsed)
    else
      -- Still yield to let other coroutines run
      coroutine.yield()
    end
  end
end

return {
  processAllPipesForever = processAllPipesForever,
}
