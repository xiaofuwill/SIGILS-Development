local Controller = require('sigils.controller')
local Factory = require('sigils.factory')
local Pipe = require('sigils.pipe')
local WebSocket = require('sigils.websocket')
local Utils = require('sigils.utils')
local Logging = require('sigils.logging')
local BatchValidation = require('sigils.batchValidation')

local DEFAULT_SERVER_URL = 'wss://sigils.fredchan.org'

---Wait for the quit key (q) to be pressed, and quit gracefully
---@param wsContext table|boolean WebSocket context containing a websocket `ws` to close
local function waitForQuitKey (wsContext)
  while true do
    local event, key = os.pullEvent('key')
    if keys.getName(key) == 'q' then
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
  local config = io.open(Utils.absolutePathTo('sigils-config.json'), 'r')

  if config == nil then
    fs.copy(
      Utils.absolutePathTo('.sigils/sigils/sigils-config.dist.json'),
      Utils.absolutePathTo('sigils-config.json')
    )
    config = io.open(Utils.absolutePathTo('sigils-config.json'), 'r')
  end

  if config then
    config = config:read('a')
  else
    error("Failed to read config file!")
  end

  return textutils.unserializeJSON(config)
end

local function init ()
  print("Welcome to SIGILS V4.3 Create Package Transport! Press Q to stop all pipes and quit.\n")

  local config = getConfig()
  Logging.LOGGER:setLevel(config.logLevel or Logging.LEVELS.ERROR)

  -- Probe once whether this CC:T build can persist non-ASCII text. When it
  -- cannot, the request validator rejects such nicknames instead of letting
  -- serializeJSON escape them byte by byte and corrupt factory.json.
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
    Logging.LOGGER:warn('factory.json corrupt or missing; recovery started', {
      status = tostring(recovery.status),
      source = tostring(recovery.source),
    })
    print('[SIGILS] factory.json was corrupt or missing; recovery completed.')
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

  -- try to load the factory
  local factoryPath = Utils.absolutePathTo('factory.json')
  local factoryJsonFile = io.open(factoryPath, 'r')
  local factory

  -- if there's no existing json file, generate a factory from detected peripherals
  if factoryJsonFile == nil then
    if recovery.status ~= 'first-run' then
      error('[SIGILS] factory.json is missing after recovery; refusing to generate an empty Factory')
    end
    factory = Factory.autodetectFactory()
    Factory.saveFactory(factory)
    -- first successful startup: create the backup too
    Factory.backupFactory()
  else
    local factoryJson = factoryJsonFile:read('a')
    io.close(factoryJsonFile)

    -- Defensive post-recovery guard: startup must never deserialize a file that
    -- failed the same health check used by recoverFactory().
    if not Factory.isFactoryHealthy(factoryPath) then
      print("")
      print("[SIGILS] =============================================")
      print("[SIGILS] factory.json is still corrupt after recovery.")
      print("[SIGILS] No Factory data will be overwritten by startup.")
      print("[SIGILS] Inspect factory.json.corrupt-* and factory.json.recovered-from-* archives.")
      print("[SIGILS] =============================================")
      Logging.LOGGER:error('factory.json is still corrupt after recovery; refusing to start')
      Logging.LOGGER:flush()
      error("[SIGILS] Refusing to start with a corrupt factory.json")
    end
    if recovery.recovered then
      Logging.LOGGER:info('Factory recovery verified healthy', { source = tostring(recovery.source) })
    end

    factory = textutils.unserializeJSON(factoryJson)

    Factory.updateWithPeriphChanges(factory)
    Factory.saveFactory(factory)

    -- startup succeeded once: refresh the single backup
    Factory.backupFactory()
  end

  -- When attachSession is called, the wsContext updates wsContext.ws with a
  -- CC WebSocket handle.
  -- If the socket dies and it successfully reconnects, the ws will be replaced.
  -- Basically the point of this context is to be able to pass the socket handle
  -- by reference to other coroutines that use it
  local wsContext = {
    wsUrl = config.server or DEFAULT_SERVER_URL,
    ws = nil,
    reconnectToken = nil,
    sessionId = string,
  }

  parallel.waitForAll(
    function () WebSocket.doWebSocket(wsContext) end,
    function () Controller.listenForCcpipesEvents(wsContext, factory) end,
    function () Pipe.processAllPipesForever(factory, config.minCycleInterval) end,
    function () waitForQuitKey(wsContext) end,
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

    -- Recovery failures are deterministic disk-state failures, not transient
    -- peripheral/chunk crashes. Stop instead of retrying the same bad state 100 times.
    if not ok and (string.find(errMsg, "Factory recovery failed") or
       string.find(errMsg, "factory.json is missing after recovery") or
       string.find(errMsg, "Refusing to start with a corrupt factory.json")) then
      print("\n[SIGILS] Startup halted because Factory recovery could not establish a safe state.")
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

      -- Write crash log to file for debugging
      local crashLog = io.open(Utils.absolutePathTo('sigils-crash.log'), 'a')
      if crashLog then
        crashLog:write(os.date("%Y-%m-%d %H:%M:%S") .. " - Crash #" .. restartCount .. ": " .. errMsg .. "\n")
        crashLog:close()
      end

      os.sleep(RESTART_DELAY)
    end
  end
end

runWithWatchdog()
