-- Immutable configuration only. Validate both expanded runtime slots and V2
-- ranges, without looking up devices during disk health checks or recovery.
local StockRules = require('sigils.stockRules')
local Names = require('sigils.nameRules')
local Rules = {}
local modes = {roundRobin=true, equal=true, weighted=true, balance=true, overflow=true}
local keys = {name=true, mode=true, enabled=true, limit=true, intervalTicks=true, members=true}
local memberKeys = {pipeId=true, weight=true}
local reserved = { _t=true, __proto__=true, constructor=true, prototype=true }

local function nonEmpty(value)
  return type(value) == 'string' and value ~= ''
end

local function integer(value, minimum, maximum)
  return type(value) == 'number' and value >= minimum and value <= maximum and value % 1 == 0
end

function Rules.validId(id)
  return nonEmpty(id) and not reserved[id]
end

function Rules.validate(d)
  if type(d) ~= 'table' then return false, 'distribution must be an object' end
  for key in pairs(d) do
    if not keys[key] then return false, 'unsupported distribution field: ' .. tostring(key) end
  end
  if not nonEmpty(d.name) then return false, 'distribution.name is required' end
  local problem = Names.problem(d.name)
  if problem then return false, 'distribution.name ' .. problem end
  if not modes[d.mode] then return false, 'invalid distribution.mode' end
  if type(d.enabled) ~= 'boolean' then return false, 'distribution.enabled must be a boolean' end
  if not integer(d.limit, 0, 2147483647) then return false, 'invalid distribution.limit' end
  if not integer(d.intervalTicks, 0, 72000) then return false, 'invalid distribution.intervalTicks' end
  if type(d.members) ~= 'table' then return false, 'distribution.members must be an array' end
  local count, seen = 0, {}
  for index in pairs(d.members) do
    if not integer(index, 1, 64) then return false, 'invalid distribution.members index' end
    count = count + 1
  end
  if count < 2 then return false, 'distribution requires 2 to 64 members' end
  for i = 1, count do
    local m = d.members[i]
    if type(m) ~= 'table' or not nonEmpty(m.pipeId) then
      return false, 'distribution.members[' .. i .. '].pipeId is required'
    end
    for key in pairs(m) do
      if not memberKeys[key] then return false, 'unsupported member field: ' .. tostring(key) end
    end
    if not integer(m.weight, 1, 10000) then return false, 'invalid weight for pipe ' .. m.pipeId end
    if seen[m.pipeId] then return false, 'duplicate distribution member: ' .. m.pipeId end
    seen[m.pipeId] = true
  end
  return true
end

-- Check the final graph, not each intermediate pipe patch: changing every
-- member's priority together is valid even though the first patch alone isn't.
function Rules.validateFactory(factory, checkDevice, checked)
  local distributions = factory.distributions
  if distributions == nil then return true end
  if type(distributions) ~= 'table' or (textutils and
      (distributions == textutils.empty_json_array or distributions == textutils.json_null)) then
    return false, 'distributions must be an object map'
  end
  local owners = {}
  checked = checked or {}
  for id, d in pairs(distributions) do
    if not Rules.validId(id) then return false, 'invalid distributionId' end
    local ok, reason = Rules.validate(d)
    if not ok then return false, 'distribution ' .. id .. ': ' .. reason end
    local targets, first = {}, nil
    for _, member in ipairs(d.members) do
      local pid = member.pipeId
      local prefix = 'distribution ' .. id .. ', pipe ' .. pid .. ': '
      if owners[pid] then return false, prefix .. 'already belongs to ' .. owners[pid] end
      owners[pid] = id
      local pipe = factory.pipes[pid]
      if not pipe then return false, prefix .. 'pipe not found' end
      ok, reason = StockRules.validate(pipe)
      if not ok then return false, prefix .. reason end
      ok, reason = StockRules.validateOrdinaryRoute(pipe, factory.groups, checkDevice, checked)
      if not ok then return false, prefix .. reason end
      first = first or pipe
      if pipe.from ~= first.from then return false, prefix .. 'source differs from ' .. first.id end
      if (pipe.priority or 0) ~= (first.priority or 0) then
        return false, prefix .. 'priority differs from ' .. first.id
      end
      if pipe.from == pipe.to or targets[pipe.to] then return false, prefix .. 'duplicate target or self-route' end
      targets[pipe.to] = true
      if (pipe.stockItem or '') ~= (first.stockItem or '') or (pipe.reserve or 0) ~= (first.reserve or 0) then
        return false, prefix .. 'stockItem or reserve differs from ' .. first.id
      end
      if d.mode == 'balance' and (pipe.refillTo or 0) <= 0 then
        return false, prefix .. 'balance requires refill settings'
      end
    end
  end
  return true
end

return Rules
