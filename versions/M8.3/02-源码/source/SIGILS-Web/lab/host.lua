-- Local ComputerCraft host. Only SIGILS modules are loaded; no game, fs or HTTP APIs.
unpack = table.unpack
local clock = 0
os.epoch = function() return math.floor(clock*1000) end
os.clock = function() return clock end
os.sleep = function() coroutine.yield('cycle') end
os.queueEvent = function() end
parallel = {waitForAll=function(...) for _,fn in ipairs({...}) do fn() end end}
package.loaded['cc.expect'] = {expect=function() end}
os.pullEvent = coroutine.yield
local function noop() end
package.loaded['sigils.logging'] = { LOGGER = {
  flush = noop, warn = noop, error = function(_, label, fields)
    io.stderr:write(label, ': ', tostring(fields and fields.reason), '\n')
  end,
} }

local sizes = {
  ['create:item_vault_54'] = 1620, ['create:item_vault_55'] = 10000,
  ['create:packager_0'] = 0, ['create:packager_1'] = 0,
  ['minecraft:chest_0'] = 27, ['minecraft:barrel_0'] = 27,
  ['minecraft:furnace_0'] = 3, ['minecraft:chest_1'] = 27,
  ['create:fluid_tank_0'] = 0, ['create:fluid_tank_1'] = 0,
  ['minecraft:barrel_9'] = 9,
  ['minecraft:hopper_0'] = 5, ['minecraft:barrel_1'] = 27,
}
-- Virtual inventories only. The production scheduler and counters run unchanged.
local contents = { ['minecraft:chest_0']={
  {name='minecraft:iron_ingot',count=64},{name='minecraft:iron_ingot',count=32},
  {name='minecraft:gold_ingot',count=32},{name='minecraft:copper_ingot',count=16},
  {name='minecraft:coal',count=8},{name='minecraft:redstone',count=4}} }
if distribution_preset then sizes,contents={},{} end
local scene
local function inventory(id)
  contents[id]=contents[id] or {}
  local slots=contents[id]
  local function detail(i)
    local v=slots[i]
    if v then return {name=v.name,count=v.count,maxCount=64,tags={},displayName=v.name} end
  end
  return {size=function() return sizes[id] end, getItemDetail=detail,
    list=function()
      if scene and scene.list then scene.list(id) end
      local t={};for i in pairs(slots) do t[i]=detail(i) end;return t
    end,
    pushItems=function(dest,i,limit,target)
      local v,to=slots[i],contents[dest]
      if not v or not to or not sizes[dest] then return 0 end
      if scene and scene.push then limit=scene.push(dest,v.name,limit) end
      local moved=0
      for j=target or 1,target or sizes[dest] do
        local d=to[j]
        if d~=v and (not d or d.name==v.name) and j<=sizes[dest] then
          local n=math.min((limit or 64)-moved, v.count,64-(d and d.count or 0))
          if n>0 then
            to[j]={name=v.name,count=(d and d.count or 0)+n}
            v.count=v.count-n; moved=moved+n
            if v.count==0 then slots[i]=nil; break end
            if moved==limit then break end
          end
        end
      end
      if scene and scene.receipt then return scene.receipt(moved) end
      return moved
    end}
