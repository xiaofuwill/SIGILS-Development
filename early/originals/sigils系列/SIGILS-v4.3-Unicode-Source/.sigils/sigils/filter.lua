--- filter.lua: Functions for evaluating JEI-style item filters.
--- Package address filters use Create-compatible Glob syntax via sigils.glob.

local PackageGlob = require('sigils.glob')

---Check if the itemDetail's mod name/namespace matches the filter
local function modNameMatch(itemDetail, filter)
  if type(itemDetail.name) ~= 'string' then return false end
  local modName = string.match(itemDetail.name, '^[^:]+')
  if not modName then return false end
  return string.match(string.lower(modName), string.sub(filter, 2)) ~= nil
end

---Check if the itemDetail's item ID matches the filter
local function itemIdMatch(itemDetail, filter)
  if type(itemDetail.name) ~= 'string' then return false end
  local itemId = string.match(itemDetail.name, '^[^:]+:(.+)$')
  if not itemId then return false end
  return string.match(string.lower(itemId), string.sub(filter, 2)) ~= nil
end

---Check if any of the itemDetail's tags matches the filter
local function tagMatch(itemDetail, filter)
  if type(itemDetail.tags) ~= 'table' then return false end
  for tag, hasTag in pairs(itemDetail.tags) do
    if hasTag and type(tag) == 'string' and
      string.match(string.lower(tag), string.sub(filter, 2)) then
      return true
    end
  end
  return false
end

---Check if the itemDetail's nbt hash matches the filter
local function nbtHashMatch(itemDetail, filter)
  local nbtHash = itemDetail.nbt
  if type(nbtHash) ~= 'string' then return false end
  return string.match(nbtHash, string.sub(filter, 2)) ~= nil
end

---Check if the itemDetail's display name matches the filter
local function displayNameMatch(itemDetail, filter)
  if type(itemDetail.displayName) ~= 'string' then
    -- Fluids may not expose a displayName in CC:Tweaked.
    if type(itemDetail.name) ~= 'string' then return false end
    return string.match(string.lower(itemDetail.name), string.sub(filter, 2)) ~= nil
  end
  return string.match(string.lower(itemDetail.displayName), filter) ~= nil
end

-- Compiled address patterns are independent of package identity. Keep this
-- cache bounded because filters can be edited remotely over time.
local GLOB_CACHE_LIMIT = 128
local globCache = {}
local globCacheOrder = {}

-- Decode ASCII-only Unicode escapes in package address filters. This lets the
-- Web Editor carry CJK addresses even when its font/input path cannot display them.
-- Supported forms: \\uXXXX, \\UXXXXXXXX, and \\u{X...}.
local function codepointToUtf8(codepoint)
  if codepoint < 0 or codepoint > 0x10FFFF or
    (codepoint >= 0xD800 and codepoint <= 0xDFFF) then
    return nil
  end
  if codepoint <= 0x7F then
    return string.char(codepoint)
  elseif codepoint <= 0x7FF then
    return string.char(0xC0 + math.floor(codepoint / 0x40), 0x80 + (codepoint % 0x40))
  elseif codepoint <= 0xFFFF then
    return string.char(0xE0 + math.floor(codepoint / 0x1000),
      0x80 + (math.floor(codepoint / 0x40) % 0x40), 0x80 + (codepoint % 0x40))
  end
  return string.char(0xF0 + math.floor(codepoint / 0x40000),
    0x80 + (math.floor(codepoint / 0x1000) % 0x40),
    0x80 + (math.floor(codepoint / 0x40) % 0x40), 0x80 + (codepoint % 0x40))
end

