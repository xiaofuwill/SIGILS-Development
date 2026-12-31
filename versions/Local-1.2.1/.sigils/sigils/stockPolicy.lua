-- Runtime only: never attach a latch or clock to a serializable pipe.
local Policy = {}
local states = setmetatable({}, {__mode='k'})
-- A commit may change graph membership while a batch is yielding on I/O.
local revisions = setmetatable({}, {__mode='k'})
function Policy.revision(pipes) return revisions[pipes] or 0 end
local keys = {'from','to','stockItem','refillBelow','refillTo','reserve','intervalTicks'}
local function same(a,b)
  for _,k in ipairs(keys) do if a[k] ~= b[k] then return false end end
  return true
end

function Policy.configured(p)
  return (p.refillBelow or 0) ~= 0 or (p.refillTo or 0) ~= 0 or
    (p.reserve or 0) ~= 0 or (p.intervalTicks or 0) ~= 0
end

-- Controller commits clone all pipes, even for a nickname or layout edit.
function Policy.commit(old, new)
  revisions[old] = Policy.revision(old) + 1
  for id,p in pairs(old) do
    local q = new[id]
    if states[p] and q and p.enabled ~= false and q.enabled ~= false and same(p,q) then
      states[q] = states[p]
    end
  end
end

function Policy.reset(pipe) states[pipe] = nil end
function Policy.start(pipe,time)
  local s = states[pipe]
  if not s or not same(s,pipe) then
    s = {filling=false}
    for _,k in ipairs(keys) do s[k] = pipe[k] end
    states[pipe] = s
  end
  if s.due and time + 1e-9 < s.due then return nil end
  s.due = time + (pipe.intervalTicks or 0) / 20
  return s
end

-- A nil budget means unlimited. Zero is an explicit stop, never unlimited.
function Policy.decide(p, filling, source, destination)
  local amount = (p.limit or 0)>0 and p.limit or nil
  local gap
  if (p.refillTo or 0)>0 then
    gap = p.refillTo - destination
    filling = gap>0 and (filling or destination < p.refillBelow)
    if not filling then return 0,false,'satisfied' end
    amount = math.min(amount or gap,gap)
  end
  if (p.reserve or 0)>0 then
    local free = source - p.reserve
    if free<=0 then return 0,filling,'reserved' end
    amount = math.min(amount or free,free)
  end
  return amount,filling,nil,gap
end
return Policy
           	    
