-- Batches are conflict-free by physical peripheral. Fetch again for each
-- subsequent batch; never use monitor snapshots or planned orders as stock.
local Runtime = require('sigils.slotRuntime')
local Cache = require('sigils.PeripheralCache')
local Pool = require('sigils.concurrencyPool')
local Policy = require('sigils.stockPolicy')
local Monitor = require('sigils.pipeMonitor')
local Snapshot = {}

local function count(group, lists, sizes, itemId)
  local n = 0
  assert(Runtime.any(group.slots))
  for _,slot in Runtime.iter(group.slots) do
    local id,i = slot.periphId,slot.slot
    assert(i and i>=1 and i<=sizes[id] and i%1==0)
    local item = lists[id][i]
    if item and item.name==itemId then n=n+item.count end
  end
  return n
end

function Snapshot.prepare(p, groups, info, budget, simpleFilter)
  local src,dst = groups[p.from],groups[p.to]
  local pair = {src,dst}
  local sizes = {}
  -- The pipe pinned both ends before classification, not one at a time
  -- between size reads. Do not adopt a replacement device mid-round.
  for id in pairs(budget.endpoints) do
    if not budget:active() then return end
    local dev = Cache.wrap(id)
    assert(dev and type(dev.list)=='function' and type(dev.size)=='function')
    local ok,n = pcall(Pool.run,dev.size)
    if not ok or type(n)~='number' or n<=0 or n%1~=0 then
      require('sigils.safety').fault(id,'read');error('invalid size')
    end
    sizes[id]=n
  end
  if not budget:active() then return end
  local lists, generations = info:FetchInvLists(pair)
  for id,gen in pairs(budget.generations) do
    assert(lists[id] and generations[id]==gen and Cache.getGeneration(id)==gen)
    for i,item in pairs(lists[id]) do
      if i>sizes[id] or item.count>2147483647 then
        require('sigils.safety').fault(id,'read');error('invalid list')
      end
    end
  end
  if not budget:active() then return end
  local source = count(src,lists,sizes,p.stockItem)
  local dest = count(dst,lists,sizes,p.stockItem)
  local state = budget.policy
  local reason
  budget.remaining,state.filling,reason,budget.gap = Policy.decide(p,state.filling,source,dest)
  if reason then Monitor.note(budget,reason); return end
  if (p.refillTo or 0)>0 or (p.reserve or 0)>0 then budget.item = p.stockItem end
  if budget.container then
    budget.lists,budget.sizes = lists,sizes
  elseif (not p.mode or p.mode=='natural') and simpleFilter and
      Runtime.whole(dst.slots,function(id) return sizes[id] end) then
    budget.lists = lists
  else
    info:Fulfill(pair,lists,generations)
    for id in pairs(budget.endpoints) do assert(not info.unavailablePeriphs[id]) end
  end
  return true
end
return Snapshot
