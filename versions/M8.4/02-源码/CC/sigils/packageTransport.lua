local Runtime = require('sigils.slotRuntime')
-- A package route is never retried as a generic inventory route. In
-- particular, a packager's list() is its working inventory, NOT its held box.
local Cache = require('sigils.PeripheralCache')
local Pool = require('sigils.concurrencyPool')
local Endpoint = require('sigils.packageEndpoint')
local Address = require('sigils.packageAddress')
local Filter = require('sigils.filter')
local LOGGER = require('sigils.logging').LOGGER
local Monitor = require('sigils.pipeMonitor')

local Safety = require('sigils.safety')
local Make = require('sigils.packageMake')
local PackageTransport = {}
local ADDRESS_TTL = 5
local CACHE_LIMIT = 512
local addresses, order = {}, {}

local function snapshot(id, round)
  local device = Cache.wrap(id)
  if not device then return nil end
  return {
    id = id, device = device, generation = Cache.getGeneration(id),
    kind = Endpoint.kind(id, device), round = round,
  }
end

local function current(endpoint)
  return Cache.getGeneration(endpoint.id) == endpoint.generation and
    (not endpoint.round or endpoint.round.active())
end

-- Check again inside the permit: both semaphore acquisition and physical
-- reads can yield across peripheral_detach or another successful transfer.
local function call(endpoint, fn, peer, expected)
  local started = false
  local ok, value = pcall(Pool.run, function()
    if not current(endpoint) or (peer and (not current(peer) or not Safety.allowed(endpoint.id, peer.id))) then return end
    started = true
    return fn()
  end)
  if peer and started then
    if ok and (value == false or value == 0) then value = 0
    elseif not ok or value ~= (expected or true) then
      endpoint.round.uncertain = true
      Safety.fault(endpoint.id, 'unknown', peer.id)
      ok = false
    elseif not current(endpoint) or not current(peer) then
      endpoint.round.uncertain = true
    end
  elseif started and not ok then Safety.fault(endpoint.id, 'read') end
  if not ok then
    Monitor.note(endpoint.round and endpoint.round.budget, 'error')
    Cache.invalidate(endpoint.id)
    if peer then Cache.invalidate(peer.id) end
    LOGGER:warn('Create package API failed on ' .. endpoint.id .. ': ' .. tostring(value))
    return false
  end
  return started and (peer ~= nil or current(endpoint)), value
end

-- Address.read catches getter errors. Don't let fallback fields hide one.
local function readAddress(detail, held)
  local pending = 0
  local function checked(obj, pkg)
    if type(obj) ~= 'table' then return obj end
    local t = setmetatable({package=pkg}, {__index=obj})
    if type(obj.getAddress) == 'function' then
      function t.getAddress()
        pending = pending + 1
        local a = obj.getAddress()
        if type(a) == 'string' then pending = pending - 1 end
        return a
      end
    end
    return t
  end
  if type(detail) == 'table' then detail = checked(detail, checked(detail.package)) end
  local a = Address.read(detail, held)
  return assert(pending == 0 and a)
end

