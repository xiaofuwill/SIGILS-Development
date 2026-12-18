-- Local-only test doubles; no real peripheral API or filesystem access.
package.path = './SIGILS-v4.3-source/?.lua;' .. package.path
local sizes, devices = {}, {}
package.loaded['sigils.PeripheralCache'] = {
  wrap = function(id) return devices[id] end,
  isPackageEndpoint = function(id) return devices[id].package end,
  getInventorySize = function(id) return devices[id].size() end,
}
local Capacity = require('sigils.capacity')
local Machine = require('sigils.machine')
local Plan = require('sigils.machineMergePlan')
local Codec = require('sigils.slotCodec')
local function device(id, n)
  sizes[id] = n
  devices[id] = { size = function() return sizes[id] end }
  local machine, groups = Machine.fromPeriphId(id)
  return machine, groups[id .. ':g1']
end
local a, ga = device('a', 8)
local b, gb = device('b', 9)
assert(ga.autoFull.a == 8 and gb.autoFull.b == 9)
local f = { machines = {a=a,b=b}, groups = {[ga.id]=ga,[gb.id]=gb}, pipes={}, missing={}, available={} }
local function run(id) return Capacity.reconcile(f, id) end
assert(#run() == 0)
sizes.a, sizes.b = 12, 10
local diff = run('a')
local delta = diff[1].groups[ga.id]
assert(#diff == 1 and #delta.slots[1] == 8 and #delta.slots[2] == 12)
assert(delta.slots[1][1] ~= delta.slots[2][1] and delta.autoFull[1].a == 8 and ga.autoFull.a == 12)
assert(#gb.slots == 9 and #run('a') == 0)
local plan = Plan.plan(f, 'b', 'a')
local merge = Capacity.mergeEdits(f, plan, ga.id)
assert(merge.autoFull ~= ga.autoFull and merge.autoFull ~= gb.autoFull)
ga.slots, ga.autoFull = merge.slots, merge.autoFull
f.machines.b, f.groups[gb.id] = nil, nil
sizes.a = 3
assert(#run() == 1 and ga.autoFull.a == 3 and ga.autoFull.b == 10)
assert(#ga.slots == 13 and ga.slots[4].periphId == 'b' and ga.slots[4].slot == 1)
sizes.a, sizes.b = 6, 5
assert(#run() == 1 and #ga.slots == 11 and ga.slots[7].periphId == 'b')
assert(Codec.decodeFactory(Codec.encodeFactory(f)).groups[ga.id].autoFull.b == 5)
-- One device missing or split cannot capture extra slots. The other can grow.
f.missing.a = true
sizes.a, sizes.b = 20, 6
assert(#run() == 1 and ga.autoFull.a == 6 and ga.autoFull.b == 6)
f.missing.a = nil
f.groups.extra = {slots={{periphId='a',slot=7}}}
assert(#run() == 0)
f.groups.extra = nil
local original = devices.a
for _, d in ipairs({{}, {size=function() error('offline') end}, {size=original.size, package=true},
                    {size=original.size, tanks=function() end}}) do
  devices.a = d
  assert(#run() == 0)
end
devices.a = nil
assert(#run() == 0)
devices.a = original
for _, n in ipairs({0,-1,1.5,0/0,math.huge,65536,65537}) do
  sizes.a = n
  assert(#run() == 0)
end
sizes.a = 20
ga.fluid = true
assert(#run() == 0)
ga.fluid = nil
ga.slots[2], ga.slots[3] = ga.slots[3], ga.slots[2]
assert(#run() == 0)
ga.slots[2], ga.slots[3] = ga.slots[3], ga.slots[2]
table.remove(ga.slots, 6)
assert(#run() == 0) -- stale marker, custom prefix
local edited = Capacity.manualEdits(ga, {slots=ga.slots})
assert(not edited.autoFull.a and edited.autoFull.b == 6)
ga.autoFull = edited.autoFull
sizes.a, sizes.b = 5, 7
assert(#run() == 1 and not ga.autoFull.a and ga.autoFull.b == 7)
-- A legacy prefix is ambiguous, even if named Inventory. Only tag a proven match.
local _, old = device('old', 9)
old.autoFull, f.groups[old.id] = nil, old
sizes.old = 12
assert(#run() == 0 and old.autoFull == nil)
sizes.old = 9
assert(#run() == 1 and old.autoFull.old == 9)
sizes.old = 12
assert(#run() == 1 and #old.slots == 12)
local oven, first = device('minecraft:furnace_0', 3)
assert(#oven.groups == 3 and not first.autoFull)
f.groups[first.id] = first
sizes[oven.id] = 12
assert(#run() == 0 and #first.slots == 1)
return 'capacity: OK'
