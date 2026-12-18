-- No game or socket: real schema, mutations, V2 DTOs and controller transactions.
package.path = './SIGILS-v4.3-source/?.lua;' .. package.path
unpack = unpack or table.unpack
local noop = function() end
os.pullEvent = coroutine.yield
os.epoch = function() return 1000 end
textutils = {json_null={}, empty_json_array={}}
local empty, null = textutils.empty_json_array, textutils.json_null
package.loaded['sigils.logging'] = {LOGGER={warn=noop, error=noop, flush=noop}}
local Validation = require('sigils.batchValidation')
local Stock = require('sigils.stockRules')
local Codec = require('sigils.slotCodec')
local Wire = require('sigils.wire')
local Factory = require('sigils.factory')
local Controller = require('sigils.controller')
local Utils = require('sigils.utils')
local function copy(v) -- mimics the loss of sentinel identities in os.queueEvent
  if type(v) ~= 'table' then return v end
  local result = {}
  for k,x in pairs(v) do result[k] = copy(x) end
  return result
end
local max = 2147483647
local iron = {itemId='minecraft:iron_ingot',enabled=true,refillBelow=16,refillTo=64,
  reserve=128,limit=24,match='all',conditions={{side='target',itemId='minecraft:coal',op='ge',value=8}}}
local coal = {itemId='minecraft:coal',enabled=false,refillBelow=0,refillTo=0,
  reserve=0,limit=0,match='any',conditions={}}
local function rows() return {copy(iron),copy(coal)} end
local function add(fields)
  fields.id,fields.from,fields.to='p','s','a'
  return {type='PipeAdd',pipe=fields}
end
local function edit(fields) return {type='PipeEdit',pipeId='p',edits=fields} end
local function batch(...) return {type='BatchRequest',requests={...}} end
local function invalid(list, key)
  for _,make in ipairs({add,edit}) do
    local valid,err=Validation.validateRequests({make({itemRules=list})},true)
    assert(not valid and err:find('pipe p',1,true) and err:find(key or 'itemRules',1,true),err)
  end
end
assert(Stock.validate({itemRules=rows(),stockItem='',reserve=0,refillBelow=0,refillTo=0,intervalTicks=max}))
assert(Validation.validateRequests({edit({itemRules=false,stockItem='m:x',reserve=max})}))
assert(not Validation.validateRequests({add({itemRules=false})}) and not Stock.validate({itemRules=false}))
for _,list in ipairs({{},empty,null,0,true,'bad',{iron,iron},{[2]=iron},{iron,k=coal},{iron,[3]=coal},{null}}) do invalid(list) end
local many={}
for i=1,16 do
  local r=copy(coal); r.itemId='m:'..i; many[i]=r
  r.reserve,r.limit,r.refillBelow,r.refillTo=max,max,max-1,max
  for j=1,4 do r.conditions[j]={side='source',itemId='a:'..('b'):rep(254),op='lt',value=max} end
end
assert(Validation.validateRequests({add({itemRules=many,limit=max,intervalTicks=max})}))
many[17]=iron; invalid(many); many[17]=nil
many[1].conditions[5]=iron.conditions[1]; invalid(many,'conditions')
for k in pairs(iron) do local r=rows(); r[1][k]=nil; invalid(r,k) end
for k in pairs(iron.conditions[1]) do local r=rows(); r[1].conditions[1][k]=nil; invalid(r,k) end
for _,v in ipairs({-1,0.5,max+1,0/0,math.huge,false,'0',null}) do
  for _,k in ipairs({'refillBelow','refillTo','reserve','limit'}) do
    local r=rows(); r[2][k]=v; invalid(r,k)
  end
  local r=rows(); r[1].conditions[1].value=v; invalid(r,'value')
end
for _,v in ipairs({'','X:y','a:中','a:*','a:b ', 'a:'..('x'):rep(255),false,1}) do
  local r=rows(); r[1].itemId=v; invalid(r,'itemId')
  r=rows(); r[1].conditions[1].itemId=v; invalid(r,'itemId')
end
for k,v in pairs({match='or',enabled=1,refillBelow=64,refillTo=0,conditions=null,extra=true}) do
  local r=rows(); r[1][k]=v; invalid(r,k)
end
for k,v in pairs({side='remote',op='>=',extra=true}) do
  local r=rows(); r[1].conditions[1][k]=v; invalid(r,k)
