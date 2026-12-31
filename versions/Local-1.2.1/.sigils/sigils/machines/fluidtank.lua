local PeripheralCache = require('sigils.PeripheralCache')

---Determine whether the peripheral is a fluid tank without an item inventory.
---@param periphId string
---@return boolean
local function canInitialize(periphId)
  local periph = PeripheralCache.wrap(periphId)
  if not periph or type(periph.tanks) ~= 'function' then return false end

  local inventorySize = PeripheralCache.getInventorySize(periphId)
  if type(periph.size) == 'function' and type(inventorySize) ~= 'number' then
    return false
  end
  local isInventory = type(inventorySize) == 'number' and inventorySize > 0
  return not isInventory
end

---Create an empty machine; machine.lua adds the fluid group.
---@param periphId string
---@return Machine
---@return Group[]
local function initialize(periphId)
  return {
    id = periphId,
    groups = {},
    nickname = nil,
  }, {}
end

return {
  canInitialize = canInitialize,
  initialize = initialize,
}
                                                                                       	   
