-- jsondiffpatch delta shape regression tests for Factory mutation helpers.
package.path = './SIGILS-v4.3-source/?.lua;./SIGILS-v4.3-source/?/init.lua;' .. package.path
unpack = unpack or table.unpack

package.preload['sigils.PeripheralCache'] = function() return { invalidate = function() end } end
package.preload['sigils.machine'] = function() return { fromPeriphId = function() return nil, {} end } end
package.preload['sigils.utils'] = function()
  return {
    absolutePathTo = function(path) return path end,
    shallowCopy = function(value)
      local copy = {}; for key, item in pairs(value) do copy[key] = item end; return copy
    end,
    concatArrays = function(...)
      local result = {}
      for _, list in ipairs({...}) do for _, item in ipairs(list) do result[#result + 1] = item end end
      return result
    end,
    freezeTable = function(value) return value end,
  }
end

local Factory = require('sigils.factory')
local function equal(actual, expected, message)
  assert(actual == expected, (message or 'values differ') .. ': expected ' .. tostring(expected) .. ', got ' .. tostring(actual))
end

local factory = {
  pipes = { p1 = { id = 'p1', from = 'g1', to = 'g2', filter = 'old', nickname = 'Old' } },
  groups = { g1 = { id = 'g1', slots = { { periphId = 'chest', slot = 1 } } }, g2 = { id = 'g2', slots = {} } },
  machines = { m1 = { id = 'm1', groups = { 'g1', 'g2' } } },
  missing = {}, available = {},
}

local clearDiff = Factory.pipeEdit(factory, 'p1', { nickname = '' })
local clearDelta = clearDiff[1].pipes.p1.nickname
equal(clearDelta[1], 'Old', 'nickname deletion old value')
equal(clearDelta[2], 0, 'nickname deletion marker')
equal(clearDelta[3], 0, 'nickname deletion marker tail')
equal(factory.pipes.p1.nickname, nil, 'nickname property must be removed')

local addDiff = Factory.pipeEdit(factory, 'p1', { nickname = 'New' })
equal(addDiff[1].pipes.p1.nickname[1], 'New', 'nickname addition uses single-element delta')
equal(addDiff[1].pipes.p1.nickname[2], nil, 'nickname addition has no sparse second entry')

local editDiff = Factory.pipeEdit(factory, 'p1', { filter = '' })
equal(editDiff[1].pipes.p1.filter[1], 'old', 'filter modification old value')
equal(editDiff[1].pipes.p1.filter[2], '', 'empty filter remains a value')
equal(factory.pipes.p1.filter, '', 'empty filter is retained')

local secondClear = Factory.pipeEdit(factory, 'p1', { nickname = '' })
equal(secondClear[1].pipes.p1.nickname[1], 'New', 'second nickname deletion old value')
local noOp = Factory.pipeEdit(factory, 'p1', { nickname = '' })
equal(#noOp, 1, 'no-op still returns a JSON array containing an empty delta')
equal(next(noOp[1]), nil, 'no-op delta is empty')

local groupDiff = Factory.groupEdit(factory, 'g2', { slots = { { periphId = 'chest', slot = 2 } } })
equal(type(groupDiff[1].groups.g2.slots[1]), 'table', 'GroupEdit delta contains old slots')
equal(groupDiff[1].groups.g2.slots[2][1].slot, 2, 'GroupEdit delta contains new slots')

local oldGroup = factory.groups.g1
local deleteDiff = Factory.groupDel(factory, 'g1')
equal(deleteDiff[1].groups.g1[1], oldGroup, 'GroupDel carries deleted object as old value')
equal(deleteDiff[2].pipes.p1[1].id, 'p1', 'PipeDel carries deleted pipe as old value')
equal(deleteDiff[3].machines.m1.groups[1][1], 'g1', 'MachineEdit old group list')
equal(deleteDiff[3].machines.m1.groups[2][1], 'g2', 'MachineEdit new group list')
equal(factory.groups.g1, nil, 'GroupDel removes source group')

print('factoryDelta.test.lua: OK')
