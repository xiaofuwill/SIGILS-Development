


local R=require('sigils.slotRuntime')
local Policy=require('sigils.stockPolicy')
local Pool=require('sigils.concurrencyPool')
local S={}
local draining,revision,unresolved
local state,reason,path,epoch,start,active,owner,locks,ledger,review,cache
-- A read failure never owns a write receipt. Keep one probe per bound group.
local probes,releaseReady,round,reviewId={},false,0,0
local commitProbes
-- An offer is valid only until the next fault, sync, review or commit.
local ticket,webBusy,wakeAudit,sequence=nil,false,false,0
local function invalidate() ticket=nil;sequence=sequence+1 end
function S.resync()
  invalidate()
  if review and review.web then state,review=review.old,nil end
end
local function expireReview()
  if review and review.web and os.clock()>=review.expires then S.resync() end
end
local function offer()
  if draining or webBusy then return end
  if state=='review' then
    if review and review.web and review.data then return 'confirm' end
  elseif state=='audit' or (state=='running' and next(locks)) then
    if unresolved then return 'review' end
    if state=='audit' or (reason=='read' and next(probes)) then return 'retry' end
    return 'review'
  end
end
local function resetProbes()
  invalidate();wakeAudit=false
  probes,releaseReady,round,reviewId={},false,0,reviewId+1
end
local function note(message)
  pcall(function() local log=require('sigils.logging').LOGGER;log:info(message);log:flush() end)
end
local function stop(why) state,reason,review='halt',why,nil;return false end
local function read(p)
local f=assert(fs.open(p,'r'));local ok,s=pcall(f.readAll);f.close();assert(ok);return s
end

local function checked(s)

