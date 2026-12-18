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
    return { formatVersion = 2, factory = { machines = {}, groups = {}, pipes = {}, missing = {}, available = {} } }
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
files['factory-v2.json'] = 'GOOD_LIVE'
files['factory-v2.json.tmp'] = 'GOOD_OLD_TMP'
local healthy = Factory.recoverFactory()
assertEq(healthy.status, 'healthy', 'healthy live status')
assertEq(files['factory-v2.json'], 'GOOD_LIVE', 'healthy live content preserved')
files['factory-v2.json.bak'] = 'BROKEN_BACKUP'
local healthyWithBadBackup = Factory.recoverFactory()
assertEq(healthyWithBadBackup.status, 'healthy', 'healthy live remains authoritative with bad backup')
assert(files[healthyWithBadBackup.archives.backup] == 'BROKEN_BACKUP', 'corrupt backup archived before refresh')
files['factory-v2.json.bak'] = nil
files['factory-v2.json.tmp'] = nil

-- Corrupt live + healthy backup: archive both originals before promotion.
files['factory-v2.json'] = 'BROKEN_LIVE'
files['factory-v2.json.bak'] = 'GOOD_BACKUP'
local recovered = Factory.recoverFactory()
assertEq(recovered.status, 'recovered', 'backup recovery status')
assertEq(files['factory-v2.json'], 'GOOD_BACKUP', 'backup content promoted')
assert(files[recovered.archives.live] == 'BROKEN_LIVE', 'corrupt live archive preserved')
assert(files[recovered.archives.source] == 'GOOD_BACKUP', 'recovery source archive preserved')

-- Corrupt live with no valid candidate: fail closed and preserve live bytes.
files['factory-v2.json'] = 'BROKEN_ONLY'
files['factory-v2.json.bak'] = nil
files['factory-v2.json.tmp'] = nil
files['factory-v2.json.prev'] = nil
files['factory-v2.json.bak.tmp'] = nil
files['factory-v2.json.bak.prev'] = nil
local noCandidate = Factory.recoverFactory()
assertEq(noCandidate.status, 'no-candidates', 'no candidate status')
assertEq(files['factory-v2.json'], 'BROKEN_ONLY', 'corrupt live remains untouched')

-- A missing live file with prior archives is not a first-run autodetect case.
for path in pairs(files) do
  if path:find('factory-v2.json.corrupt', 1, true) or path:find('factory-v2.json.recovered-from-', 1, true) then files[path] = nil end
end
files['factory-v2.json'] = nil
files['factory-v2.json.recovered-from-bak-1749999999999'] = 'GOOD_ARCHIVE_ONLY'
local archiveOnly = Factory.recoverFactory()
assertEq(archiveOnly.status, 'no-candidates', 'archive-only state must fail closed')
files['factory-v2.json.recovered-from-bak-1749999999999'] = nil
files['factory-v2.json.bak'] = nil
for path in pairs(files) do
  if path:find('factory-v2.json.corrupt', 1, true) or path:find('factory-v2.json.recovered-from-', 1, true) then files[path] = nil end
end
files['factory-v2.json.bak'] = 'BROKEN_BACKUP_ONLY'
local invalidBackupOnly = Factory.recoverFactory()
assertEq(invalidBackupOnly.status, 'no-candidates', 'invalid backup must not be treated as first run')
files['factory-v2.json.bak'] = nil

-- Archive failure must stop before touching the corrupt live file.
files['factory-v2.json'] = 'BROKEN_ARCHIVE'
files['factory-v2.json.bak'] = 'GOOD_BACKUP_2'
failArchive = true
local archiveFailed = Factory.recoverFactory()
failArchive = false
assertEq(archiveFailed.status, 'failed', 'archive failure status')
assertEq(files['factory-v2.json'], 'BROKEN_ARCHIVE', 'live preserved on archive failure')

-- Restore staging failure also leaves the corrupt live file untouched.
files['factory-v2.json'] = 'BROKEN_STAGE'
files['factory-v2.json.bak'] = 'GOOD_BACKUP_3'
failRestore = true
local restoreFailed = Factory.recoverFactory()
failRestore = false
assertEq(restoreFailed.status, 'failed', 'staging failure status')
assertEq(files['factory-v2.json'], 'BROKEN_STAGE', 'live preserved on staging failure')

-- Interruption recovery uses only V2 files. Highest priority healthy candidate wins.
local live = 'factory-v2.json'
local suffixes = {'.tmp','.prev','.bak','.bak.tmp','.bak.prev'}
for i,suffix in ipairs(suffixes) do
  files = {}
  for j,ext in ipairs(suffixes) do files[live..ext] = j < i and 'bad' or 'GOOD'..ext end
  local result = Factory.recoverFactory()
  assertEq(result.source,live..suffix,'candidate priority')
  assertEq(files[live],'GOOD'..suffix,'promoted bytes')
  assertEq(files[result.archives.source],files[live],'source archive')
end
files = {[live..'.restore']='interrupted'}
assertEq(Factory.recoverFactory().status,'no-candidates','interrupted restore fails closed')
files = {[live]='GOOD_LIVE',[live..'.bak.tmp']='GOOD_NEW',[live..'.bak.prev']='GOOD_OLD'}
assertEq(Factory.recoverFactory().status,'healthy','interrupted backup')
assertEq(files[live..'.bak'],'GOOD_NEW','backup staging restored')
assertEq(files[live],'GOOD_LIVE','backup promotion never rolls back healthy live')
print('factoryRecovery.test.lua: OK')
