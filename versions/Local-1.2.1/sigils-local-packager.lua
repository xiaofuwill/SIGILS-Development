-- SIGILS Local 1.2.1 for CC:Tweaked. Offline, no downloads.
-- New CC: sigils-local-packager unpack
-- CC:Tweaked offline package.
-- Paths below always target the computer root.
-- Run check-sigils, then sigils. New installs add startup.lua if free.
-- Option: unpack --no-startup. To check the payload only, use check.
-- Updating 1.0 or 1.1? Back up first, press Q and use the single file.
-- Never drop a startup.lua on top of an existing startup script.
-- Original credits, as shipped with the local 1.1 controller:
--[[
SIGILS Local   /   Windows 1.0
SIGILS by Frederick Chan   https://fredchan.org/SIGILS/
Local distribution adapted from the project V2 controller.
Changes include device discovery, first-run configuration, recovery and local session settings.
Keep this file with the client distribution.
]]
local args = {...}
local command = args[1] or "unpack"
local noBoot = args[2] == "--no-startup"
if command == "--no-startup" then command, noBoot = "unpack", true end
if command ~= "unpack" and command ~= "restore" and command ~= "check" then
  print("Use: unpack [--no-startup] or check")
  return false
end
if (args[2] and not noBoot and args[2] ~= "sigils-local.pkg") or (args[3] and args[3] ~= ".sigils") or args[4] then
  printError("Install target is the CC root. Use unpack.")
  return false
end
-- Retain the 1.1 staging guard and boot stamp so existing startup scripts stay valid.
local temp = "/.sigils-install-1.1"
local stamp = "/.sigils/local-1.1.ok"
local stampText = "SIGILS Local 1.1\n"
local boot = [==[
-- SIGILS Local 1.2.1 / CraftOS boot
if fs.exists("/.sigils-install-1.1") then
  printError("SIGILS: incomplete install. Check backup.")
  return false
end
if not fs.exists("/.sigils/local-1.1.ok") or not fs.exists("/sigils.lua") then
  print("Run: sigils-local-packager unpack")
  return false
end
return shell.run("/sigils.lua")
           	 			
]==]
local function check(ok,msg) if not ok then error(msg,0) end end
local function readFile(p)
  local h,reason=fs.open(p,"rb")
  check(h,reason or ("Cannot read "..p))
  local ok,data=pcall(h.readAll)
  h.close()
  check(ok and type(data)=="string","Cannot read "..p)
  return data
end
local function writeFile(p,data)
  check(not fs.exists(p),"Staging conflict: "..p)
  local h,reason=fs.open(p,"wb")
  check(h,reason or ("Cannot create "..p))
  local ok=pcall(h.write,data)
  h.close()
  check(ok and readFile(p)==data,"Write failed: "..p)
end
local function checksum(data)
  local n=0
  for i=1,#data do n=(n*131+data:byte(i))%2147483647 end
  return n
end

-- LZ1: a literal | means LF. ~!hh escapes a byte. Other ~ tokens
-- give a two-digit window distance and a run length in printable ASCII.
local function decode(s,size)
  local out,n,i={},0,1
  while i<=#s do
    local c=s:byte(i)
    if c~=126 then
      n=n+1; out[n]=string.char(c==124 and 10 or c); i=i+1
    else
      local a,b,c=s:byte(i+1,i+3)
      check(c and a>=33 and a<=126 and b>=33 and b<=126 and c>=33 and c<=126,"Broken token")
      if a==33 then
        local v=tonumber(s:sub(i+2,i+3),16)
        check(v and v>=0 and v<256,"Invalid byte")
        n=n+1; out[n]=string.char(v)
      else
        local d,len=(a-34)*94+(b-33)+1,c-33+5
        check(d<=n and n+len<=size,"Broken reference")
        for j=1,len do n=n+1; out[n]=out[n-d] end
      end
      i=i+4
    end
  end
  check(n==size,"Wrong file length")
  return table.concat(out)
end