end
for _,op in ipairs({'lt','le','eq','ne','ge','gt'}) do
  local r=rows(); r[1].conditions[1].op=op; assert(Stock.validate({itemRules=r}))
end
for k,v in pairs({stockItem='m:x',refillBelow=1,refillTo=3,reserve=1}) do
  assert(not Stock.validatePatch({itemRules=rows(),[k]=v}))
end
-- V2 input must distinguish null, {} and [] before the CC event queue.
for _,bad in ipairs({{},null,{[2]=iron.conditions[1]},{[1]=iron.conditions[1],x=3}}) do
  local r=rows(); r[2].conditions=bad
  local q=batch(edit({itemRules=r})); q.v=2
  assert(not pcall(Wire.request,q))
end
local q=edit({itemRules=rows()}); q.v=2; q.edits.itemRules[2].conditions=empty
assert(Wire.request(q).edits.itemRules[2].conditions~=empty)
local f={machines={},groups={},pipes={b={id='b',from='s',to='b'}},distributions={},missing={},available={}}
for _,id in ipairs({'s','a','b'}) do
  f.machines[id]={id=id,groups={id}}
  f.groups[id]={id=id,slots={{periphId=id,slot=1}}}
end
for _,kind in ipairs({'fluid','create:packager_1','create_re_packager_8'}) do
  local bad=copy(f)
  if kind=='fluid' then bad.groups.s.fluid,bad.groups.a.fluid=true,true else bad.groups.s.slots[1].periphId=kind end
  assert(not Validation.validateFactoryIntegrity(add({itemRules=rows()}),bad))
end
local saved, response, commits, fail=nil,nil,0,false
Utils.freezeTable=copy
Utils.serializeJson=function(value) response=value; return true,'{}' end
Factory.saveFactory=function(staged)
  if fail then return false end
  saved=Codec.encodeFactory(staged); commits=commits+1
  return true
end
local task=coroutine.create(function()
  Controller.listenForCcpipesEvents({nativeSlotRanges=true,ws={send=noop}},f)
end)
require('sigils.slotRuntime').compact(f)
assert(coroutine.resume(task))
local function submit(request,ok,reason)
  local before=commits
  request.reqId='test'; response=nil
  local ran,err=coroutine.resume(task,'ccpipes-'..request.type,copy(request))
  assert(ran,err)
  assert(response and response.reqId=='test' and response.ok==ok,response and response.message or 'unexpected result')
  if reason then assert(response.message:find(reason,1,true),response.message) end
  assert(commits==before+(ok and request.type~='FactoryGet' and 1 or 0))
  return response
end
local get={type='FactoryGet',stockPolicy=1,distributionPolicy=1,itemRules=1,itemDistribution=1}
submit(add({stockItem='m:x',refillBelow=1,refillTo=2,reserve=1,limit=32,intervalTicks=20}),true)
submit(edit({itemRules=rows()}),false,'itemRules')
local res=submit(edit({itemRules=rows(),stockItem='',refillBelow=0,refillTo=0,reserve=0}),true)
assert(res.diff[1].pipes.p.itemRules[1][2].conditions==empty)
assert(saved.factory.pipes.p.itemRules[2].conditions==empty and f.pipes.p.itemRules[2].conditions~=empty)
assert(Codec.decodeFactory(saved).pipes.p.itemRules[2].conditions~=empty)
-- A switch may be split across two ordered patches, with the old policy
-- only cleared in the second child. No intermediate state is published.
submit(batch(edit({stockItem='m:x',reserve=1}),edit({itemRules=false})),true)
assert(not f.pipes.p.itemRules and f.pipes.p.reserve==1)
submit(batch(edit({itemRules=rows()}),edit({stockItem='',reserve=0})),true)
assert(f.pipes.p.itemRules and f.pipes.p.reserve==0)
submit({type='MachineEdit',machineId='a',edits={x=22}},true)
local full=submit(get,true)
assert(full.itemRules==1 and full.itemDistribution==1 and full.factory.pipes.p.itemRules[2].conditions==empty)
assert(full.factory.pipes.p.intervalTicks==20 and full.factory.pipes.p.limit==32)
local d={type='DistributionAdd',distributionId='d',distribution={name='d',mode='weighted',enabled=false,
  limit=0,intervalTicks=0,members={{pipeId='p',weight=1},{pipeId='b',weight=2}}}}
