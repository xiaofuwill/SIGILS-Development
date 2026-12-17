local generations = {}
local devices = {}
local types = {}
local invalidations = 0
local filterCalls = 0
local epoch = 0

package.loaded['sigils.PeripheralCache'] = {
  getGeneration = function(id) return tostring(generations[id] or 0) end,
  invalidate = function(id) generations[id] = (generations[id] or 0) + 1; invalidations = invalidations + 1 end,
  wrap = function(id) return devices[id] end,
}
package.loaded['sigils.concurrencyPool'] = { run = function(fn) return fn() end }
package.loaded['sigils.filter'] = {
  needsPackageContents = function(expression) assert(not expression or expression:sub(1,1) == '#'); return false end,
  getFilterFn = function(expression)
    return function(detail)
      filterCalls = filterCalls + 1
      if expression == nil or expression == '' then return true end
      return detail.package and detail.package.address == string.sub(expression, 2)
    end
  end,
}
package.loaded['sigils.logging'] = { LOGGER = { warn = function() end } }

local typesMap = types
peripheral = { getType = function(id) return typesMap[id] end }
local Transport = require('sigils.packageTransport')

local function reset()
  epoch = epoch + 10
  devices, types, generations = {}, {}, { src = epoch, dst = epoch }
  invalidations, filterCalls = 0, 0
  typesMap = types
end

local function run(sourceId, sourceSlot, destId, destSlot, filter)
  local pipe = { from = 'from', to = 'to', filter = filter }
  local groups = {
    from = { slots = { { periphId = sourceId, slot = sourceSlot } } },
    to = { slots = { { periphId = destId, slot = destSlot } } },
  }
  assert(Transport.isApplicable(groups.from, groups.to))
  local ok, result = pcall(Transport.process, pipe, groups)
  if not ok then print('process error', result) end
  assert(ok and result == true)
end

-- Packager -> ordinary inventory uses PackagerPeripheral.pushPackage.
reset()
local pushed = 0
local held = { getAddress = function() return 'A' end }
types.src, types.dst = 'Create_Packager', 'minecraft:chest'
devices.src = { getPackage = function() return held end, pushPackage = function(name, slot)
  assert(name == 'dst' and slot == 3); pushed = pushed + 1; return 1
end }
devices.dst = {}
run('src', 1, 'dst', 3, '#A')
assert(pushed == 1 and invalidations == 2)

-- Ordinary inventory -> Packager uses destination.pullPackage with source slot.
reset()
local pulled = 0
types.src, types.dst = 'minecraft:chest', 'Create_Packager'
devices.src = { list = function() return { [4] = { name = 'create:cardboard_package', nbt = 'abc', count = 1 } } end,
  getItemDetail = function(slot) assert(slot == 4); return { name = 'create:cardboard_package', package = { getAddress = function() return 'A' end } } end }
devices.dst = { pullPackage = function(name, slot) assert(name == 'src' and slot == 4); pulled = pulled + 1; return 1 end }
run('src', 4, 'dst', 1, '#A')
assert(pulled == 1)

-- Re-Packager -> Packager uses destination.pullPackage; Re-Packager has no pushPackage.
reset()
pulled = 0
types.src, types.dst = 'Create_Repackager', 'Create_Packager'
devices.src = { getPackage = function() return { getAddress = function() return 'A' end } end }
devices.dst = { pullPackage = function(name, slot) assert(name == 'src' and slot == 1); pulled = pulled + 1; return 1 end }
run('src', 1, 'dst', 1, '#A')
assert(pulled == 1)

-- Re-Packager -> ordinary inventory is intentionally not attempted (no API).
reset()
local unsafePush = 0
types.src, types.dst = 'Create_Repackager', 'minecraft:chest'
devices.src = { getPackage = function() return { getAddress = function() return 'A' end } end }
devices.dst = { pushItems = function() unsafePush = unsafePush + 1 end }
run('src', 1, 'dst', 1, '#A')
assert(unsafePush == 0)

-- Packager -> Re-Packager uses pushPackage; Re-Packager's item handler accepts packages.
reset()
pushed = 0
types.src, types.dst = 'Create_Packager', 'Create_Repackager'
devices.src = { getPackage = function() return { getAddress = function() return 'A' end } end,
  pushPackage = function(name, slot) assert(name == 'dst' and slot == 1); pushed = pushed + 1; return 1 end }
devices.dst = {}
run('src', 1, 'dst', 1, '#A')
assert(pushed == 1)

-- Ordinary inventory -> Re-Packager has no documented pullPackage endpoint.
reset()
local unsupportedPull = 0
types.src, types.dst = 'minecraft:chest', 'Create_Repackager'
devices.src = { list = function() return { [2] = { name = 'create:cardboard_package', nbt = 'n', count = 1 } } end,
  getItemDetail = function() return { name = 'create:cardboard_package', package = { address = 'A' } } end,
  pushItems = function() unsupportedPull = unsupportedPull + 1 end }
devices.dst = { pullPackage = function() unsupportedPull = unsupportedPull + 1; return 1 end }
run('src', 2, 'dst', 1, '#A')
assert(unsupportedPull == 0)

-- Address mismatch never invokes transfer API.
reset()
pushed = 0
types.src, types.dst = 'Create_Packager', 'minecraft:chest'
devices.src = { getPackage = function() return { getAddress = function() return 'B' end } end,
  pushPackage = function() pushed = pushed + 1; return 1 end }
devices.dst = {}
run('src', 1, 'dst', 1, '#A')
assert(pushed == 0)

-- A regular inventory package's address is cached as a string for the same
-- peripheral generation + slot + item identity (the Lua object is not cached).
reset()
local detailCalls, pulls = 0, 0
types.src, types.dst = 'minecraft:chest', 'Create_Packager'
devices.src = { list = function() return { [2] = { name = 'create:cardboard_package', nbt = 'stable', count = 1 } } end,
  getItemDetail = function() detailCalls = detailCalls + 1; return { name = 'create:cardboard_package', package = { getAddress = function() return 'A' end } } end }
devices.dst = { pullPackage = function() pulls = pulls + 1; return 0 end }
run('src', 2, 'dst', 1, '#A')
run('src', 2, 'dst', 1, '#A')
assert(detailCalls == 1 and pulls == 2)
generations.src = generations.src + 1
devices.src.getItemDetail = function() detailCalls = detailCalls + 1; return { name = 'create:cardboard_package', package = { address = 'B' } } end
run('src', 2, 'dst', 1, '#B')
assert(detailCalls == 2 and pulls == 3)

-- Peripheral API errors invalidate both endpoints and do not escape the dispatcher.
reset()
types.src, types.dst = 'Create_Packager', 'minecraft:chest'
devices.src = { getPackage = function() return { getAddress = function() return 'A' end } end,
  pushPackage = function() error('simulated busy peripheral') end }
devices.dst = {}
run('src', 1, 'dst', 1, '#A')
assert(generations.src > epoch and generations.dst > epoch)

print('packageTransport tests: 9 passed')
