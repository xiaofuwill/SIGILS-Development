local Runtime = require('sigils.slotRuntime')
local Concurrent = require('sigils.concurrent')
local Utils = require('sigils.utils')
local ConcurrencyPool = require('sigils.concurrencyPool')
local PeripheralCache = require('sigils.PeripheralCache')



local ItemDetailAndLimitCache = {}

local function getSlotId (slot)
return slot.periphId .. '/' .. slot.slot
end

local function getFullItemId (itemId, nbtHash)
return itemId .. '/' .. (nbtHash or '')
end


local function isValidInventoryList(list)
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






function ItemDetailAndLimitCache.new (missingPeriphs, initialMap, runnerOverride)
local o = {
map = initialMap or {},
missingPeriphs = missingPeriphs or {},
detailsByItemId = {},

verifiedLimits = {},
peripheralGenerations = {},
unavailablePeriphs = {},

yieldCounter = 0,

yieldEvery = 50,
}



local function syncPeripheralGeneration(periphId)
local currentGeneration = PeripheralCache.getGeneration(periphId)
local previousGeneration = o.peripheralGenerations[periphId]
if previousGeneration == nil then
o.peripheralGenerations[periphId] = currentGeneration
return
end
if previousGeneration == currentGeneration then return end

local prefix = periphId .. '/'
for slotId in pairs(o.map) do
if string.sub(slotId, 1, #prefix) == prefix then
o.map[slotId] = nil
o.verifiedLimits[slotId] = nil
end
end
o.peripheralGenerations[periphId] = currentGeneration
o.unavailablePeriphs[periphId] = true
end




function o:slotConnected(slot)
syncPeripheralGeneration(slot.periphId)
return not o.missingPeriphs[slot.periphId] and not o.unavailablePeriphs[slot.periphId]
end



local function maybeYield ()
o.yieldCounter = o.yieldCounter + 1
if o.yieldCounter >= o.yieldEvery then
o.yieldCounter = 0
os.queueEvent("sigils_cache_yield")
os.pullEvent("sigils_cache_yield")
end
end



function o:FetchInvLists(groups)
local invLists = {}
local invListGenerations = {}
local seenInvs = {}
local runner = runnerOverride or Concurrent.default_runner


o.unavailablePeriphs = {}

for _, group in pairs(groups) do
for _, slot in Runtime.blocks(group.slots) do
local periphId = slot.periphId
if seenInvs[periphId] == nil then
seenInvs[periphId] = true
if o.missingPeriphs[periphId] then
o.unavailablePeriphs[periphId] = true
else
local requestGeneration = PeripheralCache.getGeneration(periphId)
runner.spawn(function()
if PeripheralCache.getGeneration(periphId) ~= requestGeneration then
o.unavailablePeriphs[periphId] = true
return
end

local periph = PeripheralCache.wrap(periphId)
if not periph or type(periph.list) ~= 'function' then
o.unavailablePeriphs[periphId] = true
return
end

local ok, list = pcall(function()
return ConcurrencyPool.run(function()
if PeripheralCache.getGeneration(periphId) ~= requestGeneration then
return nil
end
return periph.list()
end)
end)

if not ok or not isValidInventoryList(list) then
require('sigils.safety').fault(periphId,'read');PeripheralCache.invalidate(periphId)
o.unavailablePeriphs[periphId] = true
return
end

if PeripheralCache.getGeneration(periphId) ~= requestGeneration then
o.unavailablePeriphs[periphId] = true
return
end



syncPeripheralGeneration(periphId)
if PeripheralCache.getGeneration(periphId) == requestGeneration then
o.peripheralGenerations[periphId] = requestGeneration
o.unavailablePeriphs[periphId] = nil
invLists[periphId] = list
invListGenerations[periphId] = requestGeneration
else
o.unavailablePeriphs[periphId] = true
end
end)
end
end
end
end

runner.run_until_done()
return invLists, invListGenerations
end





function o:Fulfill(groups, invLists, invListGenerations)
local runner = runnerOverride or Concurrent.default_runner
local cacheMissTasks = 0
invLists = invLists or {}

for _, group in pairs(groups) do
for _, slot in Runtime.iter(group.slots) do
if o:slotConnected(slot) then
local periphId = slot.periphId
local slotGeneration = PeripheralCache.getGeneration(periphId)
local snapshotMatches = invListGenerations == nil or
invListGenerations[periphId] == slotGeneration

if not snapshotMatches then
o.unavailablePeriphs[periphId] = true
else
local slotId = getSlotId(slot)
if o.map[slotId] == nil then o.map[slotId] = {} end

local item = invLists[periphId] and invLists[periphId][slot.slot]
if item ~= nil then
local fullItemId = getFullItemId(item.name, item.nbt)
local cachedDetail = o.detailsByItemId[fullItemId]

if cachedDetail ~= nil then
o.map[slotId].itemDetail = Utils.shallowCopy(cachedDetail)
o.map[slotId].itemDetail.count = item.count
maybeYield()
if PeripheralCache.getGeneration(periphId) ~= slotGeneration then
syncPeripheralGeneration(periphId)
o.unavailablePeriphs[periphId] = true
end
else
cacheMissTasks = cacheMissTasks + 1
local slotNumber = slot.slot
local itemName = item.name
local itemNbt = item.nbt
local itemCount = item.count
local requestGeneration = slotGeneration
runner.spawn(function()
if PeripheralCache.getGeneration(periphId) ~= requestGeneration then
o.unavailablePeriphs[periphId] = true
return
end

local periph = PeripheralCache.wrap(periphId)
if not periph then
o.unavailablePeriphs[periphId] = true
return
end

local getItemDetail = periph.getItemDetail or periph.getItemMeta
if type(getItemDetail) ~= 'function' then
o.unavailablePeriphs[periphId] = true
return
end

local ok, itemDetail = pcall(function()
return ConcurrencyPool.run(function()
if PeripheralCache.getGeneration(periphId) ~= requestGeneration then return nil end
return getItemDetail(slotNumber)
end)
end)

if not ok then
require('sigils.safety').fault(periphId,'read');PeripheralCache.invalidate(periphId)
o.unavailablePeriphs[periphId] = true
return
end
if PeripheralCache.getGeneration(periphId) ~= requestGeneration then
o.unavailablePeriphs[periphId] = true
return
end
if type(itemDetail) ~= 'table' or itemDetail.name ~= itemName or
type(itemDetail.maxCount) ~= 'number' or itemDetail.maxCount ~= itemDetail.maxCount or
itemDetail.maxCount < 1 or itemDetail.maxCount % 1 ~= 0 or
(itemDetail.nbt ~= nil and type(itemDetail.nbt) ~= 'string') or
itemDetail.nbt ~= itemNbt then
require('sigils.safety').fault(periphId,'read')


o.unavailablePeriphs[periphId] = true
return
end

itemDetail.count = itemCount
itemDetail.nbt = itemNbt
local slotData = o.map[slotId]
if slotData then
slotData.itemDetail = itemDetail
o.detailsByItemId[fullItemId] = itemDetail
else
o.unavailablePeriphs[periphId] = true
end
end)
end
else

o.map[slotId].itemDetail = nil
maybeYield()
if PeripheralCache.getGeneration(periphId) ~= slotGeneration then
syncPeripheralGeneration(periphId)
o.unavailablePeriphs[periphId] = true
end
end


if not o.unavailablePeriphs[periphId] and
PeripheralCache.getGeneration(periphId) == slotGeneration and
o.map[slotId] and o.map[slotId].itemLimit == nil and
not o.verifiedLimits[slotId] then
cacheMissTasks = cacheMissTasks + 1
local slotNumber = slot.slot
local requestGeneration = slotGeneration
runner.spawn(function()
if PeripheralCache.getGeneration(periphId) ~= requestGeneration then
o.unavailablePeriphs[periphId] = true
return
end

local periph = PeripheralCache.wrap(periphId)
if not periph then
o.unavailablePeriphs[periphId] = true
return
end

local getItemLimit = periph.getItemLimit or function() return 64 end
local ok, limit = pcall(function()
return ConcurrencyPool.run(function()
if PeripheralCache.getGeneration(periphId) ~= requestGeneration then return nil end
return getItemLimit(slotNumber)
end)
end)

if not ok then
require('sigils.safety').fault(periphId,'read');PeripheralCache.invalidate(periphId)
o.unavailablePeriphs[periphId] = true
return
end
if PeripheralCache.getGeneration(periphId) ~= requestGeneration then
o.unavailablePeriphs[periphId] = true
return
end
if type(limit) ~= 'number' or limit ~= limit or limit < 0 or limit%1~=0 then
require('sigils.safety').fault(periphId,'read')
o.unavailablePeriphs[periphId] = true
return
end

local slotData = o.map[slotId]
if slotData then
slotData.itemLimit = limit
o.verifiedLimits[slotId] = true
else
o.unavailablePeriphs[periphId] = true
end
end)
end
end
end
end
end

if cacheMissTasks > 0 then runner.run_until_done() end
end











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

local invLists, invListGenerations = o:FetchInvLists(groups)
o:Fulfill(groups, invLists, invListGenerations)
end






function o:GetItemLimit(slot)
syncPeripheralGeneration(slot.periphId)
if o.missingPeriphs[slot.periphId] or o.unavailablePeriphs[slot.periphId] then return 0 end
local slotData = o.map[getSlotId(slot)]
if slotData == nil then return 64 end
return slotData.itemLimit or 64
end




function o:GetItemDetail(slot)
syncPeripheralGeneration(slot.periphId)
if o.missingPeriphs[slot.periphId] or o.unavailablePeriphs[slot.periphId] then return nil end
local slotData = o.map[getSlotId(slot)]
if slotData == nil then
return nil
end
return slotData.itemDetail
end




function o:GetEmptySlots (group)
local emptySlots = {}

for _, slot in Runtime.iter(group.slots) do
if o:slotConnected(slot) and o:GetItemDetail(slot) == nil then
table.insert(emptySlots, slot)
end
end

return emptySlots
end





function o:GetSlotsWithMatchingItems (group, filter)
local matchingSlots = {}

for _, slot in Runtime.iter(group.slots) do
if o:slotConnected(slot) then
local itemDetail = o:GetItemDetail(slot)
if itemDetail and filter(itemDetail) then
table.insert(matchingSlots, slot)
end
end
end

return matchingSlots
end




function o:GetNumExistingItemsAt(slot)
syncPeripheralGeneration(slot.periphId)
if o.missingPeriphs[slot.periphId] or o.unavailablePeriphs[slot.periphId] then return 0 end
local itemDetail = o:GetItemDetail(slot)
if itemDetail then
return itemDetail.count
end
return 0
end



function o:updateMissingPeriphs(missingPeriphs)
o.missingPeriphs = missingPeriphs or {}
end

return o
end

return ItemDetailAndLimitCache
                                                                                   	 		 
