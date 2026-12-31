-- Read-only item and fluid snapshots. No pipe state, item-detail cache or persistent samples.
local Runtime = require('sigils.slotRuntime')
local Cache = require('sigils.PeripheralCache')
local Pool = require('sigils.concurrencyPool')
local Stock = {}
local AUTO_CAPACITY, MAX_SLOTS = 4096, 65536
local MAX_COUNT = 9007199254740991

local function result(state)
  return {state = state, items = {}, other = 0}
end

local function positive(n)
  return type(n) == 'number' and n > 0 and n % 1 == 0
end

-- Never queue monitor reads ahead of logistics. Race the peripheral, NOT
-- Pool.run: abandoning the permit holder would permanently leak a permit.
local function read(round, fn)
  local stats = Pool.getStats()
  if stats.active >= stats.limit or stats.queued > 0 then return nil end
  local function call()
    local remaining = round.deadline - os.clock()
    if remaining <= 0 then return nil end
    if not (parallel and parallel.waitForAny and os.startTimer) then return fn() end
    local timer = os.startTimer(remaining)
    local value
    local ok, winner = pcall(parallel.waitForAny, function() value = fn() end, function()
      repeat local _, id = os.pullEvent('timer') until id == timer
    end)
    if os.cancelTimer then os.cancelTimer(timer) end
    if ok and winner == 1 then return value end
  end
  local ok, value = pcall(Pool.run, call)
  if ok and os.clock() < round.deadline then return value end
end

local function current(round, id, entry)
  if round.missing[id] then return 'missing' end
  if entry.generation ~= Cache.getGeneration(id) then return 'unavailable' end
  return entry.failure
end

-- Always probe physical capacity, even for a one-slot group. The normal
-- size cache can predate an in-place vault resize by up to 30 seconds.
local function probe(round, id)
  local entry = round.devices[id]
  if entry then return entry end
  if round.left <= 0 or os.clock() >= round.deadline then return nil end
  round.left = round.left - 1
  entry = {generation = Cache.getGeneration(id), failure = 'unavailable'}
  round.devices[id] = entry
  local dev = Cache.wrap(id)
  if not dev then
    if peripheral and peripheral.isPresent and not peripheral.isPresent(id) then
      entry.failure = 'missing'
    end
  elseif type(dev.size) == 'function' and type(dev.list) == 'function'
      and not Cache.isPackageEndpoint(id, dev) then
    -- A packager's work inventory does not represent its virtual package slot.
    local size = read(round, dev.size)
    if positive(size) then
      entry.size, entry.list, entry.failure = size, dev.list, nil
    end
  end
  return entry
end

local function fetch(round, id, entry)
  -- Cache failures too: another group must not retry this device this round.
  entry.failure = 'unavailable'
  local list = read(round, entry.list)
  if type(list) ~= 'table' then return end
  for slot, item in pairs(list) do
    round.rows = round.rows + 1
    if round.rows > 2 * MAX_SLOTS or not positive(slot) or slot > entry.size
        or type(item) ~= 'table' or type(item.name) ~= 'string'
        or item.name == '' or #item.name > 512 or not positive(item.count)
        or item.count > MAX_COUNT then return end
  end
  entry.items, entry.failure = list, nil
end

-- Retain just three winners, even on a manual refresh of a large inventory.
local function rank(counts)
  local out, kinds = result('ok'), 0
  local top = out.items
  for name, count in pairs(counts) do
    kinds = kinds + 1
    for i = 1, 3 do
      local prev = top[i]
      if not prev or count > prev.count or (count == prev.count and name < prev.name) then
        table.insert(top, i, {name = name, count = count})
        top[4] = nil
        break
      end
    end
  end
  out.other = kinds - #top
  return out
end

-- A fluid group names devices rather than tank indices. A single device may
-- expose both item and fluid inventories, so their round caches are separate.
local function readTank(round, id)
  if round.fluids[id] then return round.fluids[id] end
  if round.left <= 0 then return nil end
  round.left = round.left - 1
  local e = {generation=Cache.getGeneration(id), failure='unavailable'}
  round.fluids[id] = e
  local dev = Cache.wrap(id)
  if not dev then
    if peripheral.isPresent and not peripheral.isPresent(id) then e.failure='missing' end
    return e
  end
  local rows, capacity
  -- Advanced Peripherals Create fluidTank: one atomic read, including empty tanks.
  if type(dev.getInfo)=='function' and id:match('^fluidTank_') then
    local info = read(round,dev.getInfo)
    if type(info)=='table' then
      if positive(info.capacity) then capacity=info.capacity end
      if info.amount==0 then rows={}
      elseif positive(info.amount) and type(info.fluid)=='string' and info.fluid~='minecraft:empty' then
        rows={{name=info.fluid,amount=info.amount}}
      end
    end
  end
  if not rows and type(dev.tanks)=='function' then rows=read(round,dev.tanks) end
  if type(rows)~='table' then return e end
  -- CC tanks() is sparse: empty tanks can be absent. Never infer the device's
  -- total capacity from the entries that happen to contain liquid.
  local counts,total={},0
  for k,v in pairs(rows) do
    if not positive(k) or type(v)~='table' or (v.amount~=0 and not positive(v.amount)) then return e end
    if v.amount>0 then
      if type(v.name)~='string' or v.name=='' or #v.name>512 then return e end
      total=total+v.amount
      if total>MAX_COUNT then return e end
      counts[v.name]=(counts[v.name] or 0)+v.amount
    end
  end
  if not capacity and type(dev.getFluidCapacity)=='function' then
    capacity=read(round,dev.getFluidCapacity)
  end
  if positive(capacity) and capacity>=total and capacity<=MAX_COUNT then e.capacity=capacity end
  e.total,e.counts,e.failure=total,counts,nil
  return e
