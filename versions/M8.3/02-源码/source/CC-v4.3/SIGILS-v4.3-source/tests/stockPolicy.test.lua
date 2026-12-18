local P = require('sigils.stockPolicy')
local p={from='a',to='b',refillBelow=16,refillTo=64,reserve=512,limit=32,intervalTicks=20}
local function expect(active,s,d,q,f,reason)
  local amount, filling, state = P.decide(p,active,s,d)
  assert(amount==q and filling==f and state==reason)
end
expect(false,1024,16,0,false,'satisfied')
expect(false,1024,15,32,true)
expect(true,1024,47,17,true)
expect(true,1024,64,0,false,'satisfied')
expect(false,1024,40,0,false,'satisfied')
expect(true,1024,40,24,true)
expect(false,520,15,8,true)
expect(true,512,23,0,true,'reserved')
assert(P.decide({},false,0,0)==nil)
local s=P.start(p,0); s.filling=true
assert(not P.start(p,0.95))
local clone={}; for k,v in pairs(p) do clone[k]=v end
P.commit({id=p},{id=clone}); assert(not P.start(clone,0.99))
assert(P.start(clone,1).filling); assert(P.start(clone,123)); assert(not P.start(clone,123.01))
clone.to='z'; assert(not P.start(clone,123.02).filling)
P.reset(p); assert(not P.start(p,0).filling)
