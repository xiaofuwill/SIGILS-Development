-- Configuration only. Never infer filter matches or inventory from a snapshot:
-- transport must still apply the original filter to the actual item detail.
local Runtime = require('sigils.slotRuntime')
local Items = require('sigils.itemRuleValidation')
local Rules = {}
local MAX = 2147483647
local counters = { 'refillBelow', 'refillTo', 'reserve', 'intervalTicks', 'limit' }

-- A patch may rely on the current pipe for the other half of a setting.
-- Check explicit contradictions here; check all constraints again after merge.
local function validate(fields, partial, fromJSON)
  if type(fields) ~= 'table' then return false, 'pipe must be a table' end
  local item = fields.stockItem
  if item ~= nil and item ~= '' and not Items.validId(item) then
    return false, 'stockItem must be empty or a lowercase registry ID (max 256 bytes)'
  end
  for _, key in ipairs(counters) do
    local value = fields[key]
    if value ~= nil and not Items.validCount(value) then
      return false, key .. ' must be an integer from 0 to 2147483647'
    end
  end
  local rows = fields.itemRules
  if rows ~= nil and not (partial and rows == false) then
    local ok, err = Items.validate(rows, fromJSON)
    if not ok then return false, err end
    if (item or '') ~= '' or (fields.refillBelow or 0) ~= 0 or (fields.refillTo or 0) ~= 0 or (fields.reserve or 0) ~= 0 then
      return false, 'itemRules cannot be combined with stockItem, refillBelow, refillTo or reserve'
    end
  end
  local below, target = fields.refillBelow, fields.refillTo
  if not partial then below, target, item = below or 0, target or 0, item or '' end
  if below == MAX or target == 1 or (below and target and
      (below ~= 0 or target ~= 0) and not (below >= 1 and below < target)) then
    return false, 'refillBelow and refillTo must both be zero or satisfy 1 <= refillBelow < refillTo'
  end
  if item == '' and ((below or 0) > 0 or (target or 0) > 0 or (fields.reserve or 0) > 0) then
    return false, 'stockItem is required for refill or reserve'
  end
  return true
end

function Rules.validate(pipe) return validate(pipe, false) end
function Rules.validatePatch(edits) return validate(edits, true) end

-- Wired Create names remain identifiable when disconnected. Custom names are
-- checked via the CC endpoint classifier at request time, never during recovery.
local function wiredPackager(id)
  local name = id:lower():gsub('^create[:_]', ''):gsub('_%d+$', '')
  return name == 'packager' or name:match('^re[_-]?packager$') ~= nil
end

-- Also accepts V2 ranges, without expanding a disk document for a health check.
-- checked is local to a single immutable validation pass (shared groups).
function Rules.validateOrdinaryRoute(pipe, groups, checkDevice, checked)
  for _, key in ipairs({ 'from', 'to' }) do
    local group = groups and groups[pipe[key]]
    if not group or group.fluid then return false, 'stock settings require ordinary item groups' end
    if not (checked and checked[group]) then
      local slots = group.slots or { runs = group.ranges }
      if not Runtime.any(slots) then return false, 'stock settings require non-empty item groups' end
      local seen = {}
      for _, slot in Runtime.blocks(slots) do
        local id = slot.periphId
        if type(id) ~= 'string' or id == '' or not slot.slot then
          return false, 'stock settings require numbered item slots'
        end
        if not seen[id] then
          if wiredPackager(id) then return false, 'stock settings do not support package endpoints: ' .. id end
          if checkDevice then
            local valid, err = checkDevice(id)
            if not valid then return false, err end
          end
          seen[id] = true
        end
      end
      if checked then checked[group] = true end
    end
  end
  return true
end

function Rules.validateRoute(pipe, groups, checkDevice, checked, fromJSON)
  local ok, reason = validate(pipe, false, fromJSON)
  if not ok then return false, reason end
  if pipe.itemRules == nil and (pipe.stockItem or '') == '' and (pipe.refillBelow or 0) == 0 and
      (pipe.reserve or 0) == 0 and (pipe.intervalTicks or 0) == 0 then return true end
  return Rules.validateOrdinaryRoute(pipe, groups, checkDevice, checked)
end

return Rules
