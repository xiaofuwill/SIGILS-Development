--- pipe.lua: Functions for making pipes in the factory actually
--- transfer items

---A data structure for a Pipe matching `/server/src/types/core-types.ts#Pipe`
---@class Pipe

local ItemDetailAndLimitCache = require('sigils.ItemDetailAndLimitCache')
local PipeModeFluid = require('sigils.pipeModes.fluid')
local Filter = require('sigils.filter')
local PipeBatcher = require('sigils.pipeBatcher')
local LOGGER = require('sigils.logging').LOGGER
local ConcurrencyPool = require('sigils.concurrencyPool')
local PeripheralCache = require('sigils.PeripheralCache')
local PackageTransport = require('sigils.packageTransport')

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

---Fast path item transfer - uses only list() and pushItems, no getItemDetail
---Much faster for unstackable items (packages, buckets, tools, etc.)
---and for simple name-based filters with whole-inventory groups
---Optimized for parallel transfers in one-to-many and many-to-one scenarios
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

  -- Step 1: Parallel list() on all source inventories
  local sourceContents = {}  -- periphId -> list() result
  local listCoros = {}
  local listFailed = false
  for sourceName, _ in pairs(sourceSlotsByInv) do
    local source = getPeripheral(sourceName)
    if source then
      table.insert(listCoros, function()
        local ok, contents = pcall(function()
          return ConcurrencyPool.run(function() return source.list() end)
        end)
        if ok and isValidFastInventoryList(contents) then
          sourceContents[sourceName] = contents
        else
          listFailed = true
          PeripheralCache.invalidate(sourceName)
        end
      end)
    else
      listFailed = true
    end
  end

  if #listCoros > 0 then
    parallel.waitForAll(unpack(listCoros))
  end
  if listFailed then return false end

  -- Step 2: Collect all items that need to be transferred
  -- Build a list of pending transfers with all source info
  local pendingItems = {}  -- Array of {sourceName, slotNum, count}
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

  if #pendingItems == 0 then return true end

  -- Step 3: Multi-round push - try each destination in sequence
  -- Items that don't fit in dest #1 get pushed to dest #2, and so on.
  -- This prevents "one full destination blocking all transfers" which is
  -- especially important for single-slot inputs like chutes.
  local pushFailed = false
  for destRound = 1, #destInvs do
    local destName = destInvs[destRound]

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
      local batchEnd = math.min(batchStart + MAX_PUSH_OPS_PER_CHUNK - 1, totalOps)
      local pushCoros = {}
      local coroResults = {}  -- track which coroutine index maps to which item

      for i = batchStart, batchEnd do
        local item = batchOps[i]
        local source = getPeripheral(item.sourceName)
        if source then
          local coroIndex = #pushCoros + 1
          coroResults[coroIndex] = item
          table.insert(pushCoros, function()
            local ok, moved = pcall(function()
              return ConcurrencyPool.run(function() return source.pushItems(destName, item.slotNum, item.remaining) end)
            end)
            if ok and type(moved) == 'number' and moved >= 0 then
              if moved > 0 then item.remaining = math.max(0, item.remaining - moved) end
            else
              pushFailed = true
              PeripheralCache.invalidate(item.sourceName)
              PeripheralCache.invalidate(destName)
            end
          end)
        else
          pushFailed = true
          PeripheralCache.invalidate(item.sourceName)
          PeripheralCache.invalidate(destName)
        end
      end

      if #pushCoros > 0 then
        parallel.waitForAll(unpack(pushCoros))
      end

      batchStart = batchEnd + 1
    end
  end

  return not pushFailed  -- failed pushes are re-evaluated by the full path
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
          local pushOk = pcall(function()
            ConcurrencyPool.run(function()
              return fromPeriph.pushFluid(order.to.periphId, nil, order.fluidName)
            end)
          end)
          if not pushOk then
            PeripheralCache.invalidate(order.from.periphId)
            PeripheralCache.invalidate(order.to.periphId)
          end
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
---@param pipe Pipe Pipe to transfer items across
---@param groupMap table<string, Group> A table mapping Group IDs to Groups
---@param inventoryInfo ItemDetailAndLimitCache Item detail and limit cache for entire network
local function processPipeFull (pipe, groupMap, inventoryInfo)
  local filter = Filter.getFilterFn(pipe.filter)

  local ok, transferOrders = pcall(
    function ()
      local pipeMode = ITEM_PIPE_MODES[pipe.mode] or ITEM_PIPE_MODES["natural"]
      return pipeMode.getTransferOrders(groupMap[pipe.from], groupMap[pipe.to], inventoryInfo, filter)
    end
  )

  if ok then
    local coros = {}
    for i, order in ipairs(transferOrders) do
      local fromPeriph = getPeripheral(order.from.periphId)
      if fromPeriph then
        local coro = function ()
          local pushOk = pcall(function()
            ConcurrencyPool.run(function()
              return fromPeriph.pushItems(order.to.periphId, order.from.slot, order.limit, order.to.slot)
            end)
          end)
          if not pushOk then
            PeripheralCache.invalidate(order.from.periphId)
            PeripheralCache.invalidate(order.to.periphId)
          end
        end
        table.insert(coros, coro)
      end
    end
    if #coros > 0 then
      parallel.waitForAll(unpack(coros))
    end
  else
    LOGGER:warn("pipe.lua#processPipe() caught error " .. tostring(transferOrders))
  end
end

---Process all pipes for one batch
---@param batchedPipeIds string[] List of pipe IDs in this batch
---@param factory Factory The factory data structure
---@param inventoryInfo ItemDetailAndLimitCache Item detail and limit cache
local function processBatch (batchedPipeIds, factory, inventoryInfo)
  local itemPipesFull = {}  -- Pipes that need full getItemDetail path
  local itemPipesFast = {}  -- Pipes that can use the fast path
  local itemPipesPackage = {} -- Create 6.0.8 package endpoints use dedicated APIs
  local pipeCoros = {}

  for _, pipeId in pairs(batchedPipeIds) do
    local pipe = factory.pipes[pipeId]
    if pipe then -- guard against pipes being deleted during iteration
      if factory.groups[pipe.from] and factory.groups[pipe.to] then
        if factory.groups[pipe.from].fluid then
          table.insert(pipeCoros, function () processFluidPipe(pipe, factory.groups, factory.missing) end)
        elseif PackageTransport.isApplicable(factory.groups[pipe.from], factory.groups[pipe.to]) then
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
      local ok, err = pcall(PackageTransport.process, pipe, factory.groups)
      if not ok then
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
      local ok, handled = pcall(processPipeFast, pipe, factory.groups, filter)
      if not ok then
        LOGGER:warn('Fast path failed for pipe ' .. tostring(pipe.id) .. ': ' .. tostring(handled))
        table.insert(fastFallbackPipes, pipe)
      elseif not handled then
        table.insert(fastFallbackPipes, pipe)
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

  if #fastFallbackPipes > 0 then
    inventoryInfo:FulfillPipes(fastFallbackPipes, factory.groups)
    local fallbackCoros = {}
    for _, pipe in ipairs(fastFallbackPipes) do
      table.insert(fallbackCoros, function()
        local ok, err = pcall(processPipeFull, pipe, factory.groups, inventoryInfo)
        if not ok then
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
