-- V2 is a wire/disk representation only. Runtime groups always own mutable slot lists.
local Items = require('sigils.itemRuleValidation')
local Codec = {}
local GROUP_LIMIT, FACTORY_LIMIT, MAX_SLOT = 65536, 131072, 2147483647

local function array(value)
  assert(type(value) == 'table' and not (textutils and value == textutils.json_null), 'expected array')
  local n = #value
  local count = 0
  for k in pairs(value) do
    assert(type(k) == 'number' and k >= 1 and k <= n and k % 1 == 0, 'invalid array key')
    count = count + 1
  end
  assert(count == n, 'sparse array')
  return n
end

local function object(value)
  assert(type(value) == 'table' and not (textutils and
    (value == textutils.json_null or value == textutils.empty_json_array)), 'expected object')
  for k in pairs(value) do assert(type(k) == 'string', 'invalid object key') end
end

local function copy(value, skip)
  local out = {}
  for k, v in pairs(value) do if k ~= skip then out[k] = v end end
  return out
end

local function checkId(id)
  assert(type(id) == 'string' and id ~= '', 'invalid peripheral id')
end

local function checkNumber(n)
  assert(type(n) == 'number' and n >= 1 and n <= MAX_SLOT and n % 1 == 0, 'invalid slot number')
end

local function checkSlot(slot)
  object(slot)
  checkId(slot.periphId)
  if slot.slot ~= nil then checkNumber(slot.slot) end
end