local n=0
for i=1,#s do n=(n*131+s:byte(i))%2147483647 end
return s..string.format(':%08x',n)
end
-- L1 stores sorted, length-prefixed names, not installation-specific bit positions.
local validName=require('sigils.atlas').allows
local function image(tag)
  local keys={}
  for name in pairs(ledger) do assert(validName(name));keys[#keys+1]=name end
  table.sort(keys)
  local items={'L1',tag}
  for _,name in ipairs(keys) do items[#items+1]=#name..':'..name end
  return checked(table.concat(items))
end
local function decode(s)
  local body=s:sub(1,-10)
  assert(checked(body)==s and body:match('^L1[OCU]'),'invalid local transport marker')
  local pos,ids=4,{}
  while pos<=#body do
    local n,nextPos=body:sub(pos,pos+3):match('^([1-9]%d*):()')
    n=tonumber(n);assert(n and n<=256 and nextPos,'invalid name length')
    pos=pos+nextPos-1
    local name=body:sub(pos,pos+n-1)
    assert(#name==n and validName(name) and not ids[name],'invalid device in marker')
    ids[name]=true;pos=pos+n
  end
  return body:sub(3,3),ids
end
function S.verifyLocalMarker(s) return pcall(decode,s) end
local function remember(ids)
  for name in pairs(ids) do ledger[name]=true end
end
local function persist(tag)


if unresolved and tag=='O' then tag='U' end
local ok=pcall(function()
local tmp=path..'.tmp';local s=image(tag)
assert(#s<=65536 and not fs.exists(tmp))
local f=assert(fs.open(tmp,'w'));local good=pcall(f.write,s);f.close()
assert(good and read(tmp)==s)
if fs.exists(path) then fs.delete(path) end
fs.move(tmp,path);assert(read(path)==s)
end)
if not ok then print('[SIGILS] Cannot verify transport marker; stopped. Check free space.');return stop('marker') end
return true
end
local function arm()
resetProbes()
if state=='halt' or draining then return false end
unresolved=false
if not persist('O') then return false end
require('sigils.PeripheralCache').invalidate()
start,epoch,state,reason,locks,review=os.clock(),{},'running',nil,{},nil
return true
end
local function resources(f,id)
local p=f.pipes[id];if not p then return end
local a,b=f.groups[p.from],f.groups[p.to]
if not a or not b then return end
local row=cache[p]
if row and row.a==a.slots and row.b==b.slots then return row.ids end
local ids={}
for _,g in ipairs({a,b}) do
for _,s in R.blocks(g.slots) do ids[s.periphId]=true end
end
cache[p]={a=a.slots,b=b.slots,ids=ids};return ids
end
local function collect(f)
local extra=false
for id,p in pairs(f.pipes) do
if p.enabled~=false then
for k in pairs(resources(f,id) or {}) do
assert(require('sigils.atlas').allows(k))
if not ledger[k] then ledger[k]=true;extra=true end
end
end
end
return extra
end


function S.beforeRestore()
path=require('sigils.utils').absolutePathTo('transport-v1')
assert(not fs.exists(path..'.tmp'),'pending transport marker')
if not fs.exists(path) then return end -- missing is already fail-closed
local tag,bits=decode(read(path))
if tag=='C' then
ledger={};remember(bits)
assert(persist('O'),'unable to revoke old clean marker')
end
end
function S.persistenceFailed()
if state then stop('persistence') end
end
function S.boot(f,recovered)
resetProbes()
draining,revision,unresolved=false,nil,false
path=require('sigils.utils').absolutePathTo('transport-v1')
state,reason,active,owner,locks,ledger,review,epoch='audit','unclean',false,{},{},{},nil,{}
cache=setmetatable({},{__mode='k'})
local ok,clean=pcall(function()
assert(not fs.exists(path..'.tmp'))
local s=fs.exists(path) and read(path) or nil
local tag,bits
if s then
tag,bits=decode(s)
unresolved=tag=='U'
if recovered or tag~='C' then remember(bits) end
else reason='missing' end
collect(f)
if recovered and tag=='C' then assert(persist('O')) end
return tag=='C' and not recovered
end)
if not ok then print('Transport marker invalid. Preserve files; check disk.');return stop('marker') end
if clean then return arm() end
if unresolved then
reason='unknown'
print('[SIGILS] Unconfirmed transfer. Transport isolated.')
return false
end
reason='recovering'
return false
end
function S.epoch() return epoch end
function S.enter(f,lease)
if not state then return true end
if draining or webBusy or state~='running' or active or epoch~=lease then return false end
if releaseReady and commitProbes(f) then return false end
round=round+1
active=true
local v=Policy.revision(f.pipes)
if revision==v then return true end
revision=v
local ok,extra=pcall(collect,f)
if not ok then active=false;return stop('roster') end
if extra and not persist('O') then active=false;return false end
if v~=Policy.revision(f.pipes) then active=false;return false end
return true
end
function S.leave(ok)
if not state then return end
if not ok and state~='halt' then stop('scheduler') end
owner={};active=false
end
function S.clear() if state then owner={} end end
function S.bind(f,ids,interval)
if not state then return true end
if state~='running' or not active or os.clock()-start+1e-9<(interval or 0)/20 then return false end
local scope={}
for _,entry in ipairs(ids) do
local id=type(entry)=='table' and entry.pipeId or entry
local p=f.pipes[id];local keys=resources(f,id)
if not keys or os.clock()-start+1e-9<(p.intervalTicks or 0)/20 then return false end
for k in pairs(keys) do
if locks[k] or not ledger[k] or owner[k] then return false end
scope[k]=true
end
end
for k in pairs(scope) do owner[k]=scope end
return true
end
function S.allowed(a,b)
if not state then return true end
return state=='running' and active and owner[a]~=nil and owner[a]==owner[b] and not locks[a] and not locks[b]
end
function S.fault(a,why,b)
if not state or not active then return end
local scope=owner[a]
if not scope then return end
invalidate()
local first=not next(locks)
if state~='halt' and (why=='unknown' or not reason) then reason=why end
-- A later uncertain write on the same lease permanently supersedes a read fault.
local eligible=why=='read' and state=='running' and not b
for k in pairs(scope) do
  if locks[k] and locks[k]~=scope then eligible=false end
end
if eligible then
  if not probes[scope] then
    probes[scope]={round=round,due=os.clock()+0.5,delay=0.5}
  end
  for k in pairs(scope) do locks[k]=scope end
else
  probes[scope]=nil
  for k in pairs(scope) do locks[k]=true end
  if b then locks[b]=true end
end
if why=='unknown' and not unresolved and state~='halt' then
unresolved=true
persist('U')
end
if first or why=='unknown' then
  local message='Transport isolated: '..why..' at '..a..(eligible and '. Automatic checks enabled.' or '.')
  print(message);note(message)
end
end
function S.snapshot()
expireReview()
if not state then return end
local n,ids=0,{}
for k in pairs((state=='audit' or state=='review' and review and review.old=='audit') and ledger or locks) do
n=n+1;ids[n]=k
end
table.sort(ids);for i=n,13,-1 do ids[i]=nil end
local report=reason
if state=='running' and reason=='read' and next(probes) and not unresolved then report='auto_read' end
local out={state=state,reason=report,count=n,devices=ids,inflight=Pool.getStats().active}
local act=offer()
if act then
  if not ticket then ticket=require('sigils.utils').randomString(16)..tostring(sequence) end
  out.control,out.ticket=act,ticket
end
return out
end
local function quiet()
local p=Pool.getStats();return not active and p.active==0 and p.queued==0
end

function S.isDraining() return draining == true end
function S.drain()
draining=true
for i=1,200 do if quiet() then return true end;os.sleep(0.05) end
draining=false;return false
end
function S.close()
if state~='running' or not quiet() or next(locks) then return false end
state='halt';return persist('C')
end


local function scan(scope,expected)
local C=require('sigils.PeripheralCache');local out,gens={},{}
for id in pairs(scope) do
local gen=C.getGeneration(id);gens[id]=gen
local d=assert(peripheral.wrap(id));local rows={}
local need=expected and expected[id]
if need and need.tank then assert(type(d.tanks)=='function') end
if need and need.slot and not (d.getPackage or d.getAddress) then assert(type(d.list)=='function' and type(d.size)=='function') end
local function add(field,v) rows[#rows+1]=field..string.format('%q',tostring(v)) end
add('g',gen)
local function items(t,n,fluid)
assert(type(t)=='table')
for i,v in pairs(t) do
assert(type(i)=='number' and i%1==0 and i>0 and i<=n and type(v.name)=='string' and v.name~='')
local x=fluid and v.amount or v.count
assert(type(x)=='number' and x%1==0 and x>0 and (v.nbt==nil or type(v.nbt)=='string'))
add((fluid and 't' or 'i')..i..':'..x..':'..string.format('%q',v.name),v.nbt and '+'..v.nbt or '-')
end
end
assert(d.list or d.tanks or d.getPackage or d.getAddress)
if d.list then local n=d.size();assert(n>0 and n%1==0 and (not need or not need.slot or n>=need.slot));add('s',n);items(d.list(),n) end
if d.tanks then items(d.tanks(),2147483647,true) end
if d.getAddress then local a=d.getAddress();assert(type(a)=='string');add('a',a) end
if d.getPackage then
local h=d.getPackage()
if h~=nil then
add('p',assert(require('sigils.packageAddress').read(h,true)))
items((h.package or h).list(),2147483647)
else add('empty',true) end
end
assert(C.getGeneration(id)==gen);table.sort(rows);out[id]=table.concat(rows,';')
end
for id in pairs(scope) do assert(out[id] and gens[id]==C.getGeneration(id)) end
return out,gens
end

-- Retry reads in a separate parallel task. There are no write or replay calls here.
local function currentGroup(f,scope,p)
  if probes[scope]~=p or state~='running' or draining or review or not epoch then return false end
  for id in pairs(scope) do
    if locks[id]~=scope or (f.missing and f.missing[id]) then return false end
  end
  return true
end
local function stillSame(f,scope,p,proof)
  if not proof or not currentGroup(f,scope,p) or proof.reg~=reviewId or proof.pipes~=f.pipes or proof.groups~=f.groups or proof.dist~=f.distributions or proof.rev~=Policy.revision(f.pipes) then return false end
  local C=require('sigils.PeripheralCache')
  for id in pairs(scope) do
    if C.getGeneration(id)~=proof.gen[id] or (peripheral.isPresent and not peripheral.isPresent(id)) then return false end
  end
  return true
end
-- A valid inventory must still expose every referenced slot. Never accept an item/fluid substitution.
local function expectedFor(f,scope)
  local expected={}
  for _,g in pairs(f.groups) do
    for i,slot in R.blocks(g.slots) do
      local id=slot.periphId
      if scope[id] then
        local m=expected[id] or {};expected[id]=m
        local range=g.slots.runs and g.slots.runs[i]
        if g.fluid then m.tank=true else
          m.slot=math.max(m.slot or 1,slot.slot or 1,range and range[3] or 1)
        end
      end
    end
  end
  return expected
end
local function checkGroup(f,scope,p)
  if not currentGroup(f,scope,p) then return false end
  local ref={pipes=f.pipes,groups=f.groups,dist=f.distributions,rev=Policy.revision(f.pipes),reg=reviewId}
  ref.data,ref.gen=scan(scope,expectedFor(f,scope))
  if not stillSame(f,scope,p,ref) then return false end
  local prior=p.first
  if prior and stillSame(f,scope,p,prior) then
    local same=true
    for id in pairs(scope) do if ref.data[id]~=prior.data[id] then same=false;break end end
    if same and os.clock()-prior.at<=3 then
      ref.at=os.clock();p.ready=ref;p.first=nil;releaseReady=true;return true
    end
  end
  ref.at=os.clock();p.first=ref;p.delay=0.5;p.due=ref.at+0.5;return true
end
function S.retryReads(f)
  if state~='running' or draining or review or not next(probes) then return end
  local due={}
  for scope,p in pairs(probes) do
    if not p.ready and (not active or p.round~=round) and os.clock()>=p.due then due[#due+1]={scope,p} end
  end
  for i,row in ipairs(due) do
    if state~='running' or draining or review then return end
    local scope,p=row[1],row[2]
    if probes[scope]==p then
      local ok,readable=pcall(checkGroup,f,scope,p)
      if not ok or not readable then
        p.first=nil;p.ready=nil;p.due=os.clock()+p.delay;p.delay=math.min(4,p.delay*2)
      end
    end
    if i%8==0 then os.sleep(0) end
  end
end
function S.watch(f)
  while state~='halt' do
    os.sleep(next(probes) and 0.25 or 0.5)
    expireReview()
    S.retryReads(f)
  end
end
-- Commit only before a fresh scheduler pass, after all outstanding transfers settle.
commitProbes=function(f)
  if not quiet() then return false end
  releaseReady=false
  local resumed=0
  for scope,p in pairs(probes) do
    if p.ready then
      local ok,valid=pcall(stillSame,f,scope,p,p.ready)
      if ok and valid and os.clock()-p.ready.at<=2 then
        for id in pairs(scope) do require('sigils.PeripheralCache').invalidate(id);locks[id]=nil end
        probes[scope]=nil;resumed=resumed+1
      else
        p.first=nil;p.ready=nil;p.due=os.clock()+0.5
      end
    end
  end
  if resumed==0 then return false end
  invalidate()
  if not next(locks) and not unresolved then reason=nil end
  -- Preserve unrelated pipe timers and distribution cursors. Cache generations were invalidated per device.
  owner={}
  local message='[SIGILS] Rechecked '..resumed..' read group(s). Scheduling from fresh stock.'
  print(message);note(message)
  return true
end

local function recoverOnce(f)
if not quiet() then return 'busy' end
if not pcall(collect,f) then stop('roster');return end
local pipes,groups=f.pipes,f.groups
local rev=Policy.revision(pipes)
local function current()
return state=='audit' and not unresolved and not draining and not review
and pipes==f.pipes and groups==f.groups and rev==Policy.revision(pipes)
end
if next(ledger) then
local ok,first=pcall(scan,ledger)
if not ok then return 'unavailable' end
os.sleep(0.5)
if not current() then return 'reconfigured' end
local readOK,second=pcall(scan,ledger)
if not readOK then return 'unavailable' end
for id,value in pairs(first) do
if second[id]~=value then return 'unstable' end
end
end
if not current() then return 'reconfigured' end
if not quiet() then return 'busy' end
if arm() then print('[SIGILS] Transport ready.') end
end
function S.recover(f)
local delay=1
while state=='audit' and not unresolved and not draining do
local retry=recoverOnce(f)
if not retry or state~='audit' or draining then return end
reason=retry
for i=1,delay*4 do if wakeAudit or draining then break end;os.sleep(0.25) end
wakeAudit=false
delay=math.min(8,delay*2)
end
end
-- Keyboard and website use the same pair of physical reads. No transfer is replayed.
local function reconcile(f,key,linked)
  if draining or state=='halt' or (state=='audit' and not unresolved) then return false,'NotIsolated' end
  if key=='x' and state=='review' and review then
    state,review=review.old,nil;invalidate();return true
  end
  if key=='r' and not quiet() and not linked then S.drain();draining=false end
  if not quiet() then return false,'Busy' end
  local first=key=='r'
  local v=review
  if first then
    if state~='audit' and (state~='running' or not next(locks)) then return false,'NotIsolated' end
    if state=='audit' and not pcall(collect,f) then return stop('roster'),'SafetyCheckFailed' end
    v={old=state,rev=Policy.revision(f.pipes),scope=state=='audit' and ledger or locks,
       pipes=f.pipes,groups=f.groups,dist=f.distributions,web=linked~=nil,expires=os.clock()+90}
    reviewId=reviewId+1
    state,review='review',v
  elseif key~='c' or state~='review' or not v or not v.data then return false,'NotReady' end
  invalidate()
  local ok,data=pcall(function()
    for id in pairs(v.scope) do assert(not (f.missing and f.missing[id])) end
    return scan(v.scope,expectedFor(f,v.scope))
  end)
  if state~='review' or review~=v then return false,'StaleReview' end
  local function reject(why) state,review=v.old,nil;invalidate();return false,why end
  if draining or not quiet() or (linked and not linked()) or (v.web and os.clock()>=v.expires)
     or v.rev~=Policy.revision(f.pipes) or v.pipes~=f.pipes or v.groups~=f.groups or v.dist~=f.distributions then
    return reject('StaleReview')
  end
  if not ok then return reject('Unreadable') end
  if first then
    v.data=data
    print('Check physical stock, missing devices and prior ledger. C confirms reconciliation; X cancels.')
    return true
  end
  for k,s in pairs(v.data) do if data[k]~=s then return reject('StockChanged') end end
  for k in pairs(data) do if v.data[k]==nil then return reject('StockChanged') end end
  local armed=arm()
  print(armed and 'Transport resumed.' or 'Marker failure. Stopped.')
  if not armed then return false,'SafetyCheckFailed' end
  return true
end
function S.key(f,key)
  if webBusy then return false end
  expireReview()
  local ok,why=reconcile(f,key)
  if not ok and why~='NotIsolated' then print('Not resumed: '..tostring(why)) end
  return ok
end
local fields={type=true,reqId=true,action=true,ticket=true,reconciled=true}
function S.web(f,q,linked)
  expireReview()
  for k in pairs(q) do if not fields[k] then return false,'InvalidAction' end end
  local a,action=q.action,offer()
  if q.type~='SafetyAction' or type(q.reqId)~='string' or #q.reqId<1 or #q.reqId>96
    or not ticket or q.ticket~=ticket or not action or not linked()
    or (a~=action and not (a=='cancel' and action=='confirm')) then return false,'StaleReview' end
  if (a=='confirm' and q.reconciled~=true) or (a~='confirm' and q.reconciled~=nil) then return false,'InvalidAction' end
  if a=='retry' then
    invalidate()
    if state=='audit' then wakeAudit=true else
      for _,p in pairs(probes) do if not p.ready and not p.first then p.delay=0.5;p.due=os.clock() end end
    end
    return true
  end
  -- Finish the current scheduling cycle before starting either physical check.
  webBusy=true
  local function run()
    if a=='review' then
      for i=1,40 do if quiet() or draining then break end;os.sleep(0.05) end
    end
    if draining or q.ticket~=ticket or not linked() then return false,'StaleReview' end
    return reconcile(f,({confirm='c',cancel='x',review='r'})[a],linked)
  end
  local good,ok,why=pcall(run)
  webBusy=false
  if not good then S.resync();return false,'SafetyCheckFailed' end
  if ok then note('Web safety: '..a) end
  return ok,why
end
return S
           	    
