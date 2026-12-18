-- Pure-Lua tests for sigils/batchValidation.lua.
-- Run outside Minecraft with any Lua 5.1+ interpreter:
--   lua tests/batchValidation.test.lua
package.path = './SIGILS-v4.3-source/?.lua;./SIGILS-v4.3-source/?/init.lua;' .. package.path
local BatchValidation = require('sigils.batchValidation')

local function expectValid(requests, label)
  local validated, err = BatchValidation.validateRequests(requests)
  assert(validated ~= nil, label .. ': expected valid, got ' .. tostring(err))
  assert(validated == requests, label .. ': should return the same array')
end

local function expectInvalid(requests, pattern, label)
  local validated, err = BatchValidation.validateRequests(requests)
  assert(validated == nil, label .. ': expected rejection')
  assert(type(err) == 'string' and string.find(err, pattern, 1, true) ~= nil,
    label .. ': unexpected error ' .. tostring(err))
end

-- B01/B02: ordered contiguous arrays are accepted.
expectValid({
  { type = 'GroupEdit', groupId = 'g1', edits = { nickname = 'Main' } },
  { type = 'GroupEdit', groupId = 'g1', edits = { slots = {} } },
}, 'two ordered requests')
expectValid({
  { type = 'PipeDel', pipeId = 'p1' },
  { type = 'GroupDel', groupId = 'g1' },
  { type = 'MachineDel', machineId = 'm1' },
}, 'three ordered requests')

-- B03: not a table.
expectInvalid(nil, 'array', 'nil requests')
expectInvalid('nope', 'array', 'string requests')

-- B04: empty array.
expectInvalid({}, 'empty', 'empty requests')

-- B05: holes.
expectInvalid({ [1] = { type = 'PipeDel', pipeId = 'p1' }, [3] = { type = 'PipeDel', pipeId = 'p3' } },
  'holes', 'sparse requests')

-- B06: non-integer / string keys.
expectInvalid({ [1] = { type = 'PipeDel', pipeId = 'p1' }, bad = { type = 'PipeDel', pipeId = 'p2' } },
  'non-array key', 'string key')
expectInvalid({ [1] = { type = 'PipeDel', pipeId = 'p1' }, [2.5] = { type = 'PipeDel', pipeId = 'p2' } },
  'non-array key', 'fractional key')

-- B07: unknown child type.
expectInvalid({ { type = 'GroupMerge', groupId = 'g1' } }, 'unsupported type', 'unknown type')
expectInvalid({ { type = 'FactoryGet', reqId = 'x' } }, 'unsupported type', 'read in batch')

-- B08: missing required fields.
expectInvalid({ { type = 'PipeDel' } }, 'pipeId', 'PipeDel without pipeId')
expectInvalid({ { type = 'PipeAdd', pipe = { id = 'p1', from = 'g1' } } }, 'id, from and to', 'PipeAdd incomplete')
expectInvalid({ { type = 'GroupAdd', group = { id = 'g1', slots = { { periphId = '' } } } } },
  'slot array', 'GroupAdd bad slot')
expectInvalid({ { type = 'PeriphAdd' } }, 'periphId', 'PeriphAdd without periphId')
expectInvalid({ { type = 'MachineEdit', machineId = '', edits = {} } }, 'machineId', 'empty machineId')
expectInvalid({ { type = 'PipeDel', pipeId = 'p1' }, 'not-a-table' }, 'must be a table', 'non-table child')

-- Extra: optional fields are type-checked.
expectInvalid({ { type = 'PipeAdd', pipe = { id = 'p1', from = 'g1', to = 'g2', mode = 3 } } },
  'optional fields', 'numeric pipe mode')
expectInvalid({ { type = 'GroupAdd', group = { id = 'g1', slots = { { periphId = 'c0', slot = 0 } } } } },
  'slot array', 'zero slot number')

print('batch validation tests: 18 passed')
