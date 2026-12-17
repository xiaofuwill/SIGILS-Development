local devices, tick = {}, 0
os.clock = function() return tick end
os.epoch = function() return tick*1000 end
peripheral = { wrap=function(id) return devices[id] end, isPresent=function(id) return devices[id]~=nil end }
package.loaded['sigils.logging']={LOGGER={warn=function() end}}
local transport = require('sigils.packageTransport')
local calls, moves, held, route, busy = 0, 0, nil, 'farm_A', false
local ore = {name='minecraft:iron_ingot', count=12}
local source = {getPackage=function() return held end, list=function() return {ore} end,
  getAddress=function() return route end, makePackage=function() calls=calls+1; return not busy end}
devices.src=source; devices.dest={getAddress=function() return 'farm_B' end}
local groups={s={slots={{periphId='src',slot=1}}},d={slots={{periphId='dest',slot=1}}}}
local pipe={from='s',to='d',limit=1,filter='&iron_ingot'}
local function run()
  local handled,moved,writes,made=transport.process(pipe,groups)
  assert(handled); return moved,writes,made
end
run(); assert(calls==0,'wrong destination')
route='farm_B'; pipe.filter='&gold'; run(); assert(calls==0,'wrong item')
pipe.filter='&iron_ingot'; pipe.enabled=false; run(); assert(calls==0,'disabled')
pipe.enabled=true; busy=true; run(); run(); assert(calls==1,'busy loop')
busy=false; tick=1; local moved,writes,made=run(); assert(calls==2 and made==1 and moved==0 and writes==0)
held={address='farm_B',list=function() return {ore} end}; source.pushPackage=function() moves=moves+1; return 1 end
assert(run()==1 and moves==1 and calls==2,'held content whitelist')
pipe.filter='!&iron_ingot'; run(); assert(moves==1,'held blacklist')
held=nil; tick=2; pipe.filter=''; source.list=function() return {} end; run(); assert(calls==2,'empty inventory')
source.list=function() held={address='other'}; return {ore} end; run(); assert(calls==2,'box arrived while listing')
held=nil; source.list=function() return {ore,{name='create:cardboard_package',count=1}} end
run(); assert(calls==2,'no nested boxes')
pipe.filter='&iron_ingot'; source.list=function() return {ore,{name='minecraft:coal',count=1}} end
run(); assert(calls==2,'mixed inventory must not bypass whitelist')
held={address='farm_B',list=function() return {ore} end}; pipe.filter='#farm_B !&iron_ingot'
run(); assert(moves==1,'address must not bypass blacklist')
held={address='farm_B'}; run(); assert(moves==1,'opaque box content unknown')
source.pushPackage=nil; pipe.filter=''; devices.dest.getPackage=function() return {} end
devices.dest.pullPackage=function() error('occupied destination') end
run(); assert(moves==1)
print('HBF makePackage and content gates passed')
