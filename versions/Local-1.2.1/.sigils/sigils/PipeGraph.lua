local Runtime = require('sigils.slotRuntime')
local Set = require('sigils.Set')
local PipeGraph = {}

-- A peripheral may appear in different groups (including overlapping slot
-- selections). Its inventory or fluid/package API is still shared. Treat the
-- whole device as one resource, even when group IDs differ.
function PipeGraph.new(factory)
  local resources = {}
  local byPipe = {}
  local byGroup = {}
  local graph = {}

  local function groupResources(groupId)
    if byGroup[groupId] then return byGroup[groupId] end
    local keys = { ['group:' .. groupId] = true }
    local group = factory.groups and factory.groups[groupId]
    for _, slot in Runtime.blocks(group and group.slots or {}) do
      keys['peripheral:' .. slot.periphId] = true
    end
    byGroup[groupId] = keys
    return keys
  end

  for pipeId, pipe in pairs(factory.pipes) do
    if pipe.enabled ~= false then
      local keys = {}
      for _, groupId in ipairs({ pipe.from, pipe.to }) do
        for key in pairs(groupResources(groupId)) do
          keys[key] = true
          resources[key] = resources[key] or Set.new()
          resources[key]:add(pipeId)
        end
      end
      byPipe[pipeId] = keys
    end
  end

  -- Immutable after construction. Batch scheduling only needs the last
  -- reservation for each key, not a materialized clique of neighbors.
  function graph:resourcesFor(pipeId)
    return assert(byPipe[pipeId])
  end

  function graph:getNeighbors(pipeId)
    local neighbors = Set.new()
    for key in pairs(byPipe[pipeId] or {}) do
      for _, neighbor in ipairs(resources[key]:toList()) do
        if neighbor ~= pipeId then neighbors:add(neighbor) end
      end
    end
    return neighbors:toList()
  end

  function graph:getDegree(pipeId)
    return #self:getNeighbors(pipeId)
  end

  return graph
end

return PipeGraph
           	
