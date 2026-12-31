---nickname.lua: the single definition of the RFC section 2.1 nickname key.
---
---Pure Lua, no CC APIs at load time, so both the CC runtime and the Web
---derivation contract can share the exact same six-byte trim rule.
local Nickname = {}

---Remove leading and trailing ASCII whitespace from a nickname.
---Only the six bytes the RFC fixes (space, TAB, LF, VT, FF, CR) are trimmed;
---U+00A0 / U+3000 / other Unicode spaces are significant and must survive.
function Nickname.trim (value)
  if type(value) ~= 'string' then return nil end
  local trimmed = value:gsub('^[ \9\10\11\12\13]+', '')
  trimmed = trimmed:gsub('[ \9\10\11\12\13]+$', '')
  return trimmed
end

---True when a nickname is present and not empty after trimming.
function Nickname.isPresent (value)
  local trimmed = Nickname.trim(value)
  return trimmed ~= nil and trimmed ~= ''
end

return Nickname       	    
