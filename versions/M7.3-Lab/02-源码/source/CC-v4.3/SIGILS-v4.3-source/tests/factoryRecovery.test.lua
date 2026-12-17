-- In-memory filesystem tests for recoverFactory safety and archive ordering.
package.path = './SIGILS-v4.3-source/?.lua;./SIGILS-v4.3-source/?/init.lua;' .. package.path
unpack = unpack or table.unpack

local files = {}
local failArchive = false
local failRestore = false
fs = {
  exists = function(path) return files[path] ~= nil end,
  isDir = function() return false end,
  delete = function(path) files[path] = nil end,
  getSize = function(path) return files[path] and #files[path] or 0 end,
  getDir = function() return '' end,
  list = function() local names = {}; for path in pairs(files) do names[#names + 1] = path end; return names end,
  copy = function(source, destination)
    if failArchive and string.find(destination, 'corrupt%-') then error('archive disk full') end
    if failRestore and string.find(destination, '%.restore$') then error('restore staging failure') end
    assert(files[source] ~= nil, 'missing copy source ' .. source)
    files[destination] = files[source]
  end,
  move = function(source, destination)
    assert(files[source] ~= nil, 'missing move source ' .. source)
    files[destination] = files[source]
    files[source] = nil
  end,
  open = function(path, mode)
    if mode == 'r' then
      if files[path] == nil then return nil end
      local value = files[path]
      return { readAll = function() return value end, close = function() end }
    end
    return nil
  end,
}
textutils = {
  unserializeJSON = function(value)
    if type(value) ~= 'string' or string.sub(value, 1, 4) ~= 'GOOD' then return nil end
    return { machines = {}, groups = {}, pipes = {}, missing = {}, available = {} }
  end,
}
os = { epoch = function() return 1750000000000 end }
package.preload['sigils.PeripheralCache'] = function() return { invalidate = function() end } end
package.preload['sigils.machine'] = function() return { fromPeriphId = function() return nil, {} end } end
package.preload['sigils.utils'] = function()
  return {
    absolutePathTo = function(path) return path end,
    shallowCopy = function(value) local copy = {}; for k,v in pairs(value) do copy[k]=v end; return copy end,
    concatArrays = function(...) local out={}; for _,a in ipairs({...}) do for _,v in ipairs(a) do out[#out+1]=v end end; return out end,
    freezeTable = function(value) return value end,
  }
end

local Factory = require('sigils.factory')
local function assertEq(a,b,label) assert(a == b, label .. ': expected ' .. tostring(b) .. ', got ' .. tostring(a)) end

-- A genuinely empty data directory is the only first-run autodetect case.
local firstRun = Factory.recoverFactory()
assertEq(firstRun.status, 'first-run', 'empty directory first-run status')

-- A healthy live file must never be replaced by an older healthy .tmp candidate.
files['factory.json'] = 'GOOD_LIVE'
files['factory.json.tmp'] = 'GOOD_OLD_TMP'
local healthy = Factory.recoverFactory()
assertEq(healthy.status, 'healthy', 'healthy live status')
assertEq(files['factory.json'], 'GOOD_LIVE', 'healthy live content preserved')
files['factory.json.bak'] = 'BROKEN_BACKUP'
local healthyWithBadBackup = Factory.recoverFactory()
assertEq(healthyWithBadBackup.status, 'healthy', 'healthy live remains authoritative with bad backup')
assert(files[healthyWithBadBackup.archives.backup] == 'BROKEN_BACKUP', 'corrupt backup archived before refresh')
files['factory.json.bak'] = nil
files['factory.json.tmp'] = nil

-- Corrupt live + healthy backup: archive both originals before promotion.
files['factory.json'] = 'BROKEN_LIVE'
files['factory.json.bak'] = 'GOOD_BACKUP'
local recovered = Factory.recoverFactory()
assertEq(recovered.status, 'recovered', 'backup recovery status')
assertEq(files['factory.json'], 'GOOD_BACKUP', 'backup content promoted')
assert(files[recovered.archives.live] == 'BROKEN_LIVE', 'corrupt live archive preserved')
assert(files[recovered.archives.source] == 'GOOD_BACKUP', 'recovery source archive preserved')

-- Corrupt live with no valid candidate: fail closed and preserve live bytes.
files['factory.json'] = 'BROKEN_ONLY'
files['factory.json.bak'] = nil
files['factory.json.tmp'] = nil
files['factory.json.prev'] = nil
files['factory.json.bak.tmp'] = nil
files['factory.json.bak.prev'] = nil
local noCandidate = Factory.recoverFactory()
assertEq(noCandidate.status, 'no-candidates', 'no candidate status')
assertEq(files['factory.json'], 'BROKEN_ONLY', 'corrupt live remains untouched')

-- A missing live file with prior archives is not a first-run autodetect case.
for path in pairs(files) do
  if string.find(path, 'factory.json.corrupt%-') or string.find(path, 'factory.json.recovered%-from%-') or string.find(path, 'factory.json.corrupt%-backup%-') then files[path] = nil end
end
files['factory.json'] = nil
files['factory.json.recovered-from-bak-1749999999999'] = 'GOOD_ARCHIVE_ONLY'
local archiveOnly = Factory.recoverFactory()
assertEq(archiveOnly.status, 'no-candidates', 'archive-only state must fail closed')
files['factory.json.recovered-from-bak-1749999999999'] = nil
files['factory.json.bak'] = nil
for path in pairs(files) do
  if string.find(path, 'factory.json.corrupt%-') or string.find(path, 'factory.json.recovered%-from%-') or string.find(path, 'factory.json.corrupt%-backup%-') then files[path] = nil end
end
files['factory.json.bak'] = 'BROKEN_BACKUP_ONLY'
local invalidBackupOnly = Factory.recoverFactory()
assertEq(invalidBackupOnly.status, 'no-candidates', 'invalid backup must not be treated as first run')
files['factory.json.bak'] = nil

-- Archive failure must stop before touching the corrupt live file.
files['factory.json'] = 'BROKEN_ARCHIVE'
files['factory.json.bak'] = 'GOOD_BACKUP_2'
failArchive = true
local archiveFailed = Factory.recoverFactory()
failArchive = false
assertEq(archiveFailed.status, 'failed', 'archive failure status')
assertEq(files['factory.json'], 'BROKEN_ARCHIVE', 'live preserved on archive failure')

-- Restore staging failure also leaves the corrupt live file untouched.
files['factory.json'] = 'BROKEN_STAGE'
files['factory.json.bak'] = 'GOOD_BACKUP_3'
failRestore = true
local restoreFailed = Factory.recoverFactory()
failRestore = false
assertEq(restoreFailed.status, 'failed', 'staging failure status')
assertEq(files['factory.json'], 'BROKEN_STAGE', 'live preserved on staging failure')

print('factoryRecovery.test.lua: OK')