local function encode(slots, remaining)
  local n = array(slots)
  assert(n <= GROUP_LIMIT and n <= remaining, 'too many slots')
  if n == 0 then return (textutils and textutils.empty_json_array) or {}, 0 end
  local runs = {}
  for _, slot in ipairs(slots) do
    checkSlot(slot)
    local extended = false
    for key in pairs(slot) do
      if key ~= 'periphId' and key ~= 'slot' then extended = true; break end
    end
    local id, number = slot.periphId, slot.slot
    local prev = runs[#runs]
    if extended then
      runs[#runs + 1] = { raw = copy(slot) }
    elseif not number then
      runs[#runs + 1] = { id }
    elseif prev and prev[1] == id and prev[3] and prev[3] + 1 == number then
      prev[3] = number
    else
      runs[#runs + 1] = { id, number, number }
    end
  end
  return runs, n
end

-- Count and validate before expanding. Health checks never need to allocate slots.
local function countRuns(runs, remaining)
  local limit = math.min(remaining, GROUP_LIMIT)
  assert(array(runs) <= limit, 'too many runs')
  local total = 0
  for _, run in ipairs(runs) do
    assert(type(run) == 'table', 'invalid run')
    if run.raw ~= nil then
      assert(next(run) == 'raw' and next(run, 'raw') == nil, 'ambiguous raw run')
      checkSlot(run.raw)
    else
      local size = array(run)
      assert(size == 1 or size == 3, 'invalid run length')
      checkId(run[1])
      if size == 3 then
        checkNumber(run[2]); checkNumber(run[3])
        assert(run[2] <= run[3], 'reversed range')
        total = total + (run[3] - run[2])
      end
    end
    total = total + 1
    assert(total <= limit, 'too many slots')
  end
  return total
end

local function expand(runs)
  local slots = {}
  for _, run in ipairs(runs) do
    if run.raw then
      slots[#slots + 1] = copy(run.raw)
    elseif not run[2] then
      slots[#slots + 1] = { periphId = run[1] }
    else
      for i = run[2], run[3] do slots[#slots + 1] = { periphId = run[1], slot = i } end
    end
  end
  return slots
end

function Codec.encodeSlots(slots)
  return { runs = encode(slots, GROUP_LIMIT) }
end

function Codec.decodeSlots(token)
  object(token)
  assert(next(token) == 'runs' and next(token, 'runs') == nil, 'invalid slots token')
  countRuns(token.runs, GROUP_LIMIT)
  return expand(token.runs)
end

local function checkFactory(factory)
  object(factory)
  if factory.distributions ~= nil then object(factory.distributions) end
  for _, key in ipairs({ 'machines', 'groups', 'pipes', 'missing', 'available' }) do object(factory[key]) end
end

local function checkEntity(id, value)
  object(value)
  assert(id ~= '' and value.id == id, 'factory id mismatch')
  assert(value.nickname == nil or type(value.nickname) == 'string', 'invalid nickname')
  for _, field in ipairs({ 'x', 'y' }) do
    local n = value[field]
    assert(n == nil or (type(n) == 'number' and math.abs(n) < math.huge), 'invalid coordinate')
  end
end

local function checkReferences(f, fromJSON)
  local owners = {}
  for id, machine in pairs(f.machines) do
    checkEntity(id, machine)
    array(machine.groups)
    for _, groupId in ipairs(machine.groups) do
      assert(f.groups[groupId] and not owners[groupId], 'missing or multiply owned group')
      owners[groupId] = true
    end
  end
  for id, group in pairs(f.groups) do
    checkEntity(id, group)
    assert(owners[id], 'unowned group')
    if group.autoFull~=nil then
      object(group.autoFull)
      for periph,n in pairs(group.autoFull) do
        checkId(periph);checkNumber(n);assert(n<=GROUP_LIMIT and not group.fluid,'bad autoFull')
      end
    end
    assert(group.fluid == nil or type(group.fluid) == 'boolean', 'invalid fluid flag')
  end
  -- Load lazily: stockRules uses slotRuntime, which depends on this codec.
  -- Check compact ranges without expanding them or probing live devices.
  local StockRules, checked = require('sigils.stockRules'), {}
  for id, pipe in pairs(f.pipes) do
    checkEntity(id, pipe)
    local from, to = f.groups[pipe.from], f.groups[pipe.to]
    assert(from and to and (from.fluid == true) == (to.fluid == true), 'invalid pipe endpoints')
    assert(pipe.mode == nil or pipe.mode == 'natural' or pipe.mode == 'spread' or pipe.mode == 'container', 'invalid pipe mode')
    assert(pipe.filter == nil or type(pipe.filter) == 'string', 'invalid pipe filter')
    assert(pipe.enabled == nil or type(pipe.enabled) == 'boolean', 'invalid pipe enabled flag')
    local p, n = pipe.priority, pipe.limit
    assert(p == nil or (type(p) == 'number' and p % 1 == 0 and p >= -1000 and p <= 1000), 'invalid priority')
    assert(n == nil or (type(n) == 'number' and n % 1 == 0 and n >= 0 and n <= MAX_SLOT), 'invalid limit')
    local ok, reason = StockRules.validateRoute(pipe, f.groups, nil, checked, fromJSON)
    if not ok then error('Invalid pipe ' .. id .. ': ' .. reason) end
  end
  assert(StockRules.recipes(f.pipes))
  if f.distributions ~= nil then
    assert(require('sigils.distributionRules').validateFactory(f, nil, checked))
  end
  for _, set in ipairs({ f.available, f.missing }) do
    for id, flag in pairs(set) do assert(id ~= '' and type(flag) == 'boolean', 'invalid peripheral flag') end
  end
end

-- Sort a private index, never the actual ranges. Zero represents a fluid pin,
-- not a physical slot. One very long range still needs just one index entry.
local function first(run)
  return run[2] or (run.raw and run.raw.slot) or 0
end
local function byFirst(a, b) return first(a) < first(b) end
local function checkOwnership(groups)
  local index = {}
  for _, group in pairs(groups) do
    for _, run in ipairs(group.ranges) do
      local id = run[1] or run.raw.periphId
      assert(group.fluid or first(run) > 0, 'item slot number missing')
      local list = index[id]
      if not list then list = {}; index[id] = list end
      list[#list + 1] = run
    end
  end
  for _, list in pairs(index) do
    if #list > 1 then
      table.sort(list, byFirst)
      local last = -1
      for _, run in ipairs(list) do
        assert(first(run) > last, 'overlapping slot ownership')
        last = run[3] or first(run)
      end
    end
  end
end

-- CC encodes {} as an object by default. Empty group-ID lists must be [] on
-- the wire and fresh mutable tables at runtime, not CC's shared sentinel.
local function machineMap(machines, encoding)
  local result = {}
  for id, machine in pairs(machines) do
    local m = copy(machine)
    m.groups = copy(machine.groups)
    if encoding and #m.groups == 0 and textutils and textutils.empty_json_array then
      m.groups = textutils.empty_json_array
    end
    result[id] = m
  end
  return result
end

local function pipeMap(pipes, encoding)
  local result = {}
  for id, pipe in pairs(pipes) do
    if pipe.itemRules then
      pipe = copy(pipe)
      pipe.itemRules = Items.copy(pipe.itemRules, encoding)
    elseif pipe.perContainerLimit ~= nil or pipe.rotate ~= nil or pipe.skipOffline ~= nil or
        pipe.recipeId ~= nil or pipe.recipeRatio ~= nil then
      -- Keep the V2 snapshot independent of subsequent edits and serialization.
      pipe = copy(pipe)
    end
    result[id] = pipe
  end
  return result
end

-- A serializer must not be able to mutate the expected policy that is
-- compared with the temporary JSON, especially a valid reorder or omission.
local function distributionMap(distributions)
  local result = {}
  for id, d in pairs(distributions or {}) do
    local out = copy(d)
    out.members = {}
    for i, m in ipairs(d.members) do out.members[i] = copy(m) end
    if d.itemOrder then out.itemOrder = copy(d.itemOrder) end
    result[id] = out
  end
  return result
end

function Codec.encodeFactory(factory)
  checkFactory(factory)
  local out, remaining = copy(factory, 'groups'), FACTORY_LIMIT
  out.groups = {}
  for id, group in pairs(factory.groups) do
    object(group)
    assert(group.ranges == nil, 'unexpected ranges in runtime group')
    local ranges, count
    if group.slots.runs then
      ranges=group.slots.runs
      count=countRuns(ranges,remaining)
    else ranges,count=encode(group.slots,remaining) end
    remaining = remaining - count
    local encoded = copy(group, 'slots')
    encoded.ranges = ranges
    out.groups[id] = encoded
  end
  checkReferences(out)
  checkOwnership(out.groups)
  out.distributions = distributionMap(out.distributions)
  out.machines = machineMap(out.machines, true)
  out.pipes = pipeMap(out.pipes, true)
  return { formatVersion = 2, factory = out }
end

function Codec.validateFactory(doc)
  object(doc)
  assert(doc.formatVersion == 2, 'unsupported factory format')
  checkFactory(doc.factory)
  local remaining = FACTORY_LIMIT
  for _, group in pairs(doc.factory.groups) do
    object(group)
    assert(group.slots == nil, 'unexpected slots in V2 group')
    remaining = remaining - countRuns(group.ranges, remaining)
  end
  checkReferences(doc.factory, true)
  checkOwnership(doc.factory.groups)
end

function Codec.decodeFactory(doc)
  Codec.validateFactory(doc)
  local out = copy(doc.factory, 'groups')
  out.distributions = distributionMap(doc.factory.distributions)
  out.machines = machineMap(doc.factory.machines, false)
  out.pipes = pipeMap(doc.factory.pipes, false)
  out.groups = {}
  for id, group in pairs(doc.factory.groups) do
    local decoded = copy(group, 'ranges')
    decoded.slots = expand(group.ranges)
    out.groups[id] = decoded
  end
  return out
end

return Codec
