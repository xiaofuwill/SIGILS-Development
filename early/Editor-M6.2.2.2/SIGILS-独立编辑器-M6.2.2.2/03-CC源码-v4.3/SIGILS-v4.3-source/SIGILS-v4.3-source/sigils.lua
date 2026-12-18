local Controller = require('sigils.controller')
local Factory = require('sigils.factory')
local Pipe = require('sigils.pipe')
local WebSocket = require('sigils.websocket')
local Utils = require('sigils.utils')
local Logging = require('sigils.logging')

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

  -- Recover a save interrupted by power loss or a filesystem error.
  Factory.recoverFactory()

  -- try to load the factory
  local factoryPath = Utils.absolutePathTo('factory.json')
  local factoryJsonFile = io.open(factoryPath, 'r')
  local factory

  -- if there's no existing json file, generate a factory from detected peripherals
  if factoryJsonFile == nil then
    factory = Factory.autodetectFactory()
    Factory.saveFactory(factory)
    -- first successful startup: create the backup too
    Factory.backupFactory()
  else
    local factoryJson = factoryJsonFile:read('a')
    io.close(factoryJsonFile)

    -- Corrupt-file guard: never let a broken factory.json overwrite the last
    -- known-good backup. If the file is damaged (too small / invalid JSON),
    -- stop here so the backup survives for a manual restore.
    if not Factory.isFactoryHealthy(factoryPath) then
      print("")
      print("[SIGILS] =============================================")
      print("[SIGILS] factory.json is corrupt or structurally invalid.")
      print("[SIGILS] Backup factory.json.bak was NOT overwritten.")
      print("[SIGILS] Restore it with: fs.copy('factory.json.bak', 'factory.json')")
      print("[SIGILS] =============================================")
      error("[SIGILS] Refusing to start with a corrupt factory.json")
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
