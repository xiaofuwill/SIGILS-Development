-- Extract only strings; never cache a live PackageLuaObject. nil is unknown,
-- not the same thing as an explicitly unaddressed package ('').
local Glob = require('sigils.glob')
local Address = {}

function Address.isPackage(detail)
  if type(detail) ~= 'table' then return false end
  local name = detail.name
  return detail.package ~= nil or
    (type(name) == 'string' and (name == 'create:package' or
      name:find('^create:cardboard_package') ~= nil or name:find('^create:[%w_]+_package$') ~= nil)) or
    (type(detail.tags) == 'table' and detail.tags['create:packages'] == true)
end

local function fromMethod(obj)
  if type(obj.getAddress) == 'function' then
    local ok, value = pcall(obj.getAddress)
    if ok and type(value) == 'string' then return value end
  end
end

-- Preserve the original case/spaces for SIGILS # filters. HBF routing trims
-- and compares case-insensitively, separately from the filter grammar.
function Address.read(detail, held)
  if type(detail) == 'string' and held then return detail, 'ok' end
  if type(detail) ~= 'table' then return nil, 'not_package' end
  if not held and detail.name and not Address.isPackage(detail) then return nil, 'not_package' end
  local pkg = detail.package
  local blank
  local function take(value)
    if type(value) ~= 'string' then return nil end
    if value:find('%S') then return value end
    blank = value
  end
  local value
  if type(pkg) == 'table' then
    value = take(fromMethod(pkg)) or take(pkg.address)
  else
    value = take(pkg)
  end
  value = value or take(fromMethod(detail)) or (held and take(detail.address))
  -- CC:Tweaked normally returns an opaque NBT hash. Only inspect actual
  -- NBT/tag tables exposed by integrations, never parse that hash as NBT.
  if not value and type(detail.nbt) == 'table' then value = take(detail.nbt.Address) end
  if not value and type(detail.tag) == 'table' then value = take(detail.tag.Address) end
  if value or blank then return value or blank, 'ok' end
  if held or Address.isPackage(detail) then return nil, 'unknown' end
  return nil, 'not_package'
end

function Address.trim(value)
  return value:match('^%s*(.-)%s*$')
end

-- HBF V2.3: only '*' and '?' are metacharacters. Reuse the UTF-8-aware,
-- bounded glob engine; quote all other syntax (including braces and sets).
local function matches(pattern, text)
  if not pattern:find('[*?]') then return false end
  local escaped = pattern:gsub('([%[%]{}\\])', '\\%1')
  local matcher = Glob.compile(escaped)
  return matcher and matcher(text) or false
end

function Address.allows(packageAddress, destinationAddress)
  if type(packageAddress) ~= 'string' or type(destinationAddress) ~= 'string' then return false end
  local a = Address.trim(packageAddress):lower()
  local b = Address.trim(destinationAddress):lower()
  return a == '' or b == '' or a == b or matches(a, b) or matches(b, a)
end

return Address
       	  		
