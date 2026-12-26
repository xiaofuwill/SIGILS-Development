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

-- Only bounded ordinary feeds compete. Leave group barriers (also paused),
-- row schedules, stock controllers and fluid routes in their original slots.
local function eligible(factory, p)
  local groups = factory.groups or {}
  local src, dst = groups[p.from], groups[p.to]
  return src and dst and not src.fluid and not dst.fluid and
    (p.limit or 0) > 0 and (p.mode or 'natural') == 'natural' and
    not p.itemRules and (p.stockItem or '') == '' and
    (p.refillBelow or 0) == 0 and (p.refillTo or 0) == 0 and (p.reserve or 0) == 0
end

-- Preserve a ring across unrelated controller commits (which clone the
-- records), not across changed membership, re-routing or a controller restart.
local function sameRing(a, b)
  if not b or #a.ids ~= #b.ids then return false end
  for i,id in ipairs(a.ids) do
    if id ~= b.ids[i] or a.dest[i] ~= b.dest[i] then return false end
  end
  return true
end

-- Count every endpoint, including disabled, masked, higher-priority and
-- multi-device routes. Repeated blocks can only inflate a count, never
-- make a non-isolated leaf look exclusive. Count a shared group's blocks
-- once, weighted by its use, even for large non-star components.
local function starRings(factory, ids, masked, member, previous)
  local Runtime = require('sigils.slotRuntime')
  local Policy = require('sigils.stockPolicy')
  local Atlas = require('sigils.atlas')
  local uses, degree, single = {}, {}, {}
  for _,p in pairs(factory.pipes) do
    uses[p.from] = (uses[p.from] or 0) + 1
    uses[p.to] = (uses[p.to] or 0) + 1
  end
  for key,count in pairs(uses) do
    local g = factory.groups[key]
    if g and g.slots then
      for _,s in Runtime.blocks(g.slots) do
        degree[s.periphId] = (degree[s.periphId] or 0) + count
      end
      -- The frozen Atlas has inventory devices, not package endpoints.
      -- Do not probe peripherals, guess sizes or expand a large slot run.
      if not g.fluid then
        for i,s in Runtime.iter(g.slots) do
          if i > 1 then single[key] = nil; break end
          if s.slot == 1 and Atlas.allows(s.periphId) then single[key] = s.periphId end
        end
      end
    end
  end

  local candidates, stars = {}, {}
  for _,id in ipairs(ids) do
    local p = factory.pipes[id]
    local source = p.mode == 'container' and p.rotate ~= false and p.perContainerLimit == 1
    local sink = (p.mode or 'natural') == 'natural' and not p.rotate and (p.perContainerLimit or 0) == 0
    if (source or sink) and not masked[id] and not member[id] and p.limit == 1 and
        not p.skipOffline and not p.itemRules and (p.filter or '') == '' and
        (p.recipeId or '') == '' and (p.recipeRatio or 0) == 0 and
        (p.stockItem or '') == '' and not Policy.configured(p) then
      local center, outer = p.from, p.to
      if sink then center, outer = outer, center end
      local hub, leaf = single[center], single[outer]
      if hub and leaf and degree[hub] > 1 and degree[leaf] == 1 then
        local tier = p.priority or 0
        local lane = candidates[hub]
        if not lane then
          lane = {center=center, source=source, tier=tier, ids={}, groups={}, leaves={}, next=1}
          candidates[hub] = lane
        end
        if lane.center == center and lane.source == source and lane.tier == tier then
          local i = #lane.ids + 1
          lane.ids[i], lane.groups[i], lane.leaves[i] = id, outer, leaf
        end
      end
    end
  end
  for hub,lane in pairs(candidates) do
    -- Every use of the hub must have qualified, and every leaf has degree
    -- one. Thus no other ring, priority tier or barrier can touch the star.
    if #lane.ids == degree[hub] then
      local old = previous and previous.stars and previous.stars[hub]
      if old and old.center == lane.center and old.source == lane.source and
          old.tier == lane.tier and #old.ids == #lane.ids then
        -- Compare immutable logical and physical fields separately; don't
        -- concatenate IDs (which can contain delimiters) or retain records.
        lane.next = old.next
        for i,id in ipairs(lane.ids) do
          if old.ids[i] ~= id or old.groups[i] ~= lane.groups[i] or old.leaves[i] ~= lane.leaves[i] then
            lane.next = 1; break
          end
        end
      end
      stars[hub] = lane
    end
  end
  return stars