for _,mode in ipairs({'weighted','roundRobin','equal','balance','overflow'}) do
  d.distribution.mode=mode; submit(d,false,'itemRules')
end
-- A group owns one order. Local order, conditions, limits and enabled flags
-- remain per target. Adding/editing the group first is legal inside the batch.
local r={copy(coal),copy(iron)}
local function editB(list) return {type='PipeEdit',pipeId='b',edits={itemRules=list}} end
local function group(kind,order,mode)
  local q=copy(d)
  q.type='Distribution'..kind; q.distribution.itemOrder=order; q.distribution.mode=mode or 'balance'
  return q
end
local ids={coal.itemId,iron.itemId}
local b=copy(r); b[2].limit=7; b[2].conditions={}
local order16={}; for i=1,16 do order16[i]='m:r'..i end
assert(Validation.validateRequests({group('Add',order16)}))
order16[17]='m:r17'
for _,bad in ipairs({false,0,'m:x',{},empty,null,{[2]='m:x'}, {a='m:x'}, {'m:X'},
    {'m:x','m:x'}, {false}, {'m:'..('x'):rep(255)},order16}) do
  assert(not Validation.validateRequests({group('Add',bad)}))
  assert(not Validation.validateRequests({group('Edit',bad)}))
end
submit(group('Add',ids),false,'itemRules')
submit(batch(group('Add',nil),editB(b)),false,'itemOrder')
submit(batch(group('Add',{iron.itemId}),editB(b)),false,coal.itemId)
submit(batch(group('Add',{iron.itemId,coal.itemId,'m:z'}),editB(b)),false,'m:z')
assert(not f.distributions.d and not f.pipes.b.itemRules)
local created=submit(batch(group('Add',ids),editB(b)),true)
assert(created.diff[1].distributions.d[1].itemOrder[1]==coal.itemId)
assert(created.diff[2].pipes.b.itemRules[1][2].conditions==empty)
assert(f.pipes.b.itemRules[2].limit==7 and f.pipes.p.itemRules[1].limit==24)
local function sample(q,ok,state)
  q.reqId='monitor'; q.groupIds={}; response=nil
  require('sigils.monitor').reply({ws={send=noop}},state or f,q)
  assert(response and response.ok==ok and response.type=='MonitorSample')
  return response
