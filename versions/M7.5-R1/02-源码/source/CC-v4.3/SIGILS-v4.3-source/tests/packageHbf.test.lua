-- Run from the outer CC source root with SIGILS-v4.3-source/?.lua on package.path.
-- Real SIGILS cache, classifier, machine templates, glob, filter, semaphore and
-- transport. Only the CC environment and actual modem devices are mocked.
local devices, types, clock = {}, {}, 0
os.clock = function() return clock end
os.epoch = function() return clock * 1000 end
unpack = table.unpack
peripheral = {
  wrap = function(id) return devices[id] end,
  isPresent = function(id) return devices[id] ~= nil end,
  getType = function(id) return table.unpack(types[id] or { 'unknown' }) end,
  getNames = function()
    local names = {}
    for id in pairs(devices) do names[#names + 1] = id end
    return names
  end,
}
package.loaded['sigils.logging'] = { LOGGER = { warn = function() end } }
local Cache = require('sigils.PeripheralCache')
local Machine = require('sigils.machine')
local Transport = require('sigils.packageTransport')
local Filter = require('sigils.filter')
local Address = require('sigils.packageAddress')
local Pool = require('sigils.concurrencyPool')
local passed = 0
local function test(name, fn)
  devices, types = {}, {}
  Cache.invalidate()
  local ok, err = pcall(fn)
  assert(ok, name .. ': ' .. tostring(err))
  assert(Pool.getStats().active == 0, 'leaked concurrency permit')
  passed = passed + 1
end
local function group(...)
  local slots = {}
  for _, id in ipairs({ ... }) do
    slots[#slots + 1] = type(id) == 'table' and id or { periphId = id, slot = 1 }
  end
  return { slots = slots }
end
local function run(from, to, options)
  local pipe = options or {}
  pipe.from, pipe.to = 'a', 'b'
  assert(Transport.isApplicable(from, to))
  local handled, moved, writes = Transport.process(pipe, { a = from, b = to })
  assert(handled == true)
  return moved, writes
end
local function at(address)
  return { getAddress = function() return address end }
end
local function holding(pkg)
  return { getPackage = function() return pkg end }
end
local function item(hash)
  return { name = 'create:cardboard_package_12x10', count = 1, nbt = hash }
end

test('project held slots, never working inventory or a network modem', function()
  local unsafe = 0
  local function trap() unsafe = unsafe + 1; return 32 end
  devices.a = { getPackage = function() end, list = trap, makePackage = trap,
    getAddress = function() return 'farm_b' end }
  devices.b = { size = trap, pushItems = trap, list = trap, tanks = trap }
  types.b = { 'inventory', 'create:re_packager' }
  devices.c = { size = function() return 9 end, getAddress = function() return 'farm_a' end, pushItems = trap }
  devices.d = at('postal')
  types.d = { 'Create_Frogport' }
  devices.modem = at('ethernet')
  for _, id in ipairs({ 'a', 'b', 'd' }) do
    local m, groups = Machine.fromPeriphId(id)
    assert(m.groups[1] == id .. ':g1')
    local g = groups[m.groups[1]]
    assert(#g.slots == 1 and g.slots[1].slot == 1 and g.slots[1].periphId == id and not g.fluid)
    assert(Cache.getInventorySize(id) == 1 and Cache.isPackageEndpoint(id))
    if id == 'b' then assert(groups[m.groups[2]].fluid) end
  end
  assert(not Machine.fromPeriphId('modem'))
  local _, groups = Machine.fromPeriphId('c')
  assert(#groups['c:g1'].slots == 9 and not Cache.isPackageEndpoint('c'))
  assert(not Transport.isApplicable(group('c'), group('modem')))
  assert(run(group('a', 'b'), group('c')) == 0 and unsafe == 0)
  devices.a = devices.c
  Cache.invalidate('a')
  assert(not Cache.isPackageEndpoint('a') and Cache.getInventorySize('a') == 9)
end)

test('symmetric HBF globs are distinct from case-sensitive SIGILS filters', function()
  assert(Address.allows(' Farm_* ', 'farm_B'))
  assert(Address.allows('farm_B', ' FARM_? '))
  assert(Address.allows('A[2].*', 'a[2].foo') and not Address.allows('A[2].*', 'A2.foo'))
  assert(Address.allows('台?', '台北') and not Address.allows('farm_AA', 'farm_?'))
  assert(Address.allows('', 'b') and Address.allows('a', ''))
  assert(not Address.allows(nil, 'b') and not Address.allows('a', nil))
  assert(not Filter.getFilterFn('#A')({ package = 'a' }))
  assert(Filter.getFilterFn('addr:arm')({ package = 'FARM' }))
  assert(not Filter.getFilterFn('!#A')(item('opaque')))
  assert(not Filter.getFilterFn('!addr:a')(item('opaque')))
end)

local shapes = {
  function(a) return { package = at(a) } end,
  function(a) return { package = { address = a } } end,
  function(a) return { package = a } end,
  function(a) return at(a) end,
  function(a) return { nbt = { Address = a } } end,
  function(a) return { nbt = 'opaque hash', tag = { Address = a } } end,
  function(a) return { package = { getAddress = function() error('absent') end, address = '' }, tag = { Address = a } } end,
}
for n, shape in ipairs(shapes) do
  test('pull only selected, matching package; shape ' .. n, function()
    local pulled, unsafe = {}, 0
    devices.chest = {
      list = function() return { item(), item(), item(), { name = 'minecraft:stone', count = 64 } } end,
      getItemDetail = function(slot)
        if slot == 1 or slot == 4 then unsafe = unsafe + 1 end
        local detail = shape(slot == 2 and 'wrong' or 'Farm_B')
        detail.name = item().name
        return detail
      end,
      pushItems = function() unsafe = unsafe + 1 end,
    }
    devices.dest = at('farm_?')
    devices.dest.pullPackage = function(id, slot) pulled[#pulled + 1] = id .. slot; return 1 end
    local source = group({periphId='chest',slot=4}, {periphId='chest',slot=2}, {periphId='chest',slot=3})
    assert(run(source, group('dest')) == 1)
    assert(#pulled == 1 and pulled[1] == 'chest3' and unsafe == 0)
    assert(Filter.getFilterFn('#Farm_*')(shape('Farm_B')))
    assert(not Filter.getFilterFn('!#Farm_*')(shape('Farm_B')))
  end)
end

test('held package equal to source address must not be erased; deduplicate old slots', function()
  local pushed, global = {}, 0
  devices.src = holding(at('Farm_B'))
  devices.src.getAddress = function() return 'Farm_B' end
  devices.src.setAddress = function() global = global + 1 end
  devices.src.pushPackage = function(id, slot) pushed[#pushed + 1] = id .. slot; return 1 end
  devices.wrong, devices.right = at('farm_A'), at(' farm_b ')
  local source = group('src', {periphId='src', slot=7})
  assert(run(source, group('src', 'wrong')) == 0)
  assert(run(source, group('wrong', {periphId='right', slot=5}), {filter='#Farm_B'}) == 1)
  assert(run(source, group('right'), {filter='!#Farm_B'}) == 0)
  assert(#pushed == 1 and pushed[1] == 'right5' and global == 0)
end)

test('address writes are not moves and never change defaults or existing addresses', function()
  local value, writes, unsafe = '', 0, 0
  local pkg = { getAddress = function() return value end,
    setAddress = function(addr) value = addr; writes = writes + 1 end }
  devices.src = holding(pkg)
  local function trap() unsafe = unsafe + 1 end
  devices.src.setAddress, devices.src.makePackage, devices.src.pushItems = trap, trap, trap
  devices.a, devices.b, devices.wild = at(' a '), at('b'), at('a*')
  local moved, labelled = run(group('src'), group('wild', 'a'))
  assert(moved == 0 and labelled == 1 and value == 'a')
  for _, existing in ipairs({'a', 'b', 'other', 'a*'}) do
    value = existing
    moved, labelled = run(group('src'), group('a', 'b'))
    assert(moved == 0 and labelled == 0 and value == existing)
  end
  devices.src.getPackage = function() return at('') end
  assert(run(group('src'), group('a')) == 0)
  assert(unsafe == 0 and writes == 1)
end)

test('prefer direct pull, not fallback for busy or failed API', function()
  local pulls, labels = 0, 0
  devices.src = holding({ address = '', setAddress = function() labels = labels + 1 end })
  devices.a, devices.b = at('a'), at('b')
  devices.b.pullPackage = function(id, slot) pulls = pulls + 1; assert(id == 'src' and slot == 1); return 1 end
  local from, to = group('src'), group('a', 'b')
  assert(run(from, to) == 1 and pulls == 1)
  devices.b.pullPackage = function() return 0 end
  assert(run(from, to) == 0)
  devices.b.pullPackage = function() error('detached') end
  assert(run(from, to) == 0 and labels == 0)
end)

test('inventory address cache expires and missing hashes are not reused', function()
  local value, hash, reads, pulls = 'a', 'stable', 0, 0
  devices.src = { list = function() return {item(hash)} end,
    getItemDetail = function() reads = reads + 1; return { name = item().name, package = value } end }
  devices.dst = at('a')
  devices.dst.pullPackage = function() pulls = pulls + 1; return 0 end
  local function try() run(group('src'), group('dst')) end
  try(); try(); assert(reads == 1 and pulls == 2)
  clock, value = clock + 5, 'b'
  try(); assert(reads == 2 and pulls == 2)
  hash, value = nil, 'a'; try()
  value = 'b'; try(); assert(reads == 4 and pulls == 3)
  devices.dst.getAddress = function() return 'b' end
  try(); assert(pulls == 4)
end)

test('failed reads, stale generation and unknown metadata cannot route', function()
  local calls = 0
  devices.a = holding({getAddress = function() error('unknown') end})
  devices.a.pushPackage = function() calls = calls + 1; return 1 end
  devices.b = at('A')
  assert(run(group('a'), group('b')) == 0)
  devices.a.getPackage = function() return at('A') end
  devices.b.getAddress = function() error('bad read') end
  assert(run(group('a'), group('b')) == 0)
  devices.b.getAddress = function() Cache.invalidate('a'); return 'A' end
  assert(run(group('a'), group('b')) == 0)
  devices.a = { list = function() return {item()} end,
    getItemDetail = function() Cache.invalidate('a'); return {name=item().name,package='A'} end }
  devices.b = { pullPackage = function() calls = calls + 1; return 1 end }
  Cache.invalidate()
  assert(run(group('a'), group('b')) == 0 and calls == 0)
end)

test('enabled defaults true; limit is aggregate over all sources, reset each round', function()
  local calls = 0
  for _, id in ipairs({ 'a', 'b', 'c' }) do
    devices[id] = holding({ package = 'farm_*' })
    devices[id].pushPackage = function() calls = calls + 1; return 1 end
  end
  devices.dst = at('farm_2')
  local from, to = group('a', 'b', 'c'), group('dst')
  assert(run(from, to, { enabled=false }) == 0 and calls == 0)
  assert(run(from, to, { limit=2, priority=-1 }) == 2 and calls == 2)
  assert(run(from, to, { limit=2 }) == 2 and calls == 4)
  assert(run(from, to, { limit=0 }) == 3 and calls == 7)
  assert(run(from, to) == 3 and calls == 10)
end)

test('factory detects no-size packagers, handles detach and new availability', function()
  local Factory = require('sigils.factory')
  devices.src = holding(at('a'))
  devices.other = { makePackage = function() error('must not make') end }
  devices.wired = at('modem')
  devices.dst = { getAddress = function() return 'a' end }
  types.dst = { 'Create_Repackager' }
  local factory = Factory.autodetectFactory()
  assert(factory.machines.src and factory.machines.other and factory.machines.dst)
  assert(not factory.machines.wired)
  local source, dest = factory.groups['src:g1'], factory.groups['dst:g1']
  assert(Transport.isApplicable(source, dest))
  devices.src.pushPackage = function(id, slot) assert(id == 'dst' and slot == 1); return 1 end
  assert(run(source, dest) == 1)
  devices.other, devices.new = nil, holding(at('b'))
  Cache.invalidate('other')
  Factory.updateWithPeriphChanges(factory)
  assert(factory.missing.other and factory.available.new and not factory.missing.dst)
  devices.other = holding(at('a'))
  Cache.invalidate('other')
  Factory.updateWithPeriphChanges(factory)
  assert(not factory.missing.other and factory.groups['other:g1'])
end)

test('scheduler cancellation and uncertain physical writes stop remaining work', function()
  local active, calls = true, 0
  devices.src = holding(at('a'))
  devices.src.pushPackage = function() calls = calls + 1; error('ambiguous transfer') end
  devices.other = holding(at('a'))
  devices.other.pushPackage = function() calls = calls + 1; return 1 end
  devices.dst = { getAddress = function() active = false; return 'a' end }
  local groups = { a=group('src', 'other'), b=group('dst') }
  local pipe = { from='a', to='b', limit=1 }
  local budget = { active = function() return active end }
  local handled, moved = Transport.process(pipe, groups, budget)
  assert(handled and moved == 0 and calls == 0)
  active = true
  devices.dst.getAddress = function() return 'a' end
  handled, moved = Transport.process(pipe, groups, budget)
  assert(handled and moved == 0 and calls == 1)
end)

test('limit covers multiple pulls and address writes within a merged group', function()
  local pulls, writes, lists = 0, 0, 0
  devices.chest = {
    list = function() lists = lists + 1; return {item(), item(), item()} end,
    getItemDetail = function() return {name=item().name,package='a'} end,
  }
  devices.dst = at('a')
  devices.dst.pullPackage = function() pulls = pulls + 1; return 1 end
  local slots = group('chest', {periphId='chest',slot=2}, {periphId='chest',slot=3})
  local count, labels = run(slots, group('dst'), {limit=2})
  assert(count == 2 and labels == 0 and pulls == 2 and lists == 2)
  devices.dst.pullPackage = nil
  for _, id in ipairs({'x','y'}) do
    devices[id] = holding({ address='', setAddress=function() writes = writes + 1 end })
  end
  count, labels = run(group('x','y'), group('dst'), {limit=1})
  assert(count == 0 and labels == 1 and writes == 1)
end)

test('named receivers outrank catch-alls and a busy receiver is not bypassed', function()
  local attempts, result = {}, 0
  devices.src = holding(at('farm_b'))
  devices.src.pushPackage = function(id) attempts[#attempts + 1] = id; return result end
  devices.any, devices.mismatch, devices.match = {}, at('farm_a'), at('farm_?')
  local source, dest = group('src'), group('any', 'mismatch', 'match')
  assert(run(source, dest) == 0)
  result = 1
  assert(run(source, dest) == 1)
  assert(table.concat(attempts, ',') == 'match,match')
  assert(run(source, group('any')) == 1 and attempts[3] == 'any')
end)

test('reused wrapper reclassified after detach; non-package metadata ignored', function()
  devices.device = { size = function() return 9 end }
  types.device = { 'Create_Packager' }
  assert(Cache.getInventorySize('device') == 1)
  types.device = { 'minecraft:barrel' }
  Cache.invalidate('device')
  assert(Cache.getInventorySize('device') == 9)
  assert(not Filter.getFilterFn('#a')({ name='other:machine', nbt={ Address='a' } }))
end)

print('packageHbf tests: ' .. passed .. ' passed')
