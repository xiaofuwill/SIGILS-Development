local PipeGraph = require('sigils.PipeGraph')

local function orderedPipeIds(factory)
  local ids = {}
  for id, pipe in pairs(factory.pipes) do
    if pipe.enabled ~= false then ids[#ids + 1] = id end
  end
  table.sort(ids, function(a, b)
    local pa, pb = factory.pipes[a].priority or 0, factory.pipes[b].priority or 0
    if pa ~= pb then return pa > pb end
    return a < b
  end)
  return ids
end

-- Ordinary graph coloring only prevents simultaneous access: an earlier
-- color can still let a lower priority pipe win. Run each priority tier to
-- completion. Within a tier, schedule after ALL earlier conflicting IDs,
-- keeping independent pipes parallel. Batches are a dense 1-based array.
local function batchPipes(factory)
  local graph = PipeGraph.new(factory)
  local batches, assigned = {}, {}
  local tier, tierStart
  for _, id in ipairs(orderedPipeIds(factory)) do
    local priority = factory.pipes[id].priority or 0
    if tier ~= priority then
      tier, tierStart = priority, #batches + 1
    end
    local index = tierStart
    for _, neighbor in ipairs(graph:getNeighbors(id)) do
      if assigned[neighbor] then index = math.max(index, assigned[neighbor] + 1) end
    end
    assigned[id] = index
    batches[index] = batches[index] or {}
    table.insert(batches[index], id)
  end
  return batches
end

return {
  batchPipes = batchPipes,
  orderedPipeIds = orderedPipeIds,
}
