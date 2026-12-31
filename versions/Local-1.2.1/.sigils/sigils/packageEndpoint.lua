-- A Create packager exposes a working inventory as well as a held package.
-- The latter is a single virtual slot, never the contents of list()/size().
local Endpoint = {}
local kinds = setmetatable({}, { __mode = 'k' }) -- same lifetime as the wrapped peripheral

function Endpoint.forget(device)
  if device then kinds[device] = nil end
end

local function classify(id, device)
  -- A modem can advertise several types (e.g. inventory first). Different
  -- versions use Create_Packager, create:packager, or unprefixed names.
  if type(peripheral.getType) == 'function' then
    local types = table.pack(pcall(peripheral.getType, id))
    if types[1] then
      for i = 2, types.n do
        if type(types[i]) == 'string' then
          local name = types[i]:lower():gsub('^create[:_]', ''):gsub('[_%-]', '')
          if name == 'repackager' or name == 'packager' then return name end
          if (name == 'frogport' or name == 'postbox' or name == 'mailbox') and
            type(device.getAddress) == 'function' and type(device.size) ~= 'function' then
            return 'port'
          end
        end
      end
    end
  end
  if type(device.getPackage) == 'function' or type(device.pushPackage) == 'function' or
    type(device.pullPackage) == 'function' or type(device.makePackage) == 'function' then
    return 'packager'
  end
  -- getAddress alone is not evidence of a packager. In particular, an
  -- addressable inventory must keep its real slots and ordinary item routes.
  return false
end

function Endpoint.kind(id, device)
  if type(device) ~= 'table' then return nil end
  local kind = kinds[device]
  if kind == nil then
    kind = classify(id, device)
    kinds[device] = kind
  end
  return kind or nil
end

return Endpoint
                                   	  		