-- Without a stable NBT hash, two consecutive boxes with the same name and
-- count cannot be distinguished. Re-read those slots every round. Never keep
-- live PackageLuaObjects, even for hash-bearing slots.
local function inventoryAddress(source, slot, item, needsContents)
  local device = source.device
  if type(device.getItemDetail) ~= 'function' then return nil end
  local key, object
  if not needsContents and type(item.nbt) == 'string' and item.nbt ~= '' then
    key = table.concat({ source.generation, source.id, slot, item.name, item.nbt, item.count }, '\31')
    local cached = addresses[key]
    if cached and os.clock() < cached.expires then return cached.address end
  end
  local ok, address = call(source, function()
    local detail = device.getItemDetail(slot)
    assert(type(detail) == 'table' and detail.name == item.name)
    assert(not detail.count or detail.count == item.count)
    assert(type(detail.nbt) ~= 'string' or not item.nbt or detail.nbt == item.nbt)
    object = detail
    return readAddress(detail)
  end)
  if not ok or address == nil then return nil end
  if key then
    if not addresses[key] then
      order[#order + 1] = key
      if #order > CACHE_LIMIT then addresses[table.remove(order, 1)] = nil end
    end
    addresses[key] = { address = address, expires = os.clock() + ADDRESS_TTL }
  end
  return address, object
end

local function packageDetail(address, item)
  return {
    name = item and item.name or 'create:cardboard_package',
    displayName = 'Cardboard Package', count = 1,
    nbt = item and item.nbt,
    tags = { ['create:packages'] = true },
    package = { address = address },
  }
end

-- Read getAddress on ANY target, including a normal inventory, a frogport
-- or postbox. A failed read is not permission to treat the target as blank.
-- Reuse only within this dispatch; sign changes take effect next round.
local function destinationFor(destinations, id)
  local dest = destinations[id]
  if dest and current(dest) then return dest end
  dest = snapshot(id)
  if not dest then return nil, 'missing' end
  if type(dest.device.getAddress) == 'function' then
    local ok, address = call(dest, Make.address(dest.device))
    if not ok then return nil, 'error' end
    dest.address = Address.trim(address)
  else
    dest.address = ''
  end
  destinations[id] = dest
  return dest
end

-- Only a package object may be relabelled. Calling the packager peripheral's
-- setAddress would change the default address for unrelated FUTURE packages.
-- A pre-addressed package (including a glob) is never overwritten.
local function labelBlank(source, held, address, dest)
  if not dest or not current(dest) or Address.trim(address) ~= '' then return 0 end
  if dest.address == '' or dest.address:find('[*?]') then return 0 end
  local pkg = type(held) == 'table' and held or nil
  if pkg and type(pkg.package) == 'table' then pkg = pkg.package end
  if not pkg or type(pkg.setAddress) ~= 'function' then return 0 end
  local ok, result = call(source, function()
    local reply = pkg.setAddress(dest.address)
    -- Create 6.0.8: PackageLuaObject.setAddress is void. Confirm the
    -- same object under the same permit, never the machine default.
    if reply == nil and type(pkg.getAddress) == 'function' and
       current(source) and current(dest) and pkg.getAddress() == dest.address and
       current(source) and current(dest) then return true end
    return reply
  end, dest)
  if not ok or result == 0 then return 0 end
  Cache.invalidate(source.id)
  return 1
end

-- Prefer an explicit match over a catch-all, even when an ordinary chest
-- came first in the merged group. Keep slot order within each class.
local function transfer(source, held, sourceSlot, address, targets, destinations)
  local fallback, attempted
  local seen, deferred = {}, {}
  local addressed = Address.trim(address) ~= ''
  local function attempt(slot, allowBlank)
    local id = slot.periphId
    if id == source.id then return end
    local dest, reason = destinationFor(destinations, id)
    if not dest then Monitor.note(source.round.budget, reason) end
    if dest and addressed and not allowBlank and dest.address == '' then
      deferred[#deferred + 1] = slot
    elseif dest and Address.allows(address, dest.address) then
      local toSlot = dest.kind and 1 or slot.slot
      local key = id .. '/' .. tostring(toSlot)
      if not seen[key] then
        seen[key] = true
        local fn
        if held and type(source.device.pushPackage) == 'function' then
          fn = function() return source.device.pushPackage(id, toSlot) end
        elseif dest.kind ~= 'repackager' and type(dest.device.pullPackage) == 'function' then
          -- Ordinary inventory -> Re-Packager is deliberately unsupported:
          -- only a Packager has a documented pull endpoint.
          if type(dest.device.getPackage) == 'function' then
            local ok, occupied = call(dest, Make.held(dest.device))
            if not ok or occupied ~= nil then
              Monitor.note(source.round.budget, ok and 'blocked' or 'error')
              attempted = true
              return
            end
          end
          fn = function() return dest.device.pullPackage(source.id, sourceSlot) end
        elseif held and not fallback and dest.address ~= '' and not dest.address:find('[*?]') then
          fallback = dest
        end
        if fn then
          attempted = true
          local ok, moved = call(source, fn, dest, 1)
          if not ok then Monitor.note(source.round.budget, 'error'); return 0, 0 end
          -- Only a confirmed push/pull counts, never makePackage or setAddress.
          Monitor.moved(source.round.budget, moved)
          if moved > 0 then
            Cache.invalidate(source.id)
            Cache.invalidate(id)
            return moved, 0
          end
        end
      end
    elseif dest then
      Monitor.note(source.round.budget, 'filtered')
    end
  end
  for _, slots in ipairs({targets, deferred}) do
    for _, slot in Runtime.iter(slots) do
      if not current(source) then return 0, 0 end
      local moved, writes = attempt(slot, slots == deferred)
      if moved ~= nil then return moved, writes end
    end
    -- Do not divert a package to a catch-all when its named endpoint is busy.
    if addressed and (attempted or fallback) then break end
  end
  -- A busy direct endpoint is not an unsupported API. Leave its box alone.
  if attempted then return 0, 0 end
  return 0, labelBlank(source, held, address, fallback)
end

function PackageTransport.isApplicable(fromGroup, toGroup, budget)
  local seen = {}
  if budget then budget.endpoints = seen end
  for _, group in ipairs({ fromGroup, toGroup }) do
    for _, slot in Runtime.blocks(group.slots or {}) do
      local id = slot.periphId
      if not seen[id] then
        seen[id] = true
        local device = Cache.wrap(id)
        if budget and (not device or (budget.missing and budget.missing[id])) then budget.missingEndpoint = true end
        if Endpoint.kind(id, device) then return true end
      end
    end
  end
  return false
end

-- Called once per pipe per scheduler round. Priority belongs to the scheduler.
-- Return handled, physical transfers, address writes and make requests separately.
function PackageTransport.process(pipe, groupMap, budget)
  local fromGroup, toGroup = groupMap[pipe.from], groupMap[pipe.to]
  local limit = pipe.limit or 0
  if pipe.enabled == false or not fromGroup or not toGroup or not Runtime.any(toGroup.slots) or
    type(limit) ~= 'number' or limit < 0 or limit % 1 ~= 0 then return true, 0, 0, 0 end
  local round = { budget = budget }
  function round.active()
    return not round.uncertain and pipe.enabled ~= false and (not budget or budget:active())
  end
  local filter = Filter.getFilterFn(pipe.filter)
  local needsContents = Filter.needsPackageContents(pipe.filter)
  local sources, destinations = {}, {}
  local moved, labelled, made = 0, 0, 0
  for _, slot in Runtime.iter(fromGroup.slots or {}) do
    if not round.active() or (limit > 0 and moved + labelled + made >= limit) then break end
    local id = slot.periphId
    local source = sources[id]
    if source == nil then
      source = snapshot(id, round)
      sources[id] = source or false
      if not source then Monitor.note(budget, 'missing') end
      if source and source.kind then
        -- All old group projections of this peripheral refer to the same
        -- held package. Only a successful nil read permits a work inventory check.
        if type(source.device.getPackage) == 'function' then
          local held
          local ok, address = call(source, function()
            held = source.device.getPackage()
            if held ~= nil then return readAddress(held, true) end
          end)
          if ok and held == nil then
            made = made + Make.try(source, toGroup.slots, destinations, filter, call, destinationFor)
            Monitor.note(budget, made > 0 and 'idle' or 'empty')
          elseif ok and address then
            Monitor.note(budget, 'idle')
            if Make.accepts(source, held, packageDetail(address), filter, needsContents, call) then
              local count, writes = transfer(source, held, 1, address, toGroup.slots, destinations)
              moved, labelled = moved + count, labelled + writes
            else
              Monitor.note(budget, 'filtered')
            end
          elseif ok then
            Monitor.note(budget, 'error')
          end
        end
      elseif source and type(source.device.list) == 'function' then
        local ok, contents = call(source, Make.list(source.device))
        if ok then source.contents = contents
        else Monitor.note(budget, 'error') end
      end
    end
    if source and source.contents and current(source) then
      local item = source.contents[slot.slot]
      if not item then Monitor.note(budget, 'empty')
      elseif Address.isPackage(item) and type(item.name) == 'string' and type(item.count) == 'number' and item.count > 0 then
        local address, object = inventoryAddress(source, slot.slot, item, needsContents)
        if not address then Monitor.note(budget, 'error')
        elseif Make.accepts(source, object, packageDetail(address, item), filter, needsContents, call) then
          Monitor.note(budget, 'idle')
          local count = transfer(source, nil, slot.slot, address, toGroup.slots, destinations)
          moved = moved + count
          -- After a successful pull, further slots need a fresh list().
          if count > 0 then sources[id] = nil end
        else
          Monitor.note(budget, 'filtered')
        end
      else
        Monitor.note(budget, 'filtered')
      end
    end
  end
  return true, moved, labelled, made
end

return PackageTransport
