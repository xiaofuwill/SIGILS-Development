local PeripheralCache = require('sigils.PeripheralCache')

---Determine whether the peripheral is a chest-like inventory.
---@param periphId string
---@return boolean
local function canInitialize(periphId)
  local periph = PeripheralCache.wrap(periphId)
  if not periph or type(periph.size) ~= 'function' then return false end

  local inventorySize = PeripheralCache.getInventorySize(periphId)
  if type(inventorySize) ~= 'number' then return false end

  return not not (
    string.match(periphId, '^create:creative_crate_%d+$') or
    string.find(periphId, 'minecraft:chest_') or
    string.find(periphId, 'minecraft:trapped_chest_') or
    string.find(periphId, 'minecraft:barrel_') or
    string.find(periphId, 'minecraft:dispenser_') or
    string.find(periphId, 'minecraft:dropper_') or
    string.find(periphId, 'minecraft:hopper_') or
    (string.find(periphId, 'minecraft:') and string.find(periphId, '_shulker_box_')) or
    inventorySize >= 8
  )
end

---Create one group containing every slot of this inventory.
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
  local groupId = periphId .. ':g1'
  local group = {
    id = groupId,
    slots = {},
    nickname = 'Inventory',
    autoFull = { [periphId] = inventorySize },
  }

  for slotNbr = 1, inventorySize do
    table.insert(group.slots, { periphId = periphId, slot = slotNbr })
  end

  groups[groupId] = group
  table.insert(machine.groups, groupId)
  return machine, groups
end

return {
  canInitialize = canInitialize,
  initialize = initialize,
}
       	 		 
