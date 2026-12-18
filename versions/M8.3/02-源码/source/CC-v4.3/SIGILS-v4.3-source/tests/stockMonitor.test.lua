local S=require('sigils.stockMonitor')
local calls,cap=0,27
local items={{name='a',count=2},{name='b',count=7},{name='a',count=12},{name='c',count=7},{name='d',count=4},{name='e',count=1}}
peripheral={isPresent=function(id)return id~='offline' end,wrap=function(id)return {
  size=function()return cap end,list=function()calls=calls+1;if id=='bad' then error('offline') end;return items end}end}
local g={};local f={machines={},groups=g,pipes={},missing={off=true}}
local function add(name,id,n) local s={};for i=1,n do s[i]={periphId=id,slot=i} end;g[name]={slots=s} end
add('a','box',6);add('b','box',1);add('c','bad',1);add('d','off',1);add('e','offline',1);add('m','box',1)
g.m.slots[2]={periphId='other',slot=3};g.m.slots[3]={periphId='other',slot=3}
local ids={'a','b','c','d','e','m','absent'}
for i=1,2 do
 calls=0;local t=S.sample(f,ids,false)
 assert(t.a.state=='ok' and t.a.items[1].name=='a' and t.a.items[1].count==14 and #t.a.items==3 and t.a.items[2].name=='b' and t.a.other==2)
 assert(t.b.items[1].count==2 and t.c.state=='unavailable' and t.m.items[1].count==14 and calls==3)
 assert(t.d.state=='missing' and t.e.state=='missing' and t.absent.state=='missing')
 require('sigils.slotRuntime').compact(f)
end
calls=0;cap=63000;assert(S.sample(f,{'b'},false).b.state=='manual' and calls==0)
assert(S.sample(f,{'b'},true).b.items[1].count==2 and calls==1)
assert(require('sigils.concurrencyPool').getStats().active==0)
os.epoch=function()return 1000 end
local response
require('sigils.utils').serializeJson=function(v) response=v;return true,'ok' end
local function request(n,manual)
 local groupIds={};for i=1,n do groupIds[i]='b' end
 require('sigils.monitor').reply({ws={send=function(s)assert(s=='ok') end}},f,{reqId='read',groupIds=groupIds,manual=manual})
 assert(response.type=='MonitorSample' and response.reqId=='read' and response.v==2)
 return response.ok
end
assert(not request(9,false) and not request(2,true) and request(0,false) and request(1,true))
