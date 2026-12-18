-- Logic tests for controller BatchRequest ordering, validation and save-before-ack.
-- Uses stubbed Factory / transport so it can run outside Minecraft with Lua 5.1+.
--   lua tests/controllerBatch.test.lua
package.path = './SIGILS-v4.3-source/?.lua;./SIGILS-v4.3-source/?/init.lua;' .. package.path
unpack = unpack or table.unpack

local order = {}
local captured = {}
local saveCalls = 0
local saveFailureMode = 'none'
local lastResponse = nil
local periphGroups = {}

-- ---- minimal Factory stub -------------------------------------------------
local Factory = {}
local function diffFor(kind, key)
  return { { [kind] = { [key] = { 0, 0, 0 } } } }
end

Factory.saveFactory = function(staged)
  saveCalls = saveCalls + 1
  table.insert(order, 'save')
  if saveFailureMode == 'error' then error('simulated disk failure') end
  if saveFailureMode == 'false' then return false end
  return true
end
Factory.pipeAdd = function(f, pipe) f.pipes[pipe.id] = pipe; return diffFor('pipes', pipe.id) end
Factory.pipeDel = function(f, pipeId) f.pipes[pipeId] = nil; return diffFor('pipes', pipeId) end
Factory.pipeEdit = function(f, pipeId, edits)
  local pipe = f.pipes[pipeId]; if not pipe then error('pipe missing') end
  for key, value in pairs(edits) do pipe[key] = value end
  return diffFor('pipes', pipeId)
end
Factory.machineAdd = function(f, machine) f.machines[machine.id] = machine; return diffFor('machines', machine.id) end
Factory.machineDel = function(f, machineId) f.machines[machineId] = nil; return diffFor('machines', machineId) end
Factory.machineEdit = function(f, machineId, edits)
  local machine = f.machines[machineId]; if not machine then error('machine missing') end
  for key, value in pairs(edits) do machine[key] = value end
  return diffFor('machines', machineId)
