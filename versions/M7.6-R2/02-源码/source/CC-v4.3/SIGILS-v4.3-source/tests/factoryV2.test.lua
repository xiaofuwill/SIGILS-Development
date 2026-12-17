-- Offline V2 startup with real factory / recovery / Unicode guard, a memory
-- filesystem, and opaque document keys standing in for the CC JSON library.
unpack = unpack or table.unpack
local live = '//factory-v2.json'
local old = '//factory.json'
local files = {[old]='v1', [old..'.bak']='v1-backup', [old..'.tmp']='v1-temp', [old..'.corrupt-1']='archive'}
local docs, serial, writes = {}, 0, 0
local forbidden, failMove, alterWrite, failCopy = false, false, false, false
local function guard(path)
  if path:sub(1,#old) == old then forbidden=true; error('legacy access: '..path) end
end
fs = {
  exists=function(path) guard(path); return files[path] ~= nil end,
  isDir=function() return false end,
  getDir=function() return '' end,
  list=function()
    local out={}; for path in pairs(files) do out[#out+1]=path:sub(3) end; return out
  end,
  delete=function(path) guard(path); files[path]=nil end,
  copy=function(a,b)
    guard(a); guard(b); assert(not files[b]); assert(files[a])
    if failCopy and b==live..'.bak.tmp' then error('disk full') end
    files[b]=files[a]
  end,
  move=function(a,b)
    guard(a); guard(b); assert(not files[b]); assert(files[a])
    if failMove and a==live..'.tmp' then error('promotion failure') end
    files[b],files[a]=files[a],nil
  end,
  open=function(path,mode)
    guard(path)
    if mode=='r' then return {readAll=function() return files[path] end, close=function() end} end
    assert(mode=='w'); writes=writes+1
    return {write=function(bytes) files[path]=alterWrite or bytes end, close=function() end}
  end,
}
textutils = {
  json_null={}, empty_json_array={},
  serializeJSON=function(value, options)
    assert(options.unicode_strings)
    if value.value then return [[{"value":"\u4E3B"}]] end
    assert(value.formatVersion==2 and value.factory.groups)
    serial=serial+1
    local key='V2-'..serial
    docs[key]=value
    return key
  end,
  unserializeJSON=function(key,options)
    if key=='config' then return {} end
    assert(options.parse_null and options.parse_empty_array)
    return docs[key]
  end,
}
shell={dir=function() return '' end}
os.epoch=function() return 1750000000000 end
os.clock=function() return 0 end
os.sleep=function() error('unexpected watchdog restart') end
local noop=function() end
local seen
package.loaded['sigils.PeripheralCache']={}
package.loaded['sigils.machine']={}
package.loaded['sigils.pipe']={}
package.loaded['sigils.websocket']={}
package.loaded['sigils.controller']={listenForCcpipesEvents=function(_,f) seen=f end}
package.loaded['sigils.logging']={LOGGER={setLevel=noop,warn=noop,info=noop,error=noop,flush=noop},LEVELS={ERROR=1}}
peripheral={getNames=function() return {} end}
parallel={waitForAll=function(_,controller) controller(); error('quit successfully') end}
io.open=function(path)
  guard(path); assert(path=='//sigils-config-v2.json',path)
  return {read=function() return 'config' end, close=noop}
end
local Factory = require('sigils.factory')
local function start()
  seen=nil
  assert(loadfile('SIGILS-v4.3-source/sigils.lua'))()
  assert(not forbidden and files[old]=='v1' and files[old..'.bak']=='v1-backup' and files[old..'.tmp']=='v1-temp')
  return seen
end
-- A legacy-only machine starts as a new, empty V2 installation.
assert(next(start().machines)==nil)
assert(files[live] and files[live..'.bak']==files[live])
assert(next(start().groups)==nil)
local blank=files[live]
local f={machines={m={id='m',groups={'a','b'}}},groups={
  a={id='a',nickname='主仓库',slots={{periphId='x',slot=1},{periphId='x',slot=2}}},
  b={id='b',slots={{periphId='y',slot=4,extra='扩展'}}},
},pipes={p={id='p',from='a',to='b',enabled=false,priority=5,limit=0}},missing={},available={}}
assert(Factory.saveFactory(f))
local good=files[live]
local a=docs[good].factory.groups.a
assert(a.slots==nil and #a.ranges==1 and a.ranges[1][3]==2 and f.groups.a.ranges==nil)
assert(files[live..'.bak']==blank and Factory.isFactoryHealthy())
assert(Factory.loadFactory().groups.b.slots[1].extra=='扩展')
-- Reject a different yet well-formed file, failed backup and failed promotion.
alterWrite=blank; assert(not pcall(Factory.saveFactory,f)); alterWrite=false
assert(files[live]==good and files[live..'.bak']==blank)
failCopy=true; assert(not pcall(Factory.saveFactory,f)); failCopy=false
assert(files[live]==good and files[live..'.bak']==blank)
failMove=true; assert(not pcall(Factory.saveFactory,f)); failMove=false
assert(files[live]==good and files[live..'.bak']==good)
assert(Factory.recoverFactory().status=='healthy')
-- A structurally plausible V2 range bomb must not mask a valid backup.
docs.bomb={formatVersion=2,factory={machines={m={id='m',groups={'g'}}},groups={g={id='g',ranges={{'x',1,2147483647}}}},pipes={},missing={},available={}}}
docs.legacy=f
files[live],files[live..'.tmp'],files[live..'.prev']='bomb','legacy','bomb'
assert(not Factory.isFactoryHealthy() and not Factory.backupFactory() and files[live..'.bak']==good)
local recovered=Factory.recoverFactory()
assert(recovered.source==live..'.bak' and files[recovered.archives.live]=='bomb' and files[recovered.archives.source]==good)
local loaded=start()
assert(loaded.groups.a.slots[2].slot==2 and loaded.groups.a.nickname=='主仓库' and loaded.pipes.p.enabled==false)
assert(loaded.groups.a.ranges==nil and files[live]==files[live..'.bak'])
-- The refresh hook runs after reconnect cleared missing, includes its diff,
-- and the new range survives a V2 save/load cycle.
assert(loaded.missing.x)
loaded.groups.a.autoFull={x=2}
local cache=package.loaded['sigils.PeripheralCache']
local device={pushItems=noop,size=function() return 4 end}
cache.wrap=function(id) if id=='x' then return device end end
cache.getInventorySize=device.size
cache.isPackageEndpoint=function() return false end
peripheral.getNames=function() return {'x'} end
local changes=Factory.updateWithPeriphChanges(loaded)
assert(not loaded.missing.x and #loaded.groups.a.slots==4)
assert(changes[#changes].groups.a.slots[2][4].slot==4)
assert(Factory.saveFactory(loaded) and docs[files[live]].factory.groups.a.ranges[1][3]==4)
assert(Factory.loadFactory().groups.a.autoFull.x==4)
-- Legacy-shaped data at the V2 path is damage, not permission to migrate.
files[live],files[live..'.bak']='legacy','bomb'
files[live..'.tmp']=good
assert(not pcall(Factory.saveFactory,f) and files[live..'.tmp']==good)
files[live..'.tmp']=nil
local before=writes
assert(not start() and writes==before and files[live]=='legacy' and files[live..'.bak']=='bomb')
