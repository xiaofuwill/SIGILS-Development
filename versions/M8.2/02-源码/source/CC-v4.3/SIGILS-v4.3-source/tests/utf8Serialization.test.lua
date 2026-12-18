-- Pure-Lua tests for M7-UTF8.1: nickname validation and JSON serialization.
-- Run outside Minecraft with any Lua 5.1+ interpreter that provides `utf8`:
--   lua tests/utf8Serialization.test.lua
--
-- These tests are T1 evidence only. They prove the code paths behave; they do
-- not prove Cobalt/CC:T behaviour on a real ComputerCraft computer.
package.path = './SIGILS-v4.3-source/?.lua;./SIGILS-v4.3-source/?/init.lua;' .. package.path

local passed = 0
local function ok(condition, message)
  assert(condition, message)
  passed = passed + 1
end

-- ---- ROM emulation -------------------------------------------------------
-- Mirrors the two branches of CC:Tweaked's serializeJSONString so the probe
-- and the wrapper can be exercised without a computer.
local function escapeByte(char)
  return ('\\u00%02X'):format(char:byte())
end

local function serializeString(value, options)
  if options and options.unicode_strings and value:find('[\128-\255]') then
    local parts = {}
    for _, code in utf8.codes(value) do
      if code > 0xFFFF then
        -- ROM emits a surrogate pair for astral codepoints.
        local offset = code - 0x10000
        local high = 0xD800 + math.floor(offset / 0x400)
        local low = 0xDC00 + (offset % 0x400)
        parts[#parts + 1] = ('\\u%04X\\u%04X'):format(high, low)
      elseif code >= 0x20 and code < 0x7F and code ~= 0x22 and code ~= 0x5C then
        parts[#parts + 1] = string.char(code)
      else
        parts[#parts + 1] = ('\\u%04X'):format(code)
      end
    end
    return '"' .. table.concat(parts) .. '"'
  end
  local escaped = value:gsub('["\\]', '\\%0')
  return '"' .. escaped:gsub('[\127-\255]', escapeByte) .. '"'
end

os.epoch = os.epoch or function() return 0 end
shell = shell or { dir = function() return '' end }
textutils = textutils or {}
textutils.serializeJSON = function(value, options)
  if type(value) == 'table' then
    local parts = {}
    for key, entry in pairs(value) do
      parts[#parts + 1] = serializeString(tostring(key), options) .. ':' .. serializeString(tostring(entry), options)
    end
    table.sort(parts)
    return '{' .. table.concat(parts, ',') .. '}'
  end
  return serializeString(tostring(value), options)
end

local Utils = require('sigils.utils')
local BatchValidation = require('sigils.batchValidation')

-- ---- serialization -------------------------------------------------------
ok(Utils.supportsUnicodeStrings() == true, 'unicode_strings should be detected on a 1.106.0+ runtime')

local encodeOk, encoded = Utils.serializeJson({ nickname = '主仓库' })
ok(encodeOk == true, 'serializeJson should succeed')
ok(type(encoded) == 'string', 'serializeJson should return a string')
ok(string.find(encoded, '\\u4E3B\\u4ED3\\u5E93', 1, true) ~= nil,
  'serializeJson should emit one escape per codepoint, got ' .. tostring(encoded))
ok(string.find(encoded, '\\u00E4', 1, true) == nil,
  'serializeJson must not emit per-byte Latin-1 escapes')

local asciiOk, asciiEncoded = Utils.serializeJson({ nickname = 'A_B-01' })
ok(asciiOk == true, 'ASCII serialization should succeed')
ok(asciiEncoded == '{"nickname":"A_B-01"}', 'ASCII output must stay unchanged, got ' .. tostring(asciiEncoded))

-- ---- round trip through the ROM decoder ----------------------------------
-- The JSON above travels to factory.json, the WebSocket and the browser. It
-- must be pure ASCII on the wire and must decode back to the exact bytes.
local function decodeJsonString(json, field)
  local body = json:match('"' .. field .. '":"(.-)"')
  if body == nil then return nil end
  local out = {}
  local index = 1
  while index <= #body do
    local char = body:sub(index, index)
    if char == '\\' then
      local hex = body:sub(index + 2, index + 5)
      out[#out + 1] = utf8.char(tonumber(hex, 16))
      index = index + 6
    else
      out[#out + 1] = char
      index = index + 1
    end
  end
  return table.concat(out)
end

local samples = { '主仓库', '主倉庫', '一号仓库 Warehouse 1', '仓库 A-01', '仓库「东区」', 'A_B-01' }
for _, sample in ipairs(samples) do
  local sampleOk, sampleJson = Utils.serializeJson({ nickname = sample })
  ok(sampleOk == true, 'serialize ' .. sample)
  ok(sampleJson:find('[\128-\255]') == nil, 'serialized JSON must be pure ASCII: ' .. sample)
  local decoded = decodeJsonString(sampleJson, 'nickname')
  ok(decoded == sample, 'round trip must restore the exact bytes: ' .. sample)
end

-- ---- nickname validation -------------------------------------------------
local function groupNickname(nickname)
  return { { type = 'GroupEdit', groupId = 'g1', reqId = 'r1', edits = { nickname = nickname } } }
end

local function pipeFilter(filter)
  return { { type = 'PipeEdit', pipeId = 'p1', reqId = 'r1', edits = { filter = filter } } }
end

local function expectValid(requests, label)
  BatchValidation.setUnicodeSupported(true)
  local validated, err = BatchValidation.validateRequests(requests)
  ok(validated ~= nil, label .. ': expected valid, got ' .. tostring(err))
end

local function expectInvalid(requests, pattern, label, unicodeSupported)
  BatchValidation.setUnicodeSupported(unicodeSupported ~= false)
  local validated, err = BatchValidation.validateRequests(requests)
  ok(validated == nil, label .. ': expected rejection')
  ok(type(err) == 'string' and string.find(err, pattern, 1, true) ~= nil,
    label .. ': unexpected error ' .. tostring(err))
end

expectValid(groupNickname('Main'), 'ASCII nickname')
expectValid(groupNickname(''), 'empty nickname clears the field')
expectValid(groupNickname(string.rep('仓', 24)), '24 CJK codepoints (72 bytes) fit the limit')
expectValid(groupNickname('一号仓库 Warehouse 1'), 'mixed CJK and ASCII nickname')

expectInvalid(groupNickname(string.rep('仓', 25)), 'limit 24', '25 CJK codepoints exceed the limit')
expectInvalid(groupNickname(string.rep('a', 25)), 'limit 24', '25 ASCII codepoints exceed the limit')
-- With astral characters rejected, 24 codepoints can never exceed 72 bytes, so
-- the byte limit is defence in depth for a future raise of the codepoint limit.
expectValid(groupNickname(string.rep('仓', 20)), '20 CJK codepoints (60 bytes) stay valid')
expectInvalid(groupNickname('仓库📦'), 'U+FFFF', 'emoji are rejected')
expectInvalid(groupNickname('\240\159\147\166'), 'U+FFFF', 'astral codepoint without a literal emoji')
expectInvalid(groupNickname('\228\184'), 'not valid UTF-8', 'truncated UTF-8 sequence')
expectInvalid(groupNickname('\192\175'), 'not valid UTF-8', 'overlong two-byte sequence')
expectInvalid(groupNickname('\237\160\128'), 'not valid UTF-8', 'UTF-16 surrogate encoded as UTF-8')
expectInvalid(groupNickname('\255'), 'not valid UTF-8', 'invalid leading byte')

-- Non-ASCII text must fail closed when the runtime cannot store it.
expectInvalid(groupNickname('主仓库'), 'cannot store it', 'Chinese rejected on a runtime without unicode_strings', false)
expectValid(pipeFilter('主仓库'), 'filter text is not a nickname')

BatchValidation.setUnicodeSupported(false)
local filteredOk, filteredErr = BatchValidation.validateRequests(pipeFilter('主仓库'))
ok(filteredOk ~= nil, 'filter validation must not depend on the unicode capability, got ' .. tostring(filteredErr))

-- ---- surrogate safety ----------------------------------------------------
-- The serializer must never emit a lone surrogate that the decoder turns into
-- invalid UTF-8; emoji are rejected before they reach it.
local okAstral, encodedAstral = Utils.serializeJson({ nickname = '仓库📦' })
if okAstral then
  ok(string.find(encodedAstral, '\\uD83D', 1, true) ~= nil,
    'astral characters would still serialize with a surrogate pair (rejected earlier by validation)')
end

print('utf8 serialization tests: ' .. tostring(passed) .. ' passed')
