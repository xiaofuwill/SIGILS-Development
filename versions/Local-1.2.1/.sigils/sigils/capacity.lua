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

-- Splitting out a middle slot and merging it back appends it. Prove the
-- complete set 1..N without changing that user-visible transport order.
local function blocks(slots)
  local counts, highest, seen = {}, {}, {}
  for _, s in ipairs(slots) do
    local id, number = s.periphId, s.slot
    local n = counts[id] or 0
    if not seen[id] then seen[id] = {} end
    if n < 0 or not valid(number) or seen[id][number] then
      counts[id] = -1
    else
      seen[id][number] = true
      highest[id] = math.max(highest[id] or 0, number)
      counts[id] = n + 1
      for k in pairs(s) do
        if k ~= 'slot' and k ~= 'periphId' then counts[id] = -1; break end
      end
    end
  end
  for id, n in pairs(counts) do
    if highest[id] ~= n then counts[id] = -1 end
  end
  return counts
end

-- Discard invalid markers immediately. Reclaim only after the final batch
-- state has one owner and its slot set matches a live inventory size.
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

local function currentSize(id, restoring)
  local device = Cache.wrap(id)
  -- A dual-interface device has a real inventory in addition to its tanks.
  if not device or type(device.size) ~= 'function'
      or Cache.isPackageEndpoint(id, device) then return nil end
  local size = Cache.getInventorySize(id, restoring)
  if restoring and (not valid(size) or not Chest.canInitialize(id)) then return nil end
  return size
end

-- Preserve existing order; grow once after the last occurrence, even when
-- slots from other inventories are interleaved. Only trim obsolete numbers.
local function resized(slots, sizes, previous)
  local out, last = {}, {}
  for i, s in ipairs(slots) do if sizes[s.periphId] then last[s.periphId] = i end end
  for i, s in ipairs(slots) do
    local id = s.periphId
    local size = sizes[id]
    if not size or s.slot <= size then out[#out + 1] = copy(s) end
    if size and last[id] == i then
      for n = previous[id] + 1, size do out[#out + 1] = { periphId = id, slot = n } end
    end
  end
  return out
end

function Capacity.reconcile(factory, periphId, restoreOnly)
  local owners, total, diffs = {}, 0, {}
  for gid, group in pairs(factory.groups) do
    total = total + #group.slots
    for _, s in ipairs(group.slots) do
      local id = s.periphId
      -- Only the unnumbered fluid pin is independent of item ownership.
      -- Still count malformed numbered fluid slots as conflicts (fail closed).
      if not (group.fluid == true and s.slot == nil) then
        if owners[id] == nil then owners[id] = gid
        elseif owners[id] ~= gid then owners[id] = false end
      end
    end
  end
  for gid, group in pairs(factory.groups) do
    local old = group.autoFull
    local eligible = restoreOnly and restoreOnly[gid] or not restoreOnly and
      (type(old) == 'table' or group.nickname == 'Inventory')
    if eligible and not group.fluid then
      local marks, changes, count = copy(old), {}, #group.slots
      local dirty = false
      for id, n in pairs(blocks(group.slots)) do
        if (not periphId or periphId == id) and owners[id] == gid and valid(n)
            and not (factory.missing and factory.missing[id])
            and (marks[id] == nil or (not restoreOnly and marks[id] == n)) then
          local restoring = marks[id] == nil
          local ok, size = pcall(currentSize, id, restoring)
          if ok and valid(size) and restoring and size == n then
            marks[id], dirty = n, true
          elseif ok and valid(size) and not restoring and size ~= n
              and count + size - n <= GROUP_LIMIT and total + size - n <= FACTORY_LIMIT then
            marks[id], changes[id], dirty = size, size, true
            count, total = count + size - n, total + size - n
          end
        end
      end
      if dirty then
        local delta = { autoFull = old and {old, marks} or {marks} }
        if next(changes) then
          local slots = resized(group.slots, changes, old)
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

-- A split/transfer/merge can temporarily have two owners. Never probe the
-- intermediate state, and don't scan stock for moves, names or pipe edits.
function Capacity.afterSlotEdits(factory, requests, diffs)
  local touched = {}
  for _, q in ipairs(requests) do
    if q.type == 'GroupEdit' and q.edits.slots then touched[q.groupId] = true end
    if q.type == 'GroupAdd' and q.group.slots then touched[q.group.id] = true end
  end
  if not next(touched) then return end
  for _, delta in ipairs(Capacity.reconcile(factory, nil, touched)) do
    diffs[#diffs+1] = delta
  end
end

-- Count physical slots; a saved range and its expanded list have the same cost.
local function usage(factory)
  local total,largest=0,0
  for _,g in pairs(factory.groups) do
    local n=#g.slots
    if g.slots.runs then
      n=0
      for _,r in ipairs(g.slots.runs) do n=n+(r[3] and r[3]-r[2]+1 or 1) end
    end
    total,largest=total+n,math.max(largest,n)
  end
  return total,largest
end
local function limit(scope,used,change,maximum)
  return ("Slot limit %s: used=%d add=%d free=%d limit=%d over=%d"):format(
    scope,used,change,math.max(0,maximum-used),maximum,used+change-maximum)
end
function Capacity.checkAdd(factory,id,batch)
  local device=Cache.wrap(id)
  if not device then error("device unavailable") end
  local size=Cache.getInventorySize(id,true)
  if not size and type(device.size)=="function" then error("size unavailable") end
  if size and size>GROUP_LIMIT and Chest.canInitialize(id) then return limit("group",0,size,GROUP_LIMIT) end
  local add=(size or 0)+(type(device.tanks)=="function" and 1 or 0)
  if add>FACTORY_LIMIT or not batch then
    local used=usage(factory)
    if used+add>FACTORY_LIMIT then return limit("factory",used,add,FACTORY_LIMIT) end
  end
end
-- A later operation in a batch can release slots. Validate its final state.
function Capacity.checkFinal(before,after)
  local count,largest=usage(after)
  if largest>GROUP_LIMIT then return limit("group",0,largest,GROUP_LIMIT) end
  if count>FACTORY_LIMIT then
    local used=usage(before)
    return limit("factory",used,count-used,FACTORY_LIMIT)
  end
end
return Capacity
          		
             	 	
