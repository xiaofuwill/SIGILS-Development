-- Runtime switch is deliberately separate from the mandatory disk/wire codec.
-- Never rely on __len, __pairs or version-specific ipairs metamethods on CC.
local Codec=require('sigils.slotCodec')
local R={}
function R.compact(factory)
  for _,g in pairs(factory.groups) do
    if not g.slots.runs then g.slots=Codec.encodeSlots(g.slots) end
  end
  return factory
end
function R.expand(staged)
  for _,g in pairs(staged.groups) do
    if g.slots.runs then g.slots=Codec.decodeSlots(g.slots) end
  end
  return staged
end
-- Returns fresh values: the order lists may retain them past the next yield.
function R.iter(slots)
  if not slots.runs then return ipairs(slots) end
  local idx,runNo,number=0,1,nil
  return function()
    local r=slots.runs[runNo]; if not r then return end
    idx=idx+1
    if r.raw then runNo=runNo+1; return idx,r.raw end
    local s={periphId=r[1],slot=number or r[2]}
    if r[3] and s.slot<r[3] then number=s.slot+1
    else runNo=runNo+1;number=nil end
    return idx,s
  end
end
-- Per-device loops need one representative per segment, not per physical slot.
function R.blocks(slots)
  if not slots.runs then return ipairs(slots) end
  local i=0
  return function()
    i=i+1;local r=slots.runs[i];if not r then return end
    return i,r.raw or {periphId=r[1],slot=r[2]}
  end
end
function R.any(slots)
  return slots and (slots.runs or slots)[1]~=nil
end
-- A conservative proof: mixed order and holes fall back to the precise path.
function R.whole(slots,size)
  if not R.any(slots) then return false end
  local counts={}
  if slots.runs then
    for _,r in ipairs(slots.runs) do
      if r.raw or not r[3] or r[2]~=(counts[r[1]] or 0)+1 then return false end
      counts[r[1]]=r[3]
    end
  else
    for _,s in ipairs(slots) do
      local n=(counts[s.periphId] or 0)+1
      if s.slot~=n then return false end
      counts[s.periphId]=n
    end
  end
  for id,n in pairs(counts) do if size(id)~=n then return false end end
  return true
end
return R
                                                        	
