-- Centralized peripheral wrapper and inventory-size cache.
-- Short TTLs limit stale wrappers; attach/detach events invalidate immediately.
local ConcurrencyPool = require('sigils.concurrencyPool')
local PackageEndpoint = require('sigils.packageEndpoint')

local Atlas = require('sigils.atlas')
local PeripheralCache = { canReceive = Atlas.target }
local WRAPPER_TTL = 5
local SIZE_TTL = 30
local wrappers = {}
local sizes = {}
local generations = {}
local globalGeneration = 0

local function now()
  return os.clock()
end

local function generationOf(periphId)
  return tostring(globalGeneration) .. ':' .. tostring(generations[periphId] or 0)
end

local function isPresent(periphId)
  if type(peripheral.isPresent) ~= 'function' then return true end
  local ok, present = pcall(peripheral.isPresent, periphId)
  return ok and present == true
end

function PeripheralCache.wrap(periphId)
  if not Atlas.allows(periphId) then return nil end
  if type(periphId) ~= 'string' or periphId == '' then return nil end

  local timestamp = now()
  local generation = generationOf(periphId)
  local entry = wrappers[periphId]
  if entry and entry.generation == generation and timestamp < entry.expiresAt and isPresent(periphId) then
    return entry.value
  end

  if entry then PackageEndpoint.forget(entry.value) end
  wrappers[periphId] = nil
  sizes[periphId] = nil
  if not isPresent(periphId) then return nil end

  local ok, wrapped = pcall(peripheral.wrap, periphId)
  if not ok or type(wrapped) ~= 'table' then return nil end

  -- peripheral.wrap() is synchronous, but retain the generation check so this
  -- remains safe if the implementation changes or a test double yields.
  if generationOf(periphId) ~= generation or not isPresent(periphId) then
    return nil
  end

  wrappers[periphId] = {
    value = wrapped,
    expiresAt = timestamp + WRAPPER_TTL,
    generation = generation,
  }
  return wrapped
end

function PeripheralCache.isPackageEndpoint(periphId, wrapped)
  return PackageEndpoint.kind(periphId, wrapped or PeripheralCache.wrap(periphId)) ~= nil
end

-- Reclaiming whole-inventory ownership must not rely on the 30s size cache.
function PeripheralCache.getInventorySize(periphId, fresh)
  if type(periphId) ~= 'string' or periphId == '' then return nil end

  local timestamp = now()
  local generation = generationOf(periphId)
  local entry = sizes[periphId]
  if not fresh and entry and entry.generation == generation and timestamp < entry.expiresAt and isPresent(periphId) then
    return entry.value
  end

  sizes[periphId] = nil
  local wrapped = PeripheralCache.wrap(periphId)
  if not wrapped then return nil end
  if PeripheralCache.isPackageEndpoint(periphId, wrapped) then return 1 end
  if type(wrapped.size) ~= 'function' then return nil end

  local ok, size = pcall(function()
    return ConcurrencyPool.run(function()
      if generationOf(periphId) ~= generation or not isPresent(periphId) then
        return nil
      end
      return wrapped.size()
    end)
  end)
  if not ok then
    PeripheralCache.invalidate(periphId)
    return nil
  end

  -- The size call can yield while waiting for a peripheral. Do not cache a
  -- result from a peripheral detached/replaced during that wait.
  if generationOf(periphId) ~= generation or not isPresent(periphId) then
    return nil
  end

  if type(size) ~= 'number' or size ~= size or size < 0 or size % 1 ~= 0 then
    PeripheralCache.invalidate(periphId)
    return nil
  end

  sizes[periphId] = {
    value = size,
    expiresAt = now() + SIZE_TTL,
    generation = generation,
  }
  return size
end

function PeripheralCache.getGeneration(periphId)
  if type(periphId) ~= 'string' or periphId == '' then return tostring(globalGeneration) end
  return generationOf(periphId)
end

function PeripheralCache.invalidate(periphId)
  if periphId == nil then
    globalGeneration = globalGeneration + 1
    for _, entry in pairs(wrappers) do PackageEndpoint.forget(entry.value) end
    wrappers = {}
    sizes = {}
    return
  end

  generations[periphId] = (generations[periphId] or 0) + 1
  if wrappers[periphId] then PackageEndpoint.forget(wrappers[periphId].value) end
  wrappers[periphId] = nil
  sizes[periphId] = nil
end

function PeripheralCache.getStats()
  local wrapperCount, sizeCount = 0, 0
  for _ in pairs(wrappers) do wrapperCount = wrapperCount + 1 end
  for _ in pairs(sizes) do sizeCount = sizeCount + 1 end
  return { wrappers = wrapperCount, inventorySizes = sizeCount }
end

return PeripheralCache
                                                                                                		 