end
Factory.groupAdd = function(f, group, machineId)
  f.groups[group.id] = group
  if machineId then f.machines[machineId].groups[#f.machines[machineId].groups + 1] = group.id end
  return diffFor('groups', group.id)
end
Factory.groupDel = function(f, groupId) f.groups[groupId] = nil; return diffFor('groups', groupId) end
Factory.groupEdit = function(f, groupId, edits)
  local group = f.groups[groupId]; if not group then error('group missing') end
  for key, value in pairs(edits) do group[key] = value end
  return diffFor('groups', groupId)
end
Factory.periphAdd = function(f, periphId, options)
  local machine = { id = periphId, groups = {}, nickname = nil }
  local groupIds = periphGroups[periphId] or { periphId .. ':g1' }
  for index, groupId in ipairs(groupIds) do
    local group = { id = groupId, slots = { { periphId = periphId, slot = index } } }
    f.groups[groupId] = group
    table.insert(machine.groups, groupId)
  end
  for key, value in pairs(options or {}) do machine[key] = value end
  f.available[periphId] = nil
  f.machines[periphId] = machine
  return {}
end
Factory.periphDel = function(f, periphId)
  f.missing[periphId] = nil
  local groupIds = {}
  for groupId in pairs(f.groups) do groupIds[#groupIds + 1] = groupId end
  for _, groupId in ipairs(groupIds) do
    local group = f.groups[groupId]
    if group then
      local kept = {}
      local changed = false
      for _, slot in ipairs(group.slots or {}) do
        if slot.periphId == periphId then changed = true else kept[#kept + 1] = slot end
      end
      if changed then
        if #kept == 0 then
          f.groups[groupId] = nil
          for pipeId, pipe in pairs(f.pipes) do
            if pipe.from == groupId or pipe.to == groupId then f.pipes[pipeId] = nil end
          end
          for machineId, machine in pairs(f.machines) do
            local index
            for i, candidate in ipairs(machine.groups) do
              if candidate == groupId then index = i; break end
            end
            if index then
              table.remove(machine.groups, index)
              if #machine.groups == 0 then f.machines[machineId] = nil end
              break
            end
          end
        else
          group.slots = kept
        end
      end
    end
  end
  return {}
end
Factory.updateWithPeriphChanges = function() return {} end

package.preload['sigils.factory'] = function() return Factory end
package.preload['sigils.utils'] = function()
  return {
    freezeTable = function(value) return value end,
    concatArrays = function(...)
      local out = {}
      for _, list in ipairs({ ... }) do
        for _, value in ipairs(list) do out[#out + 1] = value end
      end
      return out
    end,
    absolutePathTo = function(name) return name end,
    supportsUnicodeStrings = function() return true end,
    serializeJson = function(value)
      return pcall(textutils.serializeJSON, value, { unicode_strings = true })
    end,
  }
end
package.preload['sigils.PeripheralCache'] = function()
  return { invalidate = function() end }
end
package.preload['sigils.logging'] = function()
  return { LOGGER = { error = function() end, warn = function() end, info = function() end, flush = function() end } }
end

-- ---- transport / json stubs ----------------------------------------------
textutils = textutils or {}
local serializedOptions = {}
textutils.serializeJSON = function(value, options)
  captured[#captured + 1] = value
  serializedOptions[#serializedOptions + 1] = options
  return '{}'
end

local wsContext = {
  ws = {
    send = function(_, _)
      table.insert(order, 'send')
      lastResponse = captured[#captured]
    end,
  },
}

local Controller = require('sigils.controller')

local function newFactory()
  return {
    machines = { m1 = { id = 'm1', groups = { 'g1' } } },
    groups = { g1 = { id = 'g1', slots = { { periphId = 'c1', slot = 1 } } } },
    pipes = {
      p1 = { id = 'p1', from = 'g1', to = 'g1' },
      p2 = { id = 'p2', from = 'g1', to = 'g1' },
    },
    missing = {},
    available = {},
  }
end

local function resetState()
  order = {}
  captured = {}
  saveCalls = 0
  saveFailureMode = 'none'
  lastResponse = nil
  periphGroups = {}
end

local function run(events, factory)
  local queue = {}
  for _, event in ipairs(events) do queue[#queue + 1] = event end
  os.pullEvent = function()
    local nextEvent = table.remove(queue, 1)
    if not nextEvent then error('test-finished') end
    return nextEvent[1], nextEvent[2]
  end
  local ok, err = pcall(Controller.listenForCcpipesEvents, wsContext, factory)
  assert(not ok and tostring(err):find('test%-finished') ~= nil, 'controller loop did not stop')
end

local function assertResponseOk(expected, label)
  assert(lastResponse ~= nil, label .. ': no response captured')
  assert(lastResponse.ok == expected, label .. ': expected ok=' .. tostring(expected) ..
    ', got ' .. tostring(lastResponse.ok) .. ' message=' .. tostring(lastResponse.message))
end

local function assertResponseMessage(pattern, label)
  assert(lastResponse ~= nil, label .. ': no response captured')
  assert(type(lastResponse.message) == 'string' and lastResponse.message:find(pattern, 1, true) ~= nil,
    label .. ': expected message containing "' .. pattern .. '", got ' .. tostring(lastResponse.message))
end

local function assertRejectedBeforeExecution(label)
  assertResponseOk(false, label)
  assert(saveCalls == 0, label .. ': save must not be called, got ' .. saveCalls)
  assert(lastResponse.diff ~= nil and #lastResponse.diff == 0, label .. ': rejection must carry an empty diff')
end

-- 1) Ordered batch executes in array order and saves before acknowledging.
resetState()
local factory = newFactory()
run({
  { 'ccpipes-BatchRequest', {
    type = 'BatchRequest', reqId = 'b1',
    requests = {
      { type = 'PipeDel', reqId = 'c1', pipeId = 'p1' },
      { type = 'PipeDel', reqId = 'c2', pipeId = 'p2' },
    },
  } },
}, factory)
assertResponseOk(true, 'ordered batch')
assert(factory.pipes.p1 == nil and factory.pipes.p2 == nil, 'both pipes should be deleted')
assert(saveCalls == 1, 'batch must save exactly once, got ' .. saveCalls)
assert(order[1] == 'save' and order[2] == 'send', 'success must be sent after save, order=' .. table.concat(order, ','))

-- 2) Unknown child type is rejected before any mutation or save.
resetState()
factory = newFactory()
run({
  { 'ccpipes-BatchRequest', {
    type = 'BatchRequest', reqId = 'b2',
    requests = {
      { type = 'PipeDel', reqId = 'c1', pipeId = 'p1' },
      { type = 'GroupMerge', reqId = 'c2', groupId = 'g1' },
    },
  } },
}, factory)
assertResponseOk(false, 'unknown child')
assert(saveCalls == 0, 'rejected batch must not save')
assert(factory.pipes.p1 ~= nil and factory.pipes.p2 ~= nil, 'rejected batch must not mutate factory')

-- 3) Missing required field is rejected before mutation.
resetState()
factory = newFactory()
run({
  { 'ccpipes-BatchRequest', {
    type = 'BatchRequest', reqId = 'b3',
    requests = { { type = 'PipeDel', reqId = 'c1' } },
  } },
}, factory)
assertResponseOk(false, 'missing pipeId')
assert(saveCalls == 0, 'invalid batch must not save')
assert(factory.pipes.p1 ~= nil, 'invalid batch must not mutate factory')

-- 4) Save failure: no success ack, factory unchanged, later mutations blocked.
resetState()
factory = newFactory()
saveFailureMode = 'error'
run({
  { 'ccpipes-BatchRequest', {
    type = 'BatchRequest', reqId = 'b4',
    requests = { { type = 'PipeDel', reqId = 'c1', pipeId = 'p1' } },
  } },
  { 'ccpipes-PipeDel', { type = 'PipeDel', reqId = 's1', pipeId = 'p2' } },
  { 'ccpipes-FactoryGet', { type = 'FactoryGet', reqId = 'f1', stockPolicy = 1, distributionPolicy = 1, itemRules = 1, itemDistribution = 1 } },
}, factory)
assertResponseOk(false, 'factory get after save failure')
assert(saveCalls == 1, 'after save failure only the first save attempt may run, got ' .. saveCalls)
assert(factory.pipes.p1 ~= nil and factory.pipes.p2 ~= nil, 'failed save must not commit staged changes')

-- 5) Handler failure inside a batch: staged is discarded, nothing is committed.
resetState()
factory = newFactory()
run({
  { 'ccpipes-BatchRequest', {
    type = 'BatchRequest', reqId = 'b5',
    requests = {
      { type = 'PipeDel', reqId = 'c1', pipeId = 'p1' },
      { type = 'GroupEdit', reqId = 'c2', groupId = 'missing', edits = { nickname = 'X' } },
    },
  } },
}, factory)
assertResponseOk(false, 'handler failure in batch')
assert(saveCalls == 0, 'failed child must not trigger a save')
assert(factory.pipes.p1 ~= nil, 'first child must not be committed when a later child fails')

-- 6) saveFactory returning false is treated as failure (not just pcall errors).
resetState()
factory = newFactory()
saveFailureMode = 'false'
run({
  { 'ccpipes-PipeDel', { type = 'PipeDel', reqId = 's3', pipeId = 'p1' } },
  { 'ccpipes-PipeDel', { type = 'PipeDel', reqId = 's4', pipeId = 'p2' } },
}, factory)
assertResponseOk(false, 'save returned false')
assert(saveCalls == 1, 'false return must latch persistenceFailed, got saves=' .. saveCalls)
assert(factory.pipes.p1 ~= nil, 'false return must not commit')

-- 7) Successful single mutation: save before ack.
resetState()
factory = newFactory()
run({
  { 'ccpipes-PipeDel', { type = 'PipeDel', reqId = 's2', pipeId = 'p1' } },
}, factory)
assertResponseOk(true, 'single mutation')
assert(order[1] == 'save' and order[2] == 'send', 'single success must be sent after save')
assert(factory.pipes.p1 == nil, 'single mutation should commit')

-- 8) Deep field rejection happens before the first child executes.
--    The first child would delete p1; if validation were lazy, p1 would vanish.
resetState()
factory = newFactory()
run({
  { 'ccpipes-BatchRequest', {
    type = 'BatchRequest', reqId = 'b8',
    requests = {
      { type = 'PipeDel', reqId = 'c1', pipeId = 'p1' },
      { type = 'PipeEdit', reqId = 'c2', pipeId = 'p2', edits = { id = 'p9' } },
    },
  } },
}, factory)
assertRejectedBeforeExecution('unknown edit field')
assertResponseMessage('edits contains unsupported field: id', 'unknown edit field')
assert(factory.pipes.p1 ~= nil and factory.pipes.p2 ~= nil, 'no child may run when a later child is invalid')
assert(factory.pipes.p2.id == 'p2', 'pipe identity must not be overwritten')

-- 9) MachineEdit cannot cover relationship fields (groups).
resetState()
factory = newFactory()
run({
  { 'ccpipes-BatchRequest', {
    type = 'BatchRequest', reqId = 'b9',
    requests = { { type = 'MachineEdit', reqId = 'c1', machineId = 'm1', edits = { groups = { 'g9' } } } },
  } },
}, factory)
assertRejectedBeforeExecution('machine groups injection')
assertResponseMessage('edits contains unsupported field: groups', 'machine groups injection')
assert(factory.machines.m1.groups[1] == 'g1' and #factory.machines.m1.groups == 1, 'machine.groups must be unchanged')

-- 10) GroupEdit slot structure is validated before execution.
resetState()
factory = newFactory()
run({
  { 'ccpipes-BatchRequest', {
    type = 'BatchRequest', reqId = 'b10',
    requests = { { type = 'GroupEdit', reqId = 'c1', groupId = 'g1',
      edits = { slots = { [1] = { periphId = 'c1', slot = 1 }, [3] = { periphId = 'c2', slot = 2 } } } } },
  } },
}, factory)
assertRejectedBeforeExecution('sparse group slots')
assertResponseMessage('edits.slots must not contain holes', 'sparse group slots')
assert(#factory.groups.g1.slots == 1 and factory.groups.g1.slots[1].periphId == 'c1', 'group slots must be unchanged')

-- 11) Non-finite coordinates are rejected.
resetState()
factory = newFactory()
run({
  { 'ccpipes-BatchRequest', {
    type = 'BatchRequest', reqId = 'b11',
    requests = { { type = 'MachineEdit', reqId = 'c1', machineId = 'm1', edits = { x = 0 / 0, y = math.huge } } },
  } },
}, factory)
assertRejectedBeforeExecution('non-finite coordinates')
assertResponseMessage('edits.x must be a finite number', 'non-finite coordinates')
assert(factory.machines.m1.x == nil and factory.machines.m1.y == nil, 'coordinates must not be written')

