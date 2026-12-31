---Create-compatible package-address Glob matcher.
---This intentionally implements Create's Glob syntax, not Lua patterns or PCRE.

local MAX_PATTERN_BYTES = 256
local MAX_TOKENS = 256
local MAX_EXPANSIONS = 64

local function decodeUtf8(value)
  local chars = {}
  local i = 1
  local length = #value
  while i <= length do
    local first = string.byte(value, i)
    local width = 1
    if first >= 0xC2 and first <= 0xDF then
      width = 2
    elseif first >= 0xE0 and first <= 0xEF then
      width = 3
    elseif first >= 0xF0 and first <= 0xF4 then
      width = 4
    end

    if i + width - 1 > length then width = 1 end
    local valid = true
    if width > 1 then
      for j = i + 1, i + width - 1 do
        local byte = string.byte(value, j)
        if byte < 0x80 or byte > 0xBF then valid = false; break end
      end
      if not valid then width = 1 end
    end

    local text = string.sub(value, i, i + width - 1)
    local codepoint
    if width == 1 then
      codepoint = first
    elseif width == 2 then
      codepoint = (first - 0xC0) * 0x40 + (string.byte(value, i + 1) - 0x80)
    elseif width == 3 then
      codepoint = (first - 0xE0) * 0x1000
        + (string.byte(value, i + 1) - 0x80) * 0x40
        + (string.byte(value, i + 2) - 0x80)
    else
      codepoint = (first - 0xF0) * 0x40000
        + (string.byte(value, i + 1) - 0x80) * 0x1000
        + (string.byte(value, i + 2) - 0x80) * 0x40
        + (string.byte(value, i + 3) - 0x80)
    end
    chars[#chars + 1] = { text = text, codepoint = codepoint }
    i = i + width
  end
  return chars
end

local function parsePattern(pattern)
  if type(pattern) ~= 'string' or pattern == '' then
    return nil, 'address pattern is empty'
  end
  if #pattern > MAX_PATTERN_BYTES then
    return nil, 'address pattern is too long'
  end

  local chars = decodeUtf8(pattern)
  local index = 1
  local tokenCount = 0

  local function addToken(tokens, token)
    tokenCount = tokenCount + 1
    if tokenCount > MAX_TOKENS then error('address pattern has too many tokens') end
    tokens[#tokens + 1] = token
  end

  local parseSequence
  parseSequence = function(stopAtBrace, inBrace)
    local tokens = {}
    while index <= #chars do
      local current = chars[index].text
      local cp = chars[index].codepoint

      if current == '}' then
        if stopAtBrace then return tokens, '}' end
        error("unmatched '}' in address pattern")
      elseif current == ',' and inBrace then
        return tokens, ','
      elseif current == '\\' then
        index = index + 1
        if index > #chars then error('trailing escape in address pattern') end
        addToken(tokens, { kind = 'literal', text = chars[index].text })
        index = index + 1
      elseif current == '*' then
        if #tokens == 0 or tokens[#tokens].kind ~= 'star' then
          addToken(tokens, { kind = 'star' })
        end
        index = index + 1
      elseif current == '?' then
        addToken(tokens, { kind = 'any' })
        index = index + 1
      elseif current == '[' then
        index = index + 1
        local negated = false
        if index <= #chars and chars[index].text == '!' then
          negated = true
          index = index + 1
        end
        local members = {}
        local closed = false
        while index <= #chars do
          if chars[index].text == ']' then
            closed = true
            index = index + 1
            break
          end
          local left = chars[index]
          if left.text == '\\' then
            index = index + 1
            if index > #chars then error('trailing escape in character set') end
            left = chars[index]
          end
          index = index + 1

          if index + 1 <= #chars and chars[index].text == '-' and chars[index + 1].text ~= ']' then
            local right = chars[index + 1]
            if right.text == '\\' then
              if index + 2 > #chars then error('trailing escape in character range') end
              right = chars[index + 2]
              index = index + 3
            else
              index = index + 2
            end
            if left.codepoint > right.codepoint then
              error('descending character range in address pattern')
            end
            members[#members + 1] = { first = left.codepoint, last = right.codepoint }
          else
            members[#members + 1] = { first = left.codepoint, last = left.codepoint }
          end
        end
        if not closed then error("unclosed '[' in address pattern") end
        if #members == 0 then error('empty character set in address pattern') end
        addToken(tokens, { kind = 'class', negated = negated, members = members })
      elseif current == '{' then
        if inBrace then error('nested brace groups are not supported by Create Glob') end
        index = index + 1
        local alternatives = {}
        while true do
          local alternative, delimiter = parseSequence(true, true)
          alternatives[#alternatives + 1] = alternative
          if delimiter == '}' then
            index = index + 1
            break
          elseif delimiter == ',' then
            index = index + 1
          else
            error("unclosed '{' in address pattern")
          end
          if #alternatives >= MAX_EXPANSIONS then
            error('too many address-pattern alternatives')
          end
        end
        addToken(tokens, { kind = 'alternatives', values = alternatives })
      else
        addToken(tokens, { kind = 'literal', text = current })
        index = index + 1
      end
    end

    if stopAtBrace then error("unclosed '{' in address pattern") end
    return tokens, nil
  end

  local ok, tokens, delimiter = pcall(parseSequence, false, false)
  if not ok then return nil, tostring(tokens) end
  if delimiter ~= nil then return nil, 'unexpected address-pattern delimiter' end
  return tokens
end

local function expandTokens(tokens)
  local expanded = { {} }
  for _, token in ipairs(tokens) do
    if token.kind == 'alternatives' then
      local alternatives = {}
      for _, alternative in ipairs(token.values) do
        local expandedAlternative = expandTokens(alternative)
        for _, variant in ipairs(expandedAlternative) do
          alternatives[#alternatives + 1] = variant
          if #alternatives > MAX_EXPANSIONS then
            error('too many address-pattern alternatives')
          end
        end
      end
      local combined = {}
      for _, prefix in ipairs(expanded) do
        for _, suffix in ipairs(alternatives) do
          local variant = {}
          for _, part in ipairs(prefix) do variant[#variant + 1] = part end
          for _, part in ipairs(suffix) do variant[#variant + 1] = part end
          combined[#combined + 1] = variant
          if #combined > MAX_EXPANSIONS then
            error('too many address-pattern alternatives')
          end
        end
      end
      expanded = combined
    else
      for _, variant in ipairs(expanded) do variant[#variant + 1] = token end
    end
  end
  return expanded
end

local function matchesVariant(inputChars, tokens)
  local memo = {}
  local inputLength = #inputChars
  local tokenLength = #tokens

  local function matchAt(tokenIndex, inputIndex)
    local key = tokenIndex .. ':' .. inputIndex
    local cached = memo[key]
    if cached ~= nil then return cached end

    local result
    if tokenIndex > tokenLength then
      result = inputIndex > inputLength
    else
      local token = tokens[tokenIndex]
      if token.kind == 'star' then
        result = matchAt(tokenIndex + 1, inputIndex)
          or (inputIndex <= inputLength and matchAt(tokenIndex, inputIndex + 1))
      elseif inputIndex > inputLength then
        result = false
      elseif token.kind == 'any' then
        result = matchAt(tokenIndex + 1, inputIndex + 1)
      elseif token.kind == 'literal' then
        result = inputChars[inputIndex].text == token.text
          and matchAt(tokenIndex + 1, inputIndex + 1)
      elseif token.kind == 'class' then
        local cp = inputChars[inputIndex].codepoint
        local contained = false
        for _, member in ipairs(token.members) do
          if cp >= member.first and cp <= member.last then
            contained = true
            break
          end
        end
        if token.negated then contained = not contained end
        result = contained and matchAt(tokenIndex + 1, inputIndex + 1)
      else
        result = false
      end
    end

    memo[key] = result
    return result
  end

  return matchAt(1, 1)
end

local function compile(pattern)
  local tokens, parseError = parsePattern(pattern)
  if not tokens then return nil, parseError end

  local ok, variants = pcall(expandTokens, tokens)
  if not ok then return nil, tostring(variants) end

  return function(value)
    if type(value) ~= 'string' then return false end
    local inputChars = decodeUtf8(value)
    for _, variant in ipairs(variants) do
      if matchesVariant(inputChars, variant) then return true end
    end
    return false
  end
end

return {
  compile = compile,
}
                                                                                              	 			