local function decodeUnicodeEscapes(value)
  local output = {}
  local i = 1
  while i <= #value do
    local marker = string.sub(value, i, i + 1)
    if marker == '\\u' or marker == '\\U' then
      local digits, nextIndex
      if marker == '\\u' and string.sub(value, i + 2, i + 2) == '{' then
        local close = string.find(value, '}', i + 3, true)
        if not close then return nil, 'unterminated Unicode escape' end
        digits = string.sub(value, i + 3, close - 1)
        nextIndex = close + 1
        if #digits < 1 or #digits > 6 or not string.match(digits, '^[%x]+$') then
          return nil, 'invalid braced Unicode escape'
        end
      else
        local count = marker == '\\u' and 4 or 8
        digits = string.sub(value, i + 2, i + 1 + count)
        nextIndex = i + 2 + count
        if #digits ~= count or not string.match(digits, '^[%x]+$') then
          return nil, 'invalid Unicode escape'
        end
      end
      local cp = tonumber(digits, 16)
      if marker == '\\u' and cp >= 0xD800 and cp <= 0xDBFF then
        if string.sub(value, nextIndex, nextIndex + 1) ~= '\\u' then
          return nil, 'unpaired high surrogate'
        end
        local lowDigits = string.sub(value, nextIndex + 2, nextIndex + 5)
        if #lowDigits ~= 4 or not string.match(lowDigits, '^[%x]+$') then
          return nil, 'invalid low surrogate'
        end
        local low = tonumber(lowDigits, 16)
        if low < 0xDC00 or low > 0xDFFF then return nil, 'invalid low surrogate' end
        cp = 0x10000 + (cp - 0xD800) * 0x400 + (low - 0xDC00)
        nextIndex = nextIndex + 6
      end
      local encoded = codepointToUtf8(cp)
      if not encoded then return nil, 'Unicode code point out of range' end
      output[#output + 1] = encoded
      i = nextIndex
    else
      output[#output + 1] = string.sub(value, i, i)
      i = i + 1
    end
  end
  return table.concat(output)
end

local function getCompiledGlob(pattern)
  local cached = globCache[pattern]
  if cached ~= nil then return cached.matcher, cached.error end

  local matcher, compileError = PackageGlob.compile(pattern)
  globCache[pattern] = { matcher = matcher or false, error = compileError }
  globCacheOrder[#globCacheOrder + 1] = pattern
  if #globCacheOrder > GLOB_CACHE_LIMIT then
    local expired = table.remove(globCacheOrder, 1)
    globCache[expired] = nil
  end
  return matcher, compileError
end

---Read the address only from Create's documented package object.
---CC:Tweaked's itemDetail.nbt is an opaque hash, not readable NBT data.
local function looksLikeCreatePackage(itemDetail)
  if type(itemDetail) ~= 'table' then return false end
  local name = itemDetail.name
  if type(name) == 'string' and
    (string.find(name, '^create:cardboard_package') or name == 'create:package') then
    return true
  end
  return type(itemDetail.tags) == 'table' and itemDetail.tags['create:packages'] == true
end

---Returns address plus status: 'ok', 'not_package', or 'unknown'.
---Unknown package metadata must fail closed, including in blacklist mode.
local function getPackageAddress(itemDetail)
  if type(itemDetail) ~= 'table' then return nil, 'not_package' end
  if type(itemDetail.package) ~= 'table' then
    return nil, looksLikeCreatePackage(itemDetail) and 'unknown' or 'not_package'
  end

  local packageObject = itemDetail.package
  if type(packageObject.getAddress) == 'function' then
    local ok, address = pcall(packageObject.getAddress)
    if ok and type(address) == 'string' then return address, 'ok' end
    return nil, 'unknown'
  end

  -- Create's Lua object table representation also exposes its snapshot address.
  if type(packageObject.address) == 'string' then
    return packageObject.address, 'ok'
  end
  return nil, 'unknown'
end

---Create's PackageItem.matchAddress() semantics are symmetric: either address
---may contain a Glob expression. Blank only matches blank; '*' matches all.
local function isBlankAddress(value)
  return type(value) == 'string' and string.match(value, '%S') == nil
end

local function createAddressMatch(packageAddress, filterAddress, filterMatcher)
  if type(packageAddress) ~= 'string' or type(filterAddress) ~= 'string' then
    return false
  end
  if isBlankAddress(filterAddress) then return isBlankAddress(packageAddress) end
  if filterAddress == '*' or packageAddress == '*' then return true end
  if filterAddress == packageAddress then return true end

  -- Create evaluates the package address as a glob first. If that stored
  -- pattern is malformed, fail closed instead of accepting a one-sided match.
  local packageMatcher
  if packageAddress == '' then
    packageMatcher = function(value) return value == '' end
  else
    packageMatcher = getCompiledGlob(packageAddress)
    if not packageMatcher then return false end
  end
  if packageMatcher(filterAddress) then return true end

  -- Then treat the configured filter address as a glob.
  if filterMatcher and filterMatcher(packageAddress) then return true end
  return false
end

---Legacy addr: syntax retained for existing Web Editor configurations.
---Its historic case-insensitive substring semantics are intentionally unchanged.
local function legacyAddressMatch(itemDetail, pattern)
  local address, status = getPackageAddress(itemDetail)
  if status ~= 'ok' then return false, status end
  return string.find(string.lower(address), string.lower(pattern), 1, true) ~= nil, 'ok'
end

---Tokenize filter text while preserving quoted/escaped whitespace and separators.
---The outer grammar remains OR ('|') of AND (whitespace-separated) terms.
local function tokenizeFilterExpression(expression)
  local groups = {}
  local currentGroup = {}
  local token = {}
  local inQuotes = false
  local escaped = false

  local function flushToken()
    if #token > 0 then
      currentGroup[#currentGroup + 1] = table.concat(token)
      token = {}
    end
  end

  local function flushGroup()
    flushToken()
    if #currentGroup > 0 then
      groups[#groups + 1] = currentGroup
      currentGroup = {}
    end
  end

  for i = 1, #expression do
    local char = string.sub(expression, i, i)
    if escaped then
      token[#token + 1] = '\\'
      token[#token + 1] = char
      escaped = false
    elseif char == '\\' then
      escaped = true
    elseif char == '"' then
      inQuotes = not inQuotes
    elseif not inQuotes and char == '|' then
      flushGroup()
    elseif not inQuotes and string.match(char, '%s') then
      flushToken()
    else
      token[#token + 1] = char
    end
  end

  if escaped then token[#token + 1] = '\\' end
  if inQuotes then return nil, 'unclosed quote in filter expression' end
  flushGroup()
  return groups
end

---Get a filter function for a single argument (without OR/AND operators).
local function getSingleFilterFn(rawFilter)
  local negate = false
  if string.sub(rawFilter, 1, 1) == '!' then
    negate = true
    rawFilter = string.sub(rawFilter, 2)
  end

  -- New Create-compatible package address syntax. Preserve case and spaces:
  -- Create's String.matches() address matching is case-sensitive.
  if string.sub(rawFilter, 1, 1) == '#' then
    local encodedPattern = string.sub(rawFilter, 2)
    local pattern, decodeError = decodeUnicodeEscapes(encodedPattern)
    if not pattern then
      return function() return false end
    end
    local matcher
    local blankPattern = isBlankAddress(pattern)
    if not blankPattern then
      matcher = getCompiledGlob(pattern)
      if not matcher then
        return function() return false end
      end
    end
    return function(itemDetail)
      local address, status = getPackageAddress(itemDetail)
      if status == 'unknown' then return false end
      if status == 'not_package' then return negate end
      local matched
      if blankPattern then
        matched = isBlankAddress(address)
      else
        matched = createAddressMatch(address, pattern, matcher)
      end
      return negate and not matched or (not negate and matched)
    end
  end

  -- All pre-existing filter types retain their previous lowercase behavior.
  local jeiFilterSingle = string.lower(string.gsub(rawFilter, '%s', ''))
  local filterFn

  if string.find(jeiFilterSingle, '^@') then
    filterFn = function(itemDetail) return modNameMatch(itemDetail, jeiFilterSingle) end
  elseif string.find(jeiFilterSingle, '^&') then
    filterFn = function(itemDetail) return itemIdMatch(itemDetail, jeiFilterSingle) end
  elseif string.find(jeiFilterSingle, '^%$') then
    filterFn = function(itemDetail) return tagMatch(itemDetail, jeiFilterSingle) end
  elseif string.find(jeiFilterSingle, '^~') then
    filterFn = function(itemDetail) return nbtHashMatch(itemDetail, jeiFilterSingle) end
  elseif string.find(jeiFilterSingle, '^addr:') then
    local addressPattern = string.sub(jeiFilterSingle, 6)
    filterFn = function(itemDetail)
      local matched, status = legacyAddressMatch(itemDetail, addressPattern)
      if status == 'unknown' then return false end
      return status == 'ok' and matched or false
    end
    if negate then
      return function(itemDetail)
        local matched, status = legacyAddressMatch(itemDetail, addressPattern)
        if status == 'unknown' then return false end
        if status == 'not_package' then return true end
        return not matched
      end
    end
  else
    filterFn = function(itemDetail) return displayNameMatch(itemDetail, jeiFilterSingle) end
  end

  if negate then
    return function(itemDetail) return not filterFn(itemDetail) end
  end
  return filterFn
end

local function getUnionFilterFn(tokens)
  local matchAll = {}
  for _, token in ipairs(tokens) do
    matchAll[#matchAll + 1] = getSingleFilterFn(token)
  end

  return function(itemDetail)
    for _, subFilter in ipairs(matchAll) do
      if not subFilter(itemDetail) then return false end
    end
    return true
  end
end

---Get a filter function for the full JEI-like expression.
local function getFilterFn(jeiFilter)
  if jeiFilter == nil or string.gsub(jeiFilter, '%s', '') == '' then
    return function() return true end
  end

  local groups, tokenizeError = tokenizeFilterExpression(jeiFilter)
  if not groups then
    return function() return false end
  end

  local matchAny = {}
  for _, group in ipairs(groups) do
    matchAny[#matchAny + 1] = getUnionFilterFn(group)
  end

  return function(itemDetail)
    for _, subFilter in ipairs(matchAny) do
      if subFilter(itemDetail) then return true end
    end
    return false
  end
end

return {
  getFilterFn = getFilterFn,
}