-- 12) PeriphAdd options cannot override machine identity or relationships.
resetState()
factory = newFactory()
run({
  { 'ccpipes-BatchRequest', {
    type = 'BatchRequest', reqId = 'b12',
    requests = { { type = 'PeriphAdd', reqId = 'c1', periphId = 'c9',
      options = { id = 'm9', groups = { 'g9' } } } },
  } },
}, factory)
assertRejectedBeforeExecution('periph options injection')
assertResponseMessage('options contains unsupported field', 'periph options injection')
assert(factory.machines.m9 == nil and #factory.machines.m1.groups == 1, 'periph add must not run')

-- 13) Missing pipe endpoints are rejected before mutation.
resetState()
factory = newFactory()
run({
  { 'ccpipes-BatchRequest', {
    type = 'BatchRequest', reqId = 'b13',
    requests = { { type = 'PipeAdd', reqId = 'c1', pipe = { id = 'p3', from = 'g1' } } },
  } },
}, factory)
assertRejectedBeforeExecution('pipe add missing endpoint')
assertResponseMessage('id, from and to', 'pipe add missing endpoint')
assert(factory.pipes.p3 == nil, 'invalid pipe must not be added')

-- 14) Single GroupAdd without machineId is rejected before save.
resetState()
factory = newFactory()
run({
  { 'ccpipes-GroupAdd', {
    type = 'GroupAdd', reqId = 'g1',
    group = { id = 'g2', slots = { { periphId = 'c1', slot = 2 } } },
  } },
}, factory)
assertRejectedBeforeExecution('single GroupAdd without machineId')
assertResponseMessage('machineId is required for GroupAdd', 'single GroupAdd without machineId')
assert(factory.groups.g2 == nil and #factory.machines.m1.groups == 1, 'group must not be added')

-- 15) Single GroupAdd pointing at an unknown Machine is rejected.
resetState()
factory = newFactory()
run({
  { 'ccpipes-GroupAdd', {
    type = 'GroupAdd', reqId = 'g2', machineId = 'missing',
    group = { id = 'g2', slots = { { periphId = 'c1', slot = 2 } } },
  } },
}, factory)
assertRejectedBeforeExecution('single GroupAdd unknown machine')
assertResponseMessage('machine not found', 'single GroupAdd unknown machine')
assert(factory.groups.g2 == nil and factory.machines.missing == nil, 'no group or machine may be created')

