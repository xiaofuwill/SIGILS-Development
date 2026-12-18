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
    row = { from=pipe.from, to=pipe.to, unit=unit, state='idle', total=0, last=0,
      recent5=0, recent60=0 }
    rows[id] = row
  end
  return row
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
  local row = budget.stats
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
    local state = row and row.state or 'idle'
    if row then expire(row, time) end
    if pipe.enabled == false then state = 'disabled'
    elseif not from or not to then state = 'missing'
    elseif state == 'moving' and row.recent5 == 0 then state = 'idle' end
    result[id] = { state=state, unit=unit, total=row and row.total or 0,
      last=row and row.last or 0, ageMs=row and row.at and math.max(0, time - row.at) or -1,
      recent5=row and row.recent5 or 0, recent60=row and row.recent60 or 0 }
  end
  histories[factory] = live -- discard deleted routes in the same pass
  return result
end

return Monitor
