-- Logger persistence/rotation tests with a minimal in-memory CC filesystem.
package.path = './SIGILS-v4.3-source/?.lua;./SIGILS-v4.3-source/?/init.lua;' .. package.path
unpack = unpack or table.unpack
local files = {}
local openCalls = {}
local failOpen = false
fs = {
  exists = function(path) return files[path] ~= nil end,
  isDir = function() return false end,
  getSize = function(path) return files[path] and #files[path] or 0 end,
  delete = function(path) files[path] = nil end,
  move = function(source, destination) files[destination] = files[source]; files[source] = nil end,
  open = function(path, mode)
    openCalls[#openCalls + 1] = mode
    if failOpen then return nil end
    if mode == 'a' then
      return {
        write = function(value) files[path] = (files[path] or '') .. value end,
        close = function() end,
      }
    end
    return nil
  end,
}
os = { epoch = function() return 1750000000000 end }
package.preload['sigils.utils'] = function() return { absolutePathTo = function(path) return path end } end

local Logging = require('sigils.logging')
local logger = Logging.LOGGER
logger:warn('request rejected', { reqId = 'req-7', type = 'PipeEdit', reason = 'invalid' })
assert(files['sigils-log.txt'] and #files['sigils-log.txt'] > 0, 'log file must be non-empty')
assert(string.find(files['sigils-log.txt'], 'reqId=req%-7'), 'structured reqId must be written')
for _, mode in ipairs(openCalls) do assert(mode ~= 'w', 'logger must never truncate the active log') end

-- Force enough bounded log batches to rotate while keeping each file <=64 KiB.
for batch = 1, 4 do
  for index = 1, 100 do logger:info(string.rep('x', 480) .. tostring(batch) .. ':' .. tostring(index)) end
  logger:flush()
end
assert(files['sigils-log.1.txt'] ~= nil, 'rotation should retain one previous generation')
assert(#files['sigils-log.txt'] <= 64 * 1024, 'active log must respect hard size cap')
assert(#files['sigils-log.1.txt'] <= 64 * 1024, 'rotated log must respect hard size cap')

-- Filesystem failures are isolated from the caller.
failOpen = true
local ok = pcall(function() logger:error('simulated log disk failure') end)
assert(ok, 'logging failure must not throw into controller')

print('logging.test.lua: OK')