-- 16) Valid single GroupAdd establishes the machine -> group relationship.
resetState()
factory = newFactory()
run({
  { 'ccpipes-GroupAdd', {
    type = 'GroupAdd', reqId = 'g3', machineId = 'm1',
    group = { id = 'g2', slots = { { periphId = 'c1', slot = 2 } } },
  } },
}, factory)
assertResponseOk(true, 'valid single GroupAdd')
assert(saveCalls == 1, 'valid GroupAdd must save exactly once, got ' .. saveCalls)
assert(factory.groups.g2 ~= nil, 'valid GroupAdd should create the group')
assert(#factory.machines.m1.groups == 2 and factory.machines.m1.groups[2] == 'g2',
  'valid GroupAdd should append the group id to the machine')

-- 17) Single GroupEdit with empty slots is rejected before mutation.
resetState()
factory = newFactory()
run({
  { 'ccpipes-GroupEdit', { type = 'GroupEdit', reqId = 'g4', groupId = 'g1', edits = { slots = {} } } },
}, factory)
assertRejectedBeforeExecution('single GroupEdit empty slots')
assertResponseMessage('edits.slots must not be empty', 'single GroupEdit empty slots')
assert(#factory.groups.g1.slots == 1, 'group slots must not change')

-- 18) Single GroupAdd cannot steal a slot owned by another group.
resetState()
factory = newFactory()
run({
  { 'ccpipes-GroupAdd', {
    type = 'GroupAdd', reqId = 'g5', machineId = 'm1',
    group = { id = 'g2', slots = { { periphId = 'c1', slot = 1 } } },
  } },
}, factory)
assertRejectedBeforeExecution('single GroupAdd duplicate slot')
assertResponseMessage('referenced by both', 'single GroupAdd duplicate slot')
assert(factory.groups.g2 == nil and #factory.machines.m1.groups == 1, 'duplicate group must not be committed')

-- 19) Split-like batch: temporary overlap is allowed when the final state is clean.
resetState()
factory = newFactory()
factory.groups.g1.slots = { { periphId = 'c1', slot = 1 }, { periphId = 'c1', slot = 2 } }
run({
  { 'ccpipes-BatchRequest', {
    type = 'BatchRequest', reqId = 'b19',
    requests = {
      { type = 'GroupAdd', reqId = 'c1', machineId = 'm1',
        group = { id = 'g2', slots = { { periphId = 'c1', slot = 2 } } } },
      { type = 'GroupEdit', reqId = 'c2', groupId = 'g1',
        edits = { slots = { { periphId = 'c1', slot = 1 } } } },
    },
  } },
}, factory)
assertResponseOk(true, 'split-like batch')
assert(saveCalls == 1, 'split-like batch must save once')
assert(factory.groups.g2 ~= nil and #factory.groups.g1.slots == 1 and #factory.groups.g2.slots == 1,
  'split-like batch should leave each slot in exactly one group')

-- 20) Batch final state with a duplicate slot is rejected as a whole.
resetState()
factory = newFactory()
run({
  { 'ccpipes-BatchRequest', {
    type = 'BatchRequest', reqId = 'b20',
    requests = {
      { type = 'GroupEdit', reqId = 'c1', groupId = 'g1', edits = { nickname = 'Renamed' } },
      { type = 'GroupAdd', reqId = 'c2', machineId = 'm1',
        group = { id = 'g2', slots = { { periphId = 'c1', slot = 1 } } } },
    },
  } },
}, factory)
assertRejectedBeforeExecution('batch duplicate ownership')
assertResponseMessage('referenced by both', 'batch duplicate ownership')
assert(factory.groups.g2 == nil and #factory.groups.g1.slots == 1, 'entire batch must be discarded')

-- 21) Single and batch entry reject the same malformed GroupAdd.
local malformed = {
  type = 'GroupAdd', reqId = 'g6', machineId = 'm1',
  group = { id = 'g2', slots = {} },
}
resetState()
factory = newFactory()
run({ { 'ccpipes-GroupAdd', malformed } }, factory)
assertRejectedBeforeExecution('single malformed GroupAdd')
local singleMessage = lastResponse.message
resetState()
factory = newFactory()
run({ { 'ccpipes-BatchRequest', { type = 'BatchRequest', reqId = 'b21', requests = { malformed } } } }, factory)
assertRejectedBeforeExecution('batch malformed GroupAdd')
assert(lastResponse.message == singleMessage,
  'single and batch must report the same GroupAdd validation error')

-- 22) Valid single PipeAdd saves once.
resetState()
factory = newFactory()
run({
  { 'ccpipes-PipeAdd', { type = 'PipeAdd', reqId = 'p3',
    pipe = { id = 'p3', from = 'g1', to = 'g1' } } },
}, factory)
assertResponseOk(true, 'valid single PipeAdd')
assert(saveCalls == 1, 'valid PipeAdd must save once')
assert(factory.pipes.p3 ~= nil, 'valid PipeAdd should create the pipe')

