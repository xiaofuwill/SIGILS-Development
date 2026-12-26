-- Activated by sigils.lua, not by configuration decoding or offline library users.
-- One batch barrier, disjoint scopes for parallel ordinary routes. Never infer
-- permission from an editable pipe id, a zero count, or a successful reconnect.
local R=require('sigils.slotRuntime')
local Policy=require('sigils.stockPolicy')
local Pool=require('sigils.concurrencyPool')
local S={}
local draining,revision
local state,reason,path,epoch,start,active,owner,locks,ledger,names,review,cache
local function stop(why) state,reason,review='halt',why,nil;return false end
local function read(p)
  local f=assert(fs.open(p,'r'));local ok,s=pcall(f.readAll);f.close();assert(ok);return s
end
-- V1 bitmap order is tied to the frozen Atlas. Change version on roster edits.
local function checked(s)
  -- Detect a damaged bitmap, not an authentication mechanism.
  local n=0
  for i=1,#s do n=(n*131+s:byte(i))%2147483647 end
  return s..string.format(':%08x',n)
end
local function image(tag)
  local b={'A1',tag}
  for i,id in ipairs(names) do b[i+2]=ledger[id] and '1' or '0' end
  return checked(table.concat(b))
end
local function persist(tag)
  local ok=pcall(function()
    local tmp=path..'.tmp';local s=image(tag)
    assert(#s<=512 and not fs.exists(tmp))
    local f=assert(fs.open(tmp,'w'));local good=pcall(f.write,s);f.close()
    assert(good and read(tmp)==s)
    if fs.exists(path) then fs.delete(path) end
    fs.move(tmp,path);assert(read(path)==s)
  end)
  if not ok then return stop('marker') end
  return true
end
local function arm()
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
-- A restored factory must never inherit the old clean permission, even if
-- power fails after promotion but before boot(). Keep the original bitmap.
function S.beforeRestore()
  path=require('sigils.utils').absolutePathTo('transport-v1')
  assert(not fs.exists(path..'.tmp'),'pending transport marker')
  if not fs.exists(path) then return end -- missing is already fail-closed
  local s=read(path);local body=s:sub(1,-10)
  names=require('sigils.atlas').names()
  assert(#body==#names+3 and body:match('^A1[OC][01]+$') and checked(body)==s,'invalid transport marker')
  if body:sub(3,3)=='C' then
    ledger={}
    for i,k in ipairs(names) do if body:sub(i+3,i+3)=='1' then ledger[k]=true end end
    assert(persist('O'),'unable to revoke old clean marker')
  end
end
function S.persistenceFailed()
  if state then stop('persistence') end
end
function S.boot(f,recovered)
  draining,revision=false,nil
  path=require('sigils.utils').absolutePathTo('transport-v1')
  state,reason,active,owner,locks,ledger,review,epoch='audit','unclean',false,{},{},{},nil,{}
  cache=setmetatable({},{__mode='k'});names=require('sigils.atlas').names()
  local ok,clean=pcall(function()
    assert(not fs.exists(path..'.tmp'))
    local s=fs.exists(path) and read(path) or nil
    if s then
      local body=s:sub(1,-10)
      assert(#body==#names+3 and body:match('^A1[OC][01]+$') and checked(body)==s)
      if recovered or s:sub(3,3)=='O' then
        for i,k in ipairs(names) do if s:sub(i+3,i+3)=='1' then ledger[k]=true end end
      end
    else reason='missing' end
    collect(f)
    if recovered and s and s:sub(3,3)=='C' then assert(persist('O')) end
    return s and s:sub(3,3)=='C' and not recovered
  end)
  if not ok then print('Transport marker invalid. Preserve files; check disk.');return stop('marker') end
  if clean then return arm() end
  print('[SIGILS] Audit required. Check full device ledger. R: inspect; C: confirm; X: cancel.')
  return false
end
function S.epoch() return epoch end
function S.enter(f,lease)
  if not state then return true end
  if draining or state~='running' or active or epoch~=lease then return false end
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
  local first=not next(locks)
  if state~='halt' and (why=='unknown' or not reason) then reason=why end
  for k in pairs(scope) do locks[k]=true end
  if b then locks[b]=true end
  if first then print('Transport isolated: '..why..' at '..a..'. R to audit.') end
end
function S.snapshot()
  if not state then return end
  local n,ids=0,{}
  for k in pairs((state=='audit' or state=='review' and review and review.old=='audit') and ledger or locks) do
    n=n+1;ids[n]=k
  end
  table.sort(ids);for i=n,13,-1 do ids[i]=nil end
  return {state=state,reason=reason,count=n,devices=ids,inflight=Pool.getStats().active}
end
local function quiet()
  local p=Pool.getStats();return not active and p.active==0 and p.queued==0
end
-- Drain a live cycle instead of requiring the operator to hit a 50 ms gap.
function S.drain()
  draining=true
  for i=1,200 do if quiet() then return true end;os.sleep(0.05) end
  draining=false;return false
end
function S.close()
  if state~='running' or not quiet() or next(locks) then return false end
  state='halt';return persist('C')
end
-- A local operator must stop outside writers, check the manifest and reconcile
-- differences. Equal snapshots alone cannot authorize a restart.
local function scan(scope)
  local C=require('sigils.PeripheralCache');local out,gens={},{}
  for id in pairs(scope) do
    local gen=C.getGeneration(id);gens[id]=gen
    local d=assert(peripheral.wrap(id));local rows={}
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
    if d.list then local n=d.size();assert(n>0 and n%1==0);add('s',n);items(d.list(),n) end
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
  return out
end
function S.key(f,key)
  if key=='x' and state=='review' and review then state=review.old;review=nil;return false end
  if key=='r' and not quiet() then S.drain();draining=false end
  if not quiet() then print('Busy. Retry after cycle.');return false end
  if key=='r' and (state=='audit' or state=='running' and next(locks)) then
    if state=='audit' and not pcall(collect,f) then return stop('roster') end
    local v={old=state,rev=Policy.revision(f.pipes),scope=state=='audit' and ledger or locks}
    state,review='review',v
    local ok,data=pcall(scan,v.scope)
    if state~='review' or review~=v then return false end
    if ok and v.rev==Policy.revision(f.pipes) then
      v.data=data;print('Check physical stock, missing devices and prior ledger. C confirms reconciliation; X cancels.')
      return true
    end
    state,review=v.old,nil;print('Audit read failed. Still locked.')
  elseif key=='c' and state=='review' and review and review.data then
    local v=review;local ok,data=pcall(scan,v.scope)
    if state~='review' or review~=v then return false end
    for k,s in pairs(v.data) do if not ok or data[k]~=s then ok=false;break end end
    if ok and v.rev==Policy.revision(f.pipes) then
      local armed=arm();print(armed and 'Transport resumed.' or 'Marker failure. Stopped.');return armed
    end
    state,review=v.old,nil;print('Changed. Inspect again.')
  end
  return false
end
return S
