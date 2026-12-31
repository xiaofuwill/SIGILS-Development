local Safety = require('sigils.safety')
local Controller = require('sigils.controller')
local Factory = require('sigils.factory')
local Pipe = require('sigils.pipe')
local WebSocket = require('sigils.websocket')
local Utils = require('sigils.utils')
local Logging = require('sigils.logging')
local BatchValidation = require('sigils.batchValidation')
local StartupGuard = require('sigils.startupGuard')

local DEFAULT_SERVER_URL = 'ws://127.0.0.1:3286'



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
if not Safety.drain() or not Safety.close() then print('Stopped without a clean marker.') end
if wsContext.ws then wsContext.ws.close() end

error("Program quit successfully. Thank you for using SIGILS!")
end
end
end




-- Require a fresh CC installation. Do not let legacy Atlas or unrelated data be overwritten.
if shell.dir()~='' and shell.dir()~='/' then printError('Run /sigils from the CC root.');return end
local function guardLocal()
  if fs.exists('/transport-v1.tmp') then return false end
  if fs.exists('/transport-v1') then
    local f=fs.open('/transport-v1','r');if not f then return false end
    local body=f.readAll();f.close()
    if not (type(body)=='string' and body:match('^L1[OCU]')) then return false end
    local ok=Safety.verifyLocalMarker(body)
    if not ok or (not fs.exists('/factory-v2.json') and not fs.exists('/factory-v2.json.bak')) then return false end
    return true
  end
  for _,n in ipairs(fs.list('/')) do
    if n:match('^factory%-v%d+%.json') or n=='factory.json' then return false end
  end
  return true
end
if not guardLocal() then
  printError('Local release: old or interrupted factory detected. Preserve all files. Use a new computer or restore a matching backup.')
  return false
end
local function getConfig()
  local path=Utils.absolutePathTo('sigils-config-v2.json')
  if not fs.exists(path) then fs.copy('/.sigils/sigils/sigils-config.dist.json',path) end
  local f=assert(fs.open(path,'r'),'Cannot read sigils-config-v2.json')
  local raw=f.readAll();f.close()
  local ok,cfg=pcall(textutils.unserializeJSON,raw)
  if not ok or type(cfg)~='table' then error('Invalid JSON in sigils-config-v2.json',0) end
  local url=cfg.server or DEFAULT_SERVER_URL
  if type(url)~='string' or not url:match('^ws://[%d%.]+:3286/?$') then error('Check server in sigils-config-v2.json. Use ws://<Windows IPv4>:3286',0) end
  if cfg.minCycleInterval==nil then cfg.minCycleInterval=0.025 end
  if type(cfg.minCycleInterval)~='number' or cfg.minCycleInterval<0 then error('Invalid minCycleInterval in sigils-config-v2.json',0) end
  return cfg
end
local configured,settings=pcall(getConfig)
if not configured then printError(tostring(settings));return false end
local function init ()
print("SIGILS Local V2. Press Q to stop all pipes and quit.\n")

local config = settings
Logging.LOGGER:setLevel(config.logLevel or Logging.LEVELS.ERROR)




local unicodeOk = Utils.supportsUnicodeStrings()
BatchValidation.setUnicodeSupported(unicodeOk)
if not unicodeOk then
print('[SIGILS] This CC:T version cannot store non-ASCII nicknames; they will be rejected.')
Logging.LOGGER:warn('unicode_strings unavailable; non-ASCII nicknames will be rejected')
end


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
Pipe.setDrain(false)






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
function () Safety.recover(factory) end,
function () if Safety.watch then Safety.watch(factory) end end,
function () while true do os.sleep(0.05) end end -- forces the OS not to lock up
)
end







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


if string.find(errMsg, "quit successfully") then
return
end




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


pcall(Logging.LOGGER.error,Logging.LOGGER,'Watchdog crash',{index=restartCount,reason=errMsg})

os.sleep(RESTART_DELAY)
end
end
end

runWithWatchdog()
                                                                                             	 
