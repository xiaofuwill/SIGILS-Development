local Utils = require('sigils.utils')

local logFilePath = Utils.absolutePathTo('sigils-log.txt')
local rotatedPath = Utils.absolutePathTo('sigils-log.1.txt')
-- Two 4 KiB generations share the Atlas fixed-space budget with code.
local MAX_FILE_BYTES = 4096
local MAX_BUFFER_LINES = 100
local MAX_LINE_BYTES = 512
local MAX_FIELD_LENGTH = 200
local ALLOWED_FIELDS = {
  reqId = true, type = true, child = true, index = true, reason = true,
  code = true, source = true, path = true, bytes = true, diffKeys = true,
  -- StartupGuard denial events record whether the runtime could serialise
  -- UTF-8 at all; without this entry the field is silently dropped.
  unicode_strings = true,
}

local LEVELS = { DEBUG = 4, INFO = 3, WARN = 2, ERROR = 1, FATAL = 0 }
local logBuffer = {}
local droppedLines = 0
local fileDisabled = false
local LOGGER = { level = 1 }

local function safeString(value)
  local valueString = tostring(value)
  if #valueString > MAX_FIELD_LENGTH then
    valueString = string.sub(valueString, 1, MAX_FIELD_LENGTH) .. '...'
  end
  return string.gsub(valueString, '[\r\n\t]', ' ')
end

local function formatFields(fields)
  if type(fields) ~= 'table' then return '' end
  local parts = {}
  for key, value in pairs(fields) do
    if ALLOWED_FIELDS[key] and value ~= nil then
      table.insert(parts, tostring(key) .. '=' .. safeString(value))
    end
  end
  table.sort(parts)
  return #parts > 0 and (' ' .. table.concat(parts, ' ')) or ''
end

local function fileSize(path)
  if not fs.exists(path) or fs.isDir(path) then return 0 end
  local ok, size = pcall(fs.getSize, path)
  if not ok or type(size) ~= 'number' then return nil end
  return size
end

local function rotateIfNeeded(incomingBytes)
  local currentSize = fileSize(logFilePath)
  if currentSize == nil then return false, 'unable to inspect log size' end
  local old=fileSize(rotatedPath)
  if not old or old>MAX_FILE_BYTES or currentSize>MAX_FILE_BYTES then
    return false,'retain legacy logs for manual archival'
  end
  if fs.getFreeSpace then
    local ok,n=pcall(fs.getFreeSpace,logFilePath)
    if not ok or n~='unlimited' and (type(n)~='number' or n<12524+math.max(500,incomingBytes)) then
      return false,'factory reserve'
    end
  end
  if incomingBytes > MAX_FILE_BYTES then return false, 'log batch exceeds file size limit' end
  if currentSize + incomingBytes <= MAX_FILE_BYTES then return true end

  local ok, err = pcall(function()
    if fs.exists(rotatedPath) then fs.delete(rotatedPath) end
    if fs.exists(logFilePath) then fs.move(logFilePath, rotatedPath) end
    local rotatedSize = fileSize(rotatedPath)
    if rotatedSize == nil then error('unable to inspect rotated log size') end
    if rotatedSize > MAX_FILE_BYTES then error('preserve oversized log') end
  end)
  if not ok then return false, tostring(err) end
  return true
end

local function flushBuffer()
  if fileDisabled or #logBuffer == 0 then return end

  -- Keep newest whole lines and an explicit drop count, never truncate a file.
  local bytes,first=0,#logBuffer+1
  for i=#logBuffer,1,-1 do
    bytes=bytes+#logBuffer[i]+1
    if bytes>MAX_FILE_BYTES-128 then break end
    first=i
  end
  droppedLines=droppedLines+first-1
  local lines = {}
  if droppedLines > 0 then
    table.insert(lines, tostring(os.epoch('utc')) .. ' [WARN] logger dropped buffered lines count=' .. tostring(droppedLines))
  end
  for i=first,#logBuffer do table.insert(lines,logBuffer[i]) end
  local payload = table.concat(lines, '\n') .. '\n'

  local checked, rotateOk, rotateErr = pcall(rotateIfNeeded,#payload)
  if not checked or not rotateOk then
    fileDisabled = true
    print('[SIGILS] Logging disabled: ' .. tostring(checked and rotateErr or rotateOk))
    logBuffer = {}
    droppedLines = 0
    return
  end

  local ok, err = pcall(function()
    local handle = fs.open(logFilePath, 'a')
    if not handle then error('unable to open log file') end
    local writeOk, writeErr = pcall(function() handle.write(payload) end)
    local closeOk, closeErr = pcall(function() handle.close() end)
    if not writeOk then error(writeErr) end
    if not closeOk then error(closeErr) end
  end)
  if not ok then
    fileDisabled = true
    print('[SIGILS] Logging disabled after filesystem error: ' .. tostring(err))
  end
  logBuffer = {}
  droppedLines = 0
end

local function enqueue(level, message, fields)
  local line = tostring(os.epoch('utc')) .. ' [' .. level .. '] ' .. safeString(message) .. formatFields(fields)
  if #line > MAX_LINE_BYTES then line = string.sub(line, 1, MAX_LINE_BYTES) end
  table.insert(logBuffer, line)
  if #logBuffer > MAX_BUFFER_LINES then
    table.remove(logBuffer, 1)
    droppedLines = droppedLines + 1
  end
end

function LOGGER:flush()
  flushBuffer()
end

function LOGGER:setLevel(newLevel)
  self.level = newLevel
end

function LOGGER:debug(message, fields)
  if self.level >= LEVELS.DEBUG then print('[DEBUG]', message) end
  enqueue('DEBUG', message, fields)
end

function LOGGER:info(message, fields)
  if self.level >= LEVELS.INFO then print('[INFO]', message) end
  enqueue('INFO', message, fields)
end

function LOGGER:warn(message, fields)
  if self.level >= LEVELS.WARN then print('[WARN]', os.epoch('utc'), message) end
  enqueue('WARN', message, fields)
  flushBuffer()
end

function LOGGER:error(message, fields)
  if self.level >= LEVELS.ERROR then print('[ERROR]', os.epoch('utc'), message) end
  enqueue('ERROR', message, fields)
  flushBuffer()
end

function LOGGER:fatal(message, fields)
  enqueue('FATAL', message, fields)
  flushBuffer()
  error('[FATAL] ' .. tostring(message))
end

-- Append a session header; never truncate logs on module reload/watchdog restart.
enqueue('INFO', 'SIGILS logger session started', { source = 'logging.lua' })
flushBuffer()

return { LOGGER = LOGGER, LEVELS = LEVELS }
