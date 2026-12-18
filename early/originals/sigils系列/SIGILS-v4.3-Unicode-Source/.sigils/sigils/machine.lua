---machine.lua: Functions for initializing Machines

---A data structure for a machine with slot groups matching `/server/src/types/core-types.ts#Machine`
---@class Machine

---A data structure for a group of slots matching `/server/src/types/core-types.ts#Group`
---@class Group

---A data structure for an inventory slot on a peripheral matching `/server/src/types/core-types.ts#Group`
---@class Slot

local PeripheralCache = require('sigils.PeripheralCache')

local machineTemplates = {
  require('sigils.machines.chest'),
  require('sigils.machines.generic'),
  require('sigils.machines.fluidtank'),
}

local function addFluidTank (machine, periphId, groups)
  local groupId = periphId .. ':fluids'
  local fluidGroup = {
    id = groupId,
    slots = {
      {
        periphId = periphId,
        slot = nil,
      }
    },
    nickname = 'Fluid tank',
    fluid = true,
  }

  groups[groupId] = fluidGroup
  table.insert(machine.groups, groupId)
end

---Get the inventory size of a peripheral
---@param periphId string Peripheral ID
---@return number|nil size Inventory size, or nil if not an inventory
local function getInvSize(periphId)
  return PeripheralCache.getInventorySize(periphId)
end

---Initialize a new Machine from the given peripheral ID
---@param periphId string Peripheral ID to initialize as a Machine
---@return Machine|nil machine Newly initialized Machine
---@return Group[]|nil groups Newly initialized Groups in the Machine
local function fromPeriphId (periphId)
  for _, template in pairs(machineTemplates) do
    if template.canInitialize(periphId) then
      local machine, groups = template.initialize(periphId)
      if machine and groups then
        local wrapped = PeripheralCache.wrap(periphId)
        if not wrapped then return nil, nil end
        if type(wrapped.tanks) == 'function' then
          addFluidTank(machine, periphId, groups)
        end
        return machine, groups
      end
    end
  end
end

return {
  fromPeriphId = fromPeriphId,
}
