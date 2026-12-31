-- One ordinary pipe, one scheduling opportunity. Decisions use the immutable
-- per-ID counts below; only the private physical ledger changes after a push.
local Inventory = require('sigils.distributionInventory')
local Transport = require('sigils.distributionTransport')
local Items = {}

local function prepare(factory,id,pipe,info,active,stats)
  local inv=Inventory.new(factory,active)
  local src,reason=inv.route(factory.groups[pipe.from],true)
  if not src then return nil,reason end
  local dest,failure=inv.route(factory.groups[pipe.to])
  if not dest then return nil,failure end
  inv.fetch(info)

  local tx={source={},target={},available={}}
  local enabled,rows={},{}
  for _,rule in ipairs(pipe.itemRules) do
    if rule.enabled then enabled[rule.itemId]=true end
  end
  local variants=inv.source(src,nil,tx.source,enabled)
  local targets,_,whole=inv.destination(dest,pipe,tx.target)
  local selected=inv.select(variants,pipe)
  assert(inv.valid(src) and inv.valid(dest) and factory.pipes[id]==pipe)
  for _,v in ipairs(selected) do
    local row=rows[v.name]
    if not row then
      row={pipeId=id,pipe=pipe,stats=stats,dest=dest,targets=targets,whole=whole,
        selection={},variant=1,remaining=0}
      rows[v.name]=row
    end
    row.selection[#row.selection+1]=v
    row.remaining=row.remaining+v.count
    tx.available[v.name]=row.remaining
  end

  local free=selected.count
  if (pipe.limit or 0)>0 then free=math.min(free,pipe.limit) end
  local execute=Transport.executor({available=free},factory,active,inv,src,true)
  local stopped
  function tx.send(itemId,amount)
    if stopped then return 0,stopped end
    local row=rows[itemId]
    if not row then return 0,'blocked' end
    -- The policy enters a row at most once. Never replay a rejected remainder.
    rows[itemId]=nil
    local moved,extra=execute(row,amount)
    if not moved then
      stopped='error'
      return extra,stopped -- prefix of already validated receipts
    end
    if extra then stopped=extra; return moved,stopped end
    if moved==0 then return 0,'blocked' end
    return moved
  end
  return tx
end

function Items.prepare(factory,id,pipe,inventoryInfo,active,stats)
  local ok,tx,reason=pcall(prepare,factory,id,pipe,inventoryInfo,active,stats)
  if not ok then return nil,'error' end
  return tx,reason
end
return Items
         	  
