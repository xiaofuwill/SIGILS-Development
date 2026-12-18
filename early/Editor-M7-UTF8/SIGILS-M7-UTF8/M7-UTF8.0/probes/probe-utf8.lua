--[[
  SIGILS M7-UTF8 实机探针（T3 / Cobalt）
  用途：在目标 CC:Tweaked 电脑上直接验证 UTF-8 / JSON 序列化行为。
  约束：
    * 只读 SIGILS 数据：不读写 factory.json / .bak / .prev / sigils-log.txt。
    * 只在自己的目录下建临时文件，结束时清理。
    * 不修改任何全局库（只做 pcall 探测）。
  运行：
    把本文件放到电脑上（如 /utf8-probe.lua），执行 `utf8-probe`
    结果同时打印到屏幕并追加写入同目录 utf8-probe.txt
--]]

local OUT_PATH = 'utf8-probe.txt'
local TMP_PATH = 'utf8-probe.tmp'

local lines = {}
local function say(text)
  lines[#lines + 1] = text
  print(text)
end

local function hexOf(s)
  if type(s) ~= 'string' then return '<' .. type(s) .. '>' end
  local out = {}
  for i = 1, #s do out[i] = string.format('%02X', s:byte(i)) end
  return table.concat(out, ' ')
end

local function safeCall(fn, ...)
  local ok, res = pcall(fn, ...)
  if ok then return true, res end
  return false, tostring(res)
end

say('== SIGILS M7-UTF8 probe ==')
local okVer, ver = safeCall(function() return os.version and os.version() or 'n/a' end)
say('os.version()      : ' .. tostring(okVer and ver or '?'))
say('_CC_VERSION       : ' .. tostring(rawget(_G, '_CC_VERSION') or rawget(_G, '_HOST') or 'unknown'))
say('_HOST             : ' .. tostring(_HOST))
say('computer id       : ' .. tostring(os.getComputerID and os.getComputerID() or '?'))
say('has utf8 lib      : ' .. tostring(type(utf8) == 'table'))
say('has utf8.len      : ' .. tostring(type(utf8) == 'table' and type(utf8.len) == 'function'))
say('has utf8.codes    : ' .. tostring(type(utf8) == 'table' and type(utf8.codes) == 'function'))
say('has utf8.char     : ' .. tostring(type(utf8) == 'table' and type(utf8.char) == 'function'))
say('')

-- A. 能力指纹：serializeJSON 是否支持 unicode_strings（1.106.0+）
local SAMPLE = '\xE4\xB8\xBB\xE4\xBB\x93\xE5\xBA\x93' -- "主仓库" 9 字节
local okA, plain = pcall(textutils.serializeJSON, { nickname = SAMPLE })
local okB, unicode = pcall(textutils.serializeJSON, { nickname = SAMPLE }, { unicode_strings = true })

say('-- A. serializeJSON 能力 --')
say('sample bytes      : ' .. #SAMPLE .. ' B -> ' .. hexOf(SAMPLE))
say('default ok        : ' .. tostring(okA) .. '  ' .. tostring(plain))
say('unicode ok        : ' .. tostring(okB) .. '  ' .. tostring(unicode))

local hasUnicodeOption = false
if okB and type(unicode) == 'string' and unicode:lower():find('\\u4e3b', 1, true) then
  hasUnicodeOption = true
end
say('unicode_strings   : ' .. (hasUnicodeOption and 'SUPPORTED' or 'NOT SUPPORTED'))
say('')

-- B. 往返：默认分支（预期损坏）
if okA and type(plain) == 'string' then
  local okD, decoded = pcall(textutils.unserializeJSON, plain)
  if okD and type(decoded) == 'table' and type(decoded.nickname) == 'string' then
    local back = decoded.nickname
    say('-- B. 默认分支往返 --')
    say('decoded bytes     : ' .. #back .. ' B -> ' .. hexOf(back))
    say('byte identical    : ' .. tostring(back == SAMPLE))
    say('#string is bytes  : ' .. tostring(#back ~= #SAMPLE) .. ' (true means amplification)')
    say('')
  end
end

-- C. 往返：unicode_strings 分支（预期保持）
if okB and type(unicode) == 'string' then
  local okD, decoded = pcall(textutils.unserializeJSON, unicode)
  if okD and type(decoded) == 'table' and type(decoded.nickname) == 'string' then
    local back = decoded.nickname
    say('-- C. unicode_strings 往返 --')
    say('decoded bytes     : ' .. #back .. ' B -> ' .. hexOf(back))
    say('byte identical    : ' .. tostring(back == SAMPLE))
    say('')
  end
end

-- D. UTF-8 边界：多组样本的字节数与码点数
say('-- D. 样本字节/码点 --')
local samples = {
  { '简体 主仓库', '\xE4\xB8\xBB\xE4\xBB\x93\xE5\xBA\x93' },
  { '繁体 主倉庫', '\xE4\xB8\xBB\xE5\x80\x89\xE5\xBA\xAB' },
  { '中英 一号仓库 Warehouse 1', '\xE4\xB8\x80\xE5\x8F\xB7\xE4\xBB\x93\xE5\xBA\x93 Warehouse 1' },
  { 'ASCII A_B-01', 'A_B-01' },
  { '空昵称 ""', '' },
}
for _, s in ipairs(samples) do
  local v = s[2]
  local cps = 'n/a'
  if utf8 and utf8.len then
    local okL, n = pcall(utf8.len, v)
    cps = okL and tostring(n) or ('ERR:' .. tostring(n))
  end
  say(string.format('%-28s bytes=%-3d codepoints=%s', s[1], #v, cps))
end
say('')

-- E. Emoji（> U+FFFF）：代理对是否可用
say('-- E. Emoji / 代理对（高危，仅探测）--')
local EMOJI = '\xF0\x9F\x93\xA6' -- 📦 U+1F4E6
local okE, encE = pcall(textutils.serializeJSON, { nickname = EMOJI }, { unicode_strings = true })
say('emoji encode ok   : ' .. tostring(okE) .. '  ' .. tostring(encE))
if okE and type(encE) == 'string' then
  local okED, decE = pcall(textutils.unserializeJSON, encE)
  if okED and type(decE) == 'table' then
    say('emoji decode ok   : true  bytes=' .. hexOf(decE.nickname))
    say('emoji byte equal  : ' .. tostring(decE.nickname == EMOJI) .. '  bytes=' .. tostring(type(decE.nickname) == 'string' and #decE.nickname or -1))
  else
    say('emoji decode ok   : false  err=' .. tostring(decE))
  end
end
local okS, resS = pcall(utf8.char, 0xD83D)
say('utf8.char(0xD83D) : ok=' .. tostring(okS) .. '  ' .. (okS and (hexOf(resS) .. '  len=' .. #resS) or tostring(resS)))
local okS2, resS2 = pcall(utf8.char, 0x1F4E6)
say('utf8.char(0x1F4E6) : ok=' .. tostring(okS2) .. '  ' .. (okS2 and (hexOf(resS2) .. '  len=' .. #resS2) or tostring(resS2)))
say('')

-- F. 文件系统是否原样保存字节
say('-- F. 文件字节保真 --')
local okW, errW = safeCall(function()
  local h = fs.open(TMP_PATH, 'wb')
  if not h then error('open wb failed') end
  h.write(SAMPLE)
  h.close()
  local r = fs.open(TMP_PATH, 'rb')
  if not r then error('open rb failed') end
  local raw = r.readAll()
  r.close()
  return raw
end)
if okW then
  say('written bytes     : ' .. hexOf(SAMPLE))
  say('read back bytes   : ' .. hexOf(errW))
  say('fs byte identical : ' .. tostring(errW == SAMPLE))
else
  say('fs test error     : ' .. tostring(errW))
end
fs.delete(TMP_PATH)
say('')

-- G. 非法 UTF-8 检测能力
say('-- G. 非法 UTF-8 检测 --')
local invalid = '\xE4\xB8' -- 截断的三字节序列
if utf8 and utf8.len then
  local okI, n, badPos = pcall(utf8.len, invalid)
  say('utf8.len(invalid) : ok=' .. tostring(okI) .. ' n=' .. tostring(n) .. ' badPos=' .. tostring(badPos))
else
  say('utf8.len         : unavailable')
end
local okT, encT = pcall(textutils.serializeJSON, { nickname = invalid }, { unicode_strings = true })
say('serialize invalid : ok=' .. tostring(okT) .. ' ' .. tostring(encT))
say('')

-- 写报告
say('== end ==')
local fhW = fs.open(OUT_PATH, 'w')
if fhW then
  fhW.writeLine('SIGILS M7-UTF8 probe @ ' .. tostring(os.epoch and os.epoch('utc') or '?'))
  for _, line in ipairs(lines) do fhW.writeLine(line) end
  fhW.close()
  print('report written: /' .. fs.combine(shell.dir(), OUT_PATH))
end
