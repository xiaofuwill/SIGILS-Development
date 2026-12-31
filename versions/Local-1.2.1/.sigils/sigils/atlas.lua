-- Local release. Use actual peripherals, never an installation-specific ID list.
local function allows(id)
  return type(id)=='string' and #id>0 and #id<=256 and not id:find('[%c]')
end
local function accepts(id)
  return allows(id) and not id:match('^create:creative_crate_%d+$')
end
local function discover(id)
  if not allows(id) then return false end
  return peripheral.hasType(id,'inventory') or peripheral.hasType(id,'fluid_storage')
end
return {allows=allows,target=accepts,discover=discover}
       	    
