local scriptPath = debug.getinfo(1, 'S').source:sub(2)
local workRoot = scriptPath:match('^(.*)/tests/test_factory_transaction.lua$')
assert(workRoot, 'cannot resolve test root')
local root = workRoot .. '/tests/runtime_config'
os.execute('mkdir -p ' .. string.format('%q', root))
local function exists(path)
  local f = io.open(path, 'rb')
  if f then f:close(); return true end
  return false
end

fs = {}
fs.exists = exists
fs.isDir = function() return false end
fs.open = function(path, mode)
  local f, err = io.open(path, mode == 'r' and 'rb' or 'wb')
  if not f then return nil, err end
  return {
    write = function(value) return f:write(value) end,
    readAll = function() return f:read('*a') end,
    close = function() return f:close() end,
  }
end
fs.delete = function(path)
  local ok, err = os.remove(path)
  if not ok and exists(path) then error(err) end
end
fs.copy = function(source, destination)
  if exists(destination) then error('destination exists: ' .. destination) end
  local input = assert(io.open(source, 'rb'))
  local data = input:read('*a'); input:close()
  local output = assert(io.open(destination, 'wb'))
  output:write(data); output:close()
end
fs.move = function(source, destination)
  if fs.failMoveOnce == destination then
    fs.failMoveOnce = nil
    error('injected move failure')
  end
  if exists(destination) then error('destination exists: ' .. destination) end
  local ok, err = os.rename(source, destination)
  if not ok then error(err) end
end

shell = { dir = function() return root:gsub('^/', '') end }
os.epoch = function() return 1 end
os.clock = function() return 1 end
peripheral = {
  getNames = function() return {'missing-device'} end,
  isPresent = function() return false end,
  wrap = function() return nil end,
}

