-- A single cooperative semaphore shared by all live logistics peripheral calls.
-- Peripheral calls can yield while waiting on the server, so limiting only the
-- number of pipe coroutines does not provide a true global I/O concurrency cap.

local DEFAULT_MAX_CONCURRENT_CALLS = 16
local maxConcurrent = DEFAULT_MAX_CONCURRENT_CALLS
local active = 0
local waiters = {}
local nextWaiterId = 0

local function removeWaiter(target)
  for index, waiter in ipairs(waiters) do
    if waiter == target then
      table.remove(waiters, index)
      return true
    end
  end
  return false
end

local function release()
  local waiter = table.remove(waiters, 1)
  if waiter then
    -- Hand the existing permit directly to the next waiter.
    os.queueEvent(waiter.eventName)
  else
    active = active - 1
    if active < 0 then active = 0 end
  end
end

local function acquire()
  if active < maxConcurrent and #waiters == 0 then
    active = active + 1
    return
  end

  nextWaiterId = nextWaiterId + 1
  local waiter = {
    eventName = "sigils_pool_wake_" .. tostring(nextWaiterId),
  }
  table.insert(waiters, waiter)

  local ok, err = pcall(os.pullEvent, waiter.eventName)
  if not ok then
    -- A terminated waiter must not remain in the FIFO queue. If release had
    -- already handed the permit to it, pass that permit to the next waiter.
    if not removeWaiter(waiter) then
      release()
    end
    error(err, 0)
  end
  -- The permit was transferred to this waiter by release(); active is stable.
end

local function run(fn)
  assert(type(fn) == "function", "ConcurrencyPool.run expects a function")
  acquire()

  local results = table.pack(pcall(fn))
  release()

  if not results[1] then
    error(results[2], 0)
  end

  return table.unpack(results, 2, results.n)
end

local function getStats()
  return {
    active = active,
    queued = #waiters,
    limit = maxConcurrent,
  }
end

return {
  run = run,
  getStats = getStats,
  MAX_CONCURRENT_CALLS = DEFAULT_MAX_CONCURRENT_CALLS,
}
                                      	 	
