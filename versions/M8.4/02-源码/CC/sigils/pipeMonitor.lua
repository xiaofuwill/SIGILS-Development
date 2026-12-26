-- Runtime-only observations. Controller commits replace even unchanged pipe
-- tables, so keep counters by factory and pipe ID, never on saved records.
local Monitor = {}
local histories = setmetatable({}, { __mode = 'k' })
local priority = { satisfied=2, reserved=2, waiting=2, empty=1, idle=2, filtered=3, blocked=4, error=5, missing=6, moving=7 }

local function now()
  return os.epoch and os.epoch('utc') or math.floor(os.clock() * 1000)
end

local function sameRoute(row, pipe)
  return row and row.from == pipe.from and row.to == pipe.to
end

function Monitor.begin(factory, id, pipe, unit, missingEndpoint)
  local rows = histories[factory]
  if not rows then rows = {}; histories[factory] = rows end
  local row = rows[id]
  -- A missing packager cannot be classified by the endpoint detector.
  if missingEndpoint and sameRoute(row, pipe) and row.unit == 'package' and unit == 'item' then unit = row.unit end
  if not sameRoute(row, pipe) or row.unit ~= unit then
    row = { from=pipe.from, to=pipe.to, unit=unit, total=0, last=0,
      recent5=0, recent60=0, devices={}, count=0 }
    if factory.pipes[id] == pipe then rows[id] = row end
  end
  -- Budgets can outlive a commit. Share only receipt history, never the
  -- state/needs a late callback writes into. Retain one prior dispatch.
  local stats = row.current
  if not stats or stats.pipe ~= pipe then
    stats = {history=row, pipe=pipe, state='idle'}
    if factory.pipes[id] == pipe then
      row.previous, row.current = row.current, stats
    end
  end
  stats.dispatchedAt, stats.feedResult = now(), nil
  return stats
end

function Monitor.finish(budget)
  if not budget.outcome and budget.stats then budget.stats.state = 'idle' end
end

-- One budget spans chunks, destinations and fast -> full fallback. Keep the
-- strongest evidence in this round, not whichever coroutine finished last.
function Monitor.note(budget, state)
  if not budget or not budget.stats then return end
  if not budget.outcome or priority[state] > priority[budget.outcome] then
    budget.outcome = state
    budget.stats.state = state
  end
end

-- Two cursors share one time-ordered queue, coalescing calls in the same ms.
-- Each event leaves each window exactly once; no per-sample history scan.
local function expire(row, time)
  while row.five and time - row.five.at >= 5000 do
    row.recent5 = row.recent5 - row.five.amount
    row.five = row.five.next
  end
  while row.sixty and time - row.sixty.at >= 60000 do
    row.recent60 = row.recent60 - row.sixty.amount
    row.sixty = row.sixty.next
  end
  if not row.sixty then row.tail = nil end
end

-- Called only after the transport validated the actual peripheral return.
function Monitor.moved(budget, amount)
  if not budget or not budget.stats then return end
  if amount == 0 then return Monitor.note(budget, 'blocked') end
  local row = budget.stats.history or budget.stats -- distribution counter
  local time = math.max(now(), row.at or 0)
  expire(row, time)
  if not row.tail or row.tail.at ~= time then
    local event = { at=time, amount=0 }
    if row.tail then row.tail.next = event end
    row.tail = event
    row.five = row.five or event
    row.sixty = row.sixty or event
  end
  row.tail.amount = row.tail.amount + amount
  row.recent5 = row.recent5 + amount
  row.recent60 = row.recent60 + amount
  row.total, row.last, row.at = row.total + amount, amount, time
  Monitor.note(budget, 'moving')
end

-- Distribution histories share the exact same expiry/receipt semantics.
function Monitor.counter()
  return {stats={total=0, recent5=0, recent60=0}}
end

-- Sparse counters, not a second movement log. The V2 factory has at most
-- 131072 slots. Never let old group edits grow the map beyond that bound.
local function device(row,id)
  local d=row.devices[id]
  if not d and row.count<131072 then
    d={sent=0,received=0,refused=0}
    row.devices[id],row.count=d,row.count+1
  end
  return d
end

-- Transport still records the pipe total via moved, exactly once.
function Monitor.receipt(budget,sourceId,destId,amount)
  local row=budget and budget.stats and budget.stats.history
  if not row or not sourceId or not destId then return end
  -- A stale issued push may return before the transport annotates feedResult.
  local invalid = type(amount)~='number' or amount<0 or amount%1~=0
  if invalid then budget.stats.uncertain=true end
  local dst=device(row,destId)
  if not dst then return end
  if invalid then dst.unknown=true; return end
  dst.unknown=nil
  if amount==0 then dst.refused=dst.refused+1; return end
  local src,t=device(row,sourceId),now()
  if src then src.sent,src.at=src.sent+amount,t end
  dst.received,dst.at=dst.received+amount,t
