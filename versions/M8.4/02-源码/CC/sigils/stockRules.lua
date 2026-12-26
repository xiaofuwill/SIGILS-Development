-- Configuration only. Never infer filter matches or inventory from a snapshot:
-- transport must still apply the original filter to the actual item detail.
local Runtime = require('sigils.slotRuntime')
local Items = require('sigils.itemRuleValidation')
local Rules = {}
local MAX = 2147483647
local counters = { 'refillBelow', 'refillTo', 'reserve', 'intervalTicks', 'limit', 'recipeRatio' }

-- A patch may rely on the current pipe for the other half of a setting.
-- Check explicit contradictions here; check all constraints again after merge.
local function validate(fields, partial, fromJSON)
  if type(fields) ~= 'table' then return false, 'pipe must be a table' end
  -- Add, merged edits, runtime and V2 recovery all use this same contract.
  -- A patch without a mode can target either an ordinary or a container pipe.
  local cap, rotate = fields.perContainerLimit, fields.rotate
  if cap ~= nil and not Items.validCount(cap) then
    return false, 'perContainerLimit must be an integer from 0 to 2147483647'
  end
  if rotate ~= nil and type(rotate) ~= 'boolean' then return false, 'rotate must be a boolean' end
  if fields.mode == 'container' then
    if cap == 0 or (not partial and cap == nil) then
      return false, 'container mode requires perContainerLimit from 1 to 2147483647'
    end
    if fields.itemRules ~= nil and not (partial and fields.itemRules == false) then
      return false, 'container mode does not support itemRules'
    end
  elseif not partial or fields.mode ~= nil then
    if cap ~= nil and cap ~= 0 then return false, 'perContainerLimit must be omitted or 0 outside container mode' end
    if rotate then return false, 'rotate must be omitted or false outside container mode' end
    if fields.skipOffline then return false, 'skipOffline requires container mode' end
  end
  if fields.skipOffline ~= nil and type(fields.skipOffline) ~= 'boolean' then
    return false, 'skipOffline must be a boolean'
  end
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
  if fields.skipOffline and ((fields.reserve or 0)>0 or (fields.refillBelow or 0)>0 or (fields.refillTo or 0)>0) then
    return false, 'skipOffline conflicts with reserve or refill'
  end
  local id, ratio = fields.recipeId, fields.recipeRatio
  if id ~= nil and (type(id) ~= 'string' or #id > 40 or id:find('[^A-Za-z0-9_-]')) then
    return false, 'recipeId must be empty or 1-40 ASCII letters, digits, _ or -'
  end
  if (ratio or 0) > 0 and (id == '' or (not partial and not id)) then
    return false, 'recipeRatio requires recipeId'
  end
  if (id and id ~= '') or (ratio or 0) > 0 then
    if (not partial or fields.mode ~= nil) and fields.mode ~= 'container' then
      return false, 'recipeId requires container mode'
    end
    if item == '' or (not partial and not item) then return false, 'recipeId requires stockItem' end
    if fields.filter ~= nil and fields.filter ~= '' then return false, 'recipeId requires empty filter' end
    if fields.itemRules or (fields.reserve or 0) > 0 or (fields.refillBelow or 0) > 0 or (fields.refillTo or 0) > 0 then
      return false, 'recipeId conflicts with itemRules, reserve or refill'
    end
    if ratio == 0 or (not partial and not ratio) or (ratio and (ratio > (cap or MAX) or
        ((fields.limit or 0) > 0 and ratio > fields.limit))) then
      return false, 'recipeRatio must be positive and fit perContainerLimit and limit'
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

-- Check the final graph only. Disabled members and singletons still belong.
function Rules.recipes(pipes)
  local groups = {}
  for pid, p in pairs(pipes) do
    local id = p.recipeId
    if id ~= nil or p.recipeRatio ~= nil then
      local ok, err = Rules.validate(p)
      if not ok then return false, 'pipe ' .. tostring(pid) .. ': ' .. err end
    end
    if id and id ~= '' then
      local g = groups[id]
      if not g then g = {first=p, count=0, items={}}; groups[id] = g end
      local a = g.first
      if not p.to or a.to ~= p.to or (a.priority or 0) ~= (p.priority or 0) or
          (a.intervalTicks or 0) ~= (p.intervalTicks or 0) or (a.rotate ~= false) ~= (p.rotate ~= false) or
          (a.skipOffline == true) ~= (p.skipOffline == true) then
        return false, 'recipe ' .. id .. ': inconsistent to, priority, intervalTicks, rotate or skipOffline'
      end
      if g.items[p.stockItem] then return false, 'recipe ' .. id .. ': duplicate stockItem ' .. p.stockItem end
      if g.count == 8 then return false, 'recipe ' .. id .. ': at most 8 pipes' end
      g.items[p.stockItem], g.count = true, g.count + 1
    end
  end
  return true
end

-- Wired Create names remain identifiable when disconnected. Custom names are
-- checked via the CC endpoint classifier at request time, never during recovery.
local function wiredPackager(id)
  local name = id:lower():gsub('^create[:_]', ''):gsub('_%d+$', '')
  return name == 'packager' or name:match('^re[_-]?packager$') ~= nil
end

-- Also accepts V2 ranges, without expanding a disk document for a health check.
-- checked is local to a single immutable validation pass (shared groups).
function Rules.validateOrdinaryRoute(pipe, groups, checkDevice, checked)
  -- A shared group checked for stock alone has not yet proved that an
  -- attached device exposes numbered inventory slots for container mode.
  local container = pipe.mode == 'container' and checkDevice ~= nil
  for _, key in ipairs({ 'from', 'to' }) do
    local group = groups and groups[pipe[key]]
    if not group or group.fluid then return false, 'stock settings require ordinary item groups' end
    local cached = checked and checked[group]
    if not cached or (container and cached ~= 'container') then
      local slots = group.slots or { runs = group.ranges }
      if not Runtime.any(slots) then return false, 'stock settings require non-empty item groups' end
      local seen = {}
      for _, slot in Runtime.blocks(slots) do
        local id = slot.periphId
        if type(id) ~= 'string' or id == '' or not Items.validCount(slot.slot) or slot.slot == 0 then
          return false, 'stock settings require numbered item slots'
        end
        if not seen[id] then
          if wiredPackager(id) then return false, 'stock settings do not support package endpoints: ' .. id end
          if checkDevice then
            local valid, err = checkDevice(id, container)
            if not valid then return false, err end
          end
          seen[id] = true
        end
      end
      if checked then checked[group] = container and 'container' or true end
    end
  end
  return true
end

function Rules.validateRoute(pipe, groups, checkDevice, checked, fromJSON)
  local ok, reason = validate(pipe, false, fromJSON)
  if not ok then return false, reason end
  if pipe.mode ~= 'container' and pipe.itemRules == nil and (pipe.stockItem or '') == '' and (pipe.refillBelow or 0) == 0 and
      (pipe.reserve or 0) == 0 and (pipe.intervalTicks or 0) == 0 then return true end
  return Rules.validateOrdinaryRoute(pipe, groups, checkDevice, checked)
end

return Rules
