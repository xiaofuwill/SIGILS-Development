local Codec = require('sigils.slotCodec')
local function rejects(fn, value) assert(not pcall(fn, value), 'accepted malformed input') end
local function slot(n, id) return { periphId = id or '箱子', slot = n } end
local extra = { periphId = '箱子', slot = 5, future = { label = '扩展' } }
local slots = {slot(1), slot(2), slot(2), slot(4), extra, slot(6), slot(nil), slot(7), slot(8,'b'), slot(2147483647)}
local token = Codec.encodeSlots(slots)
local r = token.runs
assert(#r == 9 and r[1][1] == '箱子' and r[1][2] == 1 and r[1][3] == 2)
assert(r[2][2] == 2 and r[2][3] == 2 and r[3][2] == 4)
assert(r[4].raw.future.label == '扩展' and r[5][2] == 6 and #r[6] == 1 and r[8][1] == 'b')
local back = Codec.decodeSlots(token)
for i,s in ipairs(slots) do assert(back[i].slot == s.slot and back[i].periphId == s.periphId) end
assert(#back == #slots and back[5].future.label == '扩展')
back[5].slot = 1
assert(extra.slot == 5 and r[4].raw.slot == 5)
textutils = {empty_json_array = {}, json_null = {}}
local groupSlots = {slot(1),slot(2),extra,slot(7)}
local f = { machines={m={id='m',groups={'g','empty'}}, spare={id='spare',groups={}}}, pipes={}, missing={}, available={}, groups={
  g={id='g',slots=groupSlots,autoFull={},nickname='库房'}, empty={id='empty',slots={}} }, other='keep' }
local d = Codec.encodeFactory(f)
assert(d.formatVersion == 2 and d.factory.groups.g.slots == nil and d.factory.groups.g.autoFull)
assert(f.groups.g.slots == groupSlots and f.groups.g.ranges == nil and d.factory.groups.empty.ranges == textutils.empty_json_array)
local decoded = Codec.decodeFactory(d)
assert(decoded.other == 'keep' and decoded.groups.g.nickname == '库房' and decoded.groups.g.autoFull)
assert(decoded.groups.g.ranges == nil and d.factory.groups.g.ranges and #decoded.groups.g.slots == #groupSlots)
assert(#decoded.groups.empty.slots == 0 and decoded.groups.empty.slots ~= textutils.empty_json_array)
assert(d.factory.machines.spare.groups == textutils.empty_json_array)
assert(decoded.machines.spare.groups ~= textutils.empty_json_array and #decoded.machines.spare.groups == 0)
local function badDoc(edit)
  local doc = Codec.encodeFactory(f)
  edit(doc.factory); rejects(Codec.decodeFactory, doc)
end
badDoc(function(v) v.groups.empty.ranges={{'箱子',2,6}} end)
badDoc(function(v) v.groups.empty.ranges={{raw=slot(5)}} end)
badDoc(function(v) v.groups.empty.ranges={{'fluid'}} end)
badDoc(function(v) v.machines.m.groups[1]='unknown' end)
badDoc(function(v) v.machines.m.groups[2]='g' end)
badDoc(function(v) v.groups.g.id='bad' end)
badDoc(function(v) v.groups.empty.fluid=1 end)
badDoc(function(v) v.groups.g.autoFull=true end)
badDoc(function(v) v.groups.g.autoFull={bad=999999} end)
badDoc(function(v) v.machines.m.groups={} end)
badDoc(function(v) v.pipes={p={id='p',from='g',to='unknown'}} end)
badDoc(function(v) v.pipes={p={id='p',from='g',to='empty',priority=1001}} end)
badDoc(function(v) v.available={x=1} end)
badDoc(function(v) v.missing=textutils.empty_json_array end)
for _,run in ipairs({{}, {''}, {'a',1}, {'a',1,2,3}, {'a',0,1}, {'a',1,1.1}, {'a',1,2147483648},
  {'a',3,2}, {'a',1,65537}, {'a',1,2147483647}, {raw=slot(1),extra=1}, {raw=slot(false)},
  {raw={}}, {raw=slot(0)}, {raw=slot(1),'a'}, {[1]='a',[3]=2}, textutils.json_null }) do
  rejects(Codec.decodeSlots, {runs={run}})
end
for _,bad in ipairs({{slot(0)}, {slot(1.5)}, {slot(2147483648)}, {slot(0/0)}, {slot('1')}, {slot(2,'')},
   {[2]=slot(1)}, {slot(1),bad=1}, {false}, textutils.json_null}) do rejects(Codec.encodeSlots,bad) end
rejects(Codec.decodeSlots, {runs={},slots={}})
rejects(Codec.decodeSlots, {runs={[2]={'a'}}})
rejects(Codec.decodeFactory, f)
f.groups.g.ranges = {}; rejects(Codec.encodeFactory, f)
d.factory.groups.g.slots = {}; rejects(Codec.decodeFactory, d)
d.factory.groups.g.slots = nil; d.formatVersion = 1; rejects(Codec.decodeFactory, d)
d.formatVersion = 2; d.factory.groups = { a={id='a',ranges={{'a',1,65536}}}, b={id='b',ranges={{'b',1,65536}}} }
d.factory.machines = {m={id='m',groups={'a','b'}}}
Codec.validateFactory(d)
d.factory.machines.m.groups[3] = 'c'
d.factory.groups.c = {id='c',fluid=true,ranges={{'c'}}}; rejects(Codec.decodeFactory, d)
-- Large regular inventories compress to one range each. A fluid pin may
-- coexist with physical slots on the same peripheral without colliding.
for _, size in ipairs({1620,10000}) do
  local large = {machines={},groups={},pipes={},missing={},available={}}
  for i=1,(size==1620 and 10 or 2) do
    local id='vault_'..i
    local list={}; for j=1,size do list[j]=slot(j,id) end
    large.machines[id]={id=id,groups={id}}
    large.groups[id]={id=id,slots=list,autoFull={[id]=size}}
  end
  large.groups.tank={id='tank',fluid=true,slots={slot(nil,'vault_1')}}
  large.machines.vault_1.groups[2]='tank'
  local doc=Codec.encodeFactory(large)
  local restored=Codec.decodeFactory(doc)
  for id,g in pairs(large.groups) do
    assert(#doc.factory.groups[id].ranges==1)
    assert(#restored.groups[id].slots==#g.slots and restored.groups[id].slots[1].slot==g.slots[1].slot)
    if not g.fluid then assert(restored.groups[id].autoFull[id]==size and restored.groups[id].slots[size].slot==size) end
  end
end
local full = {}; for i=1,65536 do full[i]=slot(i) end
assert(#Codec.decodeSlots(Codec.encodeSlots(full)) == 65536)
f.groups = { a={slots=full}, b={slots=full}, c={slots={slot(1)}} }; rejects(Codec.encodeFactory, f)
full[65537] = slot(65537); rejects(Codec.encodeSlots, full)
