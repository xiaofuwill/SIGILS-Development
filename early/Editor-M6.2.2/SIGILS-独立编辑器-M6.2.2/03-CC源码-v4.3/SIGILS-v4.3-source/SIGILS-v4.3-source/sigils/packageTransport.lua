-- Dedicated Create 6.0.8 ComputerCraft package transport.
-- Packager peripherals expose package-specific methods; their ordinary
-- list()/pushItems() view is not equivalent to the held package inventory.
local PeripheralCache = require('sigils.PeripheralCache')
local ConcurrencyPool = require('sigils.concurrencyPool')
local Filter = require('sigils.filter')
local LOGGER = require('sigils.logging').LOGGER

local PackageTransport = {}
local CREATE_PACKAGER = 'Create_Packager'
local CREATE_REPACKAGER = 'Create_Repackager'
local PACKAGE_ADDRESS_CACHE_LIMIT = 512
local packageAddressCache = {}
local packageAddressOrder = {}
local peripheralTypeCache = {}

local function getPeripheralType(periphId)
  local generation = PeripheralCache.getGeneration(periphId)
  local cached = peripheralTypeCache[periphId]
  if cached and cached.generation == generation then return cached.value end

  local value
  if type(peripheral.getType) == 'function' then
    local ok, result = pcall(peripheral.getType, periphId)
    if ok and type(result) == 'string' then value = result end
  end
  peripheralTypeCache[periphId] = { generation = generation, value = value }
  return value
end

local function isCreateType(value)
  return value == CREATE_PACKAGER or value == CREATE_REPACKAGER
end

local function isPackageName(name)
  return type(name) == 'string' and
    (name == 'create:package' or string.find(name, '^create:cardboard_package') ~= nil)
end

local function readPackageAddress(packageObject)
  if type(packageObject) ~= 'table' then return nil end
  if type(packageObject.getAddress) == 'function' then
    local ok, address = pcall(packageObject.getAddress)
    if ok and type(address) == 'string' then return address end
    return nil
  end
  if type(packageObject.address) == 'string' then return packageObject.address end
  return nil
end