end

local function fluidGroup(round,group)
  local members,counts,total,capacity,known={},{},0,0,true
  for _,slot in Runtime.blocks(group.slots) do
    local id=slot.periphId
    if type(id)~='string' then return result('unavailable') end
    if round.missing[id] then return result('missing') end
    if not members[id] then
      local e=readTank(round,id)
      if not e then return result('unavailable') end
      local failure=current(round,id,e)
      if failure then return result(failure) end
      members[id]=e
      total=total+e.total
      if total>MAX_COUNT then return result('unavailable') end
      if e.capacity then capacity=capacity+e.capacity else known=false end
      for name,n in pairs(e.counts) do counts[name]=(counts[name] or 0)+n end
    end
  end
  if not next(members) then return result('unavailable') end
  for id,e in pairs(members) do
    local failure=current(round,id,e)
    if failure then return result(failure) end
  end
  local out=rank(counts)
  out.fluid=true;out.total=total
  if known and capacity<=MAX_COUNT then out.capacity=capacity end
  return out
end

local function sampleGroup(round, group)
  if not group then return result('missing') end
  if type(group.slots) ~= 'table' then return result('unavailable') end
  if group.fluid then return fluidGroup(round, group) end
  local members, capacity = {}, 0
  -- Preflight the entire merged group before listing even its small members.
  for i, slot in Runtime.blocks(group.slots) do
    local id = slot.periphId
    if i > MAX_SLOTS or type(id) ~= 'string' or id == '' or not positive(slot.slot) then
      return result('unavailable')
    end
    if round.missing[id] then return result('missing') end
    if not members[id] then
      local entry = probe(round, id)
      if not entry then return result('unavailable') end
      local failure = current(round, id, entry)
      if failure then return result(failure) end
      capacity = capacity + entry.size
      if not round.manual and capacity > AUTO_CAPACITY then return result('manual') end
      members[id] = {}
    end
  end
  for id in pairs(members) do
    local entry = round.devices[id]
    local failure = current(round, id, entry)
    if failure then return result(failure) end
    if not entry.items then fetch(round, id, entry) end
    failure = current(round, id, entry)
    if failure then return result(failure) end
  end
  local counts = {}
  for i, slot in Runtime.iter(group.slots) do
    local id, n = slot.periphId, slot.slot
    local entry, seen = round.devices[id], members[id]
    if i > MAX_SLOTS or not positive(n) or n > entry.size then return result('unavailable') end
    local item = entry.items[n]
    if item and not seen[n] then
      seen[n] = true
      local total = (counts[item.name] or 0) + item.count
      if total > MAX_COUNT then return result('unavailable') end
      counts[item.name] = total
    end
  end
  for id in pairs(members) do
    local failure = current(round, id, round.devices[id])
    if failure then return result(failure) end
  end
  return rank(counts)
end

function Stock.sample(factory, groupIds, manual)
  local groups = {}
  if type(factory) ~= 'table' or type(factory.groups) ~= 'table'
      or type(groupIds) ~= 'table' then return groups end
  local round = {
    devices = {}, fluids = {}, missing = factory.missing or {}, rows = 0, manual = manual == true,
    left = manual == true and 64 or 16, deadline = os.clock() + (manual == true and 3 or 1),
  }
  -- Share one deadline, read budget and row ceiling. Concurrent readers
  -- must not race the per-round device cache. Drain before shared, merged
  -- or fluid groups; those still take the original serial path.
  local work, claimed, scheduled = {}, {}, {}
  local function flush()
    if #work == 1 then work[1]()
    elseif #work > 1 then parallel.waitForAll(table.unpack(work)) end
    work, claimed = {}, {}
  end
  local function sample(id, group)
    local ok, value = pcall(sampleGroup, round, group)
    groups[id] = ok and value or result('unavailable')
  end
  for i = 1, round.manual and 1 or 8 do
    local id = groupIds[i]
    if type(id) == 'string' and id ~= '' and not scheduled[id] then
      scheduled[id] = true
      local group, device = factory.groups[id], nil
      if not round.manual and group and not group.fluid and type(group.slots)=='table' then
        for _, slot in Runtime.blocks(group.slots) do
          if type(slot)~='table' or type(slot.periphId)~='string' or
              (device and device~=slot.periphId) then device=nil; break end
          device=slot.periphId
        end
      end
      if not device or claimed[device] then flush() end
      if not device then sample(id,group)
      else
        claimed[device]=true
        work[#work+1]=function() sample(id,group) end
        if #work==4 then flush() end
      end
    end
  end
  flush()
  return groups
end

return Stock
                                         	   	
