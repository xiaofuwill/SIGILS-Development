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
    return string.match(string.lower(itemDetail.name), filter) ~= nil
  end
  return string.match(string.lower(itemDetail.displayName), filter) ~= nil
end

-- Compiled address patterns are independent of package identity. Keep this
-- cache bounded because filters can be edited remotely over time.
local GLOB_CACHE_LIMIT = 128
local globCache = {}
local globCacheOrder = {}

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

-- Match the same address shapes as the dedicated dispatcher. Unknown metadata
-- still fails closed for positive AND negated address filters.
local getPackageAddress = require('sigils.packageAddress').read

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
local function getSingleFilterFn(rawFilter, fields)
  local negate = false
  if string.sub(rawFilter, 1, 1) == '!' then
    negate = true
    rawFilter = string.sub(rawFilter, 2)
  end

  -- New Create-compatible package address syntax. Preserve case and spaces:
  -- Create's String.matches() address matching is case-sensitive.
  if string.sub(rawFilter, 1, 1) == '#' then
    fields.detail = true
    local pattern = string.sub(rawFilter, 2)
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
    fields.detail = true
    return function(itemDetail)
      -- Missing tags are unknown, not evidence for a negative term.
      if type(itemDetail.tags) ~= 'table' then return false end
      return tagMatch(itemDetail, jeiFilterSingle) ~= negate
    end
  elseif string.find(jeiFilterSingle, '^~') then
    filterFn = function(itemDetail) return nbtHashMatch(itemDetail, jeiFilterSingle) end
  elseif string.find(jeiFilterSingle, '^addr:') then
    fields.detail = true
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
    -- Registry selectors (including ^create:andesite_alloy$) are list-safe.
    -- Other plain terms require the real display name on every item lane.
    if fields.item and jeiFilterSingle:match('^%^?[%w_]+:[%w_/]+%$?$') then
      filterFn = function(item) return item.name:lower():match(jeiFilterSingle) ~= nil end
    else
      fields.detail = true
      return function(item)
        if fields.item and type(item.displayName) ~= 'string' then return false end
        return displayNameMatch(item, jeiFilterSingle) ~= negate
      end
    end
  end

  if negate then
    return function(itemDetail) return not filterFn(itemDetail) end
  end
  return filterFn
end

local function getUnionFilterFn(tokens, fields)
  local matchAll = {}
  for _, token in ipairs(tokens) do
    matchAll[#matchAll + 1] = getSingleFilterFn(token, fields)
  end

  return function(itemDetail)
    for _, subFilter in ipairs(matchAll) do
      if not subFilter(itemDetail) then return false end
    end
    return true
  end
end

---Get a filter function for the full JEI-like expression.
local function getFilterFn(jeiFilter, fields)
  fields = fields or {}
  if jeiFilter == nil or string.gsub(jeiFilter, '%s', '') == '' then
    return function() return true end
  end

  local groups, tokenizeError = tokenizeFilterExpression(jeiFilter)
  if not groups then
    return function() return false end
  end

  local matchAny = {}
  for _, group in ipairs(groups) do
    matchAny[#matchAny + 1] = getUnionFilterFn(group, fields)
  end

  return function(itemDetail)
    for _, subFilter in ipairs(matchAny) do
      if subFilter(itemDetail) then return true end
    end
    return false
  end
end

-- Only address and explicit box selectors may match an opaque wrapper. The
-- full expression must otherwise be tested against the actual contents.
local function needsPackageContents(expression)
  if not expression or not expression:find('%S') then return false end
  local groups = tokenizeFilterExpression(expression)
  if not groups then return true end
  for _, group in ipairs(groups) do
    for _, token in ipairs(group) do
      local s = token:lower():gsub('^!', '')
      if not (s:match('^#') or s:match('^addr:') or s == '@create' or s == '$create:packages'
        or s == '&cardboard_package' or s == '&package' or s == 'cardboard package') then return true end
    end
  end
  return false
end

return {
  -- Derive the dispatch decision from the same tokens as the predicate.
  compileItem = function(expression)
    local fields = {item=true}
    local matches = getFilterFn(expression, fields)
    return matches, fields.detail
  end,
  needsPackageContents = needsPackageContents,
  getFilterFn = getFilterFn,
}
