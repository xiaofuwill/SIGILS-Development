local scriptPath = debug.getinfo(1, 'S').source:sub(2)
local workRoot = scriptPath:match('^(.*)/tests/test_peripheral_cache.lua$')
assert(workRoot, 'cannot resolve test root')
package.path = workRoot .. '/.sigils/?.lua;' .. workRoot .. '/.sigils/?/init.lua;' .. package.path

package.preload['sigils.concurrencyPool'] = function()
  return { run = function(fn) return fn() end }
end
local queuedTasks = {}
local runner = {
  spawn = function(fn) queuedTasks[#queuedTasks + 1] = fn end,
  run_until_done = function()
    local tasks = queuedTasks
    queuedTasks = {}
    for _, fn in ipairs(tasks) do fn() end
  end,
}
package.preload['sigils.concurrent'] = function() return { default_runner = runner } end
package.preload['sigils.utils'] = function()
  return { shallowCopy = function(value) local copy = {}; for k, v in pairs(value or {}) do copy[k] = v end; return copy end }
end

local present = {inv = true}
local wrapCount = 0
local currentSize = 9
local invalidateDuringSize = false
local sizeError = false
local invalidateDuringDetail = false
local invalidateDuringList = false
local malformedList = false
local malformedDetail = false
local Cache
peripheral = {
  isPresent = function(id) return present[id] == true end,
  wrap = function(id)
    wrapCount = wrapCount + 1
    return {
      size = function()
        if invalidateDuringSize then
          invalidateDuringSize = false
          Cache.invalidate(id)
        end
        if sizeError then error('simulated peripheral detach') end
        return currentSize
      end,
      list = function()
        if invalidateDuringList then
          invalidateDuringList = false
          Cache.invalidate(id)
        end
        if malformedList then return {[1] = {name = 'create:shaft', nbt = 'test', count = 'one'}} end
        return {[1] = {name = 'create:shaft', nbt = 'test', count = 1}}
      end,
      getItemDetail = function()
        if invalidateDuringDetail then
          invalidateDuringDetail = false
          Cache.invalidate(id)
        end
        if malformedDetail then return {name = 'minecraft:stone', nbt = 'test', maxCount = 64} end
        return {name = 'create:shaft', nbt = 'test', maxCount = 64}
      end,
      getItemLimit = function() return 16 end,
    }
  end,
}
os.clock = function() return 1 end

Cache = require('sigils.PeripheralCache')
local first = Cache.wrap('inv')
local second = Cache.wrap('inv')
assert(first == second and wrapCount == 1, 'wrapper should be cached')
assert(Cache.getInventorySize('inv') == 9, 'inventory size should be read')
assert(Cache.getInventorySize('inv') == 9, 'inventory size should be cached')

Cache.invalidate('inv')
local third = Cache.wrap('inv')
assert(third ~= first and wrapCount == 2, 'invalidation should force a fresh wrapper')
currentSize = 27
assert(Cache.getInventorySize('inv') == 27, 'invalidated inventory size should be refreshed')

-- A detach during a yielding size call must prevent stale data being re-cached.
invalidateDuringSize = true
Cache.invalidate('inv')
local result = Cache.getInventorySize('inv')
assert(result == nil, 'in-flight size result from an invalidated peripheral must be discarded')
assert(Cache.getStats().inventorySizes == 0, 'stale inventory size must not enter cache')

sizeError = true
assert(Cache.getInventorySize('inv') == nil, 'peripheral size errors should be isolated')
assert(Cache.getStats().inventorySizes == 0, 'failed size reads must not be cached')
sizeError = false

present.inv = false
Cache.invalidate('inv')
assert(Cache.wrap('inv') == nil, 'detached peripheral must not be wrapped')

-- Slot-specific cached details/limits are discarded when the shared wrapper generation changes.
present.inv = true
Cache.invalidate('inv')
local ItemCache = require('sigils.ItemDetailAndLimitCache')
local slotInfo = ItemCache.new({}, {['inv/1'] = {itemLimit = 16, itemDetail = {name = 'create:shaft'}}})
local slot = {periphId = 'inv', slot = 1}
assert(slotInfo:GetItemLimit(slot) == 16, 'initial slot limit should be visible')
assert(slotInfo:GetItemDetail(slot).name == 'create:shaft', 'initial slot detail should be visible')
Cache.invalidate('inv')
slotInfo:slotConnected(slot)
assert(slotInfo:GetItemLimit(slot) == 0, 'invalidated slot must remain unavailable until a fresh inventory snapshot')
assert(slotInfo:GetItemDetail(slot) == nil, 'slot detail cache should be invalidated')

-- An inventory-list result must also be discarded if the device is invalidated mid-call.
invalidateDuringList = true
local listInfo = ItemCache.new({})
local invLists, listGenerations = listInfo:FetchInvLists({{slots = {slot}}})
assert(invLists.inv == nil and listGenerations.inv == nil, 'stale asynchronous inventory list must be discarded')
assert(not listInfo:slotConnected(slot), 'failed inventory read must mark the peripheral unavailable')
assert(#listInfo:GetEmptySlots({slots = {slot}}) == 0, 'failed inventory read must never masquerade as an empty slot')

malformedList = true
local malformedInfo = ItemCache.new({})
local malformedLists, malformedGenerations = malformedInfo:FetchInvLists({{slots = {slot}}})
assert(malformedLists.inv == nil and malformedGenerations.inv == nil, 'malformed list entries must be rejected')
assert(not malformedInfo:slotConnected(slot), 'malformed inventory list must disable that peripheral for the batch')
malformedList = false

local detailInfo = ItemCache.new({})
local detailLists, detailGenerations = detailInfo:FetchInvLists({{slots = {slot}}})
malformedDetail = true
detailInfo:Fulfill({{slots = {slot}}}, detailLists, detailGenerations)
assert(not detailInfo:slotConnected(slot), 'mismatched item detail must disable the peripheral for the batch')
assert(#detailInfo:GetEmptySlots({slots = {slot}}) == 0, 'mismatched item detail must not create a false empty slot')
malformedDetail = false

-- Results from asynchronous detail/limit reads must not repopulate a slot after detach.
local asyncInfo = ItemCache.new({})
invalidateDuringDetail = true
asyncInfo:Fulfill({{slots = {slot}}}, {inv = {[1] = {name = 'create:shaft', nbt = 'test', count = 1}}})
asyncInfo:slotConnected(slot)
assert(asyncInfo:GetItemDetail(slot) == nil, 'stale asynchronous item detail must be discarded')
assert(asyncInfo:GetItemLimit(slot) == 0, 'stale asynchronous slot limit must be discarded and the peripheral marked unavailable')

-- A fresh, successful inventory snapshot should re-enable the peripheral.
local successInfo = ItemCache.new({})
local freshLists, freshGenerations = successInfo:FetchInvLists({{slots = {slot}}})
assert(freshLists.inv and freshLists.inv[1], 'successful list call should produce a snapshot')
assert(freshGenerations.inv == Cache.getGeneration('inv'), 'snapshot should be tagged with its peripheral generation')
successInfo:Fulfill({{slots = {slot}}}, freshLists, freshGenerations)
assert(successInfo:slotConnected(slot), 'fresh snapshot should restore peripheral availability')
assert(successInfo:GetItemDetail(slot).name == 'create:shaft', 'fresh item detail should be cached')
assert(successInfo:GetItemLimit(slot) == 16, 'fresh slot limit should be cached')

Cache.invalidate('inv')
local refreshedLists, refreshedGenerations = successInfo:FetchInvLists({{slots = {slot}}})
assert(refreshedLists.inv and refreshedGenerations.inv == Cache.getGeneration('inv'), 'fresh post-invalidation snapshot should be captured')
successInfo:Fulfill({{slots = {slot}}}, refreshedLists, refreshedGenerations)
assert(successInfo:slotConnected(slot), 'successful refresh after invalidation should re-enable the peripheral in the same batch')
print('peripheral cache tests: PASS')