end
peripheral = {
  getNames = function()
    local ids={}
    for id in pairs(sizes) do ids[#ids+1]=id end
    return ids
  end,
  isPresent = function(id) return sizes[id] ~= nil end,
  wrap = function(id)
    if id:match('^create:packager_') then
      return { makePackage = noop, getPackage = noop, getAddress = function() return id end,
        setAddress = noop, list = function() return {} end, getItemDetail = noop }
    end
    if sizes[id] == 0 then return {
      tanks = function() if id=='create:fluid_tank_0' then return {[2]={name='minecraft:water',amount=12000}} end;return {} end,
      getFluidCapacity = function() return 20000 end,
      pushFluid = function() return 0 end, -- read-only simulated tank
    } end
    if sizes[id] then return inventory(id) end
  end,
}

local Utils = require('sigils.utils')
local Factory = require('sigils.factory')
local Controller = require('sigils.controller')
require('sigils.batchValidation').setUnicodeSupported(true)

-- Replace CC textutils' table round trip and disk save, not the mutation handlers.
local function copy(value)
  if type(value) ~= 'table' then return value end
  local result = {}
  for k, v in pairs(value) do result[k] = copy(v) end
  return result
end
Utils.freezeTable = copy
Utils.serializeJson = function(value) return pcall(encode, value) end
Factory.saveFactory = function() return true end -- controller commits into RAM only

local state = { machines = {}, groups = {}, pipes = {}, distributions = {}, missing = {}, available = {} }
local function add(id, nickname, x, y)
  Factory.periphAdd(state, id, { nickname = nickname, x = x, y = y })
end
if distribution_preset then
  scene = build_scene(distribution_preset,state,sizes,contents,add,Factory)
else
-- Legacy workshop, smoke and large test fixtures.
add('create:fluid_tank_0', '冷却液', 40, -115)
add('create:fluid_tank_1', '储液罐', 460, -115)
Factory.pipeAdd(state, { id = 'lab:fluid', from = 'create:fluid_tank_0:fluids',
  to = 'create:fluid_tank_1:fluids', nickname = '冷却回路', filter = '' })
add('minecraft:barrel_9', '离线缓存', 40, 95)
sizes['minecraft:barrel_9'] = nil
Factory.missingAdd(state, 'minecraft:barrel_9')
add('minecraft:chest_0', '原料箱', 40, 340)
add('minecraft:furnace_0', '熔炉', 460, 120)
add('minecraft:barrel_0', '成品桶', 820, 340)
add('minecraft:chest_1', '备用箱', 820, 40)
Factory.availableAdd(state, 'create:item_vault_54')
Factory.availableAdd(state, 'create:item_vault_55')
Factory.availableAdd(state, 'minecraft:hopper_0')
Factory.availableAdd(state, 'minecraft:barrel_1')
Factory.availableAdd(state, 'create:packager_0')
Factory.availableAdd(state, 'create:packager_1')
Factory.pipeAdd(state, { id = 'lab:input', from = 'minecraft:chest_0:g1',
  to = 'minecraft:furnace_0:g1', mode = 'natural', filter = 'minecraft:iron_ore' })
Factory.pipeAdd(state, { id = 'lab:output', from = 'minecraft:furnace_0:g3',
  to = 'minecraft:barrel_0:g1', mode = 'spread', filter = '' })

-- The spare route stays disabled, so the user can try batch paste on two
-- targets without disturbing the existing production line.
if workshop_demo then
  Factory.pipeAdd(state,{id='lab:spare',from='minecraft:chest_1:g1',to='minecraft:barrel_0:g1',
    nickname='备用供料',enabled=false,mode='natural',filter='',priority=2,limit=16})
end

-- Optional large editor fixture, never enabled in the user demo.
if large_test then
  for n=1,43 do
    local id='minecraft:chest_'..(n+100)
    sizes[id]=n==43 and 1620 or 9
    add(id,'仓库 '..n,((n-1)%9)*390-1100,850+math.floor((n-1)/9)*375)
  end
end
end
local response
local receiver=require('sigils.frames').receiver()
if native_test then require('sigils.slotRuntime').compact(state) end
local context = { nativeSlotRanges=native_test, ws = { send = function(text)
  local full=receiver.read(text,parse_frame)
  if full then response=encode(full) end
end } }
local dispatch = coroutine.wrap(function()
  Controller.listenForCcpipesEvents(context, state)
end)
dispatch() -- advance to the first os.pullEvent
-- The private host advances time independently of WebSocket reads. No game
-- APIs, no user factory, no wall-clock catch-up or fictitious receipts.
local runner = coroutine.wrap(function() require('sigils.pipe').processAllPipesForever(state,0.05) end)
function labTick(time,manual)
  if scene and scene.advance then
    time=scene.advance(manual)
    if not time then return end
  end
  clock=time
  if scene and scene.tick then scene.tick(time) end
  local pull=os.pullEvent
  os.pullEvent=function(event) return event end -- synchronous mock peripherals
  local ok,err=pcall(function() repeat until runner()=='cycle' end)
  os.pullEvent=pull
  if not ok then error(err) end
end
function labCommand(q)
  response=nil
  local result=scene.command(q,dispatch)
  if response then result.update=parse_frame(response) end
  return encode(result)
end
return function(request)
  response = nil
  local ok, err = pcall(require('sigils.wire').request, request)
  if not ok then return encode({v=2,type='ConfirmationResponse',respondingTo=request.type,reqId=request.reqId,ok=false,message=tostring(err)}) end
  if request.type == 'MonitorGet' then require('sigils.monitor').reply(context,state,request)
  else dispatch('ccpipes-' .. request.type, request) end
  if native_test then for _,g in pairs(state.groups) do assert(g.slots.runs and g.slots[1]==nil) end end
  assert(response, 'controller did not return a confirmation')
  return response
end
