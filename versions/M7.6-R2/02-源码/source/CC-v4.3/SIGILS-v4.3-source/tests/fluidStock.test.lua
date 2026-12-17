local S=require('sigils.stockMonitor')
local calls=0
peripheral={isPresent=function()return true end,wrap=function(id)
 if id=='fluidTank_58' then return {getInfo=function() calls=calls+1;return {fluid='minecraft:water',amount=7500,capacity=10000} end,tanks=function()error('unnecessary second read')end} end
 if id=='fluidTank_59' then return {getInfo=function()return {amount=0,capacity=3000} end} end
 if id=='basin' then return {tanks=function()return {[2]={name='minecraft:water',amount=100},[5]={name='milk',amount=12},[9]={name='minecraft:water',amount=200}}end} end
 return {tanks=function()error('read failed')end}
end}
local function g(...)local t={fluid=true,slots={}};for _,id in ipairs({...})do table.insert(t.slots,{periphId=id})end;return t end
local f={groups={a=g('fluidTank_58','fluidTank_58'),b=g('fluidTank_59'),c=g('fluidTank_58','fluidTank_59'),d=g('basin','fluidTank_58'),e=g('bad'),h=g('off')},missing={off=true}}
for i=1,2 do
 local s=S.sample(f,{'a','b','c','d','e','h'},false)
 assert(s.a.total==7500 and s.a.capacity==10000 and calls==i)
 assert(s.b.fluid and s.b.total==0 and s.b.capacity==3000 and #s.b.items==0)
 assert(s.c.total==7500 and s.c.capacity==13000)
 assert(s.d.total==7812 and s.d.items[1].count==7800 and s.d.items[2].count==12 and s.d.capacity==nil)
 assert(s.e.state=='unavailable' and s.h.state=='missing')
 require('sigils.slotRuntime').compact(f)
end
