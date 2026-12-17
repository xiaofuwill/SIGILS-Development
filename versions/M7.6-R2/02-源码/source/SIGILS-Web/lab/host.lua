-- Local ComputerCraft host. Only SIGILS modules are loaded; no game, fs or HTTP APIs.
unpack = table.unpack
os.epoch = function() return 1700000000000 end
os.clock = function() return 0 end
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
peripheral = {
  isPresent = function(id) return sizes[id] ~= nil end,
  wrap = function(id)
    if id:match('^create:packager_') then
      return { makePackage = noop, getPackage = noop, getAddress = function() return id end,
        setAddress = noop, list = function() return {} end, getItemDetail = noop }
    end
    if sizes[id] == 0 then return {
      tanks = function() if id=='create:fluid_tank_0' then return {[2]={name='minecraft:water',amount=12000}} end;return {} end,
      getFluidCapacity = function() return 20000 end,
    } end
    if sizes[id] then return { size = function() return sizes[id] end, list = function()
      if id == 'minecraft:chest_0' then return {
        {name='minecraft:iron_ingot',count=64},{name='minecraft:iron_ingot',count=32},
        {name='minecraft:gold_ingot',count=32},{name='minecraft:copper_ingot',count=16},
        {name='minecraft:coal',count=8},{name='minecraft:redstone',count=4}}
      end
      return {}
    end } end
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

local state = { machines = {}, groups = {}, pipes = {}, missing = {}, available = {} }
local function add(id, nickname, x, y)
  Factory.periphAdd(state, id, { nickname = nickname, x = x, y = y })
end
-- Each run starts with separate item, fluid and absent-device examples.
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
