-- Pure-Lua tests for sigils/batchValidation.lua.
-- Run outside Minecraft with any Lua 5.1+ interpreter:
--   lua tests/batchValidation.test.lua
package.path = './SIGILS-v4.3-source/?.lua;./SIGILS-v4.3-source/?/init.lua;' .. package.path
local BatchValidation = require('sigils.batchValidation')

local passed = 0
local function ok(condition, message)
  assert(condition, message)
  passed = passed + 1
end

local function expectValid(requests, label)
  local validated, err = BatchValidation.validateRequests(requests)
  ok(validated ~= nil, label .. ': expected valid, got ' .. tostring(err))
  ok(validated == requests, label .. ': should return the same array')
end

local function expectInvalid(requests, pattern, label)
  local validated, err = BatchValidation.validateRequests(requests)
  ok(validated == nil, label .. ': expected rejection')
  ok(type(err) == 'string' and string.find(err, pattern, 1, true) ~= nil,
    label .. ': unexpected error ' .. tostring(err))
end

-- The large contiguous inventory path must not trust the first or last slot.
do
  local slots = {}
  for i = 1, 512 do slots[i] = {periphId='vault',slot=i} end
  local edits = {{type='GroupEdit',groupId='g',edits={slots=slots}}}
  expectValid(edits, 'whole inventory')
  local f = {machines={m={id='m',groups={'g'}}},groups={g={id='g',slots=slots}},pipes={}}
  ok(BatchValidation.validateSlotOwnership(f,{g=true}), 'single large inventory ownership')
  f.groups.h = {id='h',slots={{periphId='vault',slot=312}}}
  f.machines.m.groups[2] = 'h'
  ok(not BatchValidation.validateSlotOwnership(f,{g=true}), 'overlap with sibling must be checked')
  f.machines.m.groups[2] = nil
  slots[312].slot = 311
  ok(not BatchValidation.validateSlotOwnership(f,{g=true}), 'duplicate inside single inventory')
  expectInvalid(edits, 'duplicates slot', 'duplicate in large inventory')
  slots[312].slot = 312
  slots[312].extra = true
  expectInvalid(edits, 'unsupported field', 'unexpected field in large inventory')
  slots[312] = nil
  expectInvalid(edits, 'holes', 'hole in large inventory')
end

local nan = 0 / 0
local inf = math.huge

-- ---------------------------------------------------------------- outer array
expectValid({
  { type = 'GroupEdit', groupId = 'g1', edits = { nickname = 'Main' } },
  { type = 'GroupEdit', groupId = 'g1', edits = { slots = { { periphId = 'c1', slot = 1 } } } },
}, 'two ordered requests')
expectValid({
  { type = 'PipeDel', pipeId = 'p1' },
  { type = 'GroupDel', groupId = 'g1' },
  { type = 'MachineDel', machineId = 'm1' },
}, 'three ordered requests')

expectInvalid(nil, 'array', 'nil requests')
expectInvalid('nope', 'array', 'string requests')
expectInvalid({}, 'empty', 'empty requests')
expectInvalid({ [1] = { type = 'PipeDel', pipeId = 'p1' }, [3] = { type = 'PipeDel', pipeId = 'p3' } },
  'holes', 'sparse requests')
expectInvalid({ [1] = { type = 'PipeDel', pipeId = 'p1' }, bad = { type = 'PipeDel', pipeId = 'p2' } },
  'non-array key', 'string key')
expectInvalid({ [1] = { type = 'PipeDel', pipeId = 'p1' }, [2.5] = { type = 'PipeDel', pipeId = 'p2' } },
  'non-array key', 'fractional key')
expectInvalid({ { type = 'GroupMerge', groupId = 'g1' } }, 'unsupported type', 'unknown type')
expectInvalid({ { type = 'FactoryGet', reqId = 'x' } }, 'unsupported type', 'read in batch')
expectInvalid({ { type = 'PipeDel', pipeId = 'p1' }, 'not-a-table' }, 'must be a table', 'non-table child')
expectInvalid({ { type = 'PipeDel', pipeId = 'p1' }, { pipeId = 'p2' } }, 'string type', 'child without type')
expectInvalid({ { type = 'PipeDel', pipeId = 'p1', extra = true } }, 'unsupported field: extra', 'unknown top-level key')
expectInvalid({ { type = 'PipeDel', pipeId = 'p1', reqId = '' } }, 'reqId', 'empty reqId')
expectInvalid({ { type = 'PipeDel', pipeId = 'p1', reqId = 7 } }, 'reqId', 'numeric reqId')

-- --------------------------------------------------------------- PipeAdd
expectValid({
  { type = 'PipeAdd', reqId = 'r1', pipe = { id = 'p1', from = 'g1', to = 'g2' } },
  { type = 'PipeAdd', pipe = { id = 'p2', from = 'g1', to = 'g2', mode = 'natural', nickname = '', filter = '' } },
  { type = 'PipeAdd', pipe = { id = 'p3', from = 'g1', to = 'g2', mode = 'spread' } },
}, 'PipeAdd legal shapes')
expectInvalid({ { type = 'PipeAdd', pipe = { id = 'p1', from = 'g1', to = 'g2', groups = {} } } },
  'pipe contains unsupported field: groups', 'PipeAdd unknown field')