local function serialize(value)
  local kind = type(value)
  if kind == 'string' then return string.format('%q', value) end
  if kind == 'number' or kind == 'boolean' then return tostring(value) end
  if kind ~= 'table' then error('unsupported test value: ' .. kind) end
  local fields = {}
  for key, item in pairs(value) do
    local encodedKey = type(key) == 'string' and ('[' .. string.format('%q', key) .. ']') or ('[' .. tostring(key) .. ']')
    fields[#fields + 1] = encodedKey .. '=' .. serialize(item)
  end
  return '{' .. table.concat(fields, ',') .. '}'
end
textutils = {
  serializeJSON = serialize,
  unserializeJSON = function(source)
    local chunk = load('return ' .. source, 'factory-test', 't', {})
    if not chunk then return nil end
    local ok, value = pcall(chunk)
    if ok then return value end
    return nil
  end,
}

local function factory(pipes)
  return { machines = {}, groups = {}, pipes = pipes or {}, missing = {}, available = {} }
end
local function write(path, value)
  local f = assert(io.open(path, 'wb'))
  f:write(serialize(value)); f:close()
end
local function read(path)
  local f = assert(io.open(path, 'rb'))
  local data = f:read('*a'); f:close()
  return textutils.unserializeJSON(data)
end

for _, name in ipairs({'factory.json', 'factory.json.bak', 'factory.json.tmp', 'factory.json.prev', 'factory.json.bak.tmp', 'factory.json.bak.prev'}) do
  os.remove(root .. '/' .. name)
end

package.path = workRoot .. '/.sigils/?.lua;' .. workRoot .. '/.sigils/?/init.lua;' .. package.path
local Factory = require('sigils.factory')
local detected = Factory.autodetectFactory()
assert(type(detected) == 'table' and next(detected.machines) == nil, 'autodetect should tolerate detached peripherals')
local mainPath = root .. '/factory.json'
local backupPath = root .. '/factory.json.bak'

local oldFactory = factory({old = {id = 'old'}})
local newFactory = factory({new = {id = 'new'}})
write(mainPath, oldFactory)
assert(Factory.isFactoryHealthy(mainPath), 'initial factory should be healthy')
Factory.saveFactory(newFactory)
assert(Factory.isFactoryHealthy(mainPath), 'saved factory should be healthy')
assert(read(mainPath).pipes.new ~= nil, 'new factory should be promoted')
assert(Factory.isFactoryHealthy(backupPath), 'old factory should be backed up')
assert(read(backupPath).pipes.old ~= nil, 'backup should contain previous live factory')

-- A failed backup promotion must preserve the previous valid backup.
local olderBackup = factory({older = {id = 'older'}})
write(backupPath, olderBackup)
fs.failMoveOnce = backupPath
assert(Factory.backupFactory() == false, 'injected backup failure should be reported')
assert(Factory.isFactoryHealthy(backupPath), 'old backup must survive failed promotion')
assert(read(backupPath).pipes.older ~= nil, 'failed promotion must restore the old backup')

-- A valid backup .prev must survive when the active backup is already corrupt.
write(backupPath, 'corrupt-backup')
write(backupPath .. '.prev', olderBackup)
write(backupPath .. '.tmp', factory({freshBackup = {id = 'fresh'}}))
fs.failMoveOnce = backupPath
assert(Factory.recoverFactory(), 'live factory should remain healthy during backup recovery')
assert(Factory.isFactoryHealthy(backupPath), 'valid backup .prev should be restored after failed promotion')
assert(read(backupPath).pipes.older ~= nil, 'backup .prev content should be retained')

-- A failed backup phase must not leave a staged live config that startup can commit.
fs.failMoveOnce = backupPath
local failedSaveOk = pcall(Factory.saveFactory, factory({uncommitted = {id = 'uncommitted'}}))
assert(not failedSaveOk, 'save must fail when the prior live file cannot be backed up')
assert(read(mainPath).pipes.new ~= nil and read(mainPath).pipes.uncommitted == nil, 'failed backup phase must leave live config unchanged')
assert(not exists(mainPath .. '.tmp'), 'failed backup phase must remove its uncommitted temp file')

-- If power is lost after the live file is moved aside, a validated temp wins.
local recoveredFactory = factory({recovered = {id = 'recovered'}})
local previousFactory = factory({previous = {id = 'previous'}})
write(mainPath, 'corrupt')
write(mainPath .. '.tmp', recoveredFactory)
write(mainPath .. '.prev', previousFactory)
assert(Factory.recoverFactory(), 'recovery should promote valid temp file')
assert(read(mainPath).pipes.recovered ~= nil, 'recovery should select validated temp file')

-- A failed main-file promotion restores the previous live file.
local stableFactory = read(mainPath)
local attemptedFactory = factory({attempted = {id = 'attempted'}})
fs.failMoveOnce = mainPath
local saveOk = pcall(Factory.saveFactory, attemptedFactory)
assert(not saveOk, 'injected live promotion failure should throw')
assert(Factory.isFactoryHealthy(mainPath), 'previous live file should be restored')
assert(read(mainPath).pipes.recovered ~= nil, 'failed save must not replace live data')

-- If the live file is unusable and no transaction file is valid, restore the backup.
os.remove(mainPath .. '.tmp')
os.remove(mainPath .. '.prev')
write(mainPath, 'corrupt-again')
assert(Factory.recoverFactory(), 'valid backup should recover a corrupt live file')
assert(Factory.isFactoryHealthy(mainPath), 'restored live file should validate')

-- A save must not leave a staged file behind when it refuses a corrupt live file.
write(mainPath, 'corrupt-before-save')
local corruptSaveOk = pcall(Factory.saveFactory, factory({shouldNotCommit = {id = 'bad'}}))
assert(not corruptSaveOk, 'save should refuse an unhealthy live config')
assert(not exists(mainPath .. '.tmp'), 'refused save must remove its temporary candidate')
assert(Factory.recoverFactory(), 'backup should still recover after refused save')

-- If the live file is missing but a valid .prev exists, preserve .prev as backup.
local previousOnly = factory({previousOnly = {id = 'previous-only'}})
os.remove(mainPath)
write(mainPath .. '.prev', previousOnly)
Factory.saveFactory(factory({afterRecovery = {id = 'after-recovery'}}))
assert(read(mainPath).pipes.afterRecovery ~= nil, 'new live config should be promoted')
assert(read(backupPath).pipes.previousOnly ~= nil, 'previous-only recovery file should be preserved as backup')

print('factory transaction tests: PASS')
