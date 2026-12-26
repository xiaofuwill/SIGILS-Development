local Safety = require('sigils.safety')
local Controller = require('sigils.controller')
local Factory = require('sigils.factory')
local Pipe = require('sigils.pipe')
local WebSocket = require('sigils.websocket')
local Utils = require('sigils.utils')
local Logging = require('sigils.logging')
local BatchValidation = require('sigils.batchValidation')
local StartupGuard = require('sigils.startupGuard')

local DEFAULT_SERVER_URL = 'ws://127.0.0.1:3285'

---Wait for the quit key (q) to be pressed, and quit gracefully
---@param wsContext table|boolean WebSocket context containing a websocket `ws` to close
local function waitForQuitKey (wsContext,factory,config)
  while true do
    local event, key, held = os.pullEvent('key')
    local k=keys.getName(key)
    if not held and (k=='r' or k=='c' or k=='x') then Safety.key(factory,k) end
    if not held and config.basinBatch==true and (k=='d' or k=='b') then
      Pipe.setDrain(k=='d')
      print(k=='d' and 'Basin: drain' or 'Basin: batch')
    end
    if k == 'q' then
      if not Safety.drain() or not Safety.close() then print('Not clean: audit required on restart.') end
      if wsContext.ws then wsContext.ws.close() end
      -- there's no canonical exit function, so we just raise an error to stop
      error("Program quit successfully. Thank you for using SIGILS!")
    end
  end
end

---Read the SIGILS config file into a table. If it doesn't exist, the default
---config is copied to the expected location
---@return table config SIGILS configuration
local function getConfig ()
  local config = io.open(Utils.absolutePathTo('sigils-config-v2.json'), 'r')

  if config == nil then
    fs.copy(
      Utils.absolutePathTo('.sigils/sigils/sigils-config.dist.json'),
      Utils.absolutePathTo('sigils-config-v2.json')
    )
    config = io.open(Utils.absolutePathTo('sigils-config-v2.json'), 'r')
  end

  if config then
    config = config:read('a')
  else
    error("Failed to read config file!")
  end

  return textutils.unserializeJSON(config)
end