expectInvalid({ { type = 'PipeAdd', pipe = { id = 'p1', from = 'g1' } } }, 'id, from and to', 'PipeAdd missing to')
expectInvalid({ { type = 'PipeAdd', pipe = { id = '', from = 'g1', to = 'g2' } } }, 'id, from and to', 'PipeAdd empty id')
expectInvalid({ { type = 'PipeAdd', pipe = { id = 'p1', from = 'g1', to = 'g2', mode = 'turbo' } } },
  'pipe.mode must be natural or spread', 'PipeAdd bad mode')
expectInvalid({ { type = 'PipeAdd', pipe = { id = 'p1', from = 'g1', to = 'g2', filter = 5 } } },
  'nickname/filter must be strings', 'PipeAdd numeric filter')
expectInvalid({ { type = 'PipeAdd', pipe = 'p1' } }, 'pipe must be a table', 'PipeAdd non-table pipe')

-- --------------------------------------------------------------- PipeEdit
expectValid({
  { type = 'PipeEdit', pipeId = 'p1', edits = { nickname = 'Main', filter = 'ores' } },
  { type = 'PipeEdit', pipeId = 'p1', edits = { mode = 'spread' } },
  { type = 'PipeEdit', pipeId = 'p1', edits = {} },
}, 'PipeEdit legal shapes')
expectInvalid({ { type = 'PipeEdit', pipeId = 'p1', edits = { id = 'p2' } } },
  'edits contains unsupported field: id', 'PipeEdit id injection')
expectInvalid({ { type = 'PipeEdit', pipeId = 'p1', edits = { from = 'g9' } } },
  'edits contains unsupported field: from', 'PipeEdit from injection')
expectInvalid({ { type = 'PipeEdit', pipeId = 'p1', edits = { to = 'g9' } } },
  'edits contains unsupported field: to', 'PipeEdit to injection')
expectInvalid({ { type = 'PipeEdit', pipeId = 'p1', edits = { mode = 'fast' } } },
  'edits.mode must be natural or spread', 'PipeEdit bad mode')
expectInvalid({ { type = 'PipeEdit', pipeId = 'p1', edits = { nickname = 5 } } },
  'edits nickname/filter must be strings', 'PipeEdit numeric nickname')
expectInvalid({ { type = 'PipeEdit', pipeId = '', edits = {} } }, 'pipeId', 'PipeEdit empty pipeId')
expectInvalid({ { type = 'PipeEdit', pipeId = 'p1', edits = 'x' } }, 'edits must be a table', 'PipeEdit non-table edits')

-- --------------------------------------------------------------- MachineAdd
expectValid({
  { type = 'MachineAdd', machine = { id = 'm1', groups = { 'g1', 'g2' }, nickname = 'Smelter', x = 0, y = -12.5 } },
  { type = 'MachineAdd', machine = { id = 'm2', groups = {} } },
}, 'MachineAdd legal shapes')
expectInvalid({ { type = 'MachineAdd', machine = { id = 'm1', groups = {}, fluid = true } } },
  'machine contains unsupported field: fluid', 'MachineAdd unknown field')
expectInvalid({ { type = 'MachineAdd', machine = { id = '', groups = {} } } }, 'machine.id is required', 'MachineAdd empty id')
expectInvalid({ { type = 'MachineAdd', machine = { id = 'm1' } } }, 'groups', 'MachineAdd missing groups')
expectInvalid({ { type = 'MachineAdd', machine = { id = 'm1', groups = { [1] = 'g1', [3] = 'g3' } } } },
  'machine.groups must not contain holes', 'MachineAdd sparse groups')
expectInvalid({ { type = 'MachineAdd', machine = { id = 'm1', groups = { 'g1', 5 } } } },
  'machine.groups[2] must be a non-empty string', 'MachineAdd non-string group')
expectInvalid({ { type = 'MachineAdd', machine = { id = 'm1', groups = {}, x = nan } } },
  'machine.x must be a finite number', 'MachineAdd NaN x')
expectInvalid({ { type = 'MachineAdd', machine = { id = 'm1', groups = {}, y = inf } } },
  'machine.y must be a finite number', 'MachineAdd infinite y')

-- --------------------------------------------------------------- MachineEdit
expectValid({
  { type = 'MachineEdit', machineId = 'm1', edits = { nickname = 'Smelter' } },
  { type = 'MachineEdit', machineId = 'm1', edits = { x = 1.5, y = -2 } },
  { type = 'MachineEdit', machineId = 'm1', edits = {} },
}, 'MachineEdit legal shapes')
expectInvalid({ { type = 'MachineEdit', machineId = 'm1', edits = { id = 'm2' } } },
  'edits contains unsupported field: id', 'MachineEdit id injection')