-- 23) PipeAdd endpoints must exist.
resetState()
factory = newFactory()
run({
  { 'ccpipes-PipeAdd', { type = 'PipeAdd', reqId = 'p3',
    pipe = { id = 'p3', from = 'nope', to = 'g1' } } },
}, factory)
assertRejectedBeforeExecution('PipeAdd missing from')
assertResponseMessage('from group not found', 'PipeAdd missing from')
assert(factory.pipes.p3 == nil, 'invalid pipe must not be created')

-- 24) PipeAdd rejects Item/Fluid mixing.
resetState()
factory = newFactory()
factory.groups.g2 = { id = 'g2', fluid = true, slots = { { periphId = 'tank' } } }
table.insert(factory.machines.m1.groups, 'g2')
run({
  { 'ccpipes-PipeAdd', { type = 'PipeAdd', reqId = 'p3',
    pipe = { id = 'p3', from = 'g1', to = 'g2' } } },
}, factory)
assertRejectedBeforeExecution('PipeAdd type mismatch')
assertResponseMessage('same fluid type', 'PipeAdd type mismatch')
assert(factory.pipes.p3 == nil, 'mismatched pipe must not be created')

-- 25) PipeAdd rejects duplicate pipe id.
resetState()
factory = newFactory()
run({
  { 'ccpipes-PipeAdd', { type = 'PipeAdd', reqId = 'p3',
    pipe = { id = 'p1', from = 'g1', to = 'g1' } } },
}, factory)
assertRejectedBeforeExecution('PipeAdd duplicate id')
assertResponseMessage('pipe id already exists', 'PipeAdd duplicate id')
assert(factory.pipes.p1.from == 'g1' and factory.pipes.p1.to == 'g1', 'existing pipe must not be overwritten')

-- 26) Same Batch with two PipeAdd using one id is rejected as a whole.
resetState()
factory = newFactory()
run({
  { 'ccpipes-BatchRequest', {
    type = 'BatchRequest', reqId = 'b26',
    requests = {
      { type = 'PipeAdd', reqId = 'c1', pipe = { id = 'p3', from = 'g1', to = 'g1' } },
      { type = 'PipeAdd', reqId = 'c2', pipe = { id = 'p3', from = 'g1', to = 'g1' } },
    },
  } },
}, factory)
assertRejectedBeforeExecution('batch duplicate PipeAdd id')
assertResponseMessage('pipe id already exists', 'batch duplicate PipeAdd id')
assert(factory.pipes.p3 == nil, 'no batch child may be committed')

-- 27) Same Batch with two MachineAdd using one id is rejected as a whole.
resetState()
factory = newFactory()
run({
  { 'ccpipes-BatchRequest', {
    type = 'BatchRequest', reqId = 'b27',
    requests = {
      { type = 'MachineAdd', reqId = 'c1', machine = { id = 'm4', groups = {} } },
      { type = 'MachineAdd', reqId = 'c2', machine = { id = 'm4', groups = {} } },
    },
  } },
}, factory)
assertRejectedBeforeExecution('batch duplicate MachineAdd id')
assertResponseMessage('machine id already exists', 'batch duplicate MachineAdd id')
assert(factory.machines.m4 == nil, 'duplicate machine must not be committed')

-- 28) Same Batch with two GroupAdd using one id is rejected as a whole.
resetState()
factory = newFactory()
run({
  { 'ccpipes-BatchRequest', {
    type = 'BatchRequest', reqId = 'b28',
    requests = {
      { type = 'GroupAdd', reqId = 'c1', machineId = 'm1',
        group = { id = 'g5', slots = { { periphId = 'c1', slot = 2 } } } },
      { type = 'GroupAdd', reqId = 'c2', machineId = 'm1',
        group = { id = 'g5', slots = { { periphId = 'c1', slot = 3 } } } },
    },
  } },
}, factory)
assertRejectedBeforeExecution('batch duplicate GroupAdd id')
assertResponseMessage('group id already exists', 'batch duplicate GroupAdd id')
assert(factory.groups.g5 == nil, 'duplicate group must not be committed')

-- 29) PeriphAdd cannot overwrite a derived Machine id.
resetState()
factory = newFactory()
factory.machines.c1 = { id = 'c1', groups = {} }
run({
  { 'ccpipes-PeriphAdd', { type = 'PeriphAdd', reqId = 'pa1', periphId = 'c1' } },
}, factory)
assertRejectedBeforeExecution('PeriphAdd derived machine id exists')
assertResponseMessage('machine id already exists', 'PeriphAdd derived machine id exists')

-- 30) MachineAdd rejects duplicate id and invalid group references.
resetState()
factory = newFactory()
factory.groups.g4 = { id = 'g4', slots = { { periphId = 'c4', slot = 1 } } }
run({
  { 'ccpipes-MachineAdd', { type = 'MachineAdd', reqId = 'ma1', machine = { id = 'm1', groups = {} } } },
}, factory)
assertRejectedBeforeExecution('MachineAdd duplicate id')
run({
  { 'ccpipes-MachineAdd', { type = 'MachineAdd', reqId = 'ma2', machine = { id = 'm4', groups = { 'nope' } } } },
}, factory)
assertRejectedBeforeExecution('MachineAdd missing group')
run({
  { 'ccpipes-MachineAdd', { type = 'MachineAdd', reqId = 'ma3', machine = { id = 'm4', groups = { 'g1' } } } },
}, factory)
assertRejectedBeforeExecution('MachineAdd group already owned')
run({
  { 'ccpipes-MachineAdd', { type = 'MachineAdd', reqId = 'ma4', machine = { id = 'm4', groups = { 'g4' } } } },
}, factory)
assertResponseOk(true, 'MachineAdd with unowned group')
assert(saveCalls == 1 and factory.machines.m4 ~= nil, 'valid MachineAdd should save and create the machine')

