-- Pure-Lua tests for M7-UTF8.4.1: the legacy-runtime save guard.
-- Run outside Minecraft with any Lua 5.1+ interpreter that provides `utf8`:
--   lua tests/legacySaveGuard.test.lua
--
-- T1 evidence only. The "legacy" runtime here is a stub that ignores the
-- unicode_strings option and escapes non-ASCII bytes one at a time, which is
-- what CC:Tweaked < 1.106.0 does. That is not a real old computer.
package.path = './SIGILS-v4.3-source/?.lua;./SIGILS-v4.3-source/?/init.lua;' .. package.path
unpack = unpack or table.unpack

local passed = 0
local function ok(condition, message)
  assert(condition, message)
  passed = passed + 1
end

local function contains(haystack, needle)
  return type(haystack) == 'string' and string.find(haystack, needle, 1, true) ~= nil
end

-- ---- in-memory filesystem ------------------------------------------------
local files = {}
local writeAttempts = 0
local printLines = {}

fs = {
  exists = function(path) return files[path] ~= nil end,
  isDir = function() return false end,
  delete = function(path) files[path] = nil end,
  getSize = function(path) return files[path] and #files[path] or 0 end,
  getDir = function() return '' end,
  list = function()
    local names = {}
    for path in pairs(files) do names[#names + 1] = path end
    return names
  end,
  copy = function(source, destination)
    assert(files[source] ~= nil, 'missing copy source ' .. tostring(source))
    files[destination] = files[source]
  end,
  move = function(source, destination)
    assert(files[source] ~= nil, 'missing move source ' .. tostring(source))
    files[destination] = files[source]
    files[source] = nil
  end,
  open = function(path, mode)
    if mode == 'r' then
      if files[path] == nil then return nil end
      local value = files[path]
      return { readAll = function() return value end, close = function() end }
    end
    writeAttempts = writeAttempts + 1
    return {
      -- factory.lua calls handle.write(contents) with a dot, not a colon.
      write = function(text) files[path] = (files[path] or '') .. text end,
      close = function() end,
    }
  end,
}

-- ---- legacy ROM: options ignored, one escape per byte --------------------
local serializeCalls = 0
local function escapeByte(char)
  return ('\\u00%02X'):format(char:byte())
end

local function serializeString(value)
  local escaped = value:gsub('["\\]', '\\%0')
  return '"' .. escaped:gsub('[\127-\255]', escapeByte) .. '"'
end

os.epoch = os.epoch or function() return 1750000000000 end
os.clock = os.clock or function() return 0 end
shell = { dir = function() return '' end }
print = function(...)
  local parts = {}
  for index = 1, select('#', ...) do parts[#parts + 1] = tostring(select(index, ...)) end
  printLines[#printLines + 1] = table.concat(parts, ' ')
end

local function serializeValue(value)
  if type(value) ~= 'table' then return serializeString(tostring(value)) end
  local parts = {}
  for key, entry in pairs(value) do
    parts[#parts + 1] = serializeString(tostring(key)) .. ':' .. serializeValue(entry)
  end
  table.sort(parts)
  return '{' .. table.concat(parts) .. '}'
end

textutils = {
  -- Deliberately ignores the second argument, like a pre-1.106.0 ROM.
  serializeJSON = function(value)
    serializeCalls = serializeCalls + 1
    return serializeValue(value)
  end,
  unserializeJSON = function(value)
    if type(value) ~= 'string' then return nil end
    return { formatVersion = 2, factory = { machines = {}, groups = {}, pipes = {}, missing = {}, available = {} } }
  end,
}

-- No real log file in tests: require succeeds but exposes no LOGGER, which is
-- one of the LOG-01 paths (logger missing).
package.preload['sigils.logging'] = function() return {} end
package.preload['sigils.PeripheralCache'] = function() return { invalidate = function() end } end
package.preload['sigils.machine'] = function() return { fromPeriphId = function() return nil, {} end } end

local Utils = require('sigils.utils')
local Factory = require('sigils.factory')
local StartupGuard = require('sigils.startupGuard')

serializeCalls = 0
local factoryPath = Utils.absolutePathTo('factory-v2.json')

-- ---- capability ----------------------------------------------------------
ok(Utils.supportsUnicodeStrings() == false, 'legacy stub must report no unicode_strings support')
ok(type(Utils.NONASCII_SERIALIZE_ERROR) == 'string', 'the reason constant must be exported')

-- ---- U4.1-02: legacy runtime keeps saving ASCII --------------------------
serializeCalls = 0
local asciiOk, asciiText = Utils.serializeJson({ nickname = 'A_B-01' })
ok(asciiOk == true, 'ASCII must still serialize on a legacy runtime')
ok(asciiText == '{"nickname":"A_B-01"}', 'ASCII output must stay byte-identical, got ' .. tostring(asciiText))
ok(serializeCalls == 1, 'ASCII values must reach the default serializer exactly once')

-- ---- U4.1-03: top-level non-ASCII is refused before any serialization ----
serializeCalls = 0
local refusedOk, refusedReason = Utils.serializeJson({ nickname = '主仓库' })
ok(refusedOk == false, 'non-ASCII must be refused on a legacy runtime')
ok(contains(refusedReason, Utils.NONASCII_SERIALIZE_ERROR), 'reason must carry the diagnostic constant')
ok(serializeCalls == 0, 'the default serializer must not be called at all, called ' .. serializeCalls .. ' time(s)')

-- ---- U4.1-04: nested values ---------------------------------------------
local nestedOk, nestedReason = Utils.serializeJson({ machines = { chest = { nickname = '仓库' } } })
ok(nestedOk == false, 'nested non-ASCII must be refused')
ok(contains(nestedReason, 'nickname'), 'diagnostic should name the offending field, got ' .. tostring(nestedReason))

-- ---- U4.1-05: table keys are corrupted too ------------------------------
local keyOk, keyReason = Utils.serializeJson({ ['主仓库'] = { id = 'x' } })
ok(keyOk == false, 'non-ASCII table key must be refused')

-- ---- U4.1-06: deep nesting ----------------------------------------------
local deepOk = Utils.serializeJson({ a = { b = { c = { d = { e = '倉' } } } } })
ok(deepOk == false, 'deeply nested non-ASCII must be refused')

-- ---- U4.1-07: cyclic tables terminate -----------------------------------
local cyclic = { id = 'ascii' }
cyclic.self = cyclic
ok(Utils.findNonAscii(cyclic) == nil, 'cyclic ASCII table must scan without looping')
local cyclicChinese = { nickname = '主仓库' }
cyclicChinese.self = cyclicChinese
ok(contains(Utils.findNonAscii(cyclicChinese), 'nickname'), 'cyclic table with non-ASCII must still be detected')

-- ---- U4.1-08: a refused save leaves the disk untouched ------------------
files[factoryPath] = '{"formatVersion":2,"factory":{"machines":{},"groups":{},"pipes":{},"missing":{},"available":{}}}'
local before = files[factoryPath]
local beforeBackup = files[Utils.absolutePathTo('factory-v2.json.bak')]
writeAttempts = 0
local chineseFactory = {
  machines = { chest = { id = 'chest', groups = {}, nickname = '主仓库' } },
  groups = {}, pipes = {}, missing = {}, available = {},
}
local saveOk, saveErr = pcall(Factory.saveFactory, chineseFactory)
ok(saveOk == false, 'saving a non-ASCII factory on a legacy runtime must fail')
ok(contains(saveErr, 'Unable to serialize factory-v2.json'), 'failure must surface through saveFactory, got ' .. tostring(saveErr))
ok(files[factoryPath] == before, 'factory-v2.json must be byte-identical after a refused save')
ok(files[factoryPath .. '.tmp'] == nil, 'no .tmp may be written when encoding is refused')
ok(files[factoryPath .. '.prev'] == nil, 'no .prev may be produced when encoding is refused')
ok(files[Utils.absolutePathTo('factory-v2.json.bak')] == beforeBackup, 'the backup must not change')
ok(writeAttempts == 0, 'no file may be opened for writing, opened ' .. writeAttempts .. ' time(s)')

-- ---- U4.1-09: legacy runtime still saves an ASCII factory ---------------
local asciiFactory = {
  machines = { chest = { id = 'chest', groups = {}, nickname = 'Storage' } },
  groups = {}, pipes = {}, missing = {}, available = {},
}
local asciiSaveOk, asciiSaveErr = pcall(Factory.saveFactory, asciiFactory)
ok(asciiSaveOk == true, 'ASCII factory must still save on a legacy runtime, got ' .. tostring(asciiSaveErr))
ok(contains(files[factoryPath], 'Storage'), 'saved JSON must contain the ASCII nickname')
ok(files[factoryPath .. '.tmp'] == nil, 'a successful save must not leave a .tmp behind')

-- ---- startup guard -------------------------------------------------------
printLines = {}
local haltOk, haltErr = pcall(StartupGuard.saveOrHalt, function()
  local encodeOk, json = Utils.serializeJson(chineseFactory)
  if not encodeOk then error('Unable to serialize factory-v2.json: ' .. tostring(json)) end
end, chineseFactory)
ok(haltOk == false, 'the startup guard must halt on a non-ASCII factory')
ok(contains(haltErr, StartupGuard.HALT_PREFIX), 'halt error must carry the marker, got ' .. tostring(haltErr))
ok(#printLines >= 5, 'a human-readable banner must be printed, got ' .. #printLines .. ' line(s)')
ok(StartupGuard.isDeterministic(haltErr) == true, 'the watchdog must treat this message as deterministic')

-- U4.1-09 through the guard: ASCII keeps starting normally.
local asciiGuardOk = pcall(StartupGuard.saveOrHalt, function() return true end, asciiFactory)
local unconfirmed, refusal = pcall(StartupGuard.saveOrHalt, function() return false end, asciiFactory)
ok(not unconfirmed and StartupGuard.isDeterministic(refusal), 'unconfirmed save must halt startup')
ok(asciiGuardOk == true, 'the guard must not interfere with a healthy ASCII start')

-- Transient failures keep the old behaviour: the original error propagates.
local transientOk, transientErr = pcall(StartupGuard.saveOrHalt, function()
  error('Unable to write temporary factory-v2.json: Out of space')
end, asciiFactory)
ok(transientOk == false, 'transient failures must still fail')
ok(contains(transientErr, 'Out of space'), 'transient failures must keep their own message')
ok(StartupGuard.isDeterministic(transientErr) == false, 'transient failures must stay restartable')
ok(StartupGuard.isDeterministic('[SIGILS] factory-v2.json is missing after recovery; refusing to generate an empty Factory') == true,
  'existing recovery halts must remain deterministic')
ok(StartupGuard.isDeterministic('[SIGILS] Refusing to start with a corrupt factory-v2.json') == true,
  'the corrupt-factory halt must remain deterministic')

-- ---- LOG-01: the refusal is recorded, and logging never blocks the halt ----
local logCalls = {}
StartupGuard.setLogger({
  error = function(self, message, fields)
    logCalls[#logCalls + 1] = { message = message, fields = fields }
  end,
})
printLines = {}
local loggedHaltOk, loggedHaltErr = pcall(StartupGuard.saveOrHalt, function()
  local encodeOk, json = Utils.serializeJson(chineseFactory)
  if not encodeOk then error('Unable to serialize factory-v2.json: ' .. tostring(json)) end
end, chineseFactory)
ok(loggedHaltOk == false, 'a logged refusal must still halt')
ok(#logCalls == 1, 'exactly one refusal event must be logged, got ' .. #logCalls)
ok(logCalls[1].message == StartupGuard.LOG_EVENT, 'the event name must be the stable constant, got ' .. tostring(logCalls[1].message))
ok(type(logCalls[1].fields) == 'table' and logCalls[1].fields.reason == StartupGuard.LOG_REASON,
  'the reason must be recorded')
ok(logCalls[1].fields.unicode_strings == 'unavailable', 'the capability state must be recorded')
local dumpFields = ''
for key, value in pairs(logCalls[1].fields) do dumpFields = dumpFields .. tostring(key) .. '=' .. tostring(value) end
ok(not contains(dumpFields, '\228\184\187'), 'log fields must never contain factory text, got ' .. dumpFields)
ok(contains(loggedHaltErr, StartupGuard.HALT_PREFIX), 'the halt message must still be the guard marker')

-- a logger that throws must not swallow the halt
StartupGuard.setLogger({ error = function() error('logger exploded') end })
local throwingOk, throwingErr = pcall(StartupGuard.saveOrHalt, function()
  local encodeOk, json = Utils.serializeJson(chineseFactory)
  if not encodeOk then error('Unable to serialize factory-v2.json: ' .. tostring(json)) end
end, chineseFactory)
ok(throwingOk == false, 'a throwing logger must not prevent the halt')
ok(contains(throwingErr, StartupGuard.HALT_PREFIX), 'the halt marker must survive a throwing logger')

-- logging disabled entirely
StartupGuard.setLogger(false)
local silentOk, silentErr = pcall(StartupGuard.saveOrHalt, function()
  local encodeOk, json = Utils.serializeJson(chineseFactory)
  if not encodeOk then error('Unable to serialize factory-v2.json: ' .. tostring(json)) end
end, chineseFactory)
ok(silentOk == false, 'a disabled logger must not prevent the halt')
ok(contains(silentErr, StartupGuard.HALT_PREFIX), 'the halt marker must survive a disabled logger')

-- a healthy ASCII start must not emit a refusal event
local asciiLogs = 0
StartupGuard.setLogger({ error = function() asciiLogs = asciiLogs + 1 end })
pcall(StartupGuard.saveOrHalt, function() return true end, asciiFactory)
ok(asciiLogs == 0, 'a healthy ASCII start must not log a refusal, got ' .. asciiLogs)

-- the default path (no injection) falls back to require() without exploding
StartupGuard.setLogger(nil)
local fallbackHaltOk, fallbackHaltErr = pcall(StartupGuard.saveOrHalt, function()
  local encodeOk, json = Utils.serializeJson(chineseFactory)
  if not encodeOk then error('Unable to serialize factory-v2.json: ' .. tostring(json)) end
end, chineseFactory)
ok(fallbackHaltOk == false, 'the default logger path must still halt')
ok(contains(fallbackHaltErr, StartupGuard.HALT_PREFIX), 'the halt marker must survive the default logger path')

io.write('legacy save guard tests: ' .. passed .. ' passed\n')
