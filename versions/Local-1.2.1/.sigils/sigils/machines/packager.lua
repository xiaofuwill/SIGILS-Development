local PeripheralCache = require('sigils.PeripheralCache')

-- Standard item-group schema: merging, Web editing and old :g1 links work
-- without persisting any peripheral handles or inventing a new slot type.
local function initialize(periphId)
  local groupId = periphId .. ':g1'
  return { id = periphId, groups = { groupId } }, {
    [groupId] = {
      id = groupId,
      nickname = 'Package',
      slots = { { periphId = periphId, slot = 1 } },
    },
  }
end

return {
  canInitialize = PeripheralCache.isPackageEndpoint,
  initialize = initialize,
}
        		  
