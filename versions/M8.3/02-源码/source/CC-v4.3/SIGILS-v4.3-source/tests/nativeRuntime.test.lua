local R=require('sigils.slotRuntime')
local Codec=require('sigils.slotCodec')
local f={groups={g={slots={}}}}
for i=1,10000 do f.groups.g.slots[i]={periphId='vault',slot=i} end
R.compact(f);local s=f.groups.g.slots
assert(#s.runs==1 and s[1]==nil and R.whole(s,function() return 10000 end))
local n=0; for _,slot in R.blocks(s) do n=n+1 end;assert(n==1)
local first;for i,slot in R.iter(s) do first=first or slot;assert(first.slot==1 and i==slot.slot) end
assert(not R.whole({runs={{'x',1,2},{'x',2,2}}},function() return 3 end))
assert(#R.expand(f).groups.g.slots==10000)
NATIVE_TEST=true
Codec.decodeSlots=function() error('transport must not expand whole arrays') end
dofile('tests/pipeExecution.test.lua')
