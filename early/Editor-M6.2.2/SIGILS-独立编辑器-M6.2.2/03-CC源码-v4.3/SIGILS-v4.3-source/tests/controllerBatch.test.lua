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
Factory.periphAdd = function() return {} end
Factory.periphDel = function() return {} end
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
  }
end
package.preload['sigils.PeripheralCache'] = function()
  return { invalidate = function() end }
end
package.preload['sigils.logging'] = function()
  return { LOGGER = { error = function() end, warn = function() end } }
end

-- ---- transport / json stubs ----------------------------------------------
textutils = textutils or {}
textutils.serializeJSON = function(value)
  captured[#captured + 1] = value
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
  { 'ccpipes-FactoryGet', { type = 'FactoryGet', reqId = 'f1' } },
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

print('controller batch tests: 7 passed')
