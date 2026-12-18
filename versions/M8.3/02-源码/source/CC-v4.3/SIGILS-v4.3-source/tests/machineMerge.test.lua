-- Pure-Lua tests for M7.2 MachineMerge: validation + factory transformation.
-- Run outside Minecraft with any Lua 5.1+ interpreter that provides `utf8`:
--   lua tests/legacySaveGuard.test.lua
--
-- T1 evidence only. The "legacy" runtime here is a stub that ignores the
-- unicode_strings option and escapes non-ASCII bytes one at a time, which is
-- what CC:Tweaked < 1.106.0 does. That is not a real old computer.
package.path = './SIGILS-v4.3-source/?.lua;./SIGILS-v4.3-source/?/init.lua;' .. package.path
unpack = unpack or table.unpack

local passed = 0
local function ok(condition, message)
  assert(condition, message)
  passed = passed + 1
end

local function contains(haystack, needle)
  return type(haystack) == 'string' and string.find(haystack, needle, 1, true) ~= nil
end

local function assertNoSharedTableRefs (diffs)
  -- CC's textutils.serialize rejects a table graph where the same table object
  -- appears twice ("Cannot serialize table with repeated entries"), and
  -- Utils.freezeTable runs exactly that serializer on every confirmation diff.
  -- Shared slot arrays/tables would therefore break MachineMerge at runtime
  -- even though the JS-side tests can still compare the structure.
  local seen = {}
  local function visit (value, path)
    if type(value) ~= 'table' then return end
    assert(seen[value] == nil,
      'diff reuses the same table object at ' .. path .. '; textutils.serialize would reject it')
    seen[value] = true
    for key, entry in pairs(value) do
      visit(entry, path .. '.' .. tostring(key))
    end
  end
  for index = 1, #diffs do
    visit(diffs[index], 'diffs[' .. index .. ']')
  end
end

-- ---- in-memory filesystem ------------------------------------------------
local files = {}
local writeAttempts = 0
local printLines = {}