-- 31) MachineDel rejects non-empty groups and accepts an empty machine.
resetState()
factory = newFactory()
factory.machines.m3 = { id = 'm3', groups = {} }
run({
  { 'ccpipes-MachineDel', { type = 'MachineDel', reqId = 'md1', machineId = 'm1' } },
}, factory)
assertRejectedBeforeExecution('MachineDel non-empty groups')
assertResponseMessage('still owns groups', 'MachineDel non-empty groups')
run({
  { 'ccpipes-MachineDel', { type = 'MachineDel', reqId = 'md2', machineId = 'm3' } },
}, factory)
assertResponseOk(true, 'MachineDel empty groups')
assert(factory.machines.m3 == nil, 'empty machine should be deleted')

-- 32) GroupAdd rejects an existing group id.
resetState()
factory = newFactory()
run({
  { 'ccpipes-GroupAdd', { type = 'GroupAdd', reqId = 'g7', machineId = 'm1',
    group = { id = 'g1', slots = { { periphId = 'c1', slot = 2 } } } } },
}, factory)
assertRejectedBeforeExecution('GroupAdd duplicate id')
assertResponseMessage('group id already exists', 'GroupAdd duplicate id')
assert(#factory.groups.g1.slots == 1, 'existing group must not be overwritten')

-- 33) GroupEdit fluid=true -> false without slots is rejected.
resetState()
factory = newFactory()
factory.groups.g2 = { id = 'g2', fluid = true, slots = { { periphId = 'tank' } } }
table.insert(factory.machines.m1.groups, 'g2')
run({
  { 'ccpipes-GroupEdit', { type = 'GroupEdit', reqId = 'g8', groupId = 'g2', edits = { fluid = false } } },
}, factory)
assertRejectedBeforeExecution('GroupEdit fluid to item without slots')
assertResponseMessage('slot is required for item groups', 'GroupEdit fluid to item without slots')
assert(factory.groups.g2.fluid == true, 'fluid flag must not change')

-- 34) GroupDel rejects multiple owners.
resetState()
factory = newFactory()
factory.machines.m2 = { id = 'm2', groups = { 'g1' } }
run({
  { 'ccpipes-GroupDel', { type = 'GroupDel', reqId = 'gd1', groupId = 'g1' } },
}, factory)
assertRejectedBeforeExecution('GroupDel multiple owners')
assertResponseMessage('exactly one owner', 'GroupDel multiple owners')
assert(factory.groups.g1 ~= nil, 'group must not be deleted')

-- 35) A rejected request does not block the next valid request.
resetState()
factory = newFactory()
run({
  { 'ccpipes-PipeAdd', { type = 'PipeAdd', reqId = 'bad', pipe = { id = 'p3', from = 'nope', to = 'g1' } } },
  { 'ccpipes-PipeAdd', { type = 'PipeAdd', reqId = 'good', pipe = { id = 'p4', from = 'g1', to = 'g1' } } },
}, factory)
assertResponseOk(true, 'valid request after rejected one')
assert(saveCalls == 1 and factory.pipes.p4 ~= nil, 'later valid request should still be processed')

-- 36) PA-02: PeriphAdd generated Group ID conflicts with an existing Group.
resetState()
factory = newFactory()
periphGroups.c9 = { 'g1' }
run({
  { 'ccpipes-PeriphAdd', { type = 'PeriphAdd', reqId = 'pa2', periphId = 'c9' } },
}, factory)
assertRejectedBeforeExecution('PA-02 group id conflict')
assertResponseMessage('overwrite group id', 'PA-02 group id conflict')
assert(factory.groups.g1 ~= nil and #factory.groups.g1.slots == 1, 'existing group must be preserved')
assert(factory.machines.c9 == nil, 'candidate machine must not be committed')

-- 37) PA-03: a later generated Group conflicts after an earlier candidate.
resetState()
factory = newFactory()
periphGroups.c9 = { 'c9:g1', 'g1' }
run({
  { 'ccpipes-PeriphAdd', { type = 'PeriphAdd', reqId = 'pa3', periphId = 'c9' } },
}, factory)
assertRejectedBeforeExecution('PA-03 later group conflict')
assert(factory.groups['c9:g1'] == nil, 'earlier candidate group must not be committed')
assert(factory.groups.g1 ~= nil, 'existing group must be preserved')

-- 38) PA-04: all generated Group IDs are free.
resetState()
factory = newFactory()
periphGroups.c9 = { 'c9:g1', 'c9:g2' }
run({
  { 'ccpipes-PeriphAdd', { type = 'PeriphAdd', reqId = 'pa4', periphId = 'c9' } },
}, factory)
assertResponseOk(true, 'PA-04 all generated ids free')
assert(saveCalls == 1, 'valid PeriphAdd must save once')
assert(factory.machines.c9 ~= nil and #factory.machines.c9.groups == 2, 'both groups should be created')
assert(factory.groups['c9:g1'] ~= nil and factory.groups['c9:g2'] ~= nil, 'generated groups should exist')

-- 39) PA-05: two PeriphAdd in one batch generate the same Group ID.
resetState()
factory = newFactory()
periphGroups.c9 = { 'shared:g' }
periphGroups.c10 = { 'shared:g' }
run({
  { 'ccpipes-BatchRequest', {
    type = 'BatchRequest', reqId = 'pa5',
    requests = {
      { type = 'PeriphAdd', reqId = 'c1', periphId = 'c9' },
      { type = 'PeriphAdd', reqId = 'c2', periphId = 'c10' },
    },
  } },
}, factory)
assertRejectedBeforeExecution('PA-05 batch group id conflict')
assertResponseMessage('overwrite group id', 'PA-05 batch group id conflict')
assert(factory.machines.c9 == nil and factory.machines.c10 == nil, 'no PeriphAdd may be committed')