-- Destination, bytes, LZ bytes, checksum, optional 1.1 and 1.0 size/checksum pairs.
local files={
  {"/.sigils/sigils.lua",8448,4539,1017649846,8448,1017649846,8301,1837405087},
  {"/.sigils/sigils/CacheMap.lua",770,564,1106525900},
  {"/.sigils/sigils/FibonacciHeap.lua",5376,2416,1302612463},
  {"/.sigils/sigils/ItemDetailAndLimitCache.lua",10496,3383,179175527},
  {"/.sigils/sigils/PeripheralCache.lua",4608,1955,1173310629},
  {"/.sigils/sigils/PipeGraph.lua",1859,1187,1228652998},
  {"/.sigils/sigils/PipeSaturation.lua",590,349,1482605506},
  {"/.sigils/sigils/Set.lua",768,428,2073788469},
  {"/.sigils/sigils/atlas.lua",515,383,1522052535},
  {"/.sigils/sigils/batchValidation.lua",32962,10631,567949131},
  {"/.sigils/sigils/capacity.lua",8305,4758,1413521178,6729,389720585},
  {"/.sigils/sigils/concurrencyPool.lua",2048,1347,406257296},
  {"/.sigils/sigils/concurrent.lua",3666,2236,2038263514},
  {"/.sigils/sigils/controller.lua",22074,8522,1875326937,20480,843389941},
  {"/.sigils/sigils/distribution.lua",8032,4269,1511768005},
  {"/.sigils/sigils/distributionInventory.lua",5955,3424,1653306618},
  {"/.sigils/sigils/distributionRules.lua",6432,3166,1688613406},
  {"/.sigils/sigils/distributionTransport.lua",7168,4064,2057971760},
  {"/.sigils/sigils/factory.lua",24619,9651,179796266},
  {"/.sigils/sigils/filter.lua",8252,3208,1006199009},
  {"/.sigils/sigils/frames.lua",2816,1914,1576040824},
  {"/.sigils/sigils/glob.lua",9216,3583,656008661},
  {"/.sigils/sigils/itemDistribution.lua",8991,4872,1986595978},
  {"/.sigils/sigils/itemRuleValidation.lua",5632,2959,904087105},
  {"/.sigils/sigils/itemSchedule.lua",8010,4623,1561513494},
  {"/.sigils/sigils/itemTransport.lua",2352,1589,641886742},
  {"/.sigils/sigils/logging.lua",5198,2797,1356781803},
  {"/.sigils/sigils/machine.lua",1873,1121,204520621},
  {"/.sigils/sigils/machineMergePlan.lua",4864,2840,569305813},
  {"/.sigils/sigils/machines/chest.lua",1862,971,597792138},
  {"/.sigils/sigils/machines/fluidtank.lua",1024,601,2093230273},
  {"/.sigils/sigils/machines/generic.lua",1819,1089,1544513907},
  {"/.sigils/sigils/machines/packager.lua",572,453,1066787551},
  {"/.sigils/sigils/monitor.lua",2816,1599,1776106143},
  {"/.sigils/sigils/nameRules.lua",3328,1917,903808829},
  {"/.sigils/sigils/nickname.lua",886,711,1124878220},
  {"/.sigils/sigils/packageAddress.lua",2915,1811,189311262},
  {"/.sigils/sigils/packageEndpoint.lua",1792,1190,10888160},
  {"/.sigils/sigils/packageMake.lua",2816,1600,881816969},
  {"/.sigils/sigils/packageTransport.lua",10496,5096,644942991},
  {"/.sigils/sigils/pipe.lua",31826,14480,1497800857},
  {"/.sigils/sigils/pipeBatcher.lua",6400,3491,1936013482},
  {"/.sigils/sigils/pipeModes/fluid.lua",2081,1193,714782290},
  {"/.sigils/sigils/pipeModes/natural.lua",4926,2646,678013178},
  {"/.sigils/sigils/pipeModes/spread.lua",4868,2469,1312037374},
  {"/.sigils/sigils/pipeMonitor.lua",7283,4029,1554005068},
  {"/.sigils/sigils/recipe.lua",9472,5203,6824117},
  {"/.sigils/sigils/safety.lua",19712,10351,2047461635,16167,1145628210,11008,363260969},
  {"/.sigils/sigils/sigils-config.dist.json",256,166,642527486},
  {"/.sigils/sigils/slotCodec.lua",9216,4666,2066180711},
  {"/.sigils/sigils/slotRuntime.lua",2048,1268,764437448},
  {"/.sigils/sigils/startupGuard.lua",2560,1519,1719546573},
  {"/.sigils/sigils/stockMonitor.lua",10752,5408,1898046453},
  {"/.sigils/sigils/stockPolicy.lua",2048,1395,912673735},
  {"/.sigils/sigils/stockRules.lua",6965,3387,1956345260},
  {"/.sigils/sigils/stockSnapshot.lua",2304,1474,761943378},
  {"/.sigils/sigils/utils.lua",6468,3961,1486488387},
  {"/.sigils/sigils/websocket.lua",12800,5712,349286192,12375,2128005696},
  {"/.sigils/sigils/wire.lua",3129,2049,1860587017},
  {"/check-sigils.lua",1280,869,911685747},
  {"/sigils-config-v2.json",256,166,642527486},
  {"/sigils.lua",256,191,1703514085},
  {"/.sigils/CREDITS.txt",306,297,364319639},
}

