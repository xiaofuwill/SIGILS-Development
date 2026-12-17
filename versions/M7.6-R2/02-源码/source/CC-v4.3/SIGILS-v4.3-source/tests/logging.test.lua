-- Logger persistence/rotation tests with a minimal in-memory CC filesystem.
package.path = './SIGILS-v4.3-source/?.lua;./SIGILS-v4.3-source/?/init.lua;' .. package.path
unpack = unpack or table.unpack
local files = {}
local openCalls = {}
local failOpen = false
fs = {
  exists = function(path) return files[path] ~= nil end,
  isDir = function() return false end,
  getSize = function(path) return files[path] and #files[path] or 0 end,
  delete = function(path) files[path] = nil end,
  move = function(source, destination) files[destination] = files[source]; files[source] = nil end,
  open = function(path, mode)
    openCalls[#openCalls + 1] = mode
    if failOpen then return nil end
    if mode == 'a' then
      return {
        write = function(value) files[path] = (files[path] or '') .. value end,
        close = function() end,
      }
    end
    return nil
  end,
}
os = { epoch = function() return 1750000000000 end }
package.preload['sigils.utils'] = function() return { absolutePathTo = function(path) return path end } end

local Logging = require('sigils.logging')
local logger = Logging.LOGGER
logger:warn('request rejected', { reqId = 'req-7', type = 'PipeEdit', reason = 'invalid' })
assert(files['sigils-log.txt'] and #files['sigils-log.txt'] > 0, 'log file must be non-empty')
assert(string.find(files['sigils-log.txt'], 'reqId=req%-7'), 'structured reqId must be written')
for _, mode in ipairs(openCalls) do assert(mode ~= 'w', 'logger must never truncate the active log') end

-- Force enough bounded log batches to rotate while keeping each file <=64 KiB.
for batch = 1, 4 do
  for index = 1, 100 do logger:info(string.rep('x', 480) .. tostring(batch) .. ':' .. tostring(index)) end
  logger:flush()
end
assert(files['sigils-log.1.txt'] ~= nil, 'rotation should retain one previous generation')
assert(#files['sigils-log.txt'] <= 64 * 1024, 'active log must respect hard size cap')
assert(#files['sigils-log.1.txt'] <= 64 * 1024, 'rotated log must respect hard size cap')

-- Filesystem failures are isolated from the caller.
failOpen = true
local ok = pcall(function() logger:error('simulated log disk failure') end)
assert(ok, 'logging failure must not throw into controller')

-- LOG-01: the StartupGuard denial event must reach the file with both fields.
-- The failure test above disabled the writer, so start a fresh module instance
-- (fresh locals, same in-memory filesystem).
package.loaded['sigils.logging'] = nil
package.loaded['sigils.startupGuard'] = nil
failOpen = false
local FreshLogging = require('sigils.logging')
local freshLogger = FreshLogging.LOGGER
local StartupGuard = require('sigils.startupGuard')

-- Rotation may have moved earlier lines into the .1 generation, so search both.
local function allLogText ()
  return (files['sigils-log.1.txt'] or '') .. '\n' .. (files['sigils-log.txt'] or '')
end

StartupGuard.logRefusal()
freshLogger:flush()
local text = allLogText()
assert(string.find(text, StartupGuard.LOG_EVENT, 1, true),
  'denial event name must be written to the log file')
assert(string.find(text, 'reason=' .. StartupGuard.LOG_REASON, 1, true),
  'reason field must survive the whitelist')
assert(string.find(text, 'unicode_strings=unavailable', 1, true),
  'unicode_strings field must survive the whitelist')
assert(not string.find(text, 'nickname=', 1, true),
  'denial event must not carry factory content')

-- Unauthorised fields are still filtered (the whitelist itself is unchanged).
freshLogger:error('probe', { reason = 'kept', secret_field = 'must-not-appear' })
freshLogger:flush()
text = allLogText()
assert(string.find(text, 'reason=kept', 1, true), 'allowed field must be written')
assert(not string.find(text, 'must%-not%-appear'), 'unknown field value must be filtered out')
assert(not string.find(text, 'secret_field=', 1, true), 'unknown field name must be dropped')

-- A logger that cannot write must not raise out of the guard.
failOpen = true
local refusalOk = StartupGuard.logRefusal()
failOpen = false
assert(type(refusalOk) == 'boolean', 'logRefusal returns a status, never throws')

print('logging.test.lua: OK')