expectInvalid({ { type = 'MachineEdit', machineId = 'm1', edits = { groups = { 'g2' } } } },
  'edits contains unsupported field: groups', 'MachineEdit groups injection')
expectInvalid({ { type = 'MachineEdit', machineId = 'm1', edits = { x = nan } } },
  'edits.x must be a finite number', 'MachineEdit NaN x')
expectInvalid({ { type = 'MachineEdit', machineId = 'm1', edits = { y = -inf } } },
  'edits.y must be a finite number', 'MachineEdit negative infinity y')
expectInvalid({ { type = 'MachineEdit', machineId = 'm1', edits = { nickname = {} } } },
  'edits.nickname must be a string', 'MachineEdit non-string nickname')
expectInvalid({ { type = 'MachineEdit', machineId = '', edits = {} } }, 'machineId', 'MachineEdit empty machineId')

-- --------------------------------------------------------------- GroupAdd
expectValid({
  { type = 'GroupAdd', machineId = 'm1', group = { id = 'g1', slots = { { periphId = 'c1', slot = 1 } } } },
  { type = 'GroupAdd', machineId = 'm1', group = { id = 'g2', slots = { { periphId = 'tank' } }, nickname = 'Tank', fluid = true } },
  { type = 'GroupAdd', machineId = 'm1', group = { id = 'g3', slots = { { periphId = 'c1', slot = 2 } }, x = 2, y = 3, fluid = false } },
}, 'GroupAdd legal shapes')
expectInvalid({ { type = 'GroupAdd', group = { id = 'g1', slots = { { periphId = 'c1', slot = 1 } } } } },
  'machineId is required for GroupAdd', 'GroupAdd missing machineId')
expectInvalid({ { type = 'GroupAdd', machineId = '', group = { id = 'g1', slots = { { periphId = 'c1', slot = 1 } } } } },
  'machineId is required for GroupAdd', 'GroupAdd empty machineId')
expectInvalid({ { type = 'GroupAdd', machineId = 5, group = { id = 'g1', slots = { { periphId = 'c1', slot = 1 } } } } },
  'machineId is required for GroupAdd', 'GroupAdd numeric machineId')
expectInvalid({ { type = 'GroupAdd', machineId = 'm1', group = { id = 'g1', slots = { { periphId = 'c1', slot = 1 } }, machine = 'm1' } } },
  'group contains unsupported field: machine', 'GroupAdd unknown field')
expectInvalid({ { type = 'GroupAdd', machineId = 'm1', group = { id = '', slots = { { periphId = 'c1', slot = 1 } } } } },
  'group.id is required', 'GroupAdd empty id')
expectInvalid({ { type = 'GroupAdd', machineId = 'm1', group = { id = 'g1' } } }, 'slots', 'GroupAdd missing slots')
expectInvalid({ { type = 'GroupAdd', machineId = 'm1', group = { id = 'g1', slots = {} } } },
  'must not be empty', 'GroupAdd empty slots')
expectInvalid({ { type = 'GroupAdd', machineId = 'm1', group = { id = 'g1', slots = { [1] = { periphId = 'c1', slot = 1 }, [3] = { periphId = 'c2', slot = 2 } } } } },
  'group.slots must not contain holes', 'GroupAdd sparse slots')
expectInvalid({ { type = 'GroupAdd', machineId = 'm1', group = { id = 'g1', slots = { { periphId = 'c1', slot = 1, id = 'x' } } } } },
  'group.slots[1] contains unsupported field: id', 'GroupAdd slot unknown field')
expectInvalid({ { type = 'GroupAdd', machineId = 'm1', group = { id = 'g1', slots = { { periphId = '', slot = 1 } } } } },
  'group.slots[1].periphId must be a non-empty string', 'GroupAdd empty periphId')
expectInvalid({ { type = 'GroupAdd', machineId = 'm1', group = { id = 'g1', slots = { { periphId = 'c1', slot = 0 } } } } },
  'group.slots[1].slot must be a positive integer', 'GroupAdd zero slot number')
expectInvalid({ { type = 'GroupAdd', machineId = 'm1', group = { id = 'g1', slots = { { periphId = 'c1', slot = 1.5 } } } } },
  'group.slots[1].slot must be a positive integer', 'GroupAdd fractional slot number')
expectInvalid({ { type = 'GroupAdd', machineId = 'm1', group = { id = 'g1', slots = { { periphId = 'c1', slot = nan } } } } },
  'group.slots[1].slot must be a positive integer', 'GroupAdd NaN slot number')
expectInvalid({ { type = 'GroupAdd', machineId = 'm1', group = { id = 'g1', slots = { { periphId = 'c1' } } } } },
  'slot is required for item groups', 'GroupAdd item group without slot')
