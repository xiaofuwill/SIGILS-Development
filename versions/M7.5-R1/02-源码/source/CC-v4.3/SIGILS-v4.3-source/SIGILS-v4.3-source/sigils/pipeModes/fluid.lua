local Runtime = require('sigils.slotRuntime')
local ConcurrencyPool = require('sigils.concurrencyPool')
local PeripheralCache = require('sigils.PeripheralCache')

---Check whether the given peripheral's tank has a fluid matching the filter
---@param periph table CC Tweaked fluid_storage peripheral
---@param filter function<table, boolean> Filter function accepting a fluid
---@return boolean hasMatch Whether there's a fluid matching the filter
---@return table List of matching fluids
local function tankHasMatchingFluid(periph, filter)
  local matchingFluids = {}
  local hasMatches = false
  local tanks = ConcurrencyPool.run(function() return periph.tanks() end)
  -- tanks() is sparse. Traverse by tank number so a limited pipe always
  -- chooses matching fluids in the same order, including after empty tanks.
  local tankNumbers = {}
  for number in pairs(tanks) do tankNumbers[#tankNumbers + 1] = number end
  table.sort(tankNumbers)
  for _, number in ipairs(tankNumbers) do
    local fluid = tanks[number]
    if filter(fluid) then
      hasMatches = true
      table.insert(matchingFluids, fluid)
    end
  end
  return hasMatches, matchingFluids
end

---Get the transfer orders needed to transfer fluids from the origin fluid tanks
---to the destinations
---@param origin Group Origin fluid group to transfer from
---@param destination Group Destination fluid group to transfer to
---@param missingPeriphs table<string, boolean> Set of missing peripherals by ID
---@param filter function Filter function that accepts individual fluids returned by fluid_storage.tanks()
local function getTransferOrders (origin, destination, missingPeriphs, filter)
  local orders = {}

  for _, originSlot in Runtime.iter(origin.slots) do
    if not missingPeriphs[originSlot.periphId] then
      local originPeriph = PeripheralCache.wrap(originSlot.periphId)

      local hasMatches, matchingFluids = false, {}
      if originPeriph and type(originPeriph.tanks) == 'function' then
        local ok, matched, fluids = pcall(tankHasMatchingFluid, originPeriph, filter)
        if ok then
          hasMatches, matchingFluids = matched, fluids
        else
          PeripheralCache.invalidate(originSlot.periphId)
        end
      end
      if hasMatches then
        for _, destSlot in Runtime.iter(destination.slots) do
          if not missingPeriphs[destSlot.periphId] then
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