local function init ()
  print("Welcome to SIGILS M8.4 ATLAS V2! Press Q to stop all pipes and quit.\n")

  local config = getConfig()
  Logging.LOGGER:setLevel(config.logLevel or Logging.LEVELS.ERROR)

  -- Probe once whether this CC:T build can persist non-ASCII text. When it
  -- cannot, the request validator rejects such nicknames instead of letting
  -- serializeJSON escape them byte by byte and corrupt factory-v2.json.
  local unicodeOk = Utils.supportsUnicodeStrings()
  BatchValidation.setUnicodeSupported(unicodeOk)
  if not unicodeOk then
    print('[SIGILS] This CC:T version cannot store non-ASCII nicknames; they will be rejected.')
    Logging.LOGGER:warn('unicode_strings unavailable; non-ASCII nicknames will be rejected')
  end

  -- Recover a save interrupted by power loss or a filesystem error.
  local recoveryOk, recovery = pcall(Factory.recoverFactory)
  if not recoveryOk then
    print('[SIGILS] Factory recovery raised an error: ' .. tostring(recovery))
    Logging.LOGGER:error('Factory recovery raised an error', { error = tostring(recovery) })
    Logging.LOGGER:flush()
    error('[SIGILS] Factory recovery failed: ' .. tostring(recovery))
  end
  if recovery.status == 'failed' or recovery.status == 'no-candidates' then
    print('[SIGILS] Factory recovery stopped: ' .. tostring(recovery.reason))
    print('[SIGILS] No empty Factory will be generated. Preserve files and inspect the recovery archives.')
    Logging.LOGGER:error('Factory recovery stopped; startup halted', {
      status = tostring(recovery.status),
      reason = tostring(recovery.reason),
    })
    Logging.LOGGER:flush()
    error('[SIGILS] Factory recovery failed; refusing to start')
  end
  if recovery.recovered then
    Logging.LOGGER:warn('factory-v2.json corrupt or missing; recovery started', {
      status = tostring(recovery.status),
      source = tostring(recovery.source),
    })
    print('[SIGILS] factory-v2.json was corrupt or missing; recovery completed.')
    print('[SIGILS]   source: ' .. tostring(recovery.source))
    Logging.LOGGER:info('Factory recovered from candidate', { source = tostring(recovery.source) })
    if recovery.archives.live then
      print('[SIGILS]   corrupt archive: ' .. recovery.archives.live)
      Logging.LOGGER:info('Corrupt factory file archived', { path = recovery.archives.live })
    end
    if recovery.archives.source then
      print('[SIGILS]   recovery-source archive: ' .. recovery.archives.source)
      Logging.LOGGER:info('Recovery source archived', { path = recovery.archives.source })
    end
    Logging.LOGGER:flush()
  end
  if recovery.archives.backup then
    print('[SIGILS]   corrupt-backup archive: ' .. recovery.archives.backup)
    Logging.LOGGER:info('Corrupt backup file archived', { path = recovery.archives.backup })
  end

  local factory
  if recovery.status == 'first-run' then
    -- Only the V2 namespace determines first run. Never import older saves.
    -- Real ATLAS: enumerate only. A PeriphAdd request registers each chosen device.
    factory = { machines={}, groups={}, pipes={}, distributions={}, missing={}, available={} }
    Factory.updateWithPeriphChanges(factory)
  else
    local loaded, value = pcall(Factory.loadFactory)
    if not loaded then
      print('[SIGILS] Cannot read factory-v2.json after recovery. No data was overwritten by startup.')
      Logging.LOGGER:error('Invalid factory-v2.json after recovery; refusing to start')
      Logging.LOGGER:flush()
      error('[SIGILS] Refusing to start with a corrupt factory-v2.json')
    end
    factory = value
    Factory.updateWithPeriphChanges(factory)
  end
  StartupGuard.saveOrHalt(Factory.saveFactory, factory)
  Factory.backupFactory()
  if config.nativeSlotRanges == true then require('sigils.slotRuntime').compact(factory) end

  Safety.boot(factory,recovery.recovered)
  print('B15-B star fairness: '..(config.starFair == true and 'ON' or 'OFF'))
  Pipe.setDrain(false)
  print('B15-D depot pace: '..(config.depotPace==true and 'ON' or 'OFF'))
  print(config.basinBatch==true and 'Basin: batch (D drain, B batch)' or 'Basin: immediate')
  local status = Safety.snapshot()
  if status.state == 'audit' then
    print('Audit scope: '..status.count..' devices. Check independent ledger.')
    if status.count == 0 then print('Empty scope: R/C will NOT count stock.') end
  end
  print('Safety: R inspect, C confirm after manual reconciliation, X cancel.')
  -- When attachSession is called, the wsContext updates wsContext.ws with a
  -- CC WebSocket handle.
  -- If the socket dies and it successfully reconnects, the ws will be replaced.
  -- Basically the point of this context is to be able to pass the socket handle
  -- by reference to other coroutines that use it
  local wsContext = {
    nativeSlotRanges = config.nativeSlotRanges == true,
    wsUrl = config.server or DEFAULT_SERVER_URL,
    ws = nil,
    reconnectToken = nil,
    sessionId = string,
  }

  parallel.waitForAll(
    function () WebSocket.doWebSocket(wsContext) end,
    function () Controller.listenForCcpipesEvents(wsContext, factory) end,
    function () require('sigils.monitor').listen(wsContext, factory) end,
    function () Pipe.processAllPipesForever(factory, config.minCycleInterval, config.starFair == true, config) end,
    function () waitForQuitKey(wsContext,factory,config) end,
    function () while true do os.sleep(0.05) end end -- forces the OS not to lock up
  )
end

-- ============================================================================
-- Watchdog: Auto-restart on crash
-- When chunk loading/unloading causes a crash, automatically restart after 3s.
-- Press Q at any time to stop cleanly (the watchdog detects "quit successfully").
-- ============================================================================

local RESTART_DELAY = 3        -- seconds to wait before restarting
local MAX_RESTARTS = 100       -- safety valve: stop after this many restarts

local function runWithWatchdog()
  local restartCount = 0

  while true do
    if restartCount >= MAX_RESTARTS then
      print("\n[SIGILS] Reached max restart limit (" .. MAX_RESTARTS .. "). Giving up to prevent crash loop.")
      print("[SIGILS] Please check your setup and restart the computer manually.")
      return
    end

    local ok, err = pcall(init)
    local errMsg = tostring(err or "")

    -- User pressed Q: exit cleanly, no restart
    if string.find(errMsg, "quit successfully") then
      return
    end

    -- Recovery and serialisation failures are deterministic disk-state
    -- failures, not transient peripheral/chunk crashes. Stop instead of
    -- retrying the same bad state 100 times.
    if not ok and StartupGuard.isDeterministic(errMsg) then
      print("\n[SIGILS] Startup halted because a safe Factory state could not be established.")
      print("[SIGILS] Inspect the recovery archives and repair the disk state before restarting.")
      return
    end

    if not ok then
      restartCount = restartCount + 1
      print("\n[SIGILS] ============================================")
      print("[SIGILS] Crash detected! (" .. restartCount .. "/" .. MAX_RESTARTS .. ")")
      print("[SIGILS] Error: " .. errMsg)
      print("[SIGILS] Restarting in " .. RESTART_DELAY .. " seconds...")
      print("[SIGILS] (This is normal when chunks load/unload)")
      print("[SIGILS] ============================================\n")

      -- Share the bounded logger; never append an unbounded second crash log.
      pcall(Logging.LOGGER.error,Logging.LOGGER,'Watchdog crash',{index=restartCount,reason=errMsg})

      os.sleep(RESTART_DELAY)
    end
  end
end

runWithWatchdog()