expectInvalid({ { type = 'GroupAdd', machineId = 'm1', group = { id = 'g1', slots = { { periphId = 'c1', slot = 1 }, { periphId = 'c1', slot = 1 } } } } },
  'duplicates slot c1#1', 'GroupAdd duplicate slot in list')
expectInvalid({ { type = 'GroupAdd', machineId = 'm1', group = { id = 'g1', slots = { { periphId = 'c1', slot = 1 } }, fluid = 'yes' } } },
  'group.fluid must be a boolean', 'GroupAdd non-boolean fluid')
expectInvalid({ { type = 'GroupAdd', machineId = 'm1', group = { id = 'g1', slots = { { periphId = 'c1', slot = 1 } }, x = inf } } },
  'group.x must be a finite number', 'GroupAdd infinite x')

-- --------------------------------------------------------------- GroupEdit
expectValid({
  { type = 'GroupEdit', groupId = 'g1', edits = { nickname = 'Main' } },
  { type = 'GroupEdit', groupId = 'g1', edits = { slots = { { periphId = 'c1', slot = 2 } } } },
  { type = 'GroupEdit', groupId = 'g1', edits = { fluid = true, x = 1, y = 2 } },
  { type = 'GroupEdit', groupId = 'g1', edits = { slots = { { periphId = 'tank' } } } },
  { type = 'GroupEdit', groupId = 'g1', edits = {} },
}, 'GroupEdit legal shapes')
expectInvalid({ { type = 'GroupEdit', groupId = 'g1', edits = { id = 'g2' } } },
  'edits contains unsupported field: id', 'GroupEdit id injection')
expectInvalid({ { type = 'GroupEdit', groupId = 'g1', edits = { machineId = 'm1' } } },
  'edits contains unsupported field: machineId', 'GroupEdit ownership injection')
expectInvalid({ { type = 'GroupEdit', groupId = 'g1', edits = { slots = {} } } },
  'edits.slots must not be empty', 'GroupEdit empty slots')
expectInvalid({ { type = 'GroupEdit', groupId = 'g1', edits = { slots = { [1] = { periphId = 'c1', slot = 1 }, [3] = { periphId = 'c2', slot = 2 } } } } },
  'edits.slots must not contain holes', 'GroupEdit sparse slots')
expectInvalid({ { type = 'GroupEdit', groupId = 'g1', edits = { slots = { { periphId = 'c1', slot = -1 } } } } },
  'edits.slots[1].slot must be a positive integer', 'GroupEdit negative slot')
expectInvalid({ { type = 'GroupEdit', groupId = 'g1', edits = { slots = { { slot = 1 } } } } },
  'edits.slots[1].periphId must be a non-empty string', 'GroupEdit missing periphId')
expectInvalid({ { type = 'GroupEdit', groupId = 'g1', edits = { fluid = false, slots = { { periphId = 'c1' } } } } },
  'slot is required for item groups', 'GroupEdit item group without slot')
expectInvalid({ { type = 'GroupEdit', groupId = 'g1', edits = { slots = { { periphId = 'c1', slot = 1 }, { periphId = 'c1', slot = 1 } } } } },
  'duplicates slot c1#1', 'GroupEdit duplicate slot in list')
expectInvalid({ { type = 'GroupEdit', groupId = 'g1', edits = { fluid = 1 } } },
  'edits.fluid must be a boolean', 'GroupEdit non-boolean fluid')
expectInvalid({ { type = 'GroupEdit', groupId = 'g1', edits = { x = nan } } },
  'edits.x must be a finite number', 'GroupEdit NaN x')
expectInvalid({ { type = 'GroupEdit', groupId = '', edits = {} } }, 'groupId', 'GroupEdit empty groupId')

-- ------------------------------------------- Group factory integrity / ownership
local function integrityFactory()
  return {
    machines = {
      m1 = { id = 'm1', groups = { 'g1', 'g2' } },
      m2 = { id = 'm2', groups = { 'g9' } },
    },
    groups = {
      g1 = { id = 'g1', slots = { { periphId = 'c1', slot = 1 } } },
      g2 = { id = 'g2', fluid = true, slots = { { periphId = 'tank' } } },
      g9 = { id = 'g9', slots = { { periphId = 'c9', slot = 1 } } },
    },
    pipes = {}, missing = {}, available = {},
  }
end

local function expectIntegrity(request, expectedOk, pattern, label)
  local okResult, err = BatchValidation.validateFactoryIntegrity(request, integrityFactory())
  ok(okResult == expectedOk, label .. ': expected ' .. tostring(expectedOk) .. ', got ' .. tostring(okResult) ..
    ' (' .. tostring(err) .. ')')
  if not expectedOk then
    ok(type(err) == 'string' and string.find(err, pattern, 1, true) ~= nil,
      label .. ': unexpected error ' .. tostring(err))
  end
end

expectIntegrity(
  { type = 'GroupAdd', machineId = 'm1', group = { id = 'g3', slots = { { periphId = 'c1', slot = 3 } } } },
  true, nil, 'GroupAdd to existing machine')
