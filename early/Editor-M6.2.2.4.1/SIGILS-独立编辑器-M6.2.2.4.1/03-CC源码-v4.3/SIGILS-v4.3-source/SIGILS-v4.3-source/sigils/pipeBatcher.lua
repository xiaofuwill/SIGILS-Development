local PipeGraph = require('sigils.PipeGraph')
local PipeSaturation = require('sigils.PipeSaturation')

--[[
  Treats pipes as vertices in a graph, and colors them with DSatur.
  Each color represents a batch of pipes which do not share a group and can
  therefore be processed in parallel.

  The network is intentionally small (typically tens of pipes), so selecting
  the next vertex by scanning the uncolored vertices is both inexpensive and
  easier to reason about than maintaining a decrease-key heap. In particular,
  DSatur priorities are numeric and have mixed update directions: saturation
  increases while the remaining uncolored degree decreases.
]]
local function batchPipes(factory)
  local connectedPipes = PipeGraph.new(factory)
  local saturationByPipe = {}
  local neighborsByPipe = {}
  local uncolored = {}

  for pipeId, _ in pairs(factory.pipes) do
    local neighbors = connectedPipes:getNeighbors(pipeId)
    neighborsByPipe[pipeId] = neighbors
    saturationByPipe[pipeId] = PipeSaturation.new(#neighbors, pipeId)
    uncolored[pipeId] = true
  end

  local pipeColors = {}

  while next(uncolored) ~= nil do
    -- DSatur priority: highest saturation, then highest remaining degree.
    -- A stringified ID is used only as a deterministic final tie-breaker.
    local selectedPipeId = nil
    local selectedData = nil

    for pipeId, _ in pairs(uncolored) do
      local data = saturationByPipe[pipeId]
      if selectedData == nil or
        data.saturation > selectedData.saturation or
        (data.saturation == selectedData.saturation and
          data.degreeColorless > selectedData.degreeColorless) or
        (data.saturation == selectedData.saturation and
          data.degreeColorless == selectedData.degreeColorless and
          tostring(pipeId) < tostring(selectedPipeId)) then
        selectedPipeId = pipeId
        selectedData = data
      end
    end

    -- Assign the lowest color not already used by a colored neighbor.
    local color = 0
    while selectedData:hasNeighborOfColor(color) do
      color = color + 1
    end

    pipeColors[color] = pipeColors[color] or {}
    table.insert(pipeColors[color], selectedPipeId)
    uncolored[selectedPipeId] = nil

    -- Update only neighbors which are still uncolored. Each graph edge is
    -- visited once from its selected endpoint, so remaining degree cannot
    -- become negative and saturation counts each adjacent color only once.
    for _, neighborPipeId in ipairs(neighborsByPipe[selectedPipeId]) do
      if uncolored[neighborPipeId] then
        saturationByPipe[neighborPipeId]:addNeighborColor(color)
      end
    end
  end

  return pipeColors
end

return {
  batchPipes = batchPipes,
}