-- 40) PA-06: after a rejected conflict, a later independent request still works.
resetState()
factory = newFactory()
periphGroups.c9 = { 'g1' }
run({
  { 'ccpipes-PeriphAdd', { type = 'PeriphAdd', reqId = 'bad', periphId = 'c9' } },
  { 'ccpipes-PeriphAdd', { type = 'PeriphAdd', reqId = 'good', periphId = 'c10' } },
}, factory)
assertResponseOk(true, 'PA-06 later valid PeriphAdd')
assert(saveCalls == 1 and factory.machines.c10 ~= nil, 'later valid PeriphAdd should persist')

-- 41) PA-07: single and batch report the same Group conflict.
resetState()
factory = newFactory()
periphGroups.c9 = { 'g1' }
run({ { 'ccpipes-PeriphAdd', { type = 'PeriphAdd', reqId = 'pa7a', periphId = 'c9' } } }, factory)
local paSingle = lastResponse.message
resetState()
factory = newFactory()
periphGroups.c9 = { 'g1' }
run({ { 'ccpipes-BatchRequest', { type = 'BatchRequest', reqId = 'pa7b',
  requests = { { type = 'PeriphAdd', reqId = 'c1', periphId = 'c9' } } } } }, factory)
assertRejectedBeforeExecution('PA-07 batch conflict')
assert(lastResponse.message == 'request 1 (PeriphAdd): ' .. paSingle,
  'single and batch should report the same PeriphAdd conflict')

local function delFactory()
  return {
    machines = { m1 = { id = 'm1', groups = { 'g1' } } },
    groups = {
      g1 = { id = 'g1', slots = { { periphId = 'c1', slot = 1 }, { periphId = 'c2', slot = 2 } } },
    },
    pipes = {},
    missing = { c1 = true },
    available = {},
  }
end

-- 42) PD-01: normal deletion keeps the remaining Group slot.
resetState()
factory = delFactory()
run({ { 'ccpipes-PeriphDel', { type = 'PeriphDel', reqId = 'pd1', periphId = 'c1' } } }, factory)
assertResponseOk(true, 'PD-01 normal deletion')
assert(saveCalls == 1, 'PD-01 must save once')
assert(factory.groups.g1 ~= nil and #factory.groups.g1.slots == 1 and
  factory.groups.g1.slots[1].periphId == 'c2', 'remaining slot must be kept')
assert(factory.missing.c1 == nil, 'missing marker should be cleared')

-- 43) PD-02: deleting the last slot cascades Group, Pipe and Machine.
resetState()
factory = {
  machines = { m1 = { id = 'm1', groups = { 'g1' } } },
  groups = { g1 = { id = 'g1', slots = { { periphId = 'c1', slot = 1 } } } },
  pipes = { p1 = { id = 'p1', from = 'g1', to = 'g1' } },
  missing = {}, available = {},
}
run({ { 'ccpipes-PeriphDel', { type = 'PeriphDel', reqId = 'pd2', periphId = 'c1' } } }, factory)
assertResponseOk(true, 'PD-02 cascade deletion')
assert(factory.groups.g1 == nil and factory.pipes.p1 == nil and factory.machines.m1 == nil,
  'empty group, its pipes and machine should be deleted')

-- 44) PD-03: affected Group has multiple Machine owners.
resetState()
factory = delFactory()
factory.machines.m2 = { id = 'm2', groups = { 'g1' } }
run({ { 'ccpipes-PeriphDel', { type = 'PeriphDel', reqId = 'pd3', periphId = 'c1' } } }, factory)
assertRejectedBeforeExecution('PD-03 multiple owners')
assertResponseMessage('exactly one owner', 'PD-03 multiple owners')
assert(#factory.groups.g1.slots == 2 and factory.machines.m2 ~= nil, 'factory must be unchanged')

-- 45) PD-04: affected Machine.groups contains a duplicate ID.
resetState()
factory = delFactory()
factory.machines.m1.groups = { 'g1', 'g1' }
run({ { 'ccpipes-PeriphDel', { type = 'PeriphDel', reqId = 'pd4', periphId = 'c1' } } }, factory)
assertRejectedBeforeExecution('PD-04 duplicate machine groups')
assertResponseMessage('lists group twice', 'PD-04 duplicate machine groups')

-- 46) PD-05: a retained Pipe points at a missing Group.
resetState()
factory = delFactory()
factory.pipes.pBad = { id = 'pBad', from = 'g1', to = 'missing' }
run({ { 'ccpipes-PeriphDel', { type = 'PeriphDel', reqId = 'pd5', periphId = 'c1' } } }, factory)
assertRejectedBeforeExecution('PD-05 dangling retained pipe')
assertResponseMessage('to group not found', 'PD-05 dangling retained pipe')
assert(factory.pipes.pBad ~= nil and #factory.groups.g1.slots == 2, 'factory must be unchanged')

-- 47) PD-06: a retained Pipe connects Item and Fluid Groups.
resetState()
factory = delFactory()
factory.groups.g2 = { id = 'g2', fluid = true, slots = { { periphId = 'tank' } } }
table.insert(factory.machines.m1.groups, 'g2')
factory.pipes.pBad = { id = 'pBad', from = 'g1', to = 'g2' }
run({ { 'ccpipes-PeriphDel', { type = 'PeriphDel', reqId = 'pd6', periphId = 'c1' } } }, factory)
assertRejectedBeforeExecution('PD-06 retained fluid mismatch')
assertResponseMessage('same fluid type', 'PD-06 retained fluid mismatch')