end

local function compile(factory, previous, starFair)
  local graph, ids = PipeGraph.new(factory), orderedPipeIds(factory)
  local masked, lanes, member = {}, {}, {}
  for _,group in pairs(factory.distributions or {}) do
    for _,m in ipairs(group.members) do masked[m.pipeId] = true end
  end
  for _,id in ipairs(ids) do
    local p = factory.pipes[id]
    if not masked[id] and eligible(factory,p) then
      local tier = p.priority or 0
      lanes[tier] = lanes[tier] or {}
      local lane = lanes[tier][p.from] or {ids={},dest={},next=1}
      lanes[tier][p.from] = lane
      lane.ids[#lane.ids+1], lane.dest[#lane.dest+1] = id, p.to
    end
  end
  local rings = {}
  local function register(lane)
    rings[#rings+1] = lane
    for i,id in ipairs(lane.ids) do member[id] = {lane=lane,index=i} end
  end
  for tier,sources in pairs(lanes) do
    local old = previous and previous.lanes[tier]
    for source,lane in pairs(sources) do
      if #lane.ids > 1 then
        if old and sameRing(lane,old[source]) then lane.next = old[source].next end
        register(lane)
      end
    end
  end
  local plan = {lanes=lanes, targets={}}
  if starFair == true then
    plan.stars = starRings(factory,ids,masked,member,previous)
    for _,lane in pairs(plan.stars) do register(lane) end
  end
  -- Keep only the cursor and the ordered physical membership, never stock.
  -- Config commits clone pipe tables, including reserve-only pulse edits.
  for _,id in ipairs(ids) do
    local p = factory.pipes[id]
    if p.mode == 'container' and p.rotate ~= false then
      local old = previous and previous.targets and previous.targets[id]
      if old and old.from == p.from and old.to == p.to then plan.targets[id] = old end
    end
  end
  function plan:cursor(id,p,names)
    local old = self.targets[id]
    if old and #old.names == #names then
      local same = true
      for i,k in ipairs(names) do if k ~= old.names[i] then same=false; break end end
      if same then return old end
    end
    local cursor = {from=p.from,to=p.to,names=names,next=1}
    self.targets[id] = cursor
    return cursor
  end
  -- A validated positive receipt, including a partial one, buys one turn.
  -- Multiple stacks on the same route select the same successor. Empty
  -- scans, rejected pushes and idle cycles cannot consume turns.
  function plan:starRank(id)
    local m = member[id]
    if m and m.lane.leaves and m.lane.first then
      return (m.index - m.lane.first) % #m.lane.ids + 1
    end
  end
  function plan:received(id)
    local m = member[id]
    if m then m.lane.next = m.index % #m.lane.ids + 1 end
  end
  function plan:batches()
    local changed = not self.cached
    for _,lane in ipairs(rings) do
      if lane.first ~= lane.next then changed = true end
    end
    if not changed then return self.cached end
    local batches, last, tier, start = {}, {}
    for _,slot in ipairs(ids) do
      local m, id = member[slot], slot
      if m then
        local lane = m.lane
        id = lane.ids[(lane.next + m.index - 2) % #lane.ids + 1]
      end
      local priority = factory.pipes[id].priority or 0
      if tier ~= priority then tier, start = priority, #batches + 1 end
      -- A rotated destination can conflict with a different branch. Never
      -- swap IDs in finished batches. Reserve both ends in the new order.
      local keys, index = graph:resourcesFor(id), start
      for key in pairs(keys) do
        if last[key] and last[key] >= index then index = last[key] + 1 end
      end
      for key in pairs(keys) do last[key] = index end
      batches[index] = batches[index] or {}
      table.insert(batches[index],id)
    end
    for _,lane in ipairs(rings) do lane.first = lane.next end
    self.cached = batches
    return batches
  end
  return plan
end

return {
  compile = compile,
  batchPipes = function(factory) return compile(factory):batches() end,
  orderedPipeIds = orderedPipeIds,
}
