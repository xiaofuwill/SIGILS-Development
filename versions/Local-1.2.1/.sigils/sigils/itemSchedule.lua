-- Runtime-only state. Neither the physical snapshot nor a latch lives on a pipe.
local Monitor = require('sigils.pipeMonitor')
local Policy = require('sigils.stockPolicy')
local Rules = require('sigils.stockRules')
local Schedule = {}
local states = setmetatable({}, {__mode='k'})
local function now()
  return os.epoch and os.epoch('utc') or math.floor(os.clock()*1000)
end

local compare = {
  lt=function(a,b) return a<b end, le=function(a,b) return a<=b end,
  eq=function(a,b) return a==b end, ne=function(a,b) return a~=b end,
  ge=function(a,b) return a>=b end, gt=function(a,b) return a>b end,
}
-- nil map = unreadable; absent ID in a known map = zero. A decisive
-- true (any) / false (all) wins over unknown, regardless of order.
function Schedule.evaluate(rule, source, target)
  local checks, unknown, decisive = {}, false, false
  local all = rule.match=='all'
  for i,cond in ipairs(rule.conditions) do
    local counts = source
    if cond.side=='target' then counts=target end
    local value, result
    if counts then
      value=counts[cond.itemId] or 0
      result=compare[cond.op](value,cond.value)
      if result~=all then decisive=true end
    else unknown=true end
    checks[i]={index=i,value=value,result=result==nil and 'unknown' or tostring(result)}
  end
  if #checks==0 then return true end
  if decisive then return not all,checks end
  if unknown then return nil,checks end
  return all,checks
end

local function unchanged(a,b)
  if a.enabled~=b.enabled or a.refillBelow~=b.refillBelow or a.refillTo~=b.refillTo
      or a.reserve~=b.reserve or a.match~=b.match or #a.conditions~=#b.conditions then return false end
  for i,x in ipairs(a.conditions) do
    local y=b.conditions[i]
    if x.side~=y.side or x.itemId~=y.itemId or x.op~=y.op or x.value~=y.value then return false end
  end
  return true
end

-- Layout edits also replace the pipe tables. Carry over unchanged rows by
-- registry ID, not array index. An outstanding receipt may still arrive.
function Schedule.commit(old,new)
  for id,p in pairs(old) do
    local q,s=new[id],states[p]
    if s and q and q.itemRules and p.from==q.from and p.to==q.to then
      local nextState={rows={},cursor=s.cursor}
      local enabled=p.enabled~=false and q.enabled~=false
      if enabled and p.intervalTicks==q.intervalTicks then nextState.due=s.due end
      local previous={}
      for _,r in ipairs(p.itemRules) do previous[r.itemId]=r end
      for _,r in ipairs(q.itemRules) do
        local row=s.rows[r.itemId]
        if row and previous[r.itemId] and unchanged(previous[r.itemId],r) then
          if enabled then nextState.rows[r.itemId]=row
          else nextState.rows[r.itemId]={counter=row.counter} end
        end
      end
      states[q]=nextState
    end
  end
end

local function annotate(s,r,reason)
  local row=s.rows[r.itemId]
  if not row then row={counter=Monitor.counter()}; s.rows[r.itemId]=row end
  row.observation={reason=r.enabled and reason or 'disabled',atMs=now()}
  return row,row.observation
end
local function markAll(s,pipe,reason)
  for _,r in ipairs(pipe.itemRules) do annotate(s,r,reason) end
end

local function decide(row,r,tx,remaining)
  local obs=row.observation
  local id=r.itemId
  obs.source,obs.target=tx.source[id] or 0,tx.target[id] or 0
  obs.available=math.min(tx.available[id] or 0,math.max(0,obs.source-r.reserve))
  local allowed,checks=Schedule.evaluate(r,tx.source,tx.target)
  obs.checks=checks
  local amount,filling,reason,gap=Policy.decide(r,row.filling,obs.source,obs.target)
  row.filling=filling
  if allowed==nil then return 0,'unknown' end
  if not allowed then return 0,'condition' end
  if reason then return 0,reason end
  if obs.source==0 then return 0,'empty' end
  if obs.available==0 then return 0,'filtered' end
  if remaining==0 then return 0,'pipeLimit' end
  return math.min(amount or math.huge,obs.available,remaining),nil,gap
end

