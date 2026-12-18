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
  budget.generations = {}
  for id in pairs(budget.endpoints) do
    local dev = Cache.wrap(id)
    assert(dev and type(dev.list)=='function' and type(dev.size)=='function')
    budget.generations[id] = Cache.getGeneration(id)
    local n = Pool.run(dev.size)
    assert(type(n)=='number' and n>0 and n%1==0)
    sizes[id]=n
  end
  if not budget:active() then return end
  local lists, generations = info:FetchInvLists(pair)
  for id,gen in pairs(budget.generations) do
    assert(lists[id] and generations[id]==gen and Cache.getGeneration(id)==gen)
    for i,item in pairs(lists[id]) do
      assert(i<=sizes[id] and item.count<=2147483647)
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
  if (not p.mode or p.mode=='natural') and simpleFilter and
      Runtime.whole(dst.slots,function(id) return sizes[id] end) then
    budget.lists = lists
  else
    info:Fulfill(pair,lists,generations)
    for id in pairs(budget.endpoints) do assert(not info.unavailablePeriphs[id]) end
  end
  return true
end
return Snapshot