end

function Monitor.need(budget,destId,itemId,needed)
  local row=budget and budget.stats
  if not row or not destId then return end
  if needed==0 then
    if row.needs then row.needs[destId]=nil end
  elseif type(needed)=='number' and needed>0 and needed%1==0 and device(row.history,destId) then
    row.needs=row.needs or {}
    row.needs[destId]={missingItem=itemId,needed=needed}
  end
end

-- Source then target in configured order, including silent/offline devices.
-- Walk compact slot runs, not their expanded slots or physical inventories.
function Monitor.devices(factory,pipeId,offset)
  local pipe=assert(factory.pipes[pipeId])
  local row=histories[factory] and histories[factory][pipeId]
  if not sameRoute(row,pipe) then row=nil end
  local data=row and row.devices or {}
  local stats=row and row.current
  local needs=stats and stats.pipe==pipe and stats.needs or nil
  local out={pipeId=pipeId,offset=offset or 0,total=0,online=0,recent=0,rejected=0,rows={}}
  local seen,missing,time={},factory.missing or {},now()
  local blocks=require('sigils.slotRuntime').blocks
  local function add(group)
    for _,slot in blocks(group.slots) do
      local id=slot.periphId
      if not seen[id] then
        seen[id]=true
        local d=data[id]
        local age=d and d.at and math.max(0,time-d.at) or -1
        if not missing[id] then out.online=out.online+1 end
        if age>=0 and age<60000 then out.recent=out.recent+1 end
        if d and d.refused>0 then out.rejected=out.rejected+1 end
        out.total=out.total+1
        if out.total>out.offset and #out.rows<16 then
          d=d or {}
          local need=needs and needs[id]
          out.rows[#out.rows+1]={id=id,online=not missing[id],ageMs=age,
            sent=d.sent or 0,received=d.received or 0,refused=d.refused or 0,
            unknown=d.unknown,missingItem=need and need.missingItem,needed=need and need.needed}
        end
      end
    end
  end
  add(factory.groups[pipe.from]); add(factory.groups[pipe.to])
  for id in pairs(data) do
    if not seen[id] then
      data[id],row.count=nil,row.count-1
      if stats and stats.needs then stats.needs[id]=nil end
    end
  end
  if #out.rows==0 and textutils then out.rows=textutils.empty_json_array or out.rows end
  return out
end

function Monitor.totals(counter)
  local row = counter.stats
  expire(row, now())
  return row.total, row.recent5, row.recent60
end

function Monitor.snapshot(factory)
  local rows, result, time = histories[factory] or {}, {}, now()
  local pipes, groups = factory.pipes, factory.groups
  local live = {}
  for id, pipe in pairs(pipes) do
    local from, to = groups[pipe.from], groups[pipe.to]
    local row = rows[id]
    if not sameRoute(row, pipe) or (from and (not not from.fluid) ~= (row.unit == 'fluid')) then row = nil end
    live[id] = row
    local unit = row and row.unit or (from and from.fluid and 'fluid' or 'item')
    local latest = row and row.current
    local current = latest and latest.pipe == pipe and latest or nil
    local prior = latest
    if current then prior = row.previous end
    local state = current and current.state or 'idle'
    if row then expire(row, time) end
    if pipe.enabled == false then state = 'disabled'
    elseif not from or not to then state = 'missing'
    elseif state == 'moving' and row.recent5 == 0 then state = 'idle' end
    local dispatchAgeMs, feedResult
    if state ~= 'disabled' and state ~= 'missing' then
      if current then
        dispatchAgeMs, feedResult = math.max(0, time - current.dispatchedAt), current.feedResult
      else
        dispatchAgeMs = -1
      end
    end
    result[id] = { state=state, unit=unit, total=row and row.total or 0,
      dispatchAgeMs=dispatchAgeMs, feedResult=feedResult,
      previousState=prior and prior.state or nil,
      previousFeedResult=prior and (prior.uncertain or prior.feedResult=='unknown') and 'unknown' or nil,
      held=dispatchAgeMs and dispatchAgeMs>=0 and current.held or nil,
      paced=dispatchAgeMs and dispatchAgeMs>=0 and current.paced or nil,
      starRank=dispatchAgeMs and dispatchAgeMs>=0 and current.starRank or nil,
      last=row and row.last or 0, ageMs=row and row.at and math.max(0, time - row.at) or -1,
      recent5=row and row.recent5 or 0, recent60=row and row.recent60 or 0 }
  end
  histories[factory] = live -- discard deleted routes in the same pass
  return result
end

return Monitor
