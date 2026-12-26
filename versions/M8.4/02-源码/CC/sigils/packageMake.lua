local Runtime = require('sigils.slotRuntime')
-- HBF V2.3: a packager's work inventory is only a preflight for makePackage.
-- list() is not the held package; never extract its contents with pushItems.
local Address = require('sigils.packageAddress')
local Make = {}
local nextAttempt = setmetatable({}, { __mode = 'k' })

function Make.held(dev)
  return function()
    local v = dev.getPackage()
    assert(v == nil or type(v) == 'table' or type(v) == 'string')
    return v
  end
end

function Make.address(dev)
  return function()
    local a = dev.getAddress()
    assert(type(a) == 'string')
    return a
  end
end

function Make.list(dev)
  return function()
    local list = dev.list()
    for i, v in pairs(list) do
      assert(i > 0 and i % 1 == 0 and type(v.name) == 'string' and v.name ~= '' and v.count > 0 and v.count % 1 == 0)
    end
    return list
  end
end

-- makePackage cannot select an individual slot. Do not pack a mixed inventory
-- merely because one stack passed a whitelist, or recursively pack an old box.
local function matchesContents(items, address, filter)
  if not next(items) then return false end
  for _, raw in pairs(items) do
    if Address.isPackage(raw) then return false end
    local item = { name = raw.name, displayName = raw.displayName, count = raw.count,
      tags = raw.tags, nbt = raw.nbt, package = { address = address } }
    if not filter(item) then return false end
  end
  return true
end

function Make.accepts(source, held, detail, filter, needsContents, call)
  if not needsContents then return filter(detail) end
  local pkg = type(held) == 'table' and held or nil
  if pkg and type(pkg.package) == 'table' then pkg = pkg.package end
  if not pkg or type(pkg.list) ~= 'function' then return false end
  local ok, items = call(source, Make.list(pkg))
  return ok and matchesContents(items, detail.package.address, filter)
end

function Make.try(source, targets, destinations, filter, call, destinationFor)
  local dev = source.device
  if source.kind ~= 'packager' or type(dev.makePackage) ~= 'function' or type(dev.list) ~= 'function'
    or (nextAttempt[dev] or -1) > os.clock() then return 0 end
  local dest
  for _, slot in Runtime.iter(targets) do
    local peer = slot.periphId ~= source.id and destinationFor(destinations, slot.periphId)
    if peer and (type(dev.pushPackage) == 'function' or
      (peer.kind == 'packager' and type(peer.device.pullPackage) == 'function') or
      (peer.address ~= '' and not peer.address:find('[*?]'))) then
      local address = ''
      if type(dev.getAddress) == 'function' then
        local ok, value = call(source, Make.address(dev))
        if not ok then return 0 end
        address = value
      end
      if Address.allows(address, peer.address) then
        local ok, contents = call(source, Make.list(dev))
        if not ok or not matchesContents(contents, address, filter) then return 0 end
        dest = peer
        break
      end
    end
  end
  if not dest then return 0 end
  -- The inventory or held box may have changed while reading the target.
  local ready, held = call(source, Make.held(dev))
  if not ready or held ~= nil then return 0 end
  nextAttempt[dev] = os.clock() + 0.2
  local ok, result = call(source, dev.makePackage, dest)
  if not ok or result == 0 then return 0 end
  -- Keep the wrapper (and its 0.2 s cooldown); getPackage is read fresh.
  return 1 -- one action, NOT evidence of a physical move
end
return Make