local function payload()
  local path=fs.combine(fs.getDir(shell.getRunningProgram()),"sigils-local.pkg")
  check(fs.exists(path),"Put sigils-local.pkg next to this installer.")
  return readFile(path)
end

local function verify()
  local raw=payload():gsub("\r\n","\n")
  -- Ignore only optional blank padding lines after the package trailer.
  local body=raw:match("^SIGILS%-LOCAL%-1%.2%.1%-LZ1\n(.-)\nEND%-SIGILS%-LOCAL%-1%.2%.1[ \t\n]*$")
  check(body,"Missing or invalid SIGILS Local 1.2.1 package")
  body=body:gsub("\n","")
  local pos=1
  for i,f in ipairs(files) do
    local v=decode(body:sub(pos,pos+f[3]-1),f[2])
    check(checksum(v)==f[4],"Package changed: "..f[1])
    f.data=v; pos=pos+f[3]
    if i%4==0 then sleep(0) end
  end
  check(pos==#body+1,"Unexpected package length")
end
local function cleanStop()
  if fs.exists("/transport-v1.tmp") or not fs.exists("/transport-v1") then return false end
  local s=readFile("/transport-v1")
  if #s>65536 or s:sub(1,3)~="L1C" then return false end
  local b=s:sub(1,-10)
  if s~=b..string.format(":%08x",checksum(b)) then return false end
  local used,pos={},4
  while pos<=#b do
    local n,p=b:sub(pos,pos+3):match("^([1-9]%d*):()")
    n=tonumber(n)
    if not n or n>256 then return false end
    pos=pos+p-1
    local name=b:sub(pos,pos+n-1)
    if #name~=n or name:find("[%c]") or used[name] then return false end
    pos=pos+n; used[name]=true
  end
  return fs.exists("/factory-v2.json") and not fs.isDir("/factory-v2.json")
end

local function plan()
  check(not fs.exists(temp),"Interrupted install. Keep "..temp.." and check your backup.")
  local installed=fs.exists("/.sigils")
  local record,foreign=false,false
  for _,name in ipairs(fs.list("/")) do
    if name=="factory-v2.json" or name=="factory-v2.json.bak" or name=="transport-v1" then
      record=true
    elseif name=="factory.json" or name:match("^factory%-v%d+%.json") or name:match("^transport%-v") then
      foreign=true
    end
  end
  local changes,upgrade,needed={},0,0
  local function add(path,data,old)
    changes[#changes+1]={path=path,data=data,old=old}
    needed=needed+math.max(500,#data)
  end
  local suppliedBoot=fs.exists("/startup.lua") and not fs.isDir("/startup.lua") and
    readFile("/startup.lua"):gsub("\r\n","\n")==boot
  if not installed then
    check(not fs.exists("/sigils") and not fs.exists("/check-sigils"),"Conflicting program at root.")
    check(not record and not foreign,"Existing factory or transport file. Use a new CC.")
    for _,f in ipairs(files) do
      if fs.exists(f[1]) then
        check(f[1]=="/sigils-config-v2.json" and not fs.isDir(f[1]),"Already exists: "..f[1])
      else add(f[1],f.data) end
    end
    add(stamp,stampText)
    if not noBoot and not fs.exists("/startup.lua") and not fs.exists("/startup") then
      add("/startup.lua",boot); suppliedBoot=true
    end
  else
    check(fs.isDir("/.sigils"),"Not a local installation.")
    local old10,old11=true,true
    for i,f in ipairs(files) do
      local p=f[1]
      if p~="/sigils-config-v2.json" and p~="/.sigils/CREDITS.txt" then
        check(fs.exists(p) and not fs.isDir(p),"Other or incomplete installation: "..p)
        local v=readFile(p)
        if f[5] then
          local sum=checksum(v)
          local was11=#v==f[5] and sum==f[6]
          local was10=#v==(f[7] or f[5]) and sum==(f[8] or f[6])
          old11,old10=old11 and was11,old10 and was10
          check(v==f.data or was10 or was11,"Keep modified or unknown file: "..p)
          if v~=f.data then add(p,f.data,v); upgrade=upgrade+1 end
        else
          check(v==f.data,"Keep modified or unknown file: "..p)
        end
      end
      if i%12==0 then sleep(0) end
    end
    check(upgrade==0 or (old10 and upgrade==5) or (old11 and upgrade==4),"Mixed versions. Restore a consistent backup.")
    if upgrade>0 then
      check(not foreign and (not record or cleanStop()),"Stop with Q first. Check factory and transport files.")
    end
    if suppliedBoot and not fs.exists(stamp) then
      check(not foreign and (not record or cleanStop()),"Stop with Q first. Check factory and transport files.")
      add(stamp,stampText)
    end
  end
  if #changes>0 then
    local free=fs.getFreeSpace("/")
    check(free=="unlimited" or (type(free)=="number" and free>=needed+8192),
      "Low space. Need "..(needed+8192).." bytes free.")
  end
  return changes,installed,suppliedBoot,upgrade
end

local function install(changes,installed)
  if #changes==0 then return end
  check(not fs.exists(temp),"Another install is active.")
  fs.makeDir(temp)
  local moves={}
  local function move(a,b)
    check(not fs.exists(b),"Target exists: "..b)
    fs.move(a,b)
    moves[#moves+1]={a,b}
  end
  local function apply()
    for i,f in ipairs(changes) do
      f.stage=temp.."/n"..i
      if not installed and f.path:sub(1,9)=="/.sigils/" then
        f.tree=true; f.stage=temp..f.path
        local dir=fs.getDir(f.stage)
        if not fs.exists(dir) then fs.makeDir(dir) end
      end
      writeFile(f.stage,f.data)
      if i%6==0 then sleep(0) end
    end
    if not installed then move(temp.."/.sigils","/.sigils") end
    for i,f in ipairs(changes) do
      if not f.tree then
        if f.old then
          check(readFile(f.path)==f.old,"File changed: "..f.path)
          move(f.path,temp.."/old"..i)
        end
        move(f.stage,f.path)
      end
    end
    for _,f in ipairs(changes) do
      check(readFile(f.path)==f.data,"Readback failed: "..f.path)
    end
  end
  local ok,why=pcall(apply)
  if not ok then
    local restored=pcall(function()
      for i=#moves,1,-1 do
        local m=moves[i]
        check(not fs.exists(m[1]),"Rollback conflict")
        fs.move(m[2],m[1])
      end
    end)
    if not restored then error("Rollback stopped. Keep "..temp.." and restore your backup.",0) end
    fs.delete(temp)
    error(why,0)
  end
  fs.delete(temp)
end
local function run()
  print("SIGILS Local 1.2.1 - verifying...")
  verify()
  if command=="check" then print("Package OK."); return true end
  local changes,installed,auto,upgrade=plan()
  if #changes>0 then print("Installing and checking files...") end
  install(changes,installed)
  if not installed then print("SIGILS Local 1.2.1 installed.")
  elseif upgrade>0 then print("Updated "..upgrade.." files to 1.2.1.")
  else print("SIGILS Local 1.2.1 already installed.") end
  if auto then print("Auto-start enabled on next boot.")
  else print("Existing startup settings kept.") end
  print("Run /check-sigils, then /sigils.")
  print("Press E to edit. Q stops safely.")
  return true
end
local ok,result=pcall(run)
if not ok then printError(tostring(result)); return false end
return result
                        	  	 