expectIntegrity(
  { type = 'GroupAdd', machineId = 'nope', group = { id = 'g3', slots = { { periphId = 'c1', slot = 3 } } } },
  false, 'machine not found', 'GroupAdd to unknown machine')
expectIntegrity(
  { type = 'GroupAdd', machineId = 'm1', group = { id = 'g3', fluid = true, slots = { { periphId = 'tank2' } } } },
  true, nil, 'fluid GroupAdd without slot number')
expectIntegrity(
  { type = 'GroupEdit', groupId = 'g1', edits = { nickname = 'Renamed' } },
  true, nil, 'GroupEdit without slots does not need Group')
expectIntegrity(
  { type = 'GroupEdit', groupId = 'nope', edits = { slots = { { periphId = 'c1', slot = 1 } } } },
  false, 'group not found', 'GroupEdit of unknown group')
expectIntegrity(
  { type = 'GroupEdit', groupId = 'g2', edits = { slots = { { periphId = 'tank' } } } },
  true, nil, 'fluid GroupEdit without slot number')

-- Ownership is checked on the final staged state.
local staged = integrityFactory()
staged.groups.g3 = { id = 'g3', slots = { { periphId = 'c2', slot = 1 } } }
table.insert(staged.machines.m1.groups, 'g3')
expectValid({ { type = 'GroupEdit', groupId = 'g1', edits = { nickname = 'x' } } }, 'ownership fixture shape')

local ownershipOk, ownershipErr = BatchValidation.validateSlotOwnership(staged, { g1 = true, g3 = true })
ok(ownershipOk == true, 'different periphId with the same slot number must be accepted: ' .. tostring(ownershipErr))

staged.groups.g3.slots = { { periphId = 'c1', slot = 2 } }
ownershipOk, ownershipErr = BatchValidation.validateSlotOwnership(staged, { g1 = true, g3 = true })
ok(ownershipOk == true, 'same periphId with a different slot must be accepted: ' .. tostring(ownershipErr))

staged.groups.g3.slots = { { periphId = 'c1', slot = 1 } }
ownershipOk, ownershipErr = BatchValidation.validateSlotOwnership(staged, { g1 = true, g3 = true })
ok(ownershipOk == false and string.find(ownershipErr, 'referenced by both', 1, true) ~= nil,
  'duplicate slot across groups must be rejected: ' .. tostring(ownershipErr))

-- Split-like final state: the overlap is temporary, the source group drops the slot.
staged.groups.g3.slots = { { periphId = 'c1', slot = 2 } }
staged.groups.g1.slots = { { periphId = 'c1', slot = 1 } }
ownershipOk, ownershipErr = BatchValidation.validateSlotOwnership(staged, { g1 = true, g3 = true })
ok(ownershipOk == true, 'split final state must be accepted: ' .. tostring(ownershipErr))

local affected = BatchValidation.collectAffectedGroupIds({
  { type = 'GroupAdd', machineId = 'm1', group = { id = 'g3', slots = { { periphId = 'c1', slot = 3 } } } },
  { type = 'GroupEdit', groupId = 'g1', edits = { nickname = 'x' } },
  { type = 'GroupDel', groupId = 'g2' },
})
ok(affected.g3 == true and affected.g1 == true and affected.g2 == true,
  'affected group ids must include GroupAdd/GroupEdit/GroupDel targets')

-- ------------------------------------------------ M6.2.2.4.1 integrity matrix
local function matrixFactory()
  return {
    machines = {
      m1 = { id = 'm1', groups = { 'g1', 'g2' } },
      m2 = { id = 'm2', groups = { 'g9' } },
      m3 = { id = 'm3', groups = {} },
    },
    groups = {
      g1 = { id = 'g1', slots = { { periphId = 'c1', slot = 1 } } },
      g2 = { id = 'g2', fluid = true, slots = { { periphId = 'tank' } } },
      g9 = { id = 'g9', slots = { { periphId = 'c9', slot = 1 } } },
      g4 = { id = 'g4', slots = { { periphId = 'c4', slot = 1 } } },
    },
    pipes = {
      p1 = { id = 'p1', from = 'g1', to = 'g9' },
      p2 = { id = 'p2', from = 'g1', to = 'g1' },
    },
    missing = {}, available = {},
  }
end

local function expectMatrix(request, expectedOk, pattern, label)
  local okResult, err = BatchValidation.validateFactoryIntegrity(request, matrixFactory())
  ok(okResult == expectedOk, label .. ': expected ' .. tostring(expectedOk) .. ', got ' .. tostring(okResult) ..
    ' (' .. tostring(err) .. ')')
  if not expectedOk then
    ok(type(err) == 'string' and string.find(err, pattern, 1, true) ~= nil,
      label .. ': unexpected error ' .. tostring(err))
  end
end

-- F-01..F-07: GroupEdit final fluid + slots
expectMatrix({ type = 'GroupEdit', groupId = 'g2', edits = { fluid = false } },
  false, 'slot is required for item groups', 'F-01 fluid to item without slots')
