local Utils = require('sigils.utils')

-- Open log file once and keep it open for appending
-- Closing and reopening the file for every log line is very slow
local logFile = nil
local logFilePath = Utils.absolutePathTo('sigils-log.txt')

-- Initialize log file (clear old content)
do
  local f = fs.open(logFilePath, 'w')
  if f then
    f.close()
  end
end

-- Open in append mode for ongoing writes
logFile = fs.open(logFilePath, 'a')

local LEVELS = {
  DEBUG = 4,
  INFO = 3,
  WARN = 2,
  ERROR = 1,
  FATAL = 0,
}

-- Buffered logging to reduce file I/O
local logBuffer = {}
local BUFFER_FLUSH_INTERVAL = 5 -- flush every 5 seconds
local lastFlushTime = os.clock()
local MAX_BUFFER_SIZE = 50 -- or every 50 lines

local LOGGER = {
  level = 1,
}

---Flush the log buffer to disk
local function flushBuffer()
  if #logBuffer > 0 and logFile then
    local ok, err = pcall(function()
      logFile.write(table.concat(logBuffer, "\n") .. "\n")
      logFile.flush()
    end)
    if not ok then
      -- If writing fails, try to reopen the file
      pcall(function() logFile.close() end)
      logFile = fs.open(logFilePath, 'a')
      if logFile then
        pcall(function()
          logFile.write(table.concat(logBuffer, "\n") .. "\n")
          logFile.flush()
        end)
      end
    end
    logBuffer = {}
    lastFlushTime = os.clock()
  end
end

---Periodically flush the log buffer
---Call this from time to time to ensure logs get written
function LOGGER:flush()
  flushBuffer()
end

function LOGGER:setLevel (newLevel)
  self.level = newLevel
end

function LOGGER:writeLogLine(text)
  local line = os.epoch('utc') .. " " .. text
  table.insert(logBuffer, line)

  -- Flush if buffer is full or enough time has passed
  local now = os.clock()
  if #logBuffer >= MAX_BUFFER_SIZE or (now - lastFlushTime) >= BUFFER_FLUSH_INTERVAL then
    flushBuffer()
  end
end

function LOGGER:debug (text)
  if self.level >= LEVELS.DEBUG then
    print('[DEBUG]', text)
  end
  self:writeLogLine('[DEBUG] ' .. text)
end

function LOGGER:info (text)
  if self.level >= LEVELS.INFO then
    print('[INFO]', text)
  end
  self:writeLogLine('[INFO] ' .. text)
end

function LOGGER:warn (text)
  if self.level >= LEVELS.WARN then
    print('[WARN]', os.epoch('utc'), text)
  end
  self:writeLogLine('[WARN] ' .. text)
  -- Warnings and errors flush immediately for debugging
  flushBuffer()
end

function LOGGER:error (text)
  if self.level >= LEVELS.ERROR then
    print('[ERROR]', os.epoch('utc'), text)
  end
  self:writeLogLine('[ERROR] ' .. text)
  -- Errors flush immediately
  flushBuffer()
end

function LOGGER:fatal (text)
  self:writeLogLine('[FATAL] ' .. text)
  flushBuffer()
  error('[FATAL] ' .. text)
end

return {
  LOGGER = LOGGER,
  LEVELS = LEVELS,
}
