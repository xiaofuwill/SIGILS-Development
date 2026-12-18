-- Separate from the mutation dispatcher: a yielding list() must never swallow
-- an edit event. No subscriptions, persistence, or messages without a reader.
local Frames = require('sigils.frames')
local Utils = require('sigils.utils')
local Monitor = {}

local function sample(factory, request)
  local ids, manual = request.groupIds, request.manual == true
  assert(type(ids)=='table' and #ids <= (manual and 1 or 8))
  for i,id in pairs(ids) do
    assert(type(i)=='number' and i%1==0 and i>=1 and i<=#ids and type(id)=='string' and #id<=512)
  end
  local groups = {}
  if #ids > 0 then groups = require('sigils.stockMonitor').sample(factory,ids,manual) end
  return groups, require('sigils.pipeMonitor').snapshot(factory),
    require('sigils.distribution').snapshot(factory)
end

function Monitor.reply(ctx,factory,request)
  local socket = ctx.ws
  if not socket or type(request)~='table' or type(request.reqId)~='string' or #request.reqId>96 then return end
  local ok,groups,pipes,distributions = pcall(sample,factory,request)
  if socket ~= ctx.ws then return end
  local result = {v=2,type='MonitorSample',reqId=request.reqId,ok=ok}
  if ok then result.groups=groups; result.pipes=pipes; result.distributions=distributions end
  local encoded,text=Utils.serializeJson(result)
  if encoded and type(text)=='string' and #text<=Frames.MAX then
    Frames.send(text,request.reqId,function(frame) socket.send(frame) end,Utils.serializeJson)
  end
end

function Monitor.listen(ctx,factory)
  local last=-math.huge
  while true do
    local _,request=os.pullEvent('ccpipes-MonitorGet')
    local now=os.epoch('utc')
    if now-last>=500 or now<last then
      last=now
      -- A failed instrument must never bring down transport or edits.
      pcall(Monitor.reply,ctx,factory,request)
    end
  end
end
return Monitor