expectMatrix({ type = 'GroupEdit', groupId = 'g2', edits = { fluid = false, slots = { { periphId = 'tank', slot = 1 } } } },
  true, nil, 'F-02 fluid to item with legal slots')
expectMatrix({ type = 'GroupEdit', groupId = 'g1', edits = { fluid = true, slots = { { periphId = 'c1' } } } },
  true, nil, 'F-03 item to fluid with legal fluid slots')
expectMatrix({ type = 'GroupEdit', groupId = 'g1', edits = { nickname = 'Main' } },
  true, nil, 'F-04 item nickname keeps original slots')
expectMatrix({ type = 'GroupEdit', groupId = 'nope', edits = { nickname = 'x' } },
  false, 'group not found', 'F-05 GroupEdit missing group')
expectMatrix({ type = 'GroupEdit', groupId = 'g1', edits = { slots = {} } },
  false, 'must not be empty', 'F-06 GroupEdit empty slots')

local emptySlotsFactory = matrixFactory()
emptySlotsFactory.groups.g3 = { id = 'g3', slots = {} }
emptySlotsFactory.machines.m1.groups[#emptySlotsFactory.machines.m1.groups + 1] = 'g3'
local finalOk, finalErr = BatchValidation.validateFactoryIntegrity(
  { type = 'GroupEdit', groupId = 'g3', edits = { nickname = 'x' } }, emptySlotsFactory)
ok(finalOk == false and string.find(finalErr, 'must not be empty', 1, true) ~= nil,
  'F-06 existing empty slots must be rejected: ' .. tostring(finalErr))

local duplicateSlotsFactory = matrixFactory()
duplicateSlotsFactory.groups.g3 = {
  id = 'g3', slots = { { periphId = 'c1', slot = 1 }, { periphId = 'c1', slot = 1 } },
}
duplicateSlotsFactory.machines.m1.groups[#duplicateSlotsFactory.machines.m1.groups + 1] = 'g3'
finalOk, finalErr = BatchValidation.validateFactoryIntegrity(
  { type = 'GroupEdit', groupId = 'g3', edits = { nickname = 'x' } }, duplicateSlotsFactory)
ok(finalOk == false and string.find(finalErr, 'duplicates slot', 1, true) ~= nil,
  'F-07 existing duplicate slots must be rejected: ' .. tostring(finalErr))

-- I-01..I-06: Group ID and ownership
expectMatrix({ type = 'GroupAdd', machineId = 'm1', group = { id = 'g1', slots = { { periphId = 'c1', slot = 2 } } } },
  false, 'group id already exists', 'I-01 GroupAdd existing id')
expectMatrix({ type = 'GroupAdd', machineId = 'm1', group = { id = 'g3', slots = { { periphId = 'c1', slot = 2 } } } },
  true, nil, 'I-02 GroupAdd new id')
local multipleOwnerFactory = matrixFactory()
multipleOwnerFactory.machines.m2.groups[#multipleOwnerFactory.machines.m2.groups + 1] = 'g1'
finalOk, finalErr = BatchValidation.validateFactoryIntegrity(
  { type = 'GroupEdit', groupId = 'g1', edits = { nickname = 'x' } }, multipleOwnerFactory)
ok(finalOk == false and string.find(finalErr, 'exactly one owner', 1, true) ~= nil,
  'I-03/I-05 multiple owners must be rejected: ' .. tostring(finalErr))
local duplicateOwnerFactory = matrixFactory()
duplicateOwnerFactory.machines.m1.groups = { 'g1', 'g1', 'g2' }
finalOk, finalErr = BatchValidation.validateFactoryIntegrity(
  { type = 'GroupEdit', groupId = 'g1', edits = { nickname = 'x' } }, duplicateOwnerFactory)
ok(finalOk == false and string.find(finalErr, 'lists group twice', 1, true) ~= nil,
  'I-04 duplicate machine.groups must be rejected: ' .. tostring(finalErr))
finalOk, finalErr = BatchValidation.validateFactoryIntegrity(
  { type = 'GroupDel', groupId = 'g1' }, multipleOwnerFactory)
ok(finalOk == false and string.find(finalErr, 'exactly one owner', 1, true) ~= nil,
  'I-06 GroupDel with multiple owners must be rejected: ' .. tostring(finalErr))

-- P-01..P-05: PipeAdd
expectMatrix({ type = 'PipeAdd', pipe = { id = 'p3', from = 'nope', to = 'g9' } },
  false, 'from group not found', 'P-01 PipeAdd missing from')
expectMatrix({ type = 'PipeAdd', pipe = { id = 'p3', from = 'g1', to = 'nope' } },
  false, 'to group not found', 'P-02 PipeAdd missing to')
expectMatrix({ type = 'PipeAdd', pipe = { id = 'p3', from = 'g1', to = 'g2' } },
  false, 'same fluid type', 'P-03 PipeAdd item to fluid')
expectMatrix({ type = 'PipeAdd', pipe = { id = 'p1', from = 'g1', to = 'g9' } },
  false, 'pipe id already exists', 'P-04 PipeAdd duplicate id')
expectMatrix({ type = 'PipeAdd', pipe = { id = 'p3', from = 'g1', to = 'g9' } },
  true, nil, 'P-05 PipeAdd legal endpoints')
expectMatrix({ type = 'PipeAdd', pipe = { id = 'p3', from = 'g1', to = 'g1' } },
  true, nil, 'P-05 self-connection is not restricted by current protocol')

-- A-01, A-05, M-01..M-04: MachineAdd / PeriphAdd
expectMatrix({ type = 'MachineAdd', machine = { id = 'm1', groups = {} } },
  false, 'machine id already exists', 'A-01 MachineAdd existing id')
expectMatrix({ type = 'PeriphAdd', periphId = 'm1' },
  false, 'machine id already exists', 'A-05 PeriphAdd derived id exists')
expectMatrix({ type = 'PeriphAdd', periphId = 'c99' },
  true, nil, 'A-05 PeriphAdd new derived id')
expectMatrix({ type = 'MachineAdd', machine = { id = 'm4', groups = { 'nope' } } },
  false, 'references missing group', 'M-01 MachineAdd missing group')
expectMatrix({ type = 'MachineAdd', machine = { id = 'm4', groups = { 'g1' } } },
  false, 'already owned by', 'M-02 MachineAdd group owned elsewhere')
expectMatrix({ type = 'MachineAdd', machine = { id = 'm4', groups = { 'g4', 'g4' } } },
  false, 'lists group twice', 'M-03 MachineAdd duplicate groups')
expectMatrix({ type = 'MachineAdd', machine = { id = 'm4', groups = {} } },
  true, nil, 'M-04 MachineAdd empty groups')
expectMatrix({ type = 'MachineAdd', machine = { id = 'm4', groups = { 'g4' } } },
  true, nil, 'MachineAdd unowned existing group')

-- D-01..D-02: MachineDel
expectMatrix({ type = 'MachineDel', machineId = 'm1' },
  false, 'still owns groups', 'D-01 MachineDel non-empty groups')
expectMatrix({ type = 'MachineDel', machineId = 'm3' },
  true, nil, 'D-02 MachineDel empty groups')
expectMatrix({ type = 'MachineDel', machineId = 'nope' },
  false, 'machine not found', 'MachineDel missing machine')

-- Final reference integrity
local refFactory = matrixFactory()
local refOk, refErr = BatchValidation.validateFactoryReferences(refFactory, { g1 = true }, {})
ok(refOk == true, 'final references accept a healthy factory: ' .. tostring(refErr))

local danglingPipeFactory = matrixFactory()
danglingPipeFactory.groups.g1 = nil
refOk, refErr = BatchValidation.validateFactoryReferences(danglingPipeFactory, { g1 = true }, {})
ok(refOk == false and string.find(refErr, 'from group not found', 1, true) ~= nil,
  'final references reject a dangling pipe: ' .. tostring(refErr))

local fluidPipeFactory = matrixFactory()
fluidPipeFactory.groups.g1.fluid = true
fluidPipeFactory.groups.g1.slots = { { periphId = 'c1' } }
refOk, refErr = BatchValidation.validateFactoryReferences(fluidPipeFactory, { g1 = true }, {})
ok(refOk == false and string.find(refErr, 'same fluid type', 1, true) ~= nil,
  'final references reject a pipe whose endpoint changed type: ' .. tostring(refErr))

local missingOwnedGroupFactory = matrixFactory()
missingOwnedGroupFactory.machines.m1.groups[#missingOwnedGroupFactory.machines.m1.groups + 1] = 'gone'
refOk, refErr = BatchValidation.validateFactoryReferences(missingOwnedGroupFactory, { g1 = true }, {})
ok(refOk == false and string.find(refErr, 'references missing group', 1, true) ~= nil,
  'final references reject machine.groups pointing at a missing group: ' .. tostring(refErr))

-- --------------------------------------------------------------- PeriphAdd
expectValid({
  { type = 'PeriphAdd', periphId = 'c1' },
  { type = 'PeriphAdd', periphId = 'c1', options = {} },
  { type = 'PeriphAdd', periphId = 'c1', options = { nickname = 'Storage', x = 4, y = 8 } },
}, 'PeriphAdd legal shapes')
expectInvalid({ { type = 'PeriphAdd' } }, 'periphId', 'PeriphAdd without periphId')
expectInvalid({ { type = 'PeriphAdd', periphId = '' } }, 'periphId', 'PeriphAdd empty periphId')
expectInvalid({ { type = 'PeriphAdd', periphId = 'c1', options = 'x' } }, 'options must be a table', 'PeriphAdd non-table options')
expectInvalid({ { type = 'PeriphAdd', periphId = 'c1', options = { id = 'm2' } } },
  'options contains unsupported field: id', 'PeriphAdd id injection')
expectInvalid({ { type = 'PeriphAdd', periphId = 'c1', options = { groups = { 'g1' } } } },
  'options contains unsupported field: groups', 'PeriphAdd groups injection')
expectInvalid({ { type = 'PeriphAdd', periphId = 'c1', options = { periphId = 'c2' } } },
  'options contains unsupported field: periphId', 'PeriphAdd identity injection')
expectInvalid({ { type = 'PeriphAdd', periphId = 'c1', options = { nickname = 5 } } },
  'options.nickname must be a string', 'PeriphAdd numeric nickname')
expectInvalid({ { type = 'PeriphAdd', periphId = 'c1', options = { x = inf } } },
  'options.x must be a finite number', 'PeriphAdd infinite x')

-- --------------------------------------------------------------- deletions
expectInvalid({ { type = 'PipeDel' } }, 'pipeId', 'PipeDel without pipeId')
expectInvalid({ { type = 'MachineDel', machineId = '' } }, 'machineId', 'MachineDel empty machineId')
expectInvalid({ { type = 'GroupDel', groupId = 7 } }, 'groupId', 'GroupDel numeric groupId')
expectInvalid({ { type = 'PeriphDel', periphId = {} } }, 'periphId', 'PeriphDel non-string periphId')

-- ------------------------------------------------ M6.2.2.4.2 PeriphAdd/Del
local scopeFactory = matrixFactory()
local scopeGroups, scopeMachines, scopePipes = BatchValidation.collectPeriphDelScope(scopeFactory, 'c1')
ok(scopeGroups.g1 == true, 'PeriphDel scope must include every Group referencing the peripheral')
ok(scopeMachines.m1 == true, 'PeriphDel scope must include the owning Machine')
ok(scopePipes.p1 == true and scopePipes.p2 == true, 'PeriphDel scope must include connected Pipes')

local ownerSet = BatchValidation.collectAffectedMachineIds(scopeFactory, { g1 = true })
ok(ownerSet.m1 == true, 'affected Machine ids must include all owners of touched Groups')

local beforeTables = BatchValidation.captureGroupTables(scopeFactory)
scopeFactory.groups.g1 = { id = 'g1', slots = { { periphId = 'c1', slot = 1 } } }
ok(BatchValidation.findOverwrittenGroup(beforeTables, scopeFactory) == 'g1',
  'replacing a Group table must be reported as an overwrite')
local stableFactory = matrixFactory()
ok(BatchValidation.findOverwrittenGroup(BatchValidation.captureGroupTables(stableFactory), stableFactory) == nil,
  'unchanged Group tables must not be reported as overwritten')

local orphanFactory = matrixFactory()
orphanFactory.groups.g1 = nil
orphanFactory.pipes = {}
local refOk2, refErr2 = BatchValidation.validateFactoryReferences(orphanFactory, { g1 = true }, {}, { m1 = true })
ok(refOk2 == false and string.find(refErr2, 'references missing group', 1, true) ~= nil,
  'affected Machine must be checked even when its Group was deleted: ' .. tostring(refErr2))

-- M6.2.2.4.3: malformed persisted structures must fail closed during scope collection.
local malformedSlotsFactory = matrixFactory()
malformedSlotsFactory.groups.g1.slots = 'not-an-array'
local badGroups, badMachines, badPipes, badScopeErr =
  BatchValidation.collectPeriphDelScope(malformedSlotsFactory, 'c1')
ok(badGroups == nil and badMachines == nil and badPipes == nil and
  string.find(badScopeErr or '', '.slots must be an array', 1, true) ~= nil,
  'PeriphDel scope must reject malformed Group.slots')

local malformedSlotFactory = matrixFactory()
malformedSlotFactory.groups.g1.slots[1] = false
local _, _, _, malformedSlotErr =
  BatchValidation.collectPeriphDelScope(malformedSlotFactory, 'c1')
ok(string.find(malformedSlotErr or '', 'slots[1] must be a table', 1, true) ~= nil,
  'PeriphDel scope must reject malformed Slot records')

local malformedMachineFactory = matrixFactory()
malformedMachineFactory.machines.m1.groups = 'not-an-array'
local _, _, _, malformedMachineErr =
  BatchValidation.collectPeriphDelScope(malformedMachineFactory, 'c1')
ok(string.find(malformedMachineErr or '', 'machine m1.groups must be an array', 1, true) ~= nil,
  'PeriphDel scope must reject malformed Machine.groups')

local malformedPipeFactory = matrixFactory()
malformedPipeFactory.pipes.p1 = false
local _, _, _, malformedPipeErr =
  BatchValidation.collectPeriphDelScope(malformedPipeFactory, 'c1')
ok(string.find(malformedPipeErr or '', 'pipe p1 must be a table', 1, true) ~= nil,
  'PeriphDel scope must reject malformed Pipe records')

print('batch validation tests: ' .. tostring(passed) .. ' assertions passed')