fs = {
  exists = function(path) return files[path] ~= nil end,
  isDir = function() return false end,
  delete = function(path) files[path] = nil end,
  getSize = function(path) return files[path] and #files[path] or 0 end,
  getDir = function() return '' end,
  list = function()
    local names = {}
    for path in pairs(files) do names[#names + 1] = path end
    return names
  end,
  copy = function(source, destination)
    assert(files[source] ~= nil, 'missing copy source ' .. tostring(source))
    files[destination] = files[source]
  end,
  move = function(source, destination)
    assert(files[source] ~= nil, 'missing move source ' .. tostring(source))
    files[destination] = files[source]
    files[source] = nil
  end,
  open = function(path, mode)
    if mode == 'r' then
      if files[path] == nil then return nil end
      local value = files[path]
      return { readAll = function() return value end, close = function() end }
    end
    writeAttempts = writeAttempts + 1
    return {
      -- factory.lua calls handle.write(contents) with a dot, not a colon.
      write = function(text) files[path] = (files[path] or '') .. text end,
      close = function() end,
    }
  end,
}

-- ---- legacy ROM: options ignored, one escape per byte --------------------
local serializeCalls = 0
local function escapeByte(char)
  return ('\\u00%02X'):format(char:byte())
end

local function serializeString(value)
  local escaped = value:gsub('["\\]', '\\%0')
  return '"' .. escaped:gsub('[\127-\255]', escapeByte) .. '"'
end

os.epoch = os.epoch or function() return 1750000000000 end
os.clock = os.clock or function() return 0 end
shell = { dir = function() return '' end }
print = function(...)
  local parts = {}
  for index = 1, select('#', ...) do parts[#parts + 1] = tostring(select(index, ...)) end
  printLines[#printLines + 1] = table.concat(parts, ' ')
end

local function serializeValue(value)
  if type(value) ~= 'table' then return serializeString(tostring(value)) end
  local parts = {}
  for key, entry in pairs(value) do
    parts[#parts + 1] = serializeString(tostring(key)) .. ':' .. serializeValue(entry)
  end
  table.sort(parts)
  return '{' .. table.concat(parts) .. '}'
end

textutils = {
  -- Deliberately ignores the second argument, like a pre-1.106.0 ROM.
  serializeJSON = function(value)
    serializeCalls = serializeCalls + 1
    return serializeValue(value)
  end,
  unserializeJSON = function(value)
    if type(value) ~= 'string' then return nil end
    return { machines = {}, groups = {}, pipes = {}, missing = {}, available = {} }
  end,
}

-- No real log file in tests: require succeeds but exposes no LOGGER, which is
-- one of the LOG-01 paths (logger missing).
package.preload['sigils.logging'] = function() return {} end
package.preload['sigils.PeripheralCache'] = function() return { invalidate = function() end } end
package.preload['sigils.machine'] = function() return { fromPeriphId = function() return nil, {} end } end

local Utils = require('sigils.utils')
local Factory = require('sigils.factory')
local BatchValidation = require('sigils.batchValidation')
local MUTATION_TYPES_GUARD = BatchValidation.MUTATION_TYPES

local function machine(id, groups)
  return { id = id, groups = groups, x = 0, y = 0 }
end

local function group(id, periphId, slot)
  return {
    id = id,
    nickname = id,
    x = 1,
    y = 2,
    slots = { { periphId = periphId, slot = slot } },
  }
end

local function freshFactory()
  local f = { machines = {}, groups = {}, pipes = {}, missing = {}, available = {} }
  f.groups['a:g1'] = group('a:g1', 'a', 1)
  f.groups['a:g2'] = group('a:g2', 'a', 2)
  f.groups['b:g1'] = group('b:g1', 'b', 1)
  f.machines['a'] = machine('a', { 'a:g1', 'a:g2' })
  f.machines['b'] = machine('b', { 'b:g1' })
  f.pipes['p1'] = { id = 'p1', from = 'a:g1', to = 'b:g1', filter = '' }
  return f
end

local function validationRequest(overrides)
  local request = { type = 'MachineMerge', reqId = 'r1', sourceMachineId = 'a', targetMachineId = 'b' }
  for k, v in pairs(overrides or {}) do request[k] = v end
  return request
end

-- ---------------------------------------------------------------- shape
ok(BatchValidation.validateRequests({ validationRequest() }) ~= nil,
  'a plain MachineMerge request must pass shape validation')
ok(BatchValidation.validateRequests({ { type = 'MachineMerge', reqId = 'r2', targetMachineId = 'b' } }) == nil,
  'sourceMachineId is required')
ok(BatchValidation.validateRequests({ { type = 'MachineMerge', reqId = 'r3', sourceMachineId = 'a' } }) == nil,
  'targetMachineId is required')
ok(BatchValidation.validateRequests({ validationRequest({ extra = 1 }) }) == nil,
  'unknown fields must be rejected')

-- ---------------------------------------------------------------- batch rule
local batchOk, batchErr = BatchValidation.validateRequests({ validationRequest() }, true)
ok(batchOk == nil, 'MachineMerge must not be allowed inside a BatchRequest')
ok(contains(tostring(batchErr), 'BatchRequest'), 'the batch rejection must say why, got ' .. tostring(batchErr))

-- ---------------------------------------------------------------- integrity
local integrityOk = BatchValidation.validateFactoryIntegrity(validationRequest(), freshFactory())
ok(integrityOk == true, 'a valid merge must pass integrity validation')

local selfOk, selfErr, selfCode =
  BatchValidation.validateFactoryIntegrity(validationRequest({ targetMachineId = 'a' }), freshFactory())
ok(selfOk == false, 'merging a machine into itself must be rejected')
ok(selfCode == 'MachineMergeSelf', 'self merge code, got ' .. tostring(selfCode))

local missingOk, missingErr, missingCode = BatchValidation.validateFactoryIntegrity(
  validationRequest({ sourceMachineId = 'nope' }), freshFactory())
ok(missingOk == false and missingCode == 'MachineNotFound', 'missing source code, got ' .. tostring(missingCode))

local f = freshFactory()
f.groups['c:g1'] = nil
f.machines['c'] = machine('c', {})
local emptyOk, emptyErr, emptyCode =
  BatchValidation.validateFactoryIntegrity(validationRequest({ sourceMachineId = 'c' }), f)
ok(emptyOk == false and emptyCode == 'MachineMergeEmptySource',
  'empty source code, got ' .. tostring(emptyCode))

-- ---------------------------------------------------------------- transformation
local ff = freshFactory()
local pipesBefore = ff.pipes['p1']
local diffs = Factory.machineMerge(ff, 'a', 'b')
assertNoSharedTableRefs(diffs)

ok(ff.machines['a'] == nil, 'the source machine must be gone')
ok(ff.machines['b'] ~= nil, 'the target machine must survive')
ok(#ff.machines['b'].groups == 3, 'target must own 3 groups, got ' .. #ff.machines['b'].groups)
ok(ff.machines['b'].groups[1] == 'b:g1', 'target groups keep their original order first')
ok(ff.machines['b'].groups[2] == 'a:g1' and ff.machines['b'].groups[3] == 'a:g2',
  'source groups are appended in their original order')
ok(ff.pipes['p1'] == pipesBefore, 'pipes must be untouched')
local groupCount = 0 for _ in pairs(ff.groups) do groupCount = groupCount + 1 end
ok(groupCount == 3, 'no group may be deleted, got ' .. groupCount)
ok(ff.groups['a:g1'].slots[1].periphId == 'a', 'slot peripheral ids must be untouched')

ok(type(diffs) == 'table' and #diffs == 2, 'merge must emit exactly two deltas, got ' .. tostring(#diffs))
local machineDelta = diffs[1].machines['b']
ok(type(machineDelta) == 'table' and machineDelta.groups ~= nil, 'first delta must replace machine.groups')
ok(#machineDelta.groups[1] == 1 and machineDelta.groups[1][1] == 'b:g1', 'delta keeps the old groups array')
ok(#machineDelta.groups[2] == 3, 'delta carries the merged array')
local delDelta = diffs[2].machines['a']
ok(type(delDelta) == 'table' and delDelta[2] == 0 and delDelta[3] == 0, 'source delta must be a delete marker')

-- the merged factory must satisfy final reference integrity
local affectedGroups = { ['a:g1'] = true, ['a:g2'] = true, ['b:g1'] = true }
local refOk, refErr = BatchValidation.validateFactoryReferences(ff, affectedGroups, { p1 = true }, { b = true })
ok(refOk == true, 'merged factory must pass reference validation, got ' .. tostring(refErr))


-- The transport drops unknown message types before the controller sees them.
-- Guard against drift: every mutation type must be listed in websocket.lua.
local wsHandle = io.open('SIGILS-v4.3-source/sigils/websocket.lua', 'r')
ok(wsHandle ~= nil, 'websocket.lua must be readable from the test cwd')
local wsSource = wsHandle:read('a'); wsHandle:close()
for mutationType in pairs(MUTATION_TYPES_GUARD) do
  ok(wsSource:find(mutationType .. ' = true', 1, true) ~= nil,
    'websocket.lua MESSAGE_TYPES must list ' .. mutationType)
end

-- ---- same-named containers fold instead of standing side by side ----------
local function namedGroup (id, periphId, slot, nickname)
  return { id = id, nickname = nickname, x = 0, y = 0,
           slots = { { periphId = periphId, slot = slot } } }
end

local folder = { machines = {}, groups = {}, pipes = {}, missing = {}, available = {} }
folder.machines['t'] = machine('t', { 't:g1' })
folder.machines['s'] = machine('s', { 's:g1', 's:g2' })
folder.groups['t:g1'] = namedGroup('t:g1', 't', 1, 'Inventory')
folder.groups['s:g1'] = namedGroup('s:g1', 's', 1, 'Inventory')
folder.groups['s:g2'] = namedGroup('s:g2', 's', 2, '')

Factory.machineMerge(folder, 's', 't')
ok(folder.machines['s'] == nil, 'source machine must still be deleted')
ok(folder.groups['s:g1'] == nil, 'same-named source container must be absorbed')
ok(#folder.groups['t:g1'].slots == 2, 'absorbed slots must append to the host container')
ok(folder.groups['t:g1'].slots[2].periphId == 's', 'slot identity must be preserved verbatim')
ok(folder.machines['t'].groups[2] == 's:g2', 'an unnamed container must move across as its own card')
ok(folder.groups['s:g2'] ~= nil, 'an unnamed container must survive the merge')

-- The host container survives the fold, so a pipe attached to it is fine: the
-- pipe keeps pointing at the same group id and the merged container inherits it.
local piped = { machines = {}, groups = {}, pipes = {}, missing = {}, available = {} }
piped.machines['t'] = machine('t', { 't:g1' })
piped.machines['s'] = machine('s', { 's:g1' })
piped.groups['t:g1'] = namedGroup('t:g1', 't', 1, 'Inventory')
piped.groups['s:g1'] = namedGroup('s:g1', 's', 1, 'Inventory')
piped.groups['o:g1'] = namedGroup('o:g1', 'o', 1, '')
piped.machines['o'] = machine('o', { 'o:g1' })
piped.pipes['p1'] = { id = 'p1', from = 't:g1', to = 'o:g1' }

Factory.machineMerge(piped, 's', 't')
ok(piped.pipes['p1'] ~= nil, 'a pipe on the host container must survive the fold')
ok(piped.groups['s:g1'] == nil, 'a pipe-carrying host still absorbs the incoming container')
ok(#piped.machines['t'].groups == 1, 'the fold must leave a single container on the target')
ok(#piped.groups['t:g1'].slots == 2, 'the host must keep both slot sets')

-- An incoming container that still carries a pipe must not be dissolved either:
-- groupDel would take the pipe with it.
local incomingPiped = { machines = {}, groups = {}, pipes = {}, missing = {}, available = {} }
incomingPiped.machines['t'] = machine('t', { 't:g1' })
incomingPiped.machines['s'] = machine('s', { 's:g1' })
incomingPiped.machines['o'] = machine('o', { 'o:g1' })
incomingPiped.groups['t:g1'] = namedGroup('t:g1', 't', 1, 'Inventory')
incomingPiped.groups['s:g1'] = namedGroup('s:g1', 's', 1, 'Inventory')
incomingPiped.groups['o:g1'] = namedGroup('o:g1', 'o', 1, '')
incomingPiped.pipes['p2'] = { id = 'p2', from = 's:g1', to = 'o:g1' }

Factory.machineMerge(incomingPiped, 's', 't')
ok(incomingPiped.pipes['p2'] ~= nil, 'a pipe on the incoming container must survive the merge')
ok(incomingPiped.groups['s:g1'] ~= nil, 'a pipe-carrying incoming container must stay a separate card')


-- ---- M7.2.1 D1 delta shape: appendix A E1/E2/E3/E4/E5/E6 ----------------
-- Fixture mirrors appendix A-1 BASE: s1:g1 nickname " Inventory " needs the
-- ASCII trim before it can fold into t1:g1 "Inventory"; s1:g2 is unnamed;
-- p1 leaves the host, so the host may fold but s1:g1 (with p2 in E3) may not.
local function baseFixture ()
  local f = { machines = {}, groups = {}, pipes = {}, missing = {}, available = {} }
  f.machines['s1'] = machine('s1', { 's1:g1', 's1:g2' })
  f.machines['t1'] = machine('t1', { 't1:g1' })
  f.machines['ext'] = machine('ext', { 'ext:g1' })
  f.groups['s1:g1'] = { id = 's1:g1', nickname = ' Inventory ', x = 8, y = 30,
    slots = { { periphId = 'minecraft:chest_1', slot = 1 },
              { periphId = 'minecraft:chest_1', slot = 2 } } }
  f.groups['s1:g2'] = { id = 's1:g2', nickname = '', x = 8, y = 90,
    slots = { { periphId = 'minecraft:chest_1', slot = 3 } } }
  f.groups['t1:g1'] = { id = 't1:g1', nickname = 'Inventory', x = 408, y = 30,
    slots = { { periphId = 'minecraft:chest_9', slot = 1 } } }
  f.groups['ext:g1'] = { id = 'ext:g1', nickname = 'Sink', x = 808, y = 30,
    slots = { { periphId = 'minecraft:barrel_2', slot = 1 } } }
  f.pipes['p1'] = { id = 'p1', from = 't1:g1', to = 'ext:g1', nickname = 'feed', filter = '' }
  return f
end

local function isDeleteMarker (value)
  return type(value) == 'table' and value[2] == 0 and value[3] == 0
end

local function noIntermediateSourceEdit (diffs)
  assertNoSharedTableRefs(diffs)
  for index = 1, #diffs do
    local machineDelta = diffs[index].machines and diffs[index].machines['s1']
    if machineDelta ~= nil then
      assert(isDeleteMarker(machineDelta),
        'diffs[' .. index .. '] must not carry an intermediate machines[s1] edit')
    end
  end
end

local function withoutG2 (factory)
  factory.machines['s1'].groups = { 's1:g1' }
  factory.groups['s1:g2'] = nil
  return factory
end

-- E1: pure fold; machineEdit(T) is a no-op and is omitted.
local e1 = withoutG2(baseFixture())
local e1Diffs = Factory.machineMerge(e1, 's1', 't1')
ok(#e1Diffs == 3, 'E1 must emit 3 changed deltas, got ' .. #e1Diffs)
ok(e1Diffs[1].groups['t1:g1'] ~= nil and e1Diffs[1].groups['t1:g1'].slots ~= nil,
  'E1 delta 1 must be groups[t1:g1].slots')
local e1Slots = e1Diffs[1].groups['t1:g1'].slots
ok(#e1Slots[1] == 1 and #e1Slots[2] == 3, 'E1 slots delta must carry old(1)/new(3) arrays')
ok(e1Slots[2][1].periphId == 'minecraft:chest_9' and e1Slots[2][2].periphId == 'minecraft:chest_1',
  'E1 host slots keep host first, then incoming in order')
ok(e1Diffs[1].machines == nil, 'E1 must omit the no-op machineEdit(T) delta')
ok(isDeleteMarker(e1Diffs[2].groups['s1:g1']), 'E1 delta 2 deletes groups[s1:g1]')
ok(isDeleteMarker(e1Diffs[3].machines['s1']), 'E1 delta 3 deletes machines[s1]')
noIntermediateSourceEdit(e1Diffs)
ok(e1.machines['s1'] == nil and e1.machines['t1'].groups[1] == 't1:g1' and #e1.machines['t1'].groups == 1,
  'E1 final machine state')
ok(#e1.groups['t1:g1'].slots == 3 and e1.groups['s1:g1'] == nil, 'E1 folded slots terminal state')

-- E2: fold + transfer; fixed order and no delta touching the transferred group.
local e2 = baseFixture()
local e2Diffs = Factory.machineMerge(e2, 's1', 't1')
ok(#e2Diffs == 4, 'E2 must emit 4 deltas, got ' .. #e2Diffs)
local e2Machine = e2Diffs[1].machines['t1']
ok(e2Machine ~= nil and e2Machine.groups ~= nil, 'E2 delta 1 must replace machines[t1].groups')
ok(#e2Machine.groups[1] == 1 and e2Machine.groups[1][1] == 't1:g1', 'E2 delta keeps old T groups')
ok(#e2Machine.groups[2] == 2 and e2Machine.groups[2][2] == 's1:g2', 'E2 delta carries [t1:g1, s1:g2]')
ok(e2Diffs[2].groups['t1:g1'] ~= nil and e2Diffs[2].groups['t1:g1'].slots ~= nil,
  'E2 delta 2 must be host slots')
ok(isDeleteMarker(e2Diffs[3].groups['s1:g1']), 'E2 delta 3 deletes groups[s1:g1]')
ok(isDeleteMarker(e2Diffs[4].machines['s1']), 'E2 delta 4 deletes machines[s1]')
for index = 1, #e2Diffs do
  ok(e2Diffs[index].groups == nil or e2Diffs[index].groups['s1:g2'] == nil,
    'E2 must not touch the transferred group s1:g2')
end
noIntermediateSourceEdit(e2Diffs)
ok(e2.machines['t1'].groups[2] == 's1:g2' and e2.groups['s1:g2'].slots[1].slot == 3,
  'E2 transferred group survives with its own record')

-- E3: an incoming pipe keeps s1:g1 as TRANSFERRED, so only 2 deltas exist.
local e3 = baseFixture()
e3.pipes['p2'] = { id = 'p2', from = 's1:g1', to = 'ext:g1', nickname = 'tap', filter = '' }
local e3Diffs = Factory.machineMerge(e3, 's1', 't1')
ok(#e3Diffs == 2, 'E3 must emit 2 deltas, got ' .. #e3Diffs)
ok(e3Diffs[1].machines['t1'] ~= nil and e3Diffs[1].machines['t1'].groups ~= nil,
  'E3 delta 1 must replace machines[t1].groups')
ok(#e3Diffs[1].machines['t1'].groups[2] == 3, 'E3 merged target groups must hold all 3 ids')
ok(isDeleteMarker(e3Diffs[2].machines['s1']), 'E3 delta 2 deletes machines[s1]')
for index = 1, #e3Diffs do
  ok(e3Diffs[index].groups == nil, 'E3 must not contain any groups delete delta')
  ok(e3Diffs[index].pipes == nil, 'E3 must not touch pipes')
end
ok(e3.pipes['p1'] ~= nil and e3.pipes['p2'] ~= nil, 'E3 pipes survive the merge')

-- E4: two incoming fold into the same host; terminal slots appear exactly once.
local e4 = baseFixture()
e4.groups['s1:g2'].nickname = 'Inventory'
local e4Diffs = Factory.machineMerge(e4, 's1', 't1')
ok(#e4Diffs == 4, 'E4 must emit 4 deltas, got ' .. #e4Diffs)
local hostSlotDeltas = 0
for index = 1, #e4Diffs do
  local groupDelta = e4Diffs[index].groups and e4Diffs[index].groups['t1:g1']
  if groupDelta ~= nil and groupDelta.slots ~= nil then hostSlotDeltas = hostSlotDeltas + 1 end
end
ok(hostSlotDeltas == 1, 'E4 host slots delta must appear exactly once, got ' .. hostSlotDeltas)
ok(#e4.groups['t1:g1'].slots == 4, 'E4 terminal host slots must be 4, got ' .. #e4.groups['t1:g1'].slots)
ok(e4.groups['s1:g1'] == nil and e4.groups['s1:g2'] == nil, 'E4 both folded groups must be gone')
noIntermediateSourceEdit(e4Diffs)

-- E6: source fully folded; machines[s1] delete appears exactly once.
local e6 = baseFixture()
e6.groups['s1:g2'].nickname = 'Inventory'
local e6Diffs = Factory.machineMerge(e6, 's1', 't1')
assertNoSharedTableRefs(e6Diffs)
local sourceDeletes = 0
for index = 1, #e6Diffs do
  local machineDelta = e6Diffs[index].machines and e6Diffs[index].machines['s1']
  if machineDelta ~= nil then
    ok(isDeleteMarker(machineDelta), 'E6 machines[s1] delta must be a delete marker')
    sourceDeletes = sourceDeletes + 1
  end
end
ok(sourceDeletes == 1, 'E6 must delete machines[s1] exactly once, got ' .. sourceDeletes)
ok(#e6Diffs == 4, 'E6 must emit 4 deltas total, got ' .. #e6Diffs)
ok(isDeleteMarker(e6Diffs[4].machines['s1']), 'E6 machines[s1] delete must be last')

-- E5: host is the pipe target; folding still works and the pipe is untouched.
local e5 = withoutG2(baseFixture())
e5.pipes['p1'] = { id = 'p1', from = 'ext:g1', to = 't1:g1', nickname = 'feed', filter = '' }
local e5Diffs = Factory.machineMerge(e5, 's1', 't1')
ok(#e5Diffs == 3, 'E5 must emit 3 deltas like E1, got ' .. #e5Diffs)
ok(e5.pipes['p1'].to == 't1:g1', 'E5 pipe must keep pointing at the surviving host')
ok(#e5.groups['t1:g1'].slots == 3, 'E5 fold must still merge both slot sets')

-- ---- trimNickname in matching ------------------------------------------
-- A whitespace-only host nickname is skipped; the incoming group transfers.
local blankHost = withoutG2(baseFixture())
blankHost.groups['t1:g1'].nickname = ' '
local blankDiffs = Factory.machineMerge(blankHost, 's1', 't1')
assertNoSharedTableRefs(blankDiffs)
ok(blankHost.groups['s1:g1'] ~= nil, 'a blank host nickname must not absorb the incoming group')
ok(blankHost.machines['t1'].groups[2] == 's1:g1', 'the incoming group must transfer instead')
ok(#blankDiffs == 2, 'blank host fixture must emit machineEdit(T)+machineDel(S), got ' .. #blankDiffs)

-- ---- Plan-stage slotKey conflict (E7b target) ---------------------------
-- BASE itself is conflict-free.
ok(BatchValidation.validateFactoryIntegrity(validationRequest({ sourceMachineId = 's1', targetMachineId = 't1' }), baseFixture()) == true,
  'BASE must pass integrity validation')
-- Folding s1:g1 (chest_1#1) into t1:g1 (chest_1#1) would duplicate a slotKey.
local conflict = baseFixture()
conflict.groups['t1:g1'].slots = { { periphId = 'minecraft:chest_1', slot = 1 } }
local conflictOk, conflictErr, conflictCode =
  BatchValidation.validateFactoryIntegrity(validationRequest({ sourceMachineId = 's1', targetMachineId = 't1' }), conflict)
ok(conflictOk == false, 'slotKey collision created by folding must be rejected at Plan stage')
ok(conflictCode == 'MachineMergeSlotConflict', 'slot conflict code, got ' .. tostring(conflictCode))
ok(contains(tostring(conflictErr), 'conflicts with a slot in group'),
  'slot conflict message must name the collision, got ' .. tostring(conflictErr))
-- Collisions among several incoming groups of the same host are accumulated too.
local accumulated = baseFixture()
accumulated.groups['s1:g2'].nickname = 'Inventory'
accumulated.groups['s1:g2'].slots = { { periphId = 'minecraft:chest_1', slot = 1 } }
local accumulatedOk, accumulatedErr, accumulatedCode =
  BatchValidation.validateFactoryIntegrity(validationRequest({ sourceMachineId = 's1', targetMachineId = 't1' }), accumulated)
ok(accumulatedOk == false and accumulatedCode == 'MachineMergeSlotConflict',
  'accumulated incoming slotKey collision must be rejected, got ' .. tostring(accumulatedCode))


io.write('machine merge tests: ' .. passed .. ' passed\n')
