local PipeSaturation = {}

function PipeSaturation.new(numNeighbors, pipeId)
  return {
    neighborColors = {},
    saturation = 0,
    degreeColorless = numNeighbors,
    pipeId = pipeId,

    addNeighborColor = function(self, color)
      self.degreeColorless = self.degreeColorless - 1
      if not self.neighborColors[color] then
        self.neighborColors[color] = true
        self.saturation = self.saturation + 1
      end
    end,

    hasNeighborOfColor = function(self, color)
      return self.neighborColors[color] ~= nil
    end,
  }
end

return PipeSaturation
       	  	 
