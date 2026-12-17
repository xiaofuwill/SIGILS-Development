-- Runtime slot lists only. Call on the staged Factory after refreshing missing.
local Cache = require('sigils.PeripheralCache')
local Chest = require('sigils.machines.chest')
local Capacity = {}
-- Match slotCodec's expansion budgets before allocating any new slots.
local GROUP_LIMIT, FACTORY_LIMIT = 65536, 131072

local function copy(t)
  local out = {}
  for k, v in pairs(t or {}) do out[k] = v end
  return out
end

local function valid(n)
  return type(n) == 'number' and n >= 1 and n <= GROUP_LIMIT and n % 1 == 0
end

-- A complete inventory is a single ascending 1..N block. Do not reorder
-- custom slots or discard extended records, even if a stale marker survived.
local function blocks(slots)
  local counts, previous = {}, nil
  for _, s in ipairs(slots) do
    local id = s.periphId
    local n = counts[id] or 0
    if n < 0 or (previous ~= id and n > 0) or s.slot ~= n + 1 then
      counts[id] = -1
    else
      counts[id] = n + 1
      for k in pairs(s) do
        if k ~= 'slot' and k ~= 'periphId' then counts[id] = -1; break end
      end
    end
    previous = id
  end
  return counts
end

-- A manual partial allocation must not turn back into an automatic one when
-- the hardware later happens to match it. An empty map suppresses migration.
function Capacity.manualEdits(group, edits)
  if edits.autoFull ~= nil or (not edits.slots and edits.fluid == nil) then return edits end
  if group.fluid and not group.autoFull then return edits end
  local before, after = blocks(group.slots), blocks(edits.slots or group.slots)
  local result, keep = copy(edits), {}
  if not edits.fluid and type(group.autoFull) == 'table' then
    for id, n in pairs(group.autoFull) do
      if valid(n) and before[id] == n and after[id] == n then keep[id] = n end
    end
  end
  if group.autoFull ~= nil or group.nickname == 'Inventory' then result.autoFull = keep end
  return result
end

-- Fold whole-inventory provenance together with the merge plan's copied slots.
-- Never share a marker table with the deleted group in a confirmation diff.
function Capacity.mergeEdits(factory, plan, hostId)
  local edits = { slots = plan.hostSlots[hostId] }
  local host = factory.groups[hostId]
  if host.fluid then return edits end
  local combined, full = blocks(edits.slots), {}
  local function add(group)
    if type(group.autoFull) ~= 'table' then return end
    local original = blocks(group.slots)
    for id, n in pairs(group.autoFull) do
      if valid(n) and original[id] == n and combined[id] == n then full[id] = n end
    end
    edits.autoFull = full
  end
  add(host)
  for _, entry in ipairs(plan.entries) do
    if entry.hostGroupId == hostId then add(factory.groups[entry.groupId]) end
  end
  return edits
end

local function currentSize(id, legacy)
  local device = Cache.wrap(id)
  if not device or type(device.size) ~= 'function' or type(device.tanks) == 'function'
      or Cache.isPackageEndpoint(id, device) then return nil end
  if legacy and not Chest.canInitialize(id) then return nil end
  return Cache.getInventorySize(id)
end

-- Each peripheral is independent, including when several share one group.
-- Grow in place in the group's ordering; shrink only the marked suffix.
local function resized(slots, sizes)
  local out = {}
  for i, s in ipairs(slots) do
    local id = s.periphId
    local size = sizes[id]
    if not size or s.slot <= size then out[#out + 1] = copy(s) end
    if size and (not slots[i+1] or slots[i+1].periphId ~= id) then
      for n = s.slot + 1, size do out[#out + 1] = { periphId = id, slot = n } end
    end
  end
  return out
end

function Capacity.reconcile(factory, periphId)
  local owners, total, diffs = {}, 0, {}
  for gid, group in pairs(factory.groups) do
    total = total + #group.slots
    for _, s in ipairs(group.slots) do
      local id = s.periphId
      if owners[id] == nil then owners[id] = gid
      elseif owners[id] ~= gid then owners[id] = false end
    end
  end
  for gid, group in pairs(factory.groups) do
    local old = group.autoFull
    local legacy = old == nil and group.nickname == 'Inventory'
      and group.slots[1] and gid == group.slots[1].periphId .. ':g1'
    if not group.fluid and (legacy or type(old) == 'table') then
      local marks, changes, count = copy(old), {}, #group.slots
      local dirty = false
      for id, n in pairs(blocks(group.slots)) do
        if (not periphId or periphId == id) and owners[id] == gid and valid(n)
            and not (factory.missing and factory.missing[id])
            and (marks[id] == n or (legacy and n == #group.slots)) then
          local ok, size = pcall(currentSize, id, legacy)
          -- Unknown old size: a prefix could be intentional. Never guess.
          if ok and valid(size) and legacy and size == n then
            marks[id], dirty = n, true
          elseif ok and valid(size) and not legacy and size ~= n
              and count + size - n <= GROUP_LIMIT and total + size - n <= FACTORY_LIMIT then
            marks[id], changes[id], dirty = size, size, true
            count, total = count + size - n, total + size - n
          end
        end
      end
      if dirty then
        local delta = { autoFull = old and {old, marks} or {marks} }
        if next(changes) then
          local slots = resized(group.slots, changes)
          delta.slots = {group.slots, slots}
          group.slots = slots
        end
        group.autoFull = marks
        diffs[#diffs + 1] = { groups = { [gid] = delta } }
      end
    end
  end
  return diffs
end

return Capacity
