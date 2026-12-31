-- Run /check-sigils before starting the controller.
local path='/sigils-config-v2.json'
if not fs.exists(path) then path='/.sigils/sigils/sigils-config.dist.json' end
local f=fs.open(path,'r');if not f then printError('Missing config. Copy the CC directory contents.');return false end
local raw=f.readAll();f.close()
local valid,cfg=pcall(textutils.unserializeJSON,raw)
if not valid or type(cfg)~='table' or type(cfg.server)~='string' or not cfg.server:match('^ws://[%d%.]+:3286/?$') then
  printError('Check /sigils-config-v2.json and port 3286.');return false
end
if not http or type(http.websocket)~='function' then printError('Enable HTTP and websockets in the server config.');return false end
print('Testing '..cfg.server)
local ok,ws=pcall(http.websocket,cfg.server,nil,10)
if not ok or not ws then
  printError('Cannot connect. Start the local relay. Check http.rules order, IP and port.');return false
end
local read,data=pcall(function() ws.send('ping');return ws.receive(10) end)
pcall(ws.close)
if not read or data~='pong' then printError('No pong from server.');return false end
print('PONG - WebSocket ready. Run sigils and press E.')
return true
                                                                                                                 	 	
