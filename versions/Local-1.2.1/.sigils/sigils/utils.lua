-- Initialize random seed once at module load time
-- Calling math.randomseed every time would reset the sequence and produce
-- identical results if called within the same millisecond
math.randomseed(os.epoch('utc') + os.clock() * 1000)

local Nickname = require('sigils.nickname')

---Generate a random string of some length
---@param length number Length of string
---@return string res Random string
local function randomString (length)
	local res = ""
	for i = 1, length do
		res = res .. string.char(math.random(65, 90))
	end
	return res
end

---Convert a relative to absolute path
---@param relativePath string Relative path
---@return string absolutePath Absolute path
local function absolutePathTo (relativePath)
  return '/' .. shell.dir() .. '/' .. relativePath
end

---Reverse a list in-place
---@param tbl table List to reverse
local function reverse(tbl)
  for i=1, math.floor(#tbl / 2) do
    local tmp = tbl[i]
    tbl[i] = tbl[#tbl - i + 1]
    tbl[#tbl - i + 1] = tmp
  end
end

---Remove leading and trailing ASCII whitespace from a nickname.
---Only the six bytes the RFC fixes (space, TAB, LF, VT, FF, CR) are trimmed;
---U+00A0 / U+3000 / other Unicode spaces are significant and must survive.
---@param value any
---@return string|nil trimmed value, or nil when the input is not a string
local function trimNickname (value)
  return Nickname.trim(value)
end

---Shallow copy a table
---@param tbl table Table to copy
---@return table t2 Shallow copy of table
local function shallowCopy (tbl)
	local t2 = {}
  if tbl == nil then return t2 end
  for k,v in pairs(tbl) do
    t2[k] = v
  end
  return t2
end

local function concatArrays (...)
  local arrays = {...} -- in some versions of CC, arg is overwritten by the program's args
  local t = {}

  for i = 1, #arrays do
      local array = arrays[i]
      if (type(array) == "table") then
          for j = 1, #array do
              t[#t+1] = array[j]
          end
      else
          t[#t+1] = array
      end
  end

  return t
end

---Deep copy / freeze a table by serializing and deserializing
---WARNING: This is expensive and does not yield. Use shallowCopy where possible.
---@param tbl table Table to deep copy
---@return table frozen Deep copy of table
local function freezeTable (tbl)
  return textutils.unserialize(textutils.serialize(tbl))
end

---Check if a table is empty
---@param tbl table Table to check
---@return boolean isEmpty True if table has no keys
local function tableIsEmpty(tbl)
  for _ in pairs(tbl) do
    return false
  end
  return true
end

---Get the number of keys in a table (works for non-array tables too)
---@param tbl table Table to count
---@return number count Number of keys
local function tableCount(tbl)
  local count = 0
  for _ in pairs(tbl) do
    count = count + 1
  end
  return count
end

---Cached result of the unicode_strings probe (nil until the first call).
local unicodeStringsSupported = nil

---Does this build support the `unicode_strings` option of serializeJSON?
---Added in CC:Tweaked 1.106.0. Older builds silently ignore an options table and
---escape every UTF-8 byte as \u00XX (which corrupts non-ASCII text), so probe
---with a known character and cache the answer instead of trusting the version.
---@return boolean supported
local function supportsUnicodeStrings ()
  if unicodeStringsSupported ~= nil then return unicodeStringsSupported end
  unicodeStringsSupported = false
  -- Decimal escapes for the UTF-8 bytes of 主 (E4 B8 BB), so this file stays
  -- ASCII-safe no matter which editor or code page touches it.
  local probe = '\228\184\187'
  local ok, encoded = pcall(textutils.serializeJSON, { value = probe }, { unicode_strings = true })
  if ok and type(encoded) == 'string' and string.find(encoded, '\\u4E3B', 1, true) then
    unicodeStringsSupported = true
  end
  return unicodeStringsSupported
end

---Reason returned by serializeJson when the runtime cannot store non-ASCII text
---and the value contains some. Callers and the startup guard match on this text.
local NONASCII_SERIALIZE_ERROR = 'non-ASCII text cannot be serialized safely'

---Does this string contain a byte outside 7-bit ASCII?
---@param value string
---@return boolean found
local function hasNonAsciiByte (value)
  return string.find(value, '[\128-\255]') ~= nil
end

---Walk a value and return the path of the first non-ASCII string, or nil.
---Keys are scanned too: on runtimes without unicode_strings a non-ASCII key is
---corrupted exactly like a non-ASCII value, and the ROM escapes both.
---`visited` keeps cyclic tables from looping forever.
---@param value any
---@param path string|nil
---@param visited table|nil
---@return string|nil path
local function findNonAscii (value, path, visited)
  local valueType = type(value)
  if valueType == 'string' then
    if hasNonAsciiByte(value) then return path or '<root>' end
    return nil
  end
  if valueType ~= 'table' then return nil end
  visited = visited or {}
  if visited[value] then return nil end
  visited[value] = true
  for key, entry in pairs(value) do
    if type(key) == 'string' and hasNonAsciiByte(key) then
      return (path or '<root>') .. '.' .. key
    end
    local found = findNonAscii(entry, (path or '<root>') .. '.' .. tostring(key), visited)
    if found then return found end
  end
  return nil
end

---Serialize a value to JSON, keeping non-ASCII text intact when supported.
---When the runtime cannot store non-ASCII text, a value containing any is
---refused before the default serializer runs, so nothing can be corrupted.
---@param value any
---@return boolean ok
---@return string|table encoded JSON text, or the error when ok is false
local function serializeJson (value)
  if supportsUnicodeStrings() then
    return pcall(textutils.serializeJSON, value, { unicode_strings = true })
  end
  local offender = findNonAscii(value)
  if offender then
    return false, NONASCII_SERIALIZE_ERROR .. ' (first at ' .. offender .. ')'
  end
  return pcall(textutils.serializeJSON, value)
end

return {
  randomString = randomString,
	absolutePathTo = absolutePathTo,
	reverse = reverse,
  trimNickname = trimNickname,
  shallowCopy = shallowCopy,
  concatArrays = concatArrays,
  freezeTable = freezeTable,
  tableIsEmpty = tableIsEmpty,
  tableCount = tableCount,
  supportsUnicodeStrings = supportsUnicodeStrings,
  serializeJson = serializeJson,
  findNonAscii = findNonAscii,
  NONASCII_SERIALIZE_ERROR = NONASCII_SERIALIZE_ERROR,
}
        			 
