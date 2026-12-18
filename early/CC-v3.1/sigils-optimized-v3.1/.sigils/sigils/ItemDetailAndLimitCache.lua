local Concurrent = require('sigils.concurrent')
local Utils = require('sigils.utils')

---A class for storing itemDetail and itemLimits of slots in slot groups
---@class ItemDetailAndLimitCache
local ItemDetailAndLimitCache = {}

local function getSlotId (slot)
  return slot.periphId .. '/' .. slot.slot
end

local function getFullItemId (itemId, nbtHash)
  return itemId .. '/' .. (nbtHash or '')
end

---Create a new ItemDetailAndLimitCache
---@param missingPeriphs table Set of missing peripheral IDs
---@param initialMap? table? Initial map of slot IDs and their item limits/details
---@return ItemDetailAndLimitCache itemDetailAndLimitCache New cache
function ItemDetailAndLimitCache.new (missingPeriphs, initialMap)
  local o = {
    map = initialMap or {},
    missingPeriphs = missingPeriphs or {},
    detailsByItemId = {},
    -- Track which slots we've verified itemLimit for to avoid re-fetching
    verifiedLimits = {},
    -- Yield counter to prevent "Too long without yielding"
    yieldCounter = 0,
    -- Yield every N slot operations (tuned for CC's ~7 second timeout)
    yieldEvery = 50,
  }

  ---Return true if the slot is connected to the network
  ---(i.e. its peripheral is not missing)
  ---@param slot Slot slot to check for
  ---@return boolean isConnected True if connected
  function o:slotConnected (slot)
    return not o.missingPeriphs[slot.periphId]
  end

  ---Periodically yield to avoid "Too long without yielding" errors.
  ---This is critical when processing large numbers of slots with cached data.
  local function maybeYield ()
    o.yieldCounter = o.yieldCounter + 1
    if o.yieldCounter >= o.yieldEvery then
      o.yieldCounter = 0
      os.queueEvent("sigils_cache_yield")
      os.pullEvent("sigils_cache_yield")
    end
  end

  ---Fetches the non-detailed item lists for each inventory in the group
  function o:FetchInvLists(groups)
    local invLists = {}
    local seenInvs = {}
    local runner = Concurrent.default_runner

    for _, group in pairs(groups) do
      for _, slot in pairs(group.slots) do
        if seenInvs[slot.periphId] == nil then
          seenInvs[slot.periphId] = true
          runner.spawn(
            function ()
              local periph = peripheral.wrap(slot.periphId)
              if periph then
                local ok, list = pcall(function() return periph.list() end)
                if ok then
                  invLists[slot.periphId] = list
                else
                  invLists[slot.periphId] = {}
                end
              end
            end
          )
        end
      end
    end

    runner.run_until_done()
    return invLists
  end

  ---Fulfills the item details for each slot in the given groups in parallel
  ---@param groups Group[] List of groups to fulfill item limits and details for
  ---@param invLists table A map from peripheral names to non-detailed lists of items from Inventory.list()
  function o:Fulfill(groups, invLists)
    local runner = Concurrent.default_runner
    local cacheMissTasks = 0

    -- First pass: handle cache hits immediately (with periodic yielding),
    -- queue cache misses for parallel fetching
    for _, group in pairs(groups) do
      for _, slot in pairs(group.slots) do
        if o:slotConnected(slot) then
          local slotId = getSlotId(slot)
          if o.map[slotId] == nil then
            o.map[slotId] = {}
          end

          local item = invLists[slot.periphId] and invLists[slot.periphId][slot.slot]
          if item ~= nil then
            local fullItemId = getFullItemId(item.name, item.nbt)

            if o.detailsByItemId[fullItemId] ~= nil then
              -- Cache hit: shallow copy is fast, but we must yield periodically
              -- when processing many slots to avoid "Too long without yielding"
              o.map[slotId].itemDetail = Utils.shallowCopy(o.detailsByItemId[fullItemId])
              o.map[slotId].itemDetail.count = item.count
              maybeYield()
            else
              -- Cache miss: spawn parallel task to fetch item detail
              cacheMissTasks = cacheMissTasks + 1
              runner.spawn(
                function ()
                  local periph = peripheral.wrap(slot.periphId)
                  if periph then
                    local getItemDetail = periph.getItemDetail or periph.getItemMeta
                    if getItemDetail then
                      local ok, itemDetail = pcall(function() return getItemDetail(slot.slot) end)
                      if ok and itemDetail then
                        o.map[slotId].itemDetail = itemDetail
                        -- Only cache if we got a valid result
                        o.detailsByItemId[fullItemId] = itemDetail
                      end
                    end
                  end
                end
              )
            end
          else
            o.map[slotId].itemDetail = nil
            maybeYield()
          end

          -- Fulfill itemLimit (only once per slot, they don't change)
          if o.map[slotId].itemLimit == nil and not o.verifiedLimits[slotId] then
            cacheMissTasks = cacheMissTasks + 1
            runner.spawn(
              function ()
                local periph = peripheral.wrap(slot.periphId)
                if periph then
                  local getItemLimit = periph.getItemLimit or function () return 64 end
                  local ok, limit = pcall(function() return getItemLimit(slot.slot) end)
                  if ok and limit then
                    o.map[slotId].itemLimit = limit
                    o.verifiedLimits[slotId] = true
                  end
                end
              end
            )
          end

        end
      end
    end

    -- Wait for all cache-miss parallel tasks to complete
    if cacheMissTasks > 0 then
      runner.run_until_done()
    end
  end

  ---Fulfills the item details for all groups that are the origin or destination
  ---of a set of pipes
  ---
  ---NOTE: This function will try to fulfill the same slot multiple times if
  ---there are any pipes passed in that operate on the same groups, which isn't
  ---efficient. For now, this doesn't matter because the only place this cache
  ---is needed is running the pipes, which are separated via the edge coloring
  ---algo.
  ---@param pipes Pipe[] Array of pipes whose origin/destinations groups should be fulfilled
  ---@param groupMap table<string, Group> Maps Group IDs to Groups in the factory
  function o:FulfillPipes (pipes, groupMap)
    local groups = {}
    local seenGroups = {}
    for _, pipe in pairs(pipes) do
      if not seenGroups[pipe.from] then
        seenGroups[pipe.from] = true
        table.insert(groups, groupMap[pipe.from])
      end
      if not seenGroups[pipe.to] then
        seenGroups[pipe.to] = true
        table.insert(groups, groupMap[pipe.to])
      end
    end

    local invLists = o:FetchInvLists(groups)

    o:Fulfill(groups, invLists)
  end

  ---Get the item limit of the given Slot
  ---(This is max number of items holdable by the slot, regardless of whether
  ---an item is in the slot)
  ---@param slot Slot Slot to get item limit for
  ---@return number itemLimit Slot item limit
  function o:GetItemLimit (slot)
    local slotData = o.map[getSlotId(slot)]
    if slotData == nil then return 64 end
    return slotData.itemLimit or 64
  end

  ---Get the item detail of the given Slot, or nil if there's nothing in the Slot
  ---@param slot Slot Slot to get item details for
  ---@return table? itemDetail Item details in slot
  function o:GetItemDetail (slot)
    local slotData = o.map[getSlotId(slot)]
    if slotData == nil then
      return nil
    end
    return slotData.itemDetail
  end

  ---Get a Group's empty slots
  ---@param group Group Group to get empty slots of
  ---@return Slot[] emptySlots List of empty slots
  function o:GetEmptySlots (group)
    local emptySlots = {}

    for _, slot in pairs(group.slots) do
      if o:slotConnected(slot) and o:GetItemDetail(slot) == nil then
        table.insert(emptySlots, slot)
      end
    end

    return emptySlots
  end

  ---Get slots in the given Group that match the filter.
  ---@param group Group Group to check for matching slots
  ---@param filter function Filter function accepting item details
  ---@return Slot[] matchingSlots Slots with matching items
  function o:GetSlotsWithMatchingItems (group, filter)
    local matchingSlots = {}

    for _, slot in pairs(group.slots) do
      if o:slotConnected(slot) then
        local itemDetail = o:GetItemDetail(slot)
        if itemDetail and filter(itemDetail) then
          table.insert(matchingSlots, slot)
        end
      end
    end

    return matchingSlots
  end

  ---Get the number of items in the given slot
  ---@param slot Slot Slot to get number of items in
  ---@return number count Number of items in the slot
  function o:GetNumExistingItemsAt (slot)
    local itemDetail = o:GetItemDetail(slot)
    if itemDetail then
      return itemDetail.count
    end
    return 0
  end

  ---Invalidate item details for slots in the given groups, forcing a re-fetch
  ---on the next Fulfill call. Item limits are preserved (they don't change).
  ---Used by multi-pass drain in full path to re-read source after pushing.
  ---@param groups Group[] List of groups whose slots should be invalidated
  function o:InvalidateSlots(groups)
    for _, group in pairs(groups) do
      for _, slot in pairs(group.slots) do
        local slotId = getSlotId(slot)
        if o.map[slotId] then
          -- Keep itemLimit (it doesn't change), clear itemDetail
          o.map[slotId].itemDetail = nil
        end
      end
    end
  end

  ---Update missing peripherals reference
  ---@param missingPeriphs table New set of missing peripherals
  function o:updateMissingPeriphs(missingPeriphs)
    o.missingPeriphs = missingPeriphs or {}
  end

  return o
end

return ItemDetailAndLimitCache