-- 48) PD-07: filtering the peripheral leaves duplicate slots.
resetState()
factory = delFactory()
factory.groups.g1.slots = {
  { periphId = 'c1', slot = 1 },
  { periphId = 'c2', slot = 2 },
  { periphId = 'c2', slot = 2 },
}
run({ { 'ccpipes-PeriphDel', { type = 'PeriphDel', reqId = 'pd7', periphId = 'c1' } } }, factory)
assertRejectedBeforeExecution('PD-07 duplicate slots after deletion')
assertResponseMessage('referenced by both', 'PD-07 duplicate slots after deletion')

-- 49) PD-09: untouched historical dirty data is not scanned or repaired.
resetState()
factory = delFactory()
factory.machines.mX = { id = 'mX', groups = { 'gone' } }
run({ { 'ccpipes-PeriphDel', { type = 'PeriphDel', reqId = 'pd9', periphId = 'c1' } } }, factory)
assertResponseOk(true, 'PD-09 untouched dirty machine')
assert(saveCalls == 1 and factory.machines.mX ~= nil and factory.machines.mX.groups[1] == 'gone',
  'untouched dirty machine must be left as-is')

-- 50) PD-10: single and batch report the same final reference error.
resetState()
factory = delFactory()
factory.pipes.pBad = { id = 'pBad', from = 'g1', to = 'missing' }
run({ { 'ccpipes-PeriphDel', { type = 'PeriphDel', reqId = 'pd10a', periphId = 'c1' } } }, factory)
local pdSingle = lastResponse.message
resetState()
factory = delFactory()
factory.pipes.pBad = { id = 'pBad', from = 'g1', to = 'missing' }
run({ { 'ccpipes-BatchRequest', { type = 'BatchRequest', reqId = 'pd10b',
  requests = { { type = 'PeriphDel', reqId = 'c1', periphId = 'c1' } } } } }, factory)
assertRejectedBeforeExecution('PD-10 batch dangling pipe')
assert(lastResponse.message == pdSingle, 'single and batch should report the same reference error')

-- 51) PD-11: batch PeriphDel with a complete final state is accepted.
resetState()
factory = delFactory()
run({ { 'ccpipes-BatchRequest', { type = 'BatchRequest', reqId = 'pd11',
  requests = { { type = 'PeriphDel', reqId = 'c1', periphId = 'c1' } } } } }, factory)
assertResponseOk(true, 'PD-11 batch PeriphDel')
assert(saveCalls == 1 and #factory.groups.g1.slots == 1, 'batch PeriphDel should commit')

-- 52) PD-12: batch PeriphDel with an incomplete final state is rejected.
resetState()
factory = delFactory()
factory.pipes.pBad = { id = 'pBad', from = 'g1', to = 'missing' }
run({ { 'ccpipes-BatchRequest', { type = 'BatchRequest', reqId = 'pd12',
  requests = { { type = 'PeriphDel', reqId = 'c1', periphId = 'c1' } } } } }, factory)
assertRejectedBeforeExecution('PD-12 batch incomplete final state')
assertResponseMessage('to group not found', 'PD-12 batch incomplete final state')

-- 53) M6.2.2.4.3: malformed Group.slots must be rejected before handler/save.
resetState()
factory = delFactory()
factory.groups.g1.slots = 'corrupt-slots'
local originalMalformedSlots = factory.groups.g1.slots
run({ { 'ccpipes-PeriphDel', { type = 'PeriphDel', reqId = 'pd13', periphId = 'c1' } } }, factory)
assertRejectedBeforeExecution('PD-13 malformed Group.slots')
assertResponseMessage('Unable to determine affected Factory scope', 'PD-13 malformed Group.slots')
assert(factory.groups.g1.slots == originalMalformedSlots, 'PD-13 must leave malformed Factory data untouched')

-- 54) M6.2.2.4.3: malformed Machine.groups in Batch must reject cleanly without commit.
resetState()
factory = delFactory()
factory.machines.m1.groups = 'corrupt-groups'
local originalMalformedMachineGroups = factory.machines.m1.groups
run({ { 'ccpipes-BatchRequest', { type = 'BatchRequest', reqId = 'pd14',
  requests = { { type = 'PeriphDel', reqId = 'c1', periphId = 'c1' } } } } }, factory)
assertRejectedBeforeExecution('PD-14 malformed Machine.groups')
assertResponseMessage('Unable to determine affected Factory scope', 'PD-14 malformed Machine.groups')
assert(factory.machines.m1.groups == originalMalformedMachineGroups,
  'PD-14 must leave malformed Factory data untouched')

-- 55) M7-UTF8.1: every response must be encoded with the unicode_strings option
-- so non-ASCII nicknames survive the round trip instead of being byte-escaped.
assert(#serializedOptions > 0, 'expected at least one serialized response')
for index = 1, #serializedOptions do
  local options = serializedOptions[index]
  assert(type(options) == 'table', 'response ' .. index .. ' was serialized without options')
  assert(options.unicode_strings == true, 'response ' .. index .. ' did not request unicode_strings')
end

print('controller batch tests: 55 passed')