local function getCachedInventoryPackageAddress(periphId, slotNumber, item, periph)
  local generation = PeripheralCache.getGeneration(periphId)
  local key = table.concat({ generation, periphId, tostring(slotNumber), item.name,
    item.nbt or '', tostring(item.count or 1) }, '\31')
  local cached = packageAddressCache[key]
  if cached ~= nil then return cached end

  if type(periph.getItemDetail) ~= 'function' then return nil end
  local ok, detail = pcall(function()
    return ConcurrencyPool.run(function()
      if PeripheralCache.getGeneration(periphId) ~= generation then return nil end
      return periph.getItemDetail(slotNumber)
    end)
  end)
  if not ok then
    PeripheralCache.invalidate(periphId)
    return nil
  end
  if type(detail) ~= 'table' or detail.name ~= item.name then return nil end

  local address = readPackageAddress(detail.package)
  if address == nil or PeripheralCache.getGeneration(periphId) ~= generation then return nil end

  packageAddressCache[key] = address
  packageAddressOrder[#packageAddressOrder + 1] = key
  if #packageAddressOrder > PACKAGE_ADDRESS_CACHE_LIMIT then
    local expired = table.remove(packageAddressOrder, 1)
    packageAddressCache[expired] = nil
  end
  return address
end

local function makePackageDetail(address)
  return {
    name = 'create:cardboard_package',
    displayName = 'Cardboard Package',
    count = 1,
    tags = { ['create:packages'] = true },
    package = { address = address },
  }
end

local function runCall(periphId, fn)
  local ok, result = pcall(function()
    return ConcurrencyPool.run(fn)
  end)
  if not ok then
    return nil, result
  end
  return result
end

local function tryPushFromPackager(sourceName, source, destSlot)
  if type(source) ~= 'table' or type(source.pushPackage) ~= 'function' then return 0 end
  local moved, err = runCall(sourceName, function()
    return source.pushPackage(destSlot.periphId, destSlot.slot)
  end)
  if type(moved) ~= 'number' or moved < 0 then
    PeripheralCache.invalidate(sourceName)
    PeripheralCache.invalidate(destSlot.periphId)
    if err then LOGGER:warn('Create pushPackage failed: ' .. tostring(err)) end
    return 0
  end
  if moved > 0 then
    PeripheralCache.invalidate(sourceName)
    PeripheralCache.invalidate(destSlot.periphId)
  end
  return moved
end

local function tryPullIntoPackager(destName, dest, sourceName, sourceSlot)
  if type(dest) ~= 'table' or type(dest.pullPackage) ~= 'function' then return 0 end
  local moved, err = runCall(destName, function()
    return dest.pullPackage(sourceName, sourceSlot)
  end)
  if type(moved) ~= 'number' or moved < 0 then
    PeripheralCache.invalidate(sourceName)
    PeripheralCache.invalidate(destName)
    if err then LOGGER:warn('Create pullPackage failed: ' .. tostring(err)) end
    return 0
  end
  if moved > 0 then
    PeripheralCache.invalidate(sourceName)
    PeripheralCache.invalidate(destName)
  end
  return moved
end

local function getHeldPackage(periphId, periph)
  if type(periph) ~= 'table' or type(periph.getPackage) ~= 'function' then return nil end
  local packageObject, err = runCall(periphId, function() return periph.getPackage() end)
  if err then PeripheralCache.invalidate(periphId); return nil end
  if packageObject == nil then return nil end
  if type(packageObject) ~= 'table' then return nil end
  local address = readPackageAddress(packageObject)
  if address == nil then return nil end
  return address
end

local function getDestinations(toGroup)
  local destinations, seen = {}, {}
  for _, slot in ipairs(toGroup.slots or {}) do
    local key = slot.periphId .. '/' .. tostring(slot.slot)
    if not seen[key] then
      seen[key] = true
      destinations[#destinations + 1] = slot
    end
  end
  return destinations
end

local function transferHeldPackage(sourceName, sourceType, source, address, filter, destinations)
  if not filter(makePackageDetail(address)) then return end
  for _, destination in ipairs(destinations) do
    local destinationType = getPeripheralType(destination.periphId)
    local moved = 0
    if sourceType == CREATE_PACKAGER then
      -- PackagerPeripheral.pushPackage() can insert into ordinary inventories,
      -- Packagers, and Re-Packagers through their Forge item-handler capability.
      moved = tryPushFromPackager(sourceName, source, destination)
    elseif destinationType == CREATE_PACKAGER then
      -- Re-Packager has no pushPackage API. Packager.pullPackage() can extract
      -- its held package through the source peripheral's item-handler capability.
      moved = tryPullIntoPackager(destination.periphId, PeripheralCache.wrap(destination.periphId), sourceName, 1)
    end
    if moved > 0 then break end -- source snapshot is stale after a successful move
  end
end

local function transferInventoryPackages(sourceName, source, sourceSlots, filter, destinations)
  local ok, contents = pcall(function()
    return ConcurrencyPool.run(function() return source.list() end)
  end)
  if not ok or type(contents) ~= 'table' then
    PeripheralCache.invalidate(sourceName)
    return
  end

  for _, slotNumber in ipairs(sourceSlots) do
    local item = contents[slotNumber]
    if item and isPackageName(item.name) and type(item.count) == 'number' and item.count > 0 then
      local address = getCachedInventoryPackageAddress(sourceName, slotNumber, item, source)
      if address ~= nil and filter(makePackageDetail(address)) then
        local transferred = false
        for _, destination in ipairs(destinations) do
          if getPeripheralType(destination.periphId) == CREATE_PACKAGER then
            local moved = tryPullIntoPackager(destination.periphId, PeripheralCache.wrap(destination.periphId), sourceName, slotNumber)
            if moved > 0 then transferred = true; break end
          end
        end
        if transferred then break end -- re-read the source list next cycle after invalidation
      end
    end
  end
end

-- Returns nil when this pipe has no Create package endpoint; otherwise returns
-- true after handling the package-only route. This prevents unsafe fallback to
-- ordinary pushItems() for Create's 6.0.8 custom peripherals.
function PackageTransport.isApplicable(fromGroup, toGroup)
  for _, group in ipairs({ fromGroup, toGroup }) do
    for _, slot in ipairs((group and group.slots) or {}) do
      if isCreateType(getPeripheralType(slot.periphId)) then return true end
    end
  end
  return false
end

function PackageTransport.process(pipe, groupMap)
  local fromGroup = groupMap[pipe.from]
  local toGroup = groupMap[pipe.to]
  if not fromGroup or not toGroup then return true end

  local filter = Filter.getFilterFn(pipe.filter)
  local destinations = getDestinations(toGroup)
  if #destinations == 0 then return true end

  local sourceSlotsByPeripheral = {}
  for _, slot in ipairs(fromGroup.slots or {}) do
    sourceSlotsByPeripheral[slot.periphId] = sourceSlotsByPeripheral[slot.periphId] or {}
    table.insert(sourceSlotsByPeripheral[slot.periphId], slot.slot)
  end

  for sourceName, sourceSlots in pairs(sourceSlotsByPeripheral) do
    local sourceType = getPeripheralType(sourceName)
    local source = PeripheralCache.wrap(sourceName)
    if source and isCreateType(sourceType) then
      local address = getHeldPackage(sourceName, source)
      if address ~= nil then
        transferHeldPackage(sourceName, sourceType, source, address, filter, destinations)
      end
    elseif source and type(source.list) == 'function' then
      transferInventoryPackages(sourceName, source, sourceSlots, filter, destinations)
    end
  end
  return true
end

return PackageTransport
