local PeripheralCache = require('sigils.PeripheralCache')

local AUTO_GROUP_NICKNAMES = {
  furnace = {'Top', 'Fuel', 'Result'},
  brewingStand = {'Bottle', 'Bottle', 'Bottle', 'Ingredient', 'Blaze Powder'},
}

---Determine whether the peripheral exposes a non-empty inventory.
---@param periphId string
---@return boolean
local function canInitialize(periphId)
  local periph = PeripheralCache.wrap(periphId)
  if not periph or type(periph.size) ~= 'function' then return false end
  local inventorySize = PeripheralCache.getInventorySize(periphId)
  return type(inventorySize) == 'number' and inventorySize > 0
end

---Create one group for each slot of a generic inventory.
---@param periphId string
---@return Machine|nil machine
---@return Group[]|nil groups
local function initialize(periphId)
  local inventorySize = PeripheralCache.getInventorySize(periphId)
  if type(inventorySize) ~= 'number' or inventorySize < 1 then return nil, nil end

  local machine = {
    id = periphId,
    groups = {},
    nickname = nil,
  }
  local groups = {}

  for slotNbr = 1, inventorySize do
    local nicknames = {}
    if (
      (string.find(periphId, 'minecraft:') and string.find(periphId, 'furnace_')) or
      string.find(periphId, 'minecraft:smoker_')
    ) then
      nicknames = AUTO_GROUP_NICKNAMES.furnace
    elseif string.find(periphId, 'minecraft:brewing_stand_') then
      nicknames = AUTO_GROUP_NICKNAMES.brewingStand
    end

    local groupId = periphId .. ':g' .. slotNbr
    groups[groupId] = {
      id = groupId,
      slots = {{ periphId = periphId, slot = slotNbr }},
      nickname = nicknames[slotNbr] or ('Slot ' .. slotNbr),
    }
    table.insert(machine.groups, groupId)
  end

  return machine, groups
end

return {
  canInitialize = canInitialize,
  initialize = initialize,
}
       	 			
