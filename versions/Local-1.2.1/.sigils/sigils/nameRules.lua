-- Persisted user-facing names: same BMP and UTF-8 constraints for editor
-- mutations and offline distribution recovery. Runtime capability is checked
-- separately by the caller: an old CC must not reject a healthy backup.
local Names = {}
-- 24 CJK characters are 72 bytes, and Lua's `#value` counts bytes, never
-- characters, so codepoints and bytes are checked separately.
local MAX_NICKNAME_CODEPOINTS = 24
local MAX_NICKNAME_BYTES = 72

---Count UTF-8 codepoints without the utf8 library, so this module stays pure
---Lua and keeps running on any interpreter.
---@param value string
---@return number|nil count Number of codepoints, or nil when the bytes are invalid
---@return number|nil badByte Byte offset of the first invalid sequence
---@return boolean hasAstral True when the text contains a codepoint above U+FFFF
local function countCodepoints(value)
  local index, count, hasAstral = 1, 0, false
  local length = #value
  while index <= length do
    local first = string.byte(value, index)
    local size
    if first < 0x80 then
      size = 1
    elseif first >= 0xC2 and first <= 0xDF then
      size = 2
    elseif first >= 0xE0 and first <= 0xEF then
      size = 3
    elseif first >= 0xF0 and first <= 0xF4 then
      size = 4
    else
      return nil, index, false
    end
    if index + size - 1 > length then return nil, index, false end
    for offset = 1, size - 1 do
      local follow = string.byte(value, index + offset)
      if follow < 0x80 or follow > 0xBF then return nil, index + offset, false end
    end
    local second = size > 1 and string.byte(value, index + 1) or nil
    -- Reject overlong encodings, UTF-16 surrogates and out-of-range values.
    if size == 3 and first == 0xE0 and second < 0xA0 then return nil, index, false end
    if size == 3 and first == 0xED and second > 0x9F then return nil, index, false end
    if size == 4 and first == 0xF0 and second < 0x90 then return nil, index, false end
    if size == 4 and first == 0xF4 and second > 0x8F then return nil, index, false end
    if size == 4 then hasAstral = true end
    count = count + 1
    index = index + size
  end
  return count, nil, hasAstral
end

function Names.hasNonAscii(value)
  return string.find(value, '[\128-\255]') ~= nil
end

---Describe why a nickname cannot be stored, or nil when it is fine.
---@param value string|nil
---@return string|nil problem
function Names.problem(value, unicodeSupported)
  if value == nil then return nil end
  local count, badByte, hasAstral = countCodepoints(value)
  if not count then
    return 'is not valid UTF-8 (byte ' .. tostring(badByte) .. ')'
  end
  if hasAstral then
    return 'contains characters above U+FFFF (emoji are not supported)'
  end
  if unicodeSupported == false and Names.hasNonAscii(value) then
    return 'contains non-ASCII text but this CC:T version cannot store it (1.106.0 or newer is required)'
  end
  if count > MAX_NICKNAME_CODEPOINTS then
    return 'is too long (' .. tostring(count) .. ' characters, limit ' .. tostring(MAX_NICKNAME_CODEPOINTS) .. ')'
  end
  if #value > MAX_NICKNAME_BYTES then
    return 'is too long (' .. tostring(#value) .. ' bytes, limit ' .. tostring(MAX_NICKNAME_BYTES) .. ')'
  end
  return nil
end

return Names
                                                                                  	