end
local summary=sample({},true)
assert(not summary.itemDetails and not summary.distributionDetails)
local all=sample({itemDistributionId='d'},true).distributionDetails
assert(all.distributionId=='d' and #all.rows==2 and all.rows[1].itemId==coal.itemId and not all.rows[1].members)
local one=sample({itemDistributionId='d',distributionItemId=iron.itemId},true).distributionDetails
local item=one.rows[1]
assert(#one.rows==1 and item.itemId==iron.itemId and item.state=='paused' and item.available==0)
assert(#item.members==2 and item.members[1].pipeId=='p' and item.members[2].pipeId=='b' and item.members[2].reason=='paused')
assert(sample({itemPipeId='p'},true).itemDetails.rows[1].itemId==iron.itemId)
assert(not sample({itemDistributionId='unknown'},true).distributionDetails)
assert(not sample({itemDistributionId='d',distributionItemId='m:unknown'},true).distributionDetails)
for _,bad in ipairs({{itemDistributionId='d',itemPipeId='p'}, {distributionItemId=iron.itemId},
    {itemDistributionId='d',distributionItemId='m:X'}, {itemDistributionId='d',distributionItemId=false},
    {itemDistributionId=false}, {itemDistributionId=''}, {itemDistributionId='__proto__'}, {itemDistributionId=('d'):rep(513)}}) do
  assert(not sample(bad,false).distributionDetails)
end
-- Probe the real monitor at both dimensions of the policy limit. The
-- overview must never expand the 16 x 64 matrix, even for a full group.
do
  local large={pipes={},groups={},distributions={}}
  local config=group('Add',{},'weighted').distribution
  large.distributions.d=config
  for i=1,16 do config.itemOrder[i]='m:r'..i end
  for i=1,64 do
    local pid='p'..i
    config.members[i]={pipeId=pid,weight=1}
    local p={id=pid,from='s',to=pid,itemRules={}}
    large.pipes[pid]=p
    for j,id in ipairs(config.itemOrder) do p.itemRules[j]=copy(iron); p.itemRules[j].itemId=id end
  end
  local overview=sample({itemDistributionId='d'},true,large).distributionDetails.rows
  assert(#overview==16)
  for i,row in ipairs(overview) do assert(row.itemId==config.itemOrder[i] and not row.members) end
  local drill=sample({itemDistributionId='d',distributionItemId='m:r16'},true,large).distributionDetails.rows
  assert(#drill==1 and #drill[1].members==64 and drill[1].members[64].pipeId=='p64')
end
local changed=copy(b); changed[1].reserve=9
submit(editB(changed),false,'reserve') -- even a disabled item must agree
submit(editB({copy(iron)}),false,coal.itemId)
submit(editB(false),false,'itemRules')
submit(group('Edit',nil),false,'itemOrder')
local noTarget=copy(b); noTarget[1].enabled=true
submit(editB(noTarget),false,'refillTo') -- disabled group is no exemption
local newOrder={iron.itemId,coal.itemId}
submit(batch(group('Edit',newOrder),editB(changed)),false,'reserve')
assert(f.distributions.d.itemOrder[1]==coal.itemId and saved.factory.pipes.b.itemRules[1].reserve==0)
local paired=rows(); paired[2].reserve=9
local updated=submit(batch(editB(changed),group('Edit',newOrder),edit({itemRules=paired})),true)
local delta=updated.diff[2].distributions.d
assert(#delta==2 and delta[1]==0 and delta[2].itemOrder[1]==iron.itemId)
local restored=Codec.decodeFactory(saved)
assert(restored.distributions.d.itemOrder[1]==iron.itemId and restored.pipes.p.itemRules[2].reserve==9)
for _,mode in ipairs({'weighted','roundRobin','equal','balance','overflow'}) do
  submit(group('Edit',ids,mode),true)
end
-- Both directions can be a single transaction without dissolving the group.
submit(batch(group('Edit',nil,'equal'),editB(false),edit({itemRules=false})),true)
assert(not f.distributions.d.itemOrder and not f.pipes.p.itemRules and not f.pipes.b.itemRules)
submit(group('Edit',ids,'equal'),false,'itemRules')
submit(batch(edit({itemRules=rows()}),editB(b),group('Edit',ids)),true)
submit(batch(edit({itemRules=rows()}),editB(false),{type='DistributionDel',distributionId='d'}),true)
assert(not f.distributions.d and not f.pipes.b.itemRules)
submit(batch(edit({itemRules=r}),edit({stockItem='m:x'})),false,'itemRules')
submit(batch(edit({itemRules=r}),edit({itemRules={iron,iron}})),false,'itemRules')
assert(f.pipes.p.itemRules[1].itemId==iron.itemId and saved.factory.pipes.p.itemRules[1].itemId==iron.itemId)
local patch=submit(edit({itemRules=r}),true).diff[1].pipes.p.itemRules
assert(#patch==2 and patch[1][2].conditions==empty and patch[2][1].conditions==empty)
local clear=submit(edit({itemRules=false}),true).diff[1].pipes.p.itemRules
assert(#clear==3 and clear[1][1].conditions==empty and clear[2]==0 and clear[3]==0)
assert(saved.factory.pipes.p.itemRules==nil and submit(get,true).factory.pipes.p.itemRules==nil)
submit(d,true)
submit(edit({itemRules=r}),false,'itemRules')
submit(batch(edit({itemRules=r}),{type='DistributionDel',distributionId='d'}),true)
local del=submit({type='PipeDel',pipeId='p'},true).diff[1].pipes.p
assert(del[1].itemRules[1].conditions==empty and del[3]==0)
local added=submit(add({itemRules=r}),true).diff[1].pipes.p
assert(added[1].itemRules[1].conditions==empty and f.pipes.p.itemRules[1].conditions~=empty)
fail=true
submit(edit({itemRules=false,stockItem='m:x',reserve=4}),false,'save failed')
assert(f.pipes.p.itemRules[1].itemId==coal.itemId and saved.factory.pipes.p.itemRules[1].itemId==coal.itemId)
print('M8.3 item configuration: strict rows, V2 arrays, atomic replacements, groups and rollback passed')
