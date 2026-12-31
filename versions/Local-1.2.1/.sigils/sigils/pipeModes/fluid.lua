local Runtime = require('sigils.slotRuntime')
local Monitor = require('sigils.pipeMonitor')
local ConcurrencyPool = require('sigils.concurrencyPool')
local PeripheralCache = require('sigils.PeripheralCache')






local function tankHasMatchingFluid(periph, filter)
local matchingFluids = {}
local hasMatches = false
local tanks = ConcurrencyPool.run(function() return periph.tanks() end)


local tankNumbers = {}
for number, v in pairs(tanks) do
assert(number > 0 and number % 1 == 0 and type(v.name) == 'string' and v.name ~= '' and v.amount > 0 and v.amount % 1 == 0)
tankNumbers[#tankNumbers + 1] = number
end
table.sort(tankNumbers)
for _, number in ipairs(tankNumbers) do
local fluid = tanks[number]
if filter(fluid) then
hasMatches = true
table.insert(matchingFluids, fluid)
end
end
return hasMatches, matchingFluids, #tankNumbers > 0
end







local function getTransferOrders (origin, destination, missingPeriphs, filter, budget)
local orders = {}

for _, originSlot in Runtime.iter(origin.slots) do
if missingPeriphs[originSlot.periphId] then
Monitor.note(budget, 'missing')
else
local originPeriph = PeripheralCache.wrap(originSlot.periphId)

local hasMatches, matchingFluids = false, {}
if originPeriph and type(originPeriph.tanks) == 'function' then
local ok, matched, fluids, occupied = pcall(tankHasMatchingFluid, originPeriph, filter)
if ok then
hasMatches, matchingFluids = matched, fluids
if not matched then Monitor.note(budget, occupied and 'filtered' or 'empty') end
else
Monitor.note(budget, 'error')
require('sigils.safety').fault(originSlot.periphId, 'read')
PeripheralCache.invalidate(originSlot.periphId)
end
else
Monitor.note(budget, originPeriph and 'error' or 'missing')
end
if hasMatches then
for _, destSlot in Runtime.iter(destination.slots) do
if missingPeriphs[destSlot.periphId] then
Monitor.note(budget, 'missing')
else
for _, fluid in ipairs(matchingFluids) do
table.insert(orders, {from=originSlot, to=destSlot, fluidName=fluid.name})
end
end
end
end
end
end

return orders
end

return {
getTransferOrders = getTransferOrders,
}
         			