-- Group dispatch and solo dispatch use the same per-pipe latches, row
-- counters and clock, including across a membership change.
function Schedule.state(p)
  local s=states[p] or {rows={}}
  states[p]=s
  return s
end
function Schedule.start(s,p,time)
  s.waiting=s.due~=nil and time+1e-9<s.due
  if s.waiting then return false end
  s.due=time+(p.intervalTicks or 0)/20
  return true
end
Schedule.annotate=annotate
Schedule.decide=decide

local statesForPipe={condition='waiting',unknown='error',pipeLimit='waiting',pushLimit='waiting',
  interval='waiting',disabled='idle',partial='moving'}
local function execute(factory,id,p,info,active,s,budget)
  local rules,time=p.itemRules,os.clock()
  local anyEnabled=false
  for _,r in ipairs(rules) do if r.enabled then anyEnabled=true; break end end
  if not anyEnabled then
    markAll(s,p,'disabled')
    Monitor.note(budget,'idle')
    return
  end
  if not Schedule.start(s,p,time) then
    Monitor.note(budget,'waiting')
    return
  end
  local tx,err=require('sigils.itemTransport').prepare(factory,id,p,info,active,budget.stats)
  if not tx then
    markAll(s,p,err or 'error')
    Monitor.note(budget,err or 'error')
    return
  end
  local first,start,stop=nil,1,nil
  for i,r in ipairs(rules) do if r.itemId==s.cursor then start=i end end
  local remaining=(p.limit or 0)>0 and p.limit or math.huge
  for offset=0,#rules-1 do
    if not active() then return end
    local i=(start+offset-1)%#rules+1
    local r=rules[i]
    local row,obs=annotate(s,r,stop or 'idle')
    if r.enabled and not stop then
      local amount,reason,gap=decide(row,r,tx,remaining)
      -- A read-only sample may arrive while pushItems is yielding. Do not
      -- advertise a positive receipt until it has actually returned.
      obs.reason=reason or 'pending'
      if amount>0 then
        local moved,failure=tx.send(r.itemId,amount)
        if moved>0 then
          Monitor.moved(row.counter,moved)
          remaining=remaining-moved
          first=first or i
          if gap==moved then row.filling=false end
        end
        if failure=='error' or failure=='pushLimit' then stop=failure end
        obs.reason=stop or (moved==0 and 'blocked' or moved<amount and 'partial' or 'moving')
      end
    end
    Monitor.note(budget,statesForPipe[obs.reason] or obs.reason)
  end
  s.cursor=rules[(first or start)%#rules+1].itemId
end

function Schedule.run(factory,id,p,info,current)
  local s=Schedule.state(p)
  local budget={stats=Monitor.begin(factory,id,p,'item')}
  local function active() return current() and factory.pipes[id]==p and p.enabled~=false end
  if not active() then return end
  local ok,err=pcall(function()
    assert(Rules.validate(p))
    execute(factory,id,p,info,active,s,budget)
  end)
  if not ok then
    Monitor.note(budget,'error')
    if active() and type(p.itemRules)=='table' then pcall(markAll,s,p,'error') end
    return false,err
  end
  return true
end

-- On-demand only: no physical reads, latch evaluation, cursor or due changes.
function Schedule.detail(p,r,paused)
  local s=states[p]
  local row=s and s.rows[r.itemId]
  local obs=row and row.observation or {}
  local detail={itemId=r.itemId,reason=obs.reason or 'idle',atMs=obs.atMs,source=obs.source,
    target=obs.target,available=obs.available,checks=obs.checks,total=0,recent5=0,recent60=0}
  if row then detail.total,detail.recent5,detail.recent60=Monitor.totals(row.counter) end
  if not r.enabled or p.enabled==false then detail.reason='disabled'
  elseif paused then detail.reason='paused'
  elseif s and s.waiting then detail.reason='interval' end
  return detail
end
function Schedule.snapshot(factory,id)
  local p=factory.pipes[id]
  if not p or not p.itemRules then return nil end
  local rows,paused={},false
  for _,g in pairs(factory.distributions or {}) do
    if not g.enabled then
      for _,m in ipairs(g.members) do if m.pipeId==id then paused=true; break end end
    end
  end
  for i,r in ipairs(p.itemRules) do rows[i]=Schedule.detail(p,r,paused) end
  return {pipeId=id,sampledAtMs=now(),rows=rows}
end
return Schedule
        		  
