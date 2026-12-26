-- Startup guards for save failures that must stop the computer instead of
-- letting the watchdog restart it a hundred times.
--
-- Two failure classes exist:
--   * deterministic: retrying cannot help (corrupt factory, missing factory,
--     non-ASCII factory on a runtime that cannot serialise it safely);
--   * transient: disk full, peripheral hiccups, ... (keep today's behaviour and
--     let the watchdog retry).
--
-- Only the deterministic class is added here; every other error is re-raised
-- untouched so the existing restart semantics stay exactly as they were.

local Utils = require('sigils.utils')

local StartupGuard = {}

StartupGuard.HALT_PREFIX = '[SIGILS] Refusing to start'

---Printed after the banner; also the error message so the watchdog can match it.
StartupGuard.NONASCII_FACTORY_MESSAGE = StartupGuard.HALT_PREFIX
  .. ': factory-v2.json contains non-ASCII text, which this CC:T version cannot '
  .. 'serialise safely (unicode_strings needs 1.106.0 or newer)'

local BANNER = {
  '[SIGILS] ==================================================',
  '[SIGILS] factory-v2.json contains non-ASCII text.',
  '[SIGILS] This CC:T version would corrupt it on save',
  '[SIGILS] (unicode_strings needs 1.106.0 or newer).',
  '[SIGILS] Nothing was written: the file is unchanged.',
  '[SIGILS] Restore an ASCII-only backup, or upgrade CC:Tweaked.',
  '[SIGILS] ==================================================',
}

---Structured log event written before the halt. The fields never include
---factory text, so a nickname can never end up in the log file.
StartupGuard.LOG_EVENT = 'legacy_unicode_factory_refused'
StartupGuard.LOG_REASON = 'non_ascii_factory_unsupported'
StartupGuard.LOG_FIELDS = {
  reason = StartupGuard.LOG_REASON,
  unicode_strings = 'unavailable',
}

---Test seam: pass a logger table (with an `error` method) to capture events.
---Pass `false` to disable logging entirely.
local injectedLogger = nil

function StartupGuard.setLogger (logger)
  injectedLogger = logger
end

local function resolveLogger ()
  if injectedLogger ~= nil then return injectedLogger end
  local ok, Logging = pcall(require, 'sigils.logging')
  if ok and type(Logging) == 'table' and type(Logging.LOGGER) == 'table' then
    return Logging.LOGGER
  end
  return nil
end

---Record the refusal. Best effort: a missing or throwing logger must never
---prevent the halt, because that would leave the factory writable again.
---@return boolean delivered
function StartupGuard.logRefusal ()
  return pcall(function ()
    local logger = resolveLogger()
    if type(logger) ~= 'table' then return end
    if type(logger.error) ~= 'function' then return end
    logger:error(StartupGuard.LOG_EVENT, StartupGuard.LOG_FIELDS)
  end)
end

---Messages that mean "retrying is pointless".
local DETERMINISTIC = {
  'Factory recovery failed',
  'Insufficient free space for verified factory write',
  'Invalid V2 factory:',
  'factory-v2.json is missing after recovery',
  StartupGuard.HALT_PREFIX,
}

---Should the watchdog stop instead of restarting?
---@param err any
---@return boolean deterministic
function StartupGuard.isDeterministic (err)
  local message = tostring(err or '')
  for _, marker in ipairs(DETERMINISTIC) do
    if string.find(message, marker, 1, true) then return true end
  end
  return false
end

---Save at startup, halting when the value cannot be stored safely.
---Saving an ASCII factory on an old runtime still works: the guard only fires
---when the serializer reported non-ASCII text it cannot represent.
---@param saveFactory fun(factory: table): boolean
---@param factory table
function StartupGuard.saveOrHalt (saveFactory, factory)
  local ok, err = pcall(saveFactory, factory)
  if ok then
    if err ~= true then error(StartupGuard.HALT_PREFIX .. ': V2 save was not confirmed', 0) end
    return
  end
  local message = tostring(err)
  if not string.find(message, Utils.NONASCII_SERIALIZE_ERROR, 1, true) then
    error(err, 0)
  end
  StartupGuard.logRefusal()
  for _, line in ipairs(BANNER) do
    print(line)
  end
  error(StartupGuard.NONASCII_FACTORY_MESSAGE, 0)
end

return StartupGuard
