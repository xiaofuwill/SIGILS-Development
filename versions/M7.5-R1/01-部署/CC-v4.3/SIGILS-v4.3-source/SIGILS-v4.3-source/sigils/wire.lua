local Codec = require('sigils.slotCodec')
local Wire = {}

-- Validate the representation at ingress, then run the existing allowlist and
-- whole-transaction ownership checks on physical slots, never synthetic pins.
function Wire.request(m)
  assert(type(m)=='table' and m.v==2 and type(m.type)=='string','V2 only')
  m.v=nil
  local left=131072
  local function convert(q)
    assert(type(q)=='table' and q.type~='BatchRequest','nested batch')
    local g = q.type=='GroupAdd' and q.group or q.type=='GroupEdit' and q.edits
    if not g then return end
    assert(type(g)=='table' and g.slots==nil and g.autoFull==nil,'invalid V2 group')
    if g.ranges~=nil then
      local slots=Codec.decodeSlots({runs=g.ranges})
      left=left-#slots; assert(left>=0,'request slot limit')
      g.ranges=nil; g.slots=slots
    end
  end
  if m.type=='BatchRequest' then
    assert(type(m.requests)=='table')
    for _,q in pairs(m.requests) do convert(q) end
  else convert(m) end
  return m
end

-- jsondiffpatch needs only the new value for a replacement. Deletions and
-- replacements carry zero in place of their unused before-image (no undo).
local function groupDelta(d)
  if d[3]==0 and d[2]==0 then return {0,0,0} end
  if d[1] then
    local g=d[#d]; if type(g)~='table' or not g.slots then return d end
    local v={ranges=Codec.encodeSlots(g.slots).runs}
    for k,x in pairs(g) do if k~='slots' then v[k]=x end end
    if #d==1 then return {v} end
    return {0,v}
  end
  if d.slots then
    local a=d.slots
    d.ranges={0,Codec.encodeSlots(a[#a]).runs}; d.slots=nil
  end
  return d
end
function Wire.response(m)
  m.v=2
  if m.factory then m.factory=Codec.encodeFactory(m.factory).factory end
  if m.diff then
    for _,delta in ipairs(m.diff) do
      for id,d in pairs(delta.groups or {}) do delta.groups[id]=groupDelta(d) end
    end
    if #m.diff==0 and textutils and textutils.empty_json_array then m.diff=textutils.empty_json_array end
  end
  return m
end
return Wire
