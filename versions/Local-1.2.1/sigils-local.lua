-- SIGILS Local 1.2.1 for CC:Tweaked. Offline, no downloads.
-- New CC: sigils-local   OR   sigils-local-packager unpack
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
  return [=====[
SIGILS-LOCAL-1.2.1-LZ1
local Safety = require('sigils.s~"9!')|~"H"Controller~"L/c~"=%~"P%Factor~"y0f~":"~"J%Pipe~"G/pipe~"D%WebSocket~"I/webs~"<!~"N%Utils~"J/utils~"F%Logging~"H/l
~":"~"J%BatchValidation~"R/b~"B*~"Z%StartupGuard~%j0~"?'')|~"U#DEFAULT_SERVER_URL = 'ws://127.0.0.1:3286'||~"T$func~#^!waitForQuitKey (wsContext,~%~#,config
)|while true do~"g#event, key, held = os.pullEvent('ke~&a&k=keys.getName(key)|if not~"\"and (k=='r' or k=='c~"*%x') then~(m#.key(~#d$k) end~"l-~#{".basin~&;
!==~$"!~#*%d~"~%b~"~#|Pipe.setDrain~"E#)|print~"S$and 'Basin: drain~"f!~"2$~'$!')|~#S#k == 'q'~"~"~#d#~$'#~"]!() or~"6(close(~$Q#~#;"'Stopped without a clea
n marker.'~$d%~&f%.ws~"b"~"2(~"|%end||error("Program quit successfully. Thank you for using SIGILS!"~$F"~"$$||||-- R~)>" a fresh CC install~)u!. Do~$O!let l
egacy Atlas or unrelated data be overwritten.|if shell.dir()~!7e='~&1"~"4*/~%n"~%="E~$D!'Run /~*p" from the CC root.');return~$w!~*K+guardLocal()|  if fs.ex
ists('/transport-v1.tmp~).$~"p#false~"v!~"Z9~(d$    ~#A#=fs.open~"J,,'r');~(/#f~#/5~"h$body=f.readAll();f~'I$~"E!~"h#(type(body)=='string~%`"body:match('^L1
[OCU]')~$I6~#:$ok=~)X#verify~%G!M~)7!~#*"~#A(ok or (~$6!~%('~,M#-v2.json')~#T!~"F;.bak~#c:~"5#true| ~"6#for _,n in ipairs(fs.list('/')) do~#r%~$r%~#;#%-v%d+
%~#e$or n=='~"=#~"6"~#O5~"&"~#S(~.z'~(e(~'i$~)a(~";! release: old or interrupted ~#G# detected. Preserve all files. Use a new computer or resto~,9!~$T!ing b
ackup.')~#v&~$1!~#w!~*f,etC~0u!~(U!~"="path=~6.!.absolutePathTo~4^$-~1J"~';&~*f"~'<*path~')#fs.copy('/.~"a"~,V#~"'#~"o#.dist~"q",~"]"~%}"~+;$assert(~+B$path
~+7!,'Cannot read ~#d6~"h"raw~+:5~*C$,cfg=pcall(text~8e!.unserializeJSON,raw~$\'~*K"~+q!cfg)~!7e='table~(?#~1["'Invalid JSON in~#n3,0~$^*url=cfg.~'[!~'>!~8O
.~#K"~#A!url)~!7e~-3&~43#url~*A%~8x![%d%.]+~8v!/?$~/j$~#l#Check ~#4#~#l4~)!"~"n!<Windows IPv4>~9m"~$,&if cfg.minCycleInterval==nil~#9"~"?10.025~"c&~%c$~"I-)
~!7e='numbe~98"~"C0<0~&11~"G,~&=@~+$#cfg~+"'~"N"ured,settings~(-#~+3%~;0%~"L&~5%-to~&_"(~"e$)~4v%~.G&~,6+init (~:F$"~7\" ~.-"V2~-a"s Q to stop~-h!pipes~1D!q
uit.\n"~>w%~#`" = ~#E$|~@f#.LOGGER:setLevel(~,*#log~"0! or~A3$.LEVELS.ERROR)~8{!~)Y#nicodeOk =~B'".supportsU~":"S~$c!s()|~AT+.set~"D$~"S"ed(~"o%~%b%~##&~1'!
~<%#[~$y"] This CC:T version c~-Q"~0@"non-ASCII nicknames; they will be rej~1@"')~$|,warn('~#C#_~&p"s unavailable;~#"0~"z-~>e#~%8$recoveryOk,~",% = ~(H"~Fn#
.~"9#~"/#~$q%~"\&~$r2~GO$~"x%raised a~*X#: ' .. ~)#%~"H$)~$`-~+)#~"q<', {~"*" =~"w/ }~"y-flush()~?x#~#}7failed~#t7~6y#~"2$.status~BP!~"\"~-R!~"?0no-candidat
es~B{#~%Q=s~Bd"~#S4.reason)~,+$~"j&No empty~"s%~'k$genera~8**~8&!~,<!inspect~@K!~#G%archives~)</~&Z4~#z#; ~J-# halted', {|~$x$~$3/~";"),|~$<"~"D1~$W#,|~'1];
 ref~E'"~/0!art~GN&~#2'~")!~0c#~,#2~>m+ co~<(! or missing;~%"(ar~$pHsource~"D2~";!~$p"~'L,~#V,was~#Z:comple~.N#~"n,  ~#."~(v5~#M#~&<-info~'k-ed~F~"~*A%~,G!~
$M> }~.N!~"7%~)(%live~+%2 ~$Y%~"M#~$&#~"d2~$#3C~"c#~@~$file~"p$~&q!~?g!~R<!~#\1}~(C.~"A%~$Z#~$!3~"P$-~"G#~$)<~%/#~$+2R~(o%~"m)~$&;~"M#~$(#~+E4~$C4~CH"~&D;-~
"F#~$B<~"G"~&M;~"l#~&LG~"R#~$F#~:j$~'6"~2.5irst-ru~Gy#|||~'g$= { machines={}, group~"+"~;$!~"*!distribution~"2"~+d#~",!~7X%={} }|~6j$updateWithPeriphChanges
~Uz$)|else~$$#loaded, value~7V-load~7S,~"R"~&S2~Eb(~-p,afte~4x' No~RN"was~RO( b~/V#~I#"~3,2~@o$~#&:~1X2~2NCR~"[,~Vj! a~-?%~O#-~'a!~')&~%X!~&<Gnd|~]Y(.saveOr
Halt~&7%save~",#,~#B$)~#%%~)."~".#(~&X!~@R#nativeSlotR~#8! ==~]#"~N{#~^b+lotRuntime').compact~#k%~Xm"~RG#boo~":%,~52.)~[f+~CY!~Aa"~*p$~Yr% = {|~#k.~$'<,|wsU
rl~"I&~J)8,|ws = nil,|reconnectToken~"6$sessionId = ~3@",|}||parallel.~`o#All(|~E[%()~d9&.do~",%~a/&~%<!,~"R)~f-&~Su!enForCc~,n!~`|!s~am'~'6%~"g.~&e,monitor
')~"v#~"fB~&O!processAllPipesForever~')%~%g$~J7,~"9%starFair~&C%~"9#~#2/~d>*~d=6~"Z.~(e#~(O#~)$)~"I*if~"L$watch~cc)~"2!~"\)~#e/~eY( os.sleep(0.05~"R% -- for
ce~aO! OS~/{!to lock up|~FG$~*!'RESTART_DELAY = 3 ~"!#-- seconds to~%(! before~V~!arting~"d#MAX_~"h#S = 100~"d'~ly"valve:~L9#~/p!this many~"p$s~h]-runWithWa
tchdog(~gh$~"Q#Count = 0|~h]+~5#!~"C'>=~#e*~2l'"\n~0_'ached max~"`$ limit (" ..~"d*.. "). Giving up to pr~is! crash loop."~O6%~#)%P~[>! c~T*!your setup~Dn!~
#9$the~Zy&manually.")|~PM"~7\(ok, err~5R%init~%/$errMsg~>t(er~.D!"")||~e/!~"7!.find(~"N", "~g*-"~]R#~#@(~"`"~XK#and~nI).isDeterministic~"|#~"g#~&#.~"\#~FY# 
becau~]h!safe~EP%state coul~a`"be established~%r0I~HF8~%x#pair~"A!disk~#&#~)x-~&$,~$_&~$}#~(~)~"/)+ 1~$V/=~"!G~$=/C~(O!~a2$!~)0#~#:).. "/~)G3~"r/~W/!: ~"Q!~
&V#~"D-R~$t% in~"K"~-V*.. "~-M$..~&:0(~TK!is normal w~[4!hunks~<_!/unload~#d0~%9H~X""|~*C"~;U*.~;M!,~"5*,'~-|$~,2"',{index=~%Y(,~Lz"=~%%"})||~1&%~$k)~oK+~/!
.~0`$~"!q~!09 |---A map data structure that when you Get from it, will see if you've tried to|---~"L' before. I~"J! have, it~"c"return the previous result,|
---otherwise it evaluates~"O!fallback function and~"p#s~#}!, caching the|---~"y" for next time.|---@class CacheMap|local~"/% = {}||~#*%~"8$.new (initialMap)
|  ~"Z"o = {|   ~%\!= ~"D& or {},|  }|| ~#~&o:Get (key, defaultGetter)~"g!~"w"cachedValue = self.map[key]~"F!if~"C)then~"8! ~%m$~">'~"9!end|~#"'new~"}$~#F)(
key~#J"~#6) =~"R%~"=!~#'#~"4'~#"#~$J'S~$J%value~"v2~";!~"_1Remove~"b!~#S3il~"Y&~#S#o|~"0!~".#~&~%~"!$~!09 ~!09|local setmetatable =~"/)||-- node constructio
n -~"!V||~#7"~"u!= {}||fun~"w"node.new(v, o)|    ~"M"instanc~"Q!~"7!    value = v,~"3%object = o~"4&next = nil~"4&prev~"4,child~"I-aren~"_-marked = false~"8
&degree = 0~"3!}~"&!~%U((~$-$, { __index =~$p"}~$U"~"B$.~#z#~"0$~"=*~$%#~"=)return~"4&end|~%t$~%i%printHeap(node, prefix, isTail~#E#f not~#X"then~"z$~"q!~&=
&tailSymbol =~"`# and "~!e2~!94~!94~!e2~!94~!80~!e2~!94~!80 " or "~!e2~!94~!9c~"0$~"_!~#F!(~#<" ..~"i(.. "Value: "~";!ostring~#p!.~'<!)~"E!, D~%s!~"H1~&0"~"
I$M~&V!~"I1~&q"~"I" , Next~"H1next~#@( , Prev~"L1prev~"L$~)R(~(L%ode.~"-!~%s$~":"then~(6%~"S'P~%."=~&S# .. (~%t(   ~%n%~!82   "~#7"~"f&siblings~+@"~"<$repea
t~"/%    ~)1!.insert(~"V$,~#H"~"u&~*\(~"(!~%$!~"?%unti~$Q%~$R)~"C%for i,~#Z$ in ipairs~#6%) do~#2)~)D&~"C#~#X#~%"", i == #~"_%~"\%en~%k"end~*?"~*>+merge~&_!
A,~#m!B~*2%~"6"~$'!il)~*8)~"I!~"|%~"L$B~"L5A~"L-A~'k" >~"l"~".#~"Z"~.q&~#Y'~($#B~"/"A~$9%~(L'an~"E#A~&9&~":"bp~"_$~)+!~":!~"I&~"<$~"7%~"F"~"m$~"7!an~"4$bp~"
1!bp~"\$an~#G"~$T(~%r1addChild(~0P"~(D)~(4"~#%#~*L&~(K&~"7/~19%~")"~-p"~"+!~,t#~";%~"0$+ 1~"F(~)S$~'O"~"5(~#^%~$,0unMarkAndUnP~"T!All(n~06&~,=1 = ~"4&~+M/c~
.C#~36$~"=+~3i(~";* = c~+S1~(z!~*-9removeMinimum(n)~&p"~$C2~$|"~"C#if n~&>#=~$T,~(q!~/9'e~$1(~"V"~(K%~(z&~"="~06!~)!$~$9*n~&P%~"9",~#'$~%~"~*;%~4?$~+V*il~+T
%~4?#ree~/j'while true~.1(~+)#dvanceN =~"A!~.~&if~"g"[n~(L#]~$n*~#0'~"\!~"K)~"F)if ~%Q' break~#s%~"!$~#.,~'V"~"h,n~-a#< ~44#~#V.~"m!~%r&, t~&>)~".",~"C#~"Z-
~,:%n, t~2U*    ~"1)~'F)~"!$~'1',~'[-~"6$~#=:t, ~+B#~"y) = ~+'*~'`%~"b&~&t%~+8*~#l-~%t/~37)~'P(~"v%~%q+~*;"~)U)~3r(~({'mi~"L!~"2'star~*7!~0X#~-G)~'2)mi~",$~
()!~"k#~(+)~#K+~-7"n ==~#)"~1](min~-B1cut(heap~&"%~,x8~"<!~.k#~(k-~":$~0{%~/-(~%&%~-Lb~#K(and~#>-~#|-~#c2~&l;~$l$~&U#~5Q%~"/$~1x/~#X%~,:'~&*$~/@!~%r$ ~&61de
creaseKey~"J$,~EU"~&E'~'k$~'g'~#%#heap~$+%~"I$=~"I"~2"'~&j0~"z)~%0%~."3~#*!=~((.~"!$~$:"~$n&~"o#~&61~/J0~1U"~'*'~#Q#~%w#~=z+~#T1~"R"~-c2~#P/~H?*~#r0~#v/~";(
~.K-if~$%/~*l4~9k'~(A%~3w!~#%,~",,~+")if~$l"~*B"~&u$heap~&q;~/]*~$3)~(F'~IF#|-- fibonacciHeap~N:m~"~*~NC+~"=)~NL!~NH4~48&~$K$~&\#~LsE~#K*~L|#~LB1~#a2:isEmpt
y~#e#~"Z#self.~#U"~#V"~"b8get~<]$~"e2~"^9pop~"W#~;2#~#>&~;::o~/{!~#'&~%7"~#z%~>;+~":%~#e)ol~>w#~#_3~/G(~/A*~#,(~"F(~"8%~/r(~&(9~Jc"~"J!,~Sg#~'y(re~El$~Tb"~"
H.~#M(~1`"~#G're~"F#~$V#ret~&7:~P\!~&97~)@%~"J""The~)K"is empty.~M['~#7"~,#%~"W'F~#8$ ~#9!~"T#~9/*~'&*~We)~8I(~9N)~T(,""~J'"~8<%~"Z!~#d&~"p#~"C%~9T(~";!~#.$
~-p"~%L#~+H*~"!L~!09 ~!09 ~!09|local Runtime = require('sigils.slot~">#')|~"N"Concurrent~"Q/c~"=%~"P%Utils~"K/utils~"v.cyPool~"{8~"B"~"Z%PeripheralCach~$*0~
"B+')|||~"]#ItemDetailAndLimit~"e${}~"D$function getSlotId (slot)|return slot.p~#'!Id .. '/' ..~"8"slot|end~"n0FullItemId (i~"(!, nbtHash~"}%~"8"~"v'(~"B# o
r '')~"|"~"},isValidInventoryList(list)|if type~"." ~!7e= 'table' then ~#8#false end|for~$-!Number,~#R! in pairs~"e#do~"v%~"K&~"|"n~",!' ~"f) < 1~"2+% 1 ~!7
e= 0 or|~"i!item~#a)or~#$"item.name~">"string~"?!~":% == ''~"k).coun~$T#~#V'~";& ~!7e=~".(or|~".'~#r#~"2'~#r(~#U#b~"d!nil and~#n(b~#:#~#m#)~%p!~'*$~%p!~&m!e
nd~"5$tru~"4"~"!"~'!%~)=3.new (missing~)|"s, initialMap, runnerOverride~*k$o = {|map =~"N' or {},|~"p* = ~"1+~"G#d~#R!sBy~)X#=~"6!|verifie~#h"s~"6#~*U"eralG
eneration~"<$unavailable~#5&~"k!yieldCounter = 0~"3$Every = 50,|}~,H&~%4%sync~,p&~#4&(~+~$~$l$~.k#~"B& =~-m,.ge~"@'~"b-previous~"c)o~-+#~$T+[~"]$]|if~"Z1~(2
"~'p!~"d= =~$#.~(3#~(.!~#%5~$Y.~,u(~.j'prefix = ~/=+~-1%Id~-'&o.map~-($~*!".sub~-.!Id, 1, #~"q") ==~"|$~$O#map[~"I"] ~$h!|o.~(4*~"?+~*g$~%,Ro.~(`.~"S)~+Y)~(
C%o:slotConnected~2L#~(Y5~2^)~1u%not o.~+$*~$A!~"K%]~-]!~"H"~#j/~"L*~#h$~*2+maybeYield ()|o.~*z+~"1++ 1|if~"6,>~"H%~+B"~&T#~+g,|os.queueEvent("~6D"_cache_~"
M!")|os.pull~"C8~&{$~%x*FetchInvLists(groups~+N$i~"7#~6}"~"4)~-|,~">#seenInv~"4)~/|" =~0'+ or~:B'.default_~"E"||~(01~8J#for _, ~#o!~*Q&~#~# do~"A$slot in~;y
$.block~"I#~8K!~"N"~+_#~+V$=~9%*~+A!~$;#~)R(~-a'~"?0~)q"~'?!~(x+~"E&~';#~*\Alse~%V$eque~&*(~0PG~%d".spawn(~'P$(~9i!~"cC ~!7e~=="~#D*~$.G~0>'~&")~$*/wrap~$!'
if~,)!~"O#~9d$~"/".~;g&~$;$~;j"~#XUok, list = pcall~%5(~.##~@w+.ru~%[n~/0$~12#~"/#~$Y'(~,N!~"%#~%*$ok or~"*!~?*6~#"$~D=+afety').~+a!~#e%,'read');~$6,invalid
at~&2$Id)~%zO~(m~~#91|~3@6~(d)~#^D=~#^7~5o>~"[-~$6>nil|~1E$~"9)list~":$~#2F~-}!~7(F~(e$~"$)~-{$run_until_done~*f&~#q$,~3./~AY&~4'(ulfill~2!#~"W%~"a1~4?$~3WQ
~?.#acheMissTasks~6J!~5/'~"+%~Ac!~3nViter~3l-if~:T2~(/"~4,;~6J#lo~A-XsnapshotMatche~$U'~7[)~5""or~(M;~#d"~(K'~.W$~#(,~5/R~@>#=~N7&~=h#~6>"~?m(~6u&~":, {}~AQ
(~L9!~'0&~#B'and~"7/~=d"slot~Cv!~"_!~Iz#~&\'f~O)&~#p!~O9&~L)&~MW"~JD!~(u(d~Id"~>,!~H=+[~"w&]~%a!~"Q)~#H(~$X).i~J\% =~Sg".shallowCopy(~"f()~"[5~Lb#~M1(|~@1&~
5$M~)E+~;I"~19>~.cGlse|~,O-~"1++ 1~(H'~P}#~+:#~T3!~'o&N~PJ!~PV&~";(b~$|%nb~"T(~B5!~%9*~<g6~*k+~<N~~<N~~"O#~#5Yget~R,&~KM%.~"7*or~"8+Meta~VR%~"L)~=jm~+0)~=p~
~&}5~Nh$nil~/;!~"/#~$a)~YC(~=|2~=Z~~%jE~)x~~#83~Y_%~'|(~[n&~/n'~[U!~[!#~-7!~[[(~"D#max~,|!~[d1~"D+~"l$~"7,~[v#~"7,~\!'~";,~\*-~#t$~\03~"?&~\6+~#=*~"_#~/P$~'
xP~MA3~C1;~3j2~$P!~#b,~#a%~1y'Data~5y!~4a'~M?!~"<$~3c"~".#~5X*~"-&|~6[9~"K*~@vUlse|~7+8nil~6A~~6AX~B2!~-h$~"W:and|~FSG~#~+a~Z@!~<r(and~'.*~%A!~[#!~=J$and|~#
\"~[B3~$v!~8Ec~7R~~7R~~7R~~7R(~&T#~79+~"6"or~\d%()~4s$64~4r!~RD(~"b#~6S~~6SR~$1!~6R~~6R~~6R~~q}#mi~5d.~'1"~!7e=~")#~"2%<~4x!~"-"%1~!7e=0~4)R~)UT~3OS~*'$~#y!
~gv8~K&&~R6[~W0$~/3+> ~%7"~Q&#~RU-~)^!~qn&~R;3Pipes (pipes~Ph#Map~JX$~Pi"~d+,G~"6'~Q"#pipe~QB&~"n!~Ps$~NN!~"V%[pipe.from~1^#~";2~$x#~<_!.insert~T)%~#g$~"P'~
%;"~#/3to~#-3to~#+Hto~#)#~O.(~UV7 =~h05~VAL~v^/o:G~.\,~m&F~f$0~l|+or~lw@~0@)0~1}'~+/-~S++~+8*~S'(~2m*~".#~+T/or 64~p%0~$|#~F/'~$}~~$}:~3?$~%![~dU3~@'/~${3Em
ptySlots ~(e"~,[$e~"9&~m])~[LZ~<w!~&70~$9)~+L)~#K&~#?"~+C'~x0$~"B%~_K1G~%R"sWith~ZS!ingItem~$V$, filter~$^$m~"D#~$am~YQ'~Bt)~).2~Z0#~"F#and~#i#~JL)~%5.~$")~
%8,~%<(~"I)~'h3NumExist~%8$A~-l~~-lL~%PM~*g(~Ig,~*t(0~wi/updat~68!~$4&(~$C*~\X!~"2) = ~"1+~dq"~&5(o~".)~$&&An~8Q"~<K!| ~"!n~!09 ~!09~!09 |-- Centralized per
ipheral wrapper and inventory-size cache.|-- Short TTLs limit stale~"\$s; attach/detach events invalidate immediately.|local ConcurrencyPool = require('sigi
ls.c~"B*')~"Z#PackageEndpoint~"Z/p~"B*')|~"[#Atlas~"Q/atlas~##&~%%%Cache = { canReceive =~"g".target }~"V#WRAPPER_TTL = 5~"6#SIZE~"3#30~"4#~%>$ = {~"^$size~
"1)generation~"7*lobalG~"=% = 0~$B$func~"4!now()|  return os.clock()|end~"N-~#,&Of(~'e"Id~"_'tostring(~#>,) .. ':' ..~"E'~#z&[~"m$] or 0~#@2isPresent~#=)if 
type~"4#eral.~"I%) ~!7e= '~"a$' then~#n%rue end|  ~#*"ok, p~"X" = pcall~"u1,~*E#~$^)ok~*H!~"`%=~#"!~$+"~$%%~'x+.wrap~$0,not~(!#allows~"@&~$")nil~$!#~$d*Id~$
X"~%i"' or~#p% == '~$h*~"f$~$h%timestamp =~'e%~(Q, =~'R6~"L"entry =~)L%~'(&~#r"~"@"and~"*".~"|(~"}(~"C!~#U&<~"O#expiresAt~.C"~'`.~$H!|  ~&F%~"X"value| ~$V$~
#K%~$v!~-A+.forget(~"Z')~%w#~$:. = nil| ~+m"~"8/~'"#~#m4~&75ok,~#1#d~)!0wrap~(z*~#+#ok or~'a"~"_#~'`"table~'M5--~2/'~)+") is synchronous, but retain the~&U(
check so this~"o"remains safe~)7!he implement~"V$anges or a test double yields.~$9"~(]2 ~!7e~'x)or~%l9~'[(~&?"~$\#~&y1{~"O!~'C!~)X%d,~"5!~(l&=~),'+~1u(~"I"~
*d3,|  }~-Q&~"|#~-B;is~)0+~$B%~'m%~.G'~)\,kind~"Q. or~.L;~%i!nil~#_"-- Reclaiming whole-~7t% ownership must~&3!rely o~'t"30s~*P!~89$~$N5getI~"u$Siz~/4&, fre
sh~25.~/O~~/OG~,x+~+g&~$!!~/P&~/Z~~/Z;~.e4~9((d =~4:E~"R$~4+5~)aP~"n)1~4w+~"E#.size~7U8~0T1~(x!~0Q$~"X$~'F!~%=%~>Q+.run~"J,~.Vj~.Z-~.'!~$X!~";'~$[(~#I#en~&2
!~"'#~2F&~"z%~&$-~A0%~&s)~/{2-- The~,2$ll can~1>" while waiting f~1d!~3'' Do~#M!~,h! a~2V$sult from~"N) ~Bu"ed/replaced during that~#'!~2O~~(J&~(B&number~-n
!~$h!~!7e~,Z"~"0%< 0~",%% 1 ~!7e= 0~&#c~+w.~3{*size~3x.~.~! +~CU%~3qHsiz~?2<get~B;&~AK7~16J~C?7~*3"~"H#~1&3~5e;~%{2if~#T)nil~&`&~F(/~"3-+ 1~"L!for _,~1w#in 
pairs~.X#rs) do~>9G~9@&~GY"  ~'R#~"/&~$o"~'q&~F32= ~FL8~$!#if~:Q0~@08~"O.~@=[~(Z=Stats~6`'~#$#Count~1h"~"+! = 0, 0|~&8#~&13~"](~DI&~"/"+~3F%~"b+~#{!~"_!~#0(
~",&~"Y&~)4#{~&m(~#r*~;%%S~&}#~"g&}~$p"~<Z$~$n*~2c%~"!t~!09~!09 |local Runtime = require('sigils.slot~">#')|~"N"Set~"J/Set~"B%PipeGraph = {}||-- A periphera
l may appear in different groups (including overlapping slot|-- selections). Its inventory or fluid/package API is still shared. Treat the|-- whole device a
s one resource, even when~#^" IDs~#r#.|fun~#I!~$S&.new(factory)|  ~$r"~"n$s~$r"~"7$byPipe~"4,G~#)!~"5)g~%P'~"4$~#>%~#Y!R~#$$(~"/!Id)|    if~"q$[~"8#] then r
eturn~"=.end~"Y!~#&"key~#u! ['~"B!:' ..~#3"Id] = true }~"R'~%*"= ~$g#.~&x#and~"3+~#5%~"]!for _,~'*! in~(z$.block~$7#~"d!~"*!~)!!s or {}) do~"b! ~#o!['~(P&~#
o"slot.~"5"~#u&~"R!~$O$~$h-=~"k!~"<!~%-#~"0#end||~#o"pipeId,~"(! in pairs~'C$.pipes~#]%if~"G!.enabled ~!7e= false~&2!~$!#~%v*~%X"~${%~#\# in i~#+"{~"r"from~
#F".to ~$q(~"\"key~#_&~'r3~"U)~%L#key~%1)~"!"~)T%~"@$~"1+or Set~*2!~(j"~"W0:add(~%D"~"E&~&3$~"*(~*M"[~"K"~&=)~"D"~&5#-- Immutable after constru~*N!. Batch s
chedul~-g!nly needs the last~"h"reserva~+'!for each key, not a materialized clique of neighbors.| ~+h(aph:~$`%For~$Z)~(E#assert(~$P*)~(W'~"o*getN~#0$~"o)~(+
"~#L% =~&2+~'W-~%d+~*|,~(e#~"q$~(f'~&v+toList(~(2*i~$y& ~!7e=~*\#~.0"~#e%~'R!~".$)~'L/~"($~%0#~"Y&~#5$~%,8Degree~%x0#self~%O4~"p#~"K#~"n!|~"4!~"2#~2'%~)m' ~
!09|local PipeSaturation = {}||func~"/!~">*.new(numNeighbors, pipeId)|  return {|    n~"B#Colors~"v!,~"9!s~#-(0~"4"degree~"K!less = ~#&)~"D!~#*" =~")#,|~"6!
add~"H$~"_! = ~#}$(self, color)~"M!  self.~#0.~"71- 1~"V#if not~"F"~$<*[~"~!] then~"M#~#'#~"H2= true~"J*~$u)~"2,+~#G%end~"*!en~$`$has~$`$Of~$b@~&I#~#b7~!7e=
 nil~#*&  }|end||~"[#~'X*~$,$~!09  ~!09 |local Set = {}||~"0"metatable = {|  __len = function (set)|    return set.len|  end|}||~"K%Set.new (iterable)|  ~#)
"o~#!#  hashT~#3#~"H$ or {},~"@!~#A"0,|  }|| ~#K&o:add(elem~#Q"if not self.~"u%[elem] th~#c!   ~"@"~"u"~"+%+ 1~">(~"^,= true~"B!end~$M#~#M*remove~#P*~#LP-~#
L<nil~#K9toList(~#G"~%r"lis~'.#    for elem, v in pairs(~#/*) do~#H#~'U!.insert(list,~"]!~#!"~#F"~'S%list~#V&set~(8%(o,~(E&)|~"R%o|~"M!~".#Set~#7"~"!~ ~!09 
|-- Local release. Use actual peripherals, never an installation-specific ID list.|l~"o!function allows(id)|  return type(id)=='string' and #id>0~"*$<=256~"
-!not id:find('[%c]')|end~#+-ccept~#,+~#@&~"k(match('^create:~"'!ive_crate_%d+$~#%2discover~#&#if~"q!~#&'then~#=$false end~#P&~%V&.hasT~$j",'inventory') or~
"F4fluid_storage~#b#~"x#{~#E"=~"'",target=~$u#,~#x$=~")$}| ~"!"~!09    ||local MachineMergePlan = require('sigils.m~"C+')~"\#StockRules~"V/s~"=%~"P%Distribu
tion~"W4d~"D,~"^%PeripheralCache~"\/~"B+~"Z%BatchValidation = {}~$c$UTATION_TYPES = {|PipeAdd = true,~"0!Edit~"1)Del~"0%~$;(~"Y(~"8(~"a)~"9(~"i(~&4#~"d(~"3#
~"_)~"4#~"Z/~&K!~"5%Group~"m(~"1!~"k)~"2!~"i(~%I"~$c)~"2!~"D(~%B$PIPE_MOD~%>" natura~"G% sprea~"h% container~"2# ~"g$func~&?!isString(value)|return type~"3#
 == 's~"E!' and ~"7! ~!7e= ''|end~"r.Optional~"z1~"^"== nil or~#,4~"z2FiniteNumber~#t;n~"E!~#t(==~")#~$))math.hug~"7+-~"8%~#L2PositiveInteg~#O-~#l1~##'>= 1~
"/'% 1 == 0~#-'Nam~+}1name~+u*unicodeSupported = false~#v,checkNicknam~%0#, label~"j$problem =~#@".~"0#~"L$~#+,)|if~"T%then ~$b#~#A!~"|# .. ' ' ..~"K%end~&]
%ru~%f"~#h%~-M+.setU~#:+~%r$~$]/~'3%~"y%~$i0AllowedKeys~$@$a~"3"~$u%for key in pair~"H#) do|if not~"R$[key]~$b!~$8$~$b.~+X#s uns~#o%field:~$~"to~*&"(key)~#y
!~%*0~$/,ountArray~&u+if~*=)~!7e= 'table'~&M)nil~#g)must be an array'~&P!~#6"~#-! = 0~"0#maxIndex~"3!~%1:~#L!key~#J"~+g$~"S#< 1~"+$% 1 ~!7e= 0~%Q)~#f,~%O%a 
non-~#j! key~-D"~#h$~"("+ 1|if~"|!>~#s&~$f!~$#'key~$L!end|if~"[#~-,!~"Q(~%98not~#Z$ holes~%?"~"S#~"q!~(u5~/{"~&l0~%~', err~$;$~':3~#G"unt~+Z0err~#U!for i~$\
#1,~"P#~)_&~2J*[~"J!])~)i:[~)M*~"T!)~":!]~(=&~&T!empty ~1{(~)q?slotKey(slot~$L!slot.slo~&L!nil~$S)~#I%~"F!p~5i!Id~#Q"#~#k*~"h%)~.F)~"a8fluid~3y1v~.f"e~7z(Sl
ots (factory, plan, target~"H#Id~'1$see~:p#for _, host~82!Id in i~+*"plan.hostOrder~+3!~"`"keys~;R(~"_%~2K!~#D!.groups[~"z']~#0$~%V!~#)&(~"_&and~"m&~%6!s) o
r {}~#@!keys[~&L)]~8t#~%-!seen~#3)~+B"s~21"~#>"entr~-Q!~$H(entries~-Y$~"D!~$]!~$x$~'G'~$W#incoming~$V.~"^"~"-!Id]~%8*~#d!~#!-~$}5~#'%and~#4%~${.~#%% =~)P.~%
:!~2t4'~#4!~)9!key~-{"in ~$!!~2j+~$;)) ..|~/y!flicts with a~$%%~"a6~$['~"e#on~)5# ~D'#~"X+~)R,,|'~*),C~#J#~*^"~$V&~'f'~,uCwholeInventor~/R%~.r!~%T!~.|"< 256
~>$*[1]~4~5~%s!~4b'i~8F%[1]~,k%~/q-id~/g"~"g.~0U!~0Q+~,N#~"z%i]~54%s~#\)or s~#7% ~!7e= id~"4"~/A$i~#87k~6>&~*_! if k~"~!~"r$~?{"~"4"slot~$o3~5+%~9#<~4;!lotL
ist~3j), o~BW!s)|~")# =~"3$~*M"~4Yqif~#'$.nonE~3H!and~9a$~8^$~>s6~7/%be ~4)!~7*"if~(i9~3[*ru~(<(~1m*~6:0~"H#lot~'j&~67!~":'L~#e!=~65B'~(I&~4Y!~**8~/2"~#!"~=
0* ~"S#~$/&keysOk,~"(!E~&Y"~@],slot, { ~)Q%~IY%~$C"~IE"~#7'~'&%~"}"~#c0~#1$~&1#~+Y)~6d+~$C=~+.&~9?7~#,$~8l1~#E&~H!,~8S'~1l/~#J+~"w!~#F&p~"l# i~"m"~:e#lse~)a
'~H*#Slo~*5"~#$?is~H`$d ~(l!tem~2A"s~9l(~4#3~58!~4#%~*f6duplicates~'2"~48%~7c%~22,~-o@~KG"Coordinate~G)%~F~'_,~F#"~6a'{ 'x', 'y' ~6J"if~+(#~"J!]~&u$and~&q#~
LR.~"K#~?j;.~$L!~#B"~*l+f~"s! ~E(#~GOEheckPipe~Pp"s(pip~/_)pipe.mod~O/!~$)(~S+&[~"D%~IW;~"h"~#u$~S]#~SV$, or~SR&~$%"~#B$enable~;j%and~.%"~"=(~.-"boolean~./"
~#K6~"q$~%E&~"Y$~%+'priority =~#H"~"0$~No"~"<#~#U'(~'&/~"H$~<4!~"U%~I;%~"5(< -100~"4*> 1000~'_<~"O%~KV'~,J# from~"y#to~"n!~$G(lim~Xe!~$D!~"-!|if~"6#~$>;~"E!
~$;!~"O"~$8(~"2"<~"-(> 2147483647~$4<~"R"~$14~$-!~"m&~$3"~)u;~Ei$~\Y((reques~.0"not~_d..~"W!Id~"J$~_b)~2=3'in~"V! ~"L*~2"%~"k$typ~SK!'~^0+~5W*~7D+ok, reas~`
+!~#q3ate~#r1~$K%o~4w1~"w#~4v'~UE-and~WC#hasNonAscii~#.1~Xr!~'01'~"G-~Q3&non-ASCII text but this CC:T vers~.i!annot store i~BC#~'H2~#\#K~Il#~bS/{~-]!=~8<"re
qId~",#~&e*~"5/~"3! }~c21~"vk~b&"~"uH }~e6"~$I(~:g%~"\!~".%pi~";%~"V$~$*)~"W7~"/'edits~"g+~#y(~"f@ }~f4+~"[9~HH$~"\-~$"@~"]#~$%7~g8)~"lI~"^'~gc${|~"`7sourc~
R;$~"8'~JW+~gR&~hO)~#]9~L*"~#k8~i*(~"k>~%67~ia'~"hG~'u!~j,'~'w:~B@,~Gp&~"l*~(e@~"l* }~k2&~0@#or~-J4~3-0~,{1~"I>~#l"~"H2~,4&~4I$~44&~9M#~,/"~0|$pipe~Fn%pip~a
x6~1)$~"a!~FeZ~=d"{|~O]!~%b"~6l!~)T%o~(l&od~&7&n~hs#~"V&ilt~n^%,|~<4$~&Y%~;}&~"1"~9g$~"O"perC~=p$L~":( rotat~#)&skipOffl~-Q&, rec~/(*~"1"Rati~$"%|~v!!It~jM!
~"F$fillBelow~"4+T~$Y&reserv~#.&intervalTick~)H$,~Ei!~vc$~,Z$~&G"'~I{[~<l!id~<;!~"9.from~";3to~7)2~'~!~Gj#~6z"~J8"id~'D#~AZ!o~A}%~"z"~rQ+~#$!~'M$~#C'~"G0~'c
"~#O7~"h$/~(/#~)_$~Kl"~IB)~"K$Ok~(n&~)g'~ov%~#b)~#*#~"0%~&;&~"o&~&?0~##(~<V3~Fe3~'D+~<D=~.q'~U=$~}[&~=K&~-*!~"u$~>|"~-,5~qN"~()"~AR!~na#~U\$~;c+~8E)~.h.~)$,
~.k(~@c4~8(#~NF'~.S(~3b$~"j$~"0!~/X%~".!~/Y=~"d"~/ZZ~"d!, {|~/8H ~/8~~/8~~/8\~%@!~/9U~-@+~"m!~-h?~"H"~-i8~'_"~-jo~#e*~#,$~-l~n~)3%~%y,~-ncPatch~+E#~-tH~,y*~
-{E~;&"~-zz~#;-~D<)~<$4~D7&~#>$~"2#~.P%~"0#~.R=~"j$~.TZ~"f#~<3+~\^"~.c6x~"*%~.G%~,$!~"n#~9?\~"g#~9B!~$_7.i~2;5~$%"Ok~$/$~$b'~{A(~"i$~"E"~"z'~_E#~$,%~"p$~#Q0
~#$&~.68~"z$~.8&~$>8~%x%~'(&~cG(~-lJ~"u,~#*/~-pT~">#~`t3~(I%~'c'~*[(~7vM~Im%~%D9~7|~~7|d~+,@ ~5/}~$J5~(sj~4as~(o:~4[,~(k(~2fL~(jV~2l4~R}$~#FF~S,+~#L2~SQ,~#R
-~"~4~|K,~"~1~T9,~$R>~TP'~5>4~TK$~#L$~"0!~+l%~".!~+l=~"d"~+lZ~"d!~54+slo~U.%~53B flu~"a&~5A!~"y!~5?\~"e!~5=5~">$~':F~)`+~?b,~)`1~rp!~&z$~?_(~$X$~#I"~".#~$g"
~y`'~&)!~")!~6\(~}b$~"\"~"?!~$5%~".!', {|~|P%~%_$~t~(=~$G!~#9!,|}~%o%~#6#~wm4~0)=~#F"~0):~"D*~0)a~"s*~#&-~0)Tif~&G)~qI,~"<'~qH/~$[2~"j"~qB.~$Y'c~1/&Ok,~"/(~
$_'~1Z.~+^#~*k,~"n)~#[0~#"+~.K6~9.M~_T#~'P7~9*~~O(e~/#N~/d*~LV~~9G~~9Gxif~'>"~+>3~"<'~+>?~"j(~+>3~#2%~&N"~#2#~1v!~0{D~"`'~#6%~0{E~#e(==~#|#~1(O~<iS~il'~,E|~
Nl.~jP'~NnG~io#~Np3~j/$~-f3~k,&~"p$~"2#|if~"=&~'O&~y\-~.3$~"L#~.5=~"t$~.7Z~"f#~ECH~"S#~-|d~"o#~-~;~"F,~."a~"u,~#*/~EMr~%|%~%S'~)H'~V8M~)HS~*i-}|~#7$ BatchV~
X|"ion~Y)%R~#6"s~#?$s, batch~#`!~)O!~"9$~)P5nil, '~"G$~&r&n array~9Y*unt~ZY$~"-!~SL"~#?&~"h%~9@(unt~#4.~Z3$if~"B#== 0~#[=no~#_!~l&!~#\"for index = 1,~"l#do~
#t#~"^#~,|&s[~"M!]~sd$refix =~#*%~[r"to~)U"(~"M!~%S-~%R-~&d$~#u!~"t#.. '~-%-~Br'~"l#T~wN"~I3%y~u*"~(F0Typ~+b#~#25is missing~+]%~#|!~#;"~$R%~"S((~^d(~#P!.. '
)'~#H$MUTATION_TYPES[~"I']~#N:has unsupporte~7C"~_Z#~"e'~pc$~)E!~7k!~$})= '~Me(~%u;can~'l#merged inside a~*q"~*^#~&.(~13?~#R#~{t!uestKeys~$k)~#F$~1!8~#m!~0}
+~'>$~|n"~:S'~-m1~"F!~'I::~}[#~(b&~tc&~16#~$_'~}^%~|V&or~$>*~fE'~"B#ion~%-"~"R%~/k-~f>#~#g6~+5*~"y)~0u!~:5(~,+$~K](~/o$collect~:,!Owners(factory~_2#Id~P~$o~
"?! = {}~-H!~Lq%,~dY%in pai~"d&~MV$s or {}) do~"[!_, cand~0{! in i~"V"~`y*~"T'if~"P'=~MX#I~hH"~%9%~#a![~#X%~+,"~"7$#~$"#+ 1] =~#~&~(4!break~%<%~%@'~"U"~%>0j
oin~%6#~"E"~%,$par~Df!~%+#_,~"e"~$J'~"P# do~"M"[#~"T"~#]#~&}%~"H!)~4[)able.concat(~"U!, ', ~63"~#d,duplicat~WQ$~'-!~hi%~Ap$een~#o)~>k%~&=Aseen[~"S#~%v#~#m#~
"h$end|~"F*~R1#~$;'nil~))7~XT%sFor~$)!~)1.~&&%~(\%~)4c~$sJ~#P$~$w*|~#!$~)*(~$j#~(f5~"T$~"4!~9q5captur~'%"Table~$8%~'+%napsh~F'!~$u#~#^#~$@#~$q.~$=,~"c%~&k(~
"\"~#r'~"E$~#r:findOverwritten~)!"before, ~#|%~#h)previous~#k&~"P"~%z$~#z2~#n&~!7e~6r!~"c"~)/4~(x/~%y6~)$"Affected~),&~)#0~@P$~)XI~#A@~@r%Scope~"f&~@T%~;a%~
%\$~;a9~"%&'~"P# s~~,!~\k,~B.&scope~$>$ion~5<"~#8+~&=#~#?L~&t$~=0+~#DQ~*y$~#FM~-+%~#H`pip~#EO~"V!~#BQ~uK(~,oL~+,$~c[.~;.1~&g6contains an in~}D"~*'! i~bx#~gI
:~#)4~$""~:R*~#b%~C5<slotC~Fl"slot~?*#~Fp&~cc/~#-8~U$#~TH)~#!!~?4.~"%&~#;$~Fd/~"`&~Fh%s~Ud"~#['~Fh$~%E$slo~F8;~%DH~#&#~GO0~"@!]~%e2~'|,slo~L|,~#Uv~#+%~Av=if
~%W!~"Q&==~02%~#g"~)L"~9_-~6s.~9!`~+?1~l*3~.b=~+C0~3W#~+E-~=?$~(#D~$.$~&,*~#l'~+K<~%V!~+L#~",!~+M-~;M*~#6D~"O#~+U&~#+&~+V8~#E%~+W/~"b'~+X%~8<$~C>%~#:#~+^'~0
-N~$EH~+cB~*%5~)d,~>rN~E&#~3v!~)z%pip~)w!pip~)t/~4{#~)q/~"X"~)nB~#5"~)k0P~#8!~)h+pip~)eF~#z!~%`*~#]$~)_6~$10.from) or~";/to~$M:~#GAhave~N*" from/to~5s%s~'0,
~#S%] ~7a$~"5#to~G2#~%[!~"4!~'?&~@),~+[$~'q$~'1"~K"1~\!$~#U!FinalSlot~r#%~fy#label~D?$~x[C~5!*~pL,=~'1+~kf2~$V!~#2$~iU+~e5(~k13~#K%~"@(~%2$~6M(~ej=~$e!~4W'~
^C3~aj(~l0%~9B#~"c,~{+N~K~0~#,!tockDevice(id,~+D$er~0W%~5O"era~h^3~"v"d~"c! =~>~#eralCache.wrap(i~DA"not~"I$~iK4~"_,isPackageEndpoint~#h!~"e"~+3*~ck$stock s
ettings do~<8"~\#" p~"n" e~"o#s~V_#i~'#*~##".tank~(]#~%=$'~r-&~"E#siz~.4#~"D&~#[N~)*"~#Y6~&A%~#BU~"b&mode~Gn$s inven~H,!~#@3~g++~,{4Pip~&N%~JU'pipe,~(Y"e~YF
%from =~L}4~/%&~"O#to~"M;to~6V%~"{!~iP1~0n2.i~0o$~"Z!~>p"~"i!ound~\J,~27'~2V'to~#4Rto~#2Ato~#0"~Te#~B}!i~]Z"ire('sigil~.\"Runtime').blocks(to~..#~Tz)not~+=-
canReceiv~/2"~B(3~$@$Local:~e/)or~)\!ly-only target~$5,~"{*~8u%~RV!rom~1B*~)e!(to~"6,~#S0~%s=~)l%~6$'the same~+Q#~h_&~ba&reason = ~0'!Rules~o!&out~9+"~U1%~?
D%~0[,~*4'~c3*~("L~hx%~#Z!~+s0~p{=F~#n"Integrit~od%~$*%~q-4~x\=~nG$~x\1~Td<~"m,~T\:~$)#~g,'~#(%~nN(~1\!DistributionAdd' or~"E:Edit~"F>Del~0h#~'z"~8x!~"R$d~"
I'I~(>$exis~8c!~/(%~"G(~//%i~ZV"nil~$3B~:X%~#!"~%S0~#*( already~"P#~2/%~:1"lse~)0#~"oD~.w,~"j#~#},~!7e~%E5~/4#memb~f`)~%R0.~"F"~Cf)~C9)[~"A"~"-!~e*,~+7)~#y,
~"X)~=#%~+40~&=0Pipe~$6!~oe$~#W*~{Y%~#X'~.|1~#X,~"Y*~#A5~AD!~'W&~J2'~)"'~"0!~W-;~%1,~"d"~,E4not~)Z&~f}+~$X%~m7+~$[,~K%$~5,5~"h-~2y"~cM;.~*v&~#91~[D#d~*>2~TZ
*.i~#6#~"d#~EB;~UJ'~m@#~&[5~.""~&\/~$?3~&s)Id~:H%~"W"~&i6~%c=~OX%~5&'~sa$~t78~"`,|if ~r;$~!7e= 1~&$7~#K;~Jy+exactly one~#\", go~8m$~r]/~WZ-~%[(~)9,~t8#1]~>L
$~qj% =~qv<if~"N'~)o8~Rt1~9P&l~0j!~&q#wic~~O$~"R%~#(%~(xH~%]$~LD#~)$B~4^,~)#~~)#~~)#~~)#~~)#~~)#c~5Q=~4/,~5"!~4.&pipe~X+:~7=1~4+4~Z/*~Hh)~2f;~Zv"~2e<~A`$~+j
0~K+7~+X6~"U!~2[,~%*#~$12~8m+~R@%ip~QM*~8y9~*(-~Z%$~)F&~-^!~&R'~"0!|if~C5"~:N!~$s#tem~Ev!~%e$or~VV#~":/|~"S!~O4!==~OG'~AC!~"V"~"=3~"Y!skipOffline or|~#C"rec
~<_"or ''~(-"~"S!~"?(Ratio or 0) > 0 or|~#1"perC~#+$Limit~$+-ro~D=!~"7,~#N(~$D&~"S#~#U$~"l-~#O'~"<"~JW"~Vx3merged~b4&k, v~b,&~*`"do~"G#[k] = v~N<%~"M*~&p)~"
V3~)0'~&j,==~(>"~#p"~"["~"?(~$K!~*FF~"a"~*H6~/G#~-T,~0I&~=b+~kO=~*G,~"j$~-`=~1K,~06&~-f9~nW%~-i<~1('~2v'~2B~~2B]~GW#~l2$~GX&~l:*~TV.~B-8~C><~$(;references m
issing~#b"~BM1~Cb$~8|G~8t0> 0~#uc~&$"~'y$owned by~8p4 ..|~SH$~$=2~6pD~(D#Merg~g7$~gp#ource~q9!~"U$~"3"~"R#~P,%~XQ"~"I)~"3"~"I&if~"o'=~"R&~_~1annot~-;" a~wU'
to itself~Y^-~"{#),~$3*Self~~|)~"H!~<!8~"j$~6"%~"S#~c.1~";"~JI=~#`/NotFoun~p]#~%L(~#_8~%<$~#_%~"S#~#_0~";#~#_=~"t$~#_5if #~$'#~,H+==~*,3~$}+owns n~`b#~/\-~%
$&|~&d)~kI!S~"=!~%,(plan =~{p$~"J!Plan.plan~+|&~"u$,~(V%)~3},~'r)~F3!~<I&lan~"Z(~*j;~F/,~BT?~Pp.~&{$~"]$~4:8~Q!G~4U$#~163~.w<stil~/x!~.X#~&g$~.I'~"y*~C"G~cb
!~Zj)~%6=~d8$~6Eb~"v,~#~2~awE~2{#Affected~3%!Id~;n%s~kj$a~"A#~<m"~a{+~tn6~"W%~6G'~b*$~\!-~[k%~Y17~o>%~Jo)~we)and~{e&~"G)~4G!~&&!~#Z$~Mv*~:r!~y##~_'#~"a%~V$0
~b&0~O?%)~#K7~jl%~#J2~{w&~#I$~>F9~$x-~>*%~za,~:Q5~"Z+~:Y1~$/%~$')~'-%~:^&~}v+~7B+~"P$~)&IP~D@!~)%~~)%J~N&%~&*-~E."~)#<~l2%~'V2~M[%~'V;~LF&~#(5~(]6~c8$~#&$~&
UP~mT+R~=V%~4#&~"i$~-w$~"2&~'%#~"1&~;s%s~m|&~m/z~#_, =~#r-~*;"~"J%~#w#~"I'~"2$~"H*~$0&~"K'~"5'~"N"~6K)s~KN&~+z'~(~"~#X,~)(!~[:A~[2(~"K"~3o(~CR[~ZHI~Z@~~Z@:~
";$~K))=~"e$~*1%for~"4$~&*0~)3'~&,&~#K?~;/*~"Q$~&4'~'Q%~"K'~#a&~0Q%~#3"~xE#Pipe~xe$ed~xg!~&d!~(7",~(O&~,6%~"K!Pi~ZR#~&w#~"n(~Yp!~o~,~1u%~"J1~-X#~X]?~XU'~"H"
~$c'~#-,~ZCF~$e0~MN&~qZ#~&q-~,,#~&n'ok, err =~%,2~|56err~&H%~#5&~#_"~#;&~$v0~3C#~,S,~]}"from] or~"?3to~Nx#~$"g~5='~J:&~$$#~).$~%8'~R{~~R{d~O<!~%F#~S"C~0M3~"
j(]~)P(~S*{~#:(~Pp&~N##een~2~&~UPJ~3(M~x5(~>@,~#Q#lo~b0!~@x"~"."~4u"if #~#L+== 1~9n!#~"I">= 256~"2!~"1![~"8"+1~%s*~$]$quential~.>$for i = 1,~"q$~&v"~#x!~"q"
i]~8[)or~#+#i]~#n! ~!7e= i~*Y"~#!)~'"!; break~*a%if~"E(~"U!~"A*~&9#~"y!~&6&~#3!~&''key =~"E!Key~">!~*b!seen[key~YW2~"t!~'o!key~(9"o~3)%~(c9|'~:s"~(f#~We!bot
h~P*,~#A$~)9#and~Wn8~#p&~'E#~~t#~"$(~.d,~1Q!~b8!~dT#~0$2~.zB~"6#Distribution~"{"~?"+~3!&~0'!~#F!Devic~3-8~?~<Slot~9X"hip~?z6~R[%~@ha{}~#`"~"m,MUTATION_TYPES
 = ~"1*~"P-isMut~"+!T~C_!~8=%~CO$Type~#}%~"m*~CT$Type~+v!~O',~#/+| ~"!~~"!~~"!~~"!8~!09 ~!09  |-- Runtime slot lists only. Call on the staged Factory after 
refreshing missing.|local Cache = require('sigils.Peripheral~"B!')~"P$hest~"P/machines.chest~"O&apacity = {}|-- Match~$&!Codec's expansion budgets before al
locating any new~"X!s~#}$GROUP_LIMIT, FACTORY~"/" = 65536, 131072|~"R#function copy(t)|  ~"9"out~#d"  for k, v in pairs(t or {}) do out[k] = v end|  return 
out|end~#+-valid(n)~"J&type(n) == 'number' and n >= 1~"+#<=~$B(~"5#% 1 == 0~#+"-- Split~%&!out a middl~'i#and merging it back appends it. Prove the|-- compl
ete set 1..N without chan~"d!that user-visible transport order~&>$~$_%blocks(~&[!~%p&counts, highest, seen~&$!,~"$#~&,#_, s in i~&-"~"g" do|  ~"l$id, ~%I" =
 s.p~)A!Id, s.slot~"J'n =~#<#[id] or 0~">!if not~#F!~"9!then~".&= {}~'1#~"K" < 0 or~"T!~'$#~#A!) or~"W%[~"4"~"m"~"[! ~#>(= -1~"6!else~"?#~"[-= tru~">$~%1#~"
^#math.max(~"7(or 0~$p$)~#60n + ~#9"~)p#~)m&~%\&~$K#k ~!7e= 'slot~)("~"0"~%d$'~%+"~$6+; break~%4% ~"*%~"("~"&"for~&]"~#@&~"h"~#E%if~$S)~!7e= ~/0!~#2-~"w)~+,
#~"C"~*N%Discard in~&S! markers immediately. Reclaim~0D!~0(#the final batch|-- state has one owner~$~!its~+@"set matches a live inven~1!!size.|~*H%~/m$.manu
alEdits(group, edi~*]"if~",".autoFull~$o!il or (not~">#~*F!~#M!~"0"fluid =~"K!)~%?"~%##~"@!~%6#if ~#2!~"O#~-t!ot~"4#~#3%~"^4~+$"~1B",~%:#=~,b$~"d"~,!",~"5$~
#n(or~#*#~-.+result, keep~,!!py~"X")~-*#~+}#~$L(and~0K"~#|*~0X"table~);"~(F!~(h/~"W,~*7%if~1W%~#'!~$Q"~(i"= n~"4!~$]!~"3&~%4!keep~+C%~*10~&"%~'!/~"9"nicknam
e~$(!I~(0$~+G#~%+"~"]&=~%5"~*6)~"D"~*6%Fold whole-~(~&provenance together~22!~*,!merge plan's copied~6@$-- Never share a~+&# ~%r!~"b&deleted~$6" in a confir
ma~*2!diff~*A1erge~*@"f~9m",~#J!, hostId~'x&~(|"= {~#\" =~"H!.hostSlots[~"Q"] }~"S%ho~9f!~"y#.~#^!~"H%~&C"host~(G#~*-:combined, f~&/"~)w.~)E$~5;+add~(c"~1D"
if~)O2~!7e~)O*~#L%~(?#~9c#rig~.`!~+P1~*%]~#!$~*'*~$_$~**+ful~"I#~**- ~/$,=~"N!~*D%add(hos~<"!~7c#entry~7g'~''!entrie~2k)~"H!~'@!GroupI~/U!~&{"~#Y"add~(7$~'<
$~"T"~"-!Id])~3+0~#r!~<c1currentSize(id, restoring~))&device =~@v".wrap(i~)I!-- A dual-interface~"N$has a real~2x'i~$$!i~#;!to~3O!tanks.~/h&~"_#or~(3"~"/".s
ize~(0"~#{$'~'.#or~#Y#isPackageEndpoint~$3!~"`"~2y*nil~*,)siz~$B&get~.\%~$y2if~"0&~(-!~4B!~(U"~#j"~;B#~C[!.canInitial~"n")~#O4~"1#size~/F%Preserve exis~@4"r
der; grow once~7M'last oc~&z"ce, even when~7\!~-m!from o~/y!~&?$ies are ~&k!leaved. Only trim obso~@f!~;~"~DP%~(.%resized~?J",~$$!s, previou~56'out,~#f"~@8$
~;2$~@43 if~"n"[~@&&~?K#last~"6)= i end~<*(~A,@~A$)~":'~']#~#@"i~0J!~@w&iz~).!~/q" <~"G"~#Z"out[#out + 1]~7_$s~+e$~"c!~"M!and~$("~.,#i~@w(for~B?!~%I$~"E!+ 1
~%b"~G>$~#)({ ~$($ =~/x!~#\!= n ~BN&~-,/~Gm%~4=.reconcile~4<'~D1%~*/"eOnly~')'wners, total,~58!~4T!}, 0~'7'gid,~5m&~&D"~/**~&M%~"j! =~"(#+ #~2M'~2L%~F=+~2p(
~2I&~'96~.|!~){"he un~)s"ed ~5["pin is independent of item~$T#hip.~"i&Stil~H=# malformed~*i#~"t%~?\#s~8N!licts (fail closed)~"p$~([#~$7#~@$%tru~(,"~(l#~@7(~
E:(~#b"~4Y%i~?y#~"7( gi~$j$~GG"~"W*~!7e~"A!~"W/false~E_?~'6G~(0#ld =~>(+~"?'elig~L]!=~(o(~$q!~"0'[g~Hl#not~"H,~#s#(~3>!old~@u)~?,<~:1%~#J%~Cj*~;Z&~(c)marks,
~Np"es,~'i#~-2#old~;J!,~)l.~6G%ir~T2!~%|!~-9'~:V+~;#/~Jw,~4-!~-@%or~-L'= id~:u#~($)g~D9#~Rv'~"!&~$c$~&}%~W4#~"9!~"4+[id]~"^.(~%#!~)3(~H:$~'+,~"I*~5k#~"p'~F\
%~6a#=~"R+i~(5"~"M(ok~0N#= pcall(~:\',~%e!~7b)~+.(k~$y'~7^"~(q&~$e$~"{"~>($~$_)~#]%,~'(%n,~P](~+c(~#.2~%*&~#2)~!7e= ~#-*~%n"~(`"+~"D"-~W92~0c$~"D(~Yr*~$,8~)
m#~$9*s~%P!~"&"~$B+~RN#~2p#~U3$~#A'~":$~"2&~%"(~,?%~",(~"*&if~#F#~#u)~?I$lta~5[!~A~'ol~)v"{old,~$<"}~[W!~"+#}~*x(next(~$U#~(u3~GO$~:m$~+i'~-!'ol~@c!~"!$~#\!
~NN#= {~"T)~"'!~#H& ~Nl( =~"?"~$w/~"H$~$O'~$6!~"?%~6p![#~6w"~8[%~1<"~"+!~0K"=~%=#~$n&~8d7~"m!~?>%A split/~\2!fer/~LC"can temporarily have two~.9#.~LL#prob~]
L%~>{!~UR#~U)",~&^!don't scan stock~/z!moves, name~R%!pipe~GC#~:A/~@c!Slot~Lb+requests~:"#~:@&touched~ac(_, q~9:'~"[$~Gj(q.typ~3;"~Gk!Edi~Z$#q.~Sw(~6=!~#%#[
q~Gg%~[y#~>((~"r,Add~"q$~'m(~"q0.~'$"~"r'~RT%not~)u"~"S#~W%+~7M%_,~'c#~$[&~=z8nil,~#H$~4#&~(p(+~(n!~"t!~#R#~(4$C~-7!physi~+4%; a saved rang~6Y"~Ou!xpanded~i
b!~(G#he same cost~Di-usag~#j%~'/(tal,largest=0,0~$[%g~:#Cn=#g~7?'if ~"/#.run~&?"~+##n=~bb"~#$$r~?Q(~"T'~Ea!n=n+(r[3]~3["[3]-r[2]+1 or 1~Cs&~"($~$-*~".!+n,~
ax%~"9#,~7K!~,@)~"Y)~&4!~%@+limit(scope,used,~/8",maximum~i6'("S~m}"mit %s: used=%d ad~"'!free=%d~"A"=%d over=%d"):format(~$/!~#-0~$+#0~#8$-used)~".$~"M!+~"
M"-~#Z%end~,|/checkA~QC&,id,~a4!~PL,=~PJ-~O\*~*`!error("~"3#unavailable"~&K$~I>&~"q#~Ny0true~#$'~Ho%~P_-=="~$7$"~#D)~"S!~#B0~I`(size>~8#,~O`3~-&)~'N""~*1!",
0,~7\!~"i'~$Q*add=~9x!~hQ!)+~AL"~$+#~S2!~$,*and ~)f!0~$h#add>~9H*~BN#~&Q!~+&&~#1"~(R!~,T-~"i!~'b!~"n.~$?/~"Z#"~(d"add,~"S)~V}(end~4{"later oper~^="~^O!~#e"c
an releas~pY"s. Validate~.x!~gx"~4f!~410~)3!Final(~e<#~4C!~on+~,c%~$a"~"C%if ~":#~'7)~&y8~-6$~&|/if~#0"~%J/~&-2~#t"~&,"~%k8~"v!~,=!~%r+~%n'~"`#~$}$~:o'~!09~
!09~@#*~!09 ~!09|-- A single cooperative semaphore shared by all live logistics peripheral calls.|-- P~"5+ can yield while waiting on the server, so lim~";$
ly the|-- number of pipe coroutines does not provide a true global I/O concurrency cap.||local DEFAULT_MAX_CONCURRENT_CALLS = 16~"H#maxC~"c$t =~"X9~"S#ac~%I
!= 0~"1#waiters = {}~"3#nextW~"7!Id~"J!~"8#function remove~"C"(target)|  for index,~"v# in ipairs(~#)#) do|    if~"D$== ~"c" then~"=!  table.~#*"~"\$,~"}")~
"C#return~%Z!~"2!end|~"&$~"<#false|end~$&/lease()|  ~$l( =~#=31)|~#w(~#m%-- Hand~'v!exis~'k!permit directly to~"@!next~"a#.~"]!os.queueEvent~#.#.eventName)|
  els~$B"~&`%~")#- 1~%N$~"2#< 0~#Y!~'-'~$x'~$i0acquir~$i"~"h(~(C*and #~'p%=~#(#~#W1+~#W#~&'"~#<#| ~(=,~"/)~"T"~&,+{~&z"~$n$ = "sigils_pool_wake_" .. tostrin
g(~"t(),|  }|~(2$inser~%e$s~)*$)|~#9%ok, err = pcall(os.pull~&>!~"O$~&?*if~,N!ok~'S)A terminated~$0$must~"L!remain i~-m"FIFO ~'F!. If~({$ had~"m$already han
de~(L"~(C#to it, pass that~"8'~(R1~#o#~,))~$h#~+E(~*C(~*x$  error(err, 0~(}!~"8!-- T~#S&was transferred~#K"is~$g$by~"|&;~'u$is s~&G"~+r2un(fn)|  as~&f!type(
fn) == "~"G$", "~)8%cyPool.run expects a~"q%"~"k!~)~%~'E%results~,k%pack(~'P"fn))~-a!~${$~'B&~"V#[1]~%G&~%/"~":$2]~%6'~.I&~#'"un~#)!~"L#, 2,~"r$.n)~$s1getSt
ats~&E!~"l#~*T"~+U+,~"5!~(E!d =~,,%~"7"~4E! =~,T*~*\"~#7!~"y'run = run,| ~#@% =~"+%,|  ~4"3~3g8,|}~(Z#~"!<~!09 ~!09|--- concurrent.lua is the~"6&cy module a
dapted from Artist|--- (see https://github.com/SquidDev-CC/a~"O!/blob/vnext/src~"6$lib/~#H*)~"y!and is provided with a separate (BSD) license~#Y"the rest of
~",!CCPipes/SIGILS project||local expect = require "cc.~"5""~"(#~"K$function checked_resume(co, ...)|  ~"I"ok, result = coroutine.~"O.if not ok then error(d
ebug.traceback~"P!~"n"), 0) end||  return~":#|~"5!--- Create a new future. This allows for basic cross-~#b% messaging.|--|-- @t~#'#~$^$(value: any):nil A~$y
&to resolve this~#>%Can be|-- called once.~#!2):any Wait~#i!the~"g# to b~'!!olved~'a!~"]#its ~#Y!.~&O-~$o!_~"b"(~&G&listening~%^!~"q!~&X'false,~"'$nil|~"Y%~
"z%~"W#~$s")|  ~&s!~#`%~&u'"Cannot~%!%~$3#multiple times", 2~'""   ~#V0true,~$J"~#/$~$)%~#0"os.queueEvent("~+("~$_#"~"|$~(&#~$1+await~%%! ~"v'~#7"~"5!while~
)7!~$F%do os.pull~#39~)4,~#E%~"7&olve,~#F"~)S"~&m2runner(max_siz~%z!~+o"(1, ~"6$, "number", "nil"~+6'~"D$~%5"~".%= math.huge~%%*added_probe~'_$~"='cti~#y!~"
(!_n = {}, 0~"A%~&4!,~"'"~"?'|  --- Queu~+u$task~)l#executed.~"G!~"%! @tparam~*S(nil fn T~*M!~+O'un.~''.spawn(fn~')"~%9&fn, "~"F$")|~"?!~#q&~"*$+ 1~":&[~"6#
] = fn~"S"~%d#~%4(and~"j&= 1~%x!~"M! ~%\+~(N% ~)N3~"I!~&n!~(&"~(,%~/D!heck if~.'"~'k" has wor~%Y!do (i.e. does it have~%w!s~#c"d?~-+&~%8%has_work()~)4$~$1$>
 0 or~'?&> 0~#R(Run~"}#until all scheduled~":#~#D!comple~'3#~-p,un_~"_!_don~.m"~+S$true do~%7#-- First attempt to~'7"~(B%s if we've got spare~3p&s.~"i#~"}"~
$9%<~*L&~&q(> 0~#>&~#x$~)J!= table.remove(~**#1~#|"~(B2- 1~(*"~"k&co~5Q)~,j"(task~"i&~"J"~6!&~6N.~"P*if~"r'status(co) ~!7e= "dead"~)((~),!~,C&~"+%~*2$~"B([~
">$] = {~#~$, filter~8X!~#f!or~-O" }~"c%~/r$~)X%~#k#~#=&= 0~#Z*assert~%_"~"A#~$H&~)1"~"s.~:-#ven~3"!~&J!pack(~1U))) -- Odd, I know, but we want Ctrl+T to ki
ll~+:!!~#"._name =~"-"[1]~$9&~"?(= ~,I*~1&"~0b/~$*(for i~&6', 1, -1~(v5~&G#i~#F$~.X%task.~&G#or~"/)=~#|#~#j"or~#x,terminat~#u#~'W'~,/#~'?$~(|+~#&!~)#"ble.un
~&'!~"}!~$+!~"*!.n)~&t&~)@2~"h#)~#O!~)E1 ~+T*~4!$i~"z(~)k2-~)k)els~1-$~"w$~%-'~$M$~)c$~"Y(~)c%~)o,~1W1~0%!~1R'forever~/h3~">#~/e7~001~35!~9O.~34(~3q,~$;&~#u
-A~&@&~6o#o~#r!~6j!ype R~$/!~:*&{~"h!~1/"=~"(",~"3!~3A$ =~"+%~"9"~$** =~"1+~"E&~$u#~"B#~".#,|  }~;3"~#D'~?|) =~"0*,~"A&~&1#~"A%~"0",|  default~"B3(128),|~/9
&  ~!09~!09|local Factory = require('sigils.f~":"')|~"J"Utils~"H/utils~"F%Wire~"E/wire~"D%Frame~"k0f~"9!~"H%Runtim~"o0slot~">#~"N%function encodeV2(message~
"A$ok, result = pcall(Wire.response, ~"Q%if not ok then return false~"d%end|~"9#~%!!.serializeJson(~"F")|end~#B#PeripheralCach~$;0~"B+~$?%Capacit~&N0c~";#~"
L%BatchValida~$r!~"S.b~"B*~"Z%LOGGER~"Q/logging').~"C"|~%x,handle~(7#Get(request, ~(1#, sendM~&8*~"<#GetR~'X!{|type = 'Confirm~#a!R~&F#',|~&Q"dingTo = '~#3&
', safetyControl = 1, stockPolicy~"1"distribution~"8(itemRul~#H!~"/#D~"K'~"6!|reqId~%$#est.~"0!,|ok = true,|~$5# =~$[%|}~$P#~)""Ok,~"*#d =~)6&~$m)~(i%~"S$ o
r type(~"Z#) ~!7e= 'string'~).!|~&?":error('Unable to ~(~%~#S$ snapshot: ' .. to~"h"~"|%)~)a#~)E!~&\'~"A$,~$c*~)m"~'Y2~%H(~'[-~#*$~.8$.~&C(Set~$x$~#2&~"A(I~
#J'~"8(~#Q8PipeAdd~#L>p~"I#~#D-pipe~#$<Del~#$BDel~#$2~%[:PipeEdi~+4.~#'1~"J!~#(3~"0&edits~#78Machin~%DBm~"L&~#;-~"<#~#-?~%MA~"o#~%P1~"<#~%S:~#/#~%VB~"r#~%Y2
~#1%~%\NMerge~#AE~"N"~#B-sourc~"r$~#H(target~"9%~#R8Group~'.Ag~"J$~#J-~":!~&.K~#:!~';A~"~!~'91~":!~#)?~'5B~"n!~'32~#+#~'1G~7>"~.2B~"K%~,(.~";!~#;(option~#=?
~.KB~"K%~#=5~#,2create~6y0~#7&ok, diff~;S%, cod~7r%~;r$~7mO~5>!~#*#) == 'table' and~*4&ype or nil~70&~"ZA~"M"~"[$~7T!ok,|diff =~$7! or {},|}~=i+|~#l#se.~6^!
 =~$W! or 'UnknownError'~"H&~%"# =~%,$~"M!R~#M" failed'~&,!~&d#~"Z$~&@2loneValue(value, seen~8i!~$_!~"5!~8W"~$]#~?d(~">!~?\!seen =~"]!~$P"|if~".![~"D!]~"W)~
"8(~#W'copy = {}~"n!~"A$=~"8!|for key~;h" in pairs~#b$do|copy[~$3'~"M!~$1!~"d!~"9&item~$K$~%-'~#(!~#P!~%+.ommit~*4#(~0(", staged)~#\&~"1"Map~#a&~"D# do~"t#~
0e$p =~",#[key]~%v%~"@%~(Y-~"?!~#%%~"?)~(6!for mapKey~#A&~"n'do~#>&[~"H"] = nil~&+!~"^&,~&~#~$(+~"e8~'Q&else|~$<' =~$z&~%c!~%g!~%8#~#j,~%-!if~"R#~"`#~#e"~(*
!~"x*~#|$~"v%~&]+send~-4((~?!'~.n%~.-H~.{_~B?9~#-$~B:rc~#z'~$:%~B?ylog~.N#Failure(label, err~&)'childIndex, level~H$%ield~G{"~1,W~2i#~2BI~#j"|~#\! =~#d(|rea
s~Gt!~%:&rr)~1w#~$#!~"}!~&1!~&D1~IH#ler~1J#~&+"~%!#~$X")~*x"~"Y#warn~"X)reject~"Z4~*?$~&8.istenForCcpipesEvents(wsContex~7`(~"].posi~8U!Only~%O$~IS&~"1$ or 
~"q%.nativeSlotRanges~Pb.~.4%_,q in i~-&"~#"%~-(#~&f!q~3i)or (q~&Z"~!7e= '~Ab'~&|"~"<'~<g%')~*{%q~<&#~4^4~#`*~.e)~"[%~#^"key~"e!x~#:"~"/$y~"p4~"$$~"9#tru~6b
"~.w,ta~BP&s~*D$~6/#~6'"~&<3~2O&_,g~#y&~''#~>s"~&Q!{}~%f)g~3U2g~VN!s~3S-~70"~">#] = ~"+#~$I)~7C&=~6J'~Rn'~8x#~'~<~Wo#.expand(copy)~Vb(~7'%~)E,ublish~6P$~#-H
compact~7-%~#0"~YN+~S\&').~83"~%o%~+7!,~"_"~"-")~"a-itemSchedule~"bB~9:*~%P$~$D$~#c-~UT!').resync()||if~,\$~PP)~+o%~"a*~"C(').prun~&h%~$x"~)J0~2r'~5.%~2j#~&
*)w~#8"~)k$ocket =~"A)~\i'err~\f%~^4".send,~#%$~Vr"~#H$(~^>!)~"v#~"J!~"3$end,~\`/~]F-~#-"~"q%~"l%close(~"h!~$h"~"X+~22*~B!! while~$~!ing WebS~$R"~$!#~6R-rr)
~%f#~2K-Attempted~7L"nd a~"q. on a ~#l!d channel.'~2`8prepareAck~9~&diff~:[S~Z|!~"a#~#.$dissolved, i~7E"}, {}~.e# delta~2G'~F"&~.a!for id,~$2!g~>y'~"W!~)[+~
"V&~#6%[id] =~#'"~*~" ~!7e~=}"an~%)"ge[3~>K!0~8K#~%4%~#="~#5'~"u$~@0!ids[#ids + 1] = id~'`$~"6!> 0~)u"~0:!.sort(id~-$!~G^#~"o%~[?(I~%(!ids~H(0'Automatically
~%_&~_v)s~(B$~#:!conca~#<!, ', ~'V#~+1'~<p"=~>i6o~>c.~!7e=~>a%or #~"7#>~+q#MAX~$^"~AK9~'}$~f`"{},'V2 acknowledgement exceeds~@k!c limits'~O:%~&T$~"/#~#I#~$E
'~P&"r~>'"['c~:S"-~c]'] =~e'-,~"K'~&C(Add~"P'~":(~"R4~9-!~"SJDel~"R?~_j#~"J'~"2#~"E,~"o*~"2#~"E,~#i+~"3$~"G(~]\&~"I'~"5&~"K/~#<*~"5&~"K/~#B+~"6'~"M/~Zu!~"N.
~"7!~"O(~ZB$~"K'~"3$~"G-~#n*~"3$~"G-~#j+~"4%~%V)~WQ$~%W(~"4$~"I.~&H+~"4$,|}~1J&pers~B&!ceF~C?"=~>2"~1j,blockP~"N&()|~"\0~>U!~8@5~"R-(~Gs2~D4"Unhealthy~#9(~2
N%~DJ!)|~H@5'previous~j3&ave~Ei#; restart SIGILS'~Hk'nil,~FX$)~-~:~"U&~rb#{},~nV%~%b(~G$$earlier~#A, before edit~pl!~5w#~${+v~qY"e~$U$or~<J$~#J%stat~Ms%~"P$
d~Q`!~r6#E~:D!~rm+.~"{+s({~$@$ }~1L%~"p%~D-)~%6!~#"*~0"&integrityOk,~"-&Err~".'Code =|~#U4~$H#I~"O$~$Q-~#`#~#-'~#b.~#=8~Zj)~"{!~)#1mergeSet~T!$, ~f%"~WZ%~UG
'~"9!~8?&~T-+tr~UC$~Xi3llectSco~WJ"t~(U&~z"(~F_", ~er#s, ~91"~?K$~>>&~E{%~"x!ed~-s!s,~"1&~/B#~"3(Pipes|if~Oe*== '~-s&~A))copeErr|~#(N,~"]%~'P/~"K#~#7%~$z0~c
l'if~"m&~'O!~@O"~"4$~?{&~$>0~2F)~$A"~$2+~K<"~>5#~is%~>9'~*g%~klE ~>-"~%L"~"s#~Zu"te~jx$s[~#.%]~#@$~h}#~#>'(~"^$and~"j$~LQ#~OA!~?9#~$7+[~"i#~)'$~>z%~&`-~::"~
$D3~"_$,~"B&~$M+~"B&}~"|&~'K!~.H/~"A#Aff~"G%Id~.N+~Dl!~&I.~"k;~"H!~"l-~#Sa~%80~"h;~%$%~`r!t~]T!~$5)~)a!~)84Add~Q6'~v6,~bq-~#b-~&S%~'x$~Du"~'Q"~*U:~,t&~"v=~(
H(~"u3~:*&~ju#~"u6~,`$~)>-~R9%~/@Men~-P"~l;(~2}(~"%&~`e'determ~+A!~&t#~pP$~.:"~L4,~+[#~#m(~1`3~:c7Overwritten~$C!~52&~u/%~-_#~Gb&~%7" add would o~"e#e~"U" i
d~#n1~"m"~;P,~`6,'~"1#'~e''~41%~;/N~"d#~=M8Capac~7r#,why)|  ~&e#why~[V3 ~d!/'slot budget',why,req)|  print('[~<1"] '..why..'. Edit~a-%;~>3%un~MD"d.')| ~i8:r
eq~Ig&why,'SlotLimit~"]!~]=;checkDevice(q~WQ#,parent~$n#~_c"~!7e="~+(%"~$z7~8[#why=~8D"~%f$.~#,!Add~#'$q~y;&~#2"~!7e=nil~&''~*l$  ~$g;~"_" or ~$o'"Inven~*q"
ize unavailable;~$Z" d~$[!")~#$!~%.( ~$3#~<[%~'s)~#1(~'{!~%]/applySingl~?~$(event~)\'if ~"3!==~FQ%S~D~!A~"c!~.s#~$r!~Ea.~&)#~D|=~#$!);~No%~&M&~Xw"=~Z[)~"<$g
ood,~&n)~Fl5web,~][$~Pd%~Z!&~w;$~XG"and~[n)==~"9#~0/!~'C%goo~$F#~+8.~%L"ok~#/$);~#j#~'C"'~%I"Check~%1"'~$Z#~]N+~#=%~cm#~S!?ok==~8~!~+;%~#.!R~,3#'~=D"~("$~R\
.~KN%rs[~$+!~w@!not~"A%~+)(~.j!~'n$~4Z!~S6/~3?$~aS<~(05|~K.@~(1"~r3(~6='~dG' ~!7e= 1 or~"<%~X8(~"C3itemRul~Z|"~":-~Sw(~"A"~WX>~KX9Ge~nD"ires ~#}':1,~Z*)~"6&
~#c%:1~)N!~#Y,:1~X2%~Z@,~cQ'~',#~#_)~ir%~#~%~c#-~*04~uI+~N\)~IO'~4{"~'Gl~G-$~1e!~|U$({~"R#}~N'<~"/(~L`"~O$C~ks$~N4.~8e/~%.#~#<+~8WW~9|%~"s))~$2,~%00~<f$~=y$
~"0$~=x&~"2$~J1-~Lr-g~{O'~In.~$m4 .. '~"K"'~#!&~$tY~Jt%~*-.~>a"B~TI"=~A]9and~Dx.aptur~ZD"Table~Dq!~p`!~e|#|if~9g)~#b$~"G$~0D,~1%)Ok~hb"~+n7~(Y+~"Y%~(Y;diff~
XFh~#(#~2_%~XB"~.'*|if~%v*~Q#'~AX$t~w~!~%m,find~Ba-~"k(~$l)~"l(~-R'~CD6~"Q'~#s)~*H'ownershipOk,~"-&~Y@:~-/#References(|~*F$~+94~+'#~+H,~0i&~#I&~'+;~#f(~-cb~
"r()~'#-~)5!~n<#~'"'freezeOk, froz~''!~)X"~t8"~"?"~*j!~p\$~$N#~"Y$~-B?diff'~##$~)ch~Jc&~#P"~E;%~#4!~$g)~+x#~#F"~$y*~,V!~C]%afterSlotEdit~-D$, ~3u%~$k#~pq$~H
%.~#i!~DN*Final~{2,~-q4ack=~uE/~&%)ac~^a*~"^&sav~&v!savedOr~*1"~yu#~{|#sav~*+$~+i&~"z$~"`" or~"b(~!7e~^1#~'5!~g9/~2j:av~2i!~"o%~eWp~fi!unc~"^"ed; transport 
stopped. Reconcile~e[$~eq#; do~$a!replay~/o+publish~2x$~#h!~~I$ack~[p&~~M#~Mu0~GM!~.?!~GL$~NF%~;DQ~Oj%~B)%~"}(~$%+~{D$~fg" =~W="~#C$~W5(~\r!~"8".~"P%~5N#~h$
^~"r$~|C"~;qF~$H2~<$-~%X%~(3:~%A%~<$>~?$?~$!%~?$$diff~b,#~<EQ~"[!~#X"{}||~}C"ndex~(T%~aU'~#@&~bH&~k)5~5/>~jx2~/Y!~&Z)~k!,~#<#~pZ! =~W"%~Wd+~$*!)~-*"(~";*~<j
(~"B")'~'SG~#;".. '~Xz,~$d()~'F'~#W0:~#V7~(AP~#XC~(Q0chil~^=&hil~^9(hil~B<`~&Z~~&Z4~C>%~%(6~Bq%~&\~~&\C~#T%~&X)~r9&~,[,~&k')~"G/~&x+~=~&~"K.~'6#~'B&)~'q$~Eb
}~Ea9,~3$%~Ei9Nam~c.!~'T$~%]!~#m(~U?6~"b']~PH'~FYA~PH9~)8/~#.'~Fe$~(fU~:#E~(o0'~&O!~S=!~G/#~(w,~)t+~GK~~GK>~-es~#z(~/B#~+t(~iMO~Hv)~3DF~#G(~.K~~'Z)~#=(~Jm.~
Gc~~*Z8~Gi1~*g~~*g1~H8-b~*x!~H6.~?f!.insert(~<C!~#~$~Az"~A~(lattenedD~<j##~<s"> 0~0N!~%Q"concatArrays(unpack~"x")~{N#~O>~~O>l~*85~OO)~A0`~OO7~LG<~D0'~&Q*~zi
#~LM)~#G$~LMf~"r$~#>/~LW~~LW_~<03~Lb.~&h%~LbH~+v1~Lb~~Lb>~JP'~Lb9~;/"eralC~w*!~Wb$~tm$~Ln8LOGGER:warn('Ignoring~3l"~PU&:~Tr%~"f' is u~MH$ until~$\$~]".~L|!~
#R%~=)!~+("~mb#~$''ache.in~*c$~"V&|else~"J8~%))~Jn+~Je$~<*-~)V$updateWith~#$"~%Q"s~<9&~%T)~<6:~`u)~(w!~(|*~%#0~WU"~!7e~O|&or~1b" == 0~+r3excess=~-@?~qr!~"N!
~lW:~"D"~w%)~-"[~WX~~,t&~%r;~+D,~%K#ncod~$?!~"*"d =~"*#V2({|~DH" 'CcU~'m!d~$F#',~\~$~'2!|}~%j"~"m#~6=!~'#!~"u#~*%/~,e(~"F$~)s"~+h#~$(!(~8<'serialize ~#P, re
sponse~=},~"y$~8>'|~&{$inbox, wake~RM#~w6#-atlas-controller-ready~?c$MAX_PENDING = 16~.N,enqueu~*8%~0]%~zL"~%~%mpty = #~#I!~)u!|~"+![~"2"+1] = {~"e!=~"k*=~"
s+~{H#}~&*!~"w!~)s!os.~#K!Event(wake~`i"~*q&~#u%intake()|while~)$"~Tm%~#?* = os.pull~"x"~'B"~{"-~9>) or~"C/~|^"A~#D!~"C!~|=+~'q"~}y+~"5%~%>#>=~&8)~yX?~4u1C~
'6% busy; synchroniz~4[%editing'~)4#~'14~#p(~(c&else~%/)~0M"eral~%%+~"9&_detach~*`#~2<8~<u%~&Z"tail =~)o"~(;#]~0g!ail~+m"ail.~#5&network~#+#~"=!~'8&nil -- c
oalesce a burst; resca~I&! current ~"i# once~%,*~#&%~>f'~%"%~)#2worker~)#-~"."~*g' do~)!*~)y&~"r"job = ~CQ"remove(~,p#1~+`%~)r,job~%'",~"+!~"9#~)z*~%=*~9;9~
$X&~'R,c~4B#~"f#~SS' =~9'$.~M7"[~:c$~"/!~&z!~"I"and~"*".autoFul~'0"~"3*~"^%id] ==~;R%previous|and~I&"~#7#missing~"X)~$NE.i~<H#~$U#job.~._" ==~,F2~-[<~//!~gk
7else~"@"Singl~eV$~&+,~/^%~3I#flush~;0#~'~&~.U"~WW#ire(~2\#.s~"9!')|-- Each size call may yield. D~?t$new~*R!pool permit or post a new|-- ~'N$~)8!on~+7!drai
n ~>)!s. Resume o~+A"next~<&!odic sweep.~*n,probeSizes~1A"~?|2~;G.~(W"~(h-~ef!~"+!Id,~R6$n ~ee"~"C"~eb!~f/!d, ~(B$~"E+~)/&~L%!~"S!if~%t#.isDraining(~LF!~#N#
~!7e~#O,~#}-~PN$~)H+~)@%~?x&~Q=&~0K,getInventorySize, i~<T"~#__o~:b"n~"&#~O1$n ~!7e=~%0&~#l!~0,%~-.%, {~"y!=~&&%id=~%i(=~")$}~T;-~0Z7~'j!s~0Z-os.sleep(10)|~
(0)~"h$parallel.waitForAll(~8L",~1Q#,~"}#~D6#~$o#{|l~(l!ForC~,T"~1L!s = ~"92,|}| ~"!X~!09~!09 ~"a(~!09  ~!09 ||local Monitor = require('sigils.pipe~">#')~"N
#D = {}~"-#histories = setmetatable({}, {__mode='k'})|~"R#function sameOrder(a,b)|if not a or~")!b then return a==b end|if #a~!7e=#~"?*false~"@!for i,id in 
ipairs(a) do if b[i]~!7e=id~"[2~"_!~"5#true|end~#w-runtime(factory,id,group~%#$all =~$z&[~"H#] or {}|~"9/= all~"^#s~"."[id]~#<$reset =~$w!s or ~#1!.mode ~!7
e= s~"*"or #~"9#embers ~!7e= #s~".$|~%Z#~%y&~"M"item~"0!,s.order~&/%~#9"then~%X#m~%W'~#,)) do~#n#old,p ~#W!~"<"[i],~$M#~(7!s[m~"(!Id]|if old~"/# ~!7e= ~";$ 
or~":!weight~":"~",#or|old.from ~!7e= p~"*"~"P#to~"4"to~'*$set=true; break~'+!~"$$if~$H(s = {cursor=1, carries={}, ~)P!~%{&, ~$@#~"=!counter=~*T#.~"0#(), st
ate='idle', available=0}|if~&n#~&(%~#H#~&-",s~"9!~#$!{}~)`$te~&+.~"`%~&-!~"_#[i]=item~&=#entry=~$A&~$@'~$.'~$-6~$,)~$+)for j~'c;~#@!~'Y%j]={~&s"=~&|$~#<C}~&
]!~$}#[item]=~"|!~&y%~*h# = s~)AGp = ~)04~)U( = {~"8"=~"A$, ~$/, from=~)$", to=p.to,|~'oC~$G"~.='s~.:"~.4%D.snapshot~.7$~..$result~16"~$`!~.N# in ~$d"~$H$di
stribution~-e!{}~$r's =~/<=total,five,minute =~3#$.~"<!s(s~$G$~"T$current~-1!observed ==~*6"~"D#view = {enabled~+E#~".#~%0$~"5) and (~"|$and s.~"G! or ~%Z")
~"+!paused',|previousS~"m!~"Z*~"<) or (~#n'and~/q!~#/3nil),|~*M&~#i.~"Y*~"J% or 0,~%Z"=~%`" recent5=~%i!~".#60=~%s"~.7(~6L$~%8$0~*(/~)R%~'0!if~){4~#o$~!7e=~
56"~0>!~"y$~"(#+1~0>!~#7"n,f,t~'E.m~'E,~%*"=~$e)m~&O,~#[?=~#[(~*g#dis~"<!'|else~4>#~&$*~"O(~'Q#~$)!view~,S'=~,Q-~"T"~"&!~($8m~($N~$b'~($!~'G"n,~'B%~"*#60=t~
-*"~#o!~(J&math.min(~"8*,~$X#~7.!~%<%0~#6!~$y/~"]!~$~#un~"f%~%%"~-g"[id]=view~.N(~";"~.S"||~:q-~/e"ed(s,rows,left~'V$~0#$signature = 0,~.m$_,r~)G'row~)B"~0a
#~"'"+r~&]#~0o#|~"k%[#~"+%+1]=r.index~#i!~#?"key=~>s!.concat(~"P%,',~?W%carry=s.~5L#[#rows~9[!~&o!arry or~")".key~!7e=key~7("~"["{key=key}|~"e,=~"A!~#T'~*Z!
~,*#~$a3~,U#xact=left*~$d+/~${#(~"|![~$Z#~>F!0)|r.plan~'z#ax(0,~"+!floor(~"u!))|r.rest=~"/!-~"R"~46"=~"&!+~"3#~':!while~#z"~!7e~#R!~#f&best~"+#dire~'W!~"b"<
~"I!and 1 or -1~$U8if (~"`&=~"R!~#D">0)~21"~B}!est~+>!~$""-best~"*!)*~"^%>0)~)x"best=r~=4%~"L!~$}!~"*%+~"U%~">"~$v!~"*%-~">&~$}(~"6&~*N'~:%$~'5%~E<-chedule(
s~5}",ctx,active~(p$left=ctx~,O&~=h&limit>0~$="~"I!~-$%left~"t"~"F")~1L'rows=~G?%~?M+~2w#~&8(ctx.~&<%~(`$=~:a(; ~(Y#=i~"A%~-e#r.reason~1~!waiting~2#!r.cap~$
!$row~*J#~,$!~&G%~5D'=~"?!|~61#~"."~/,$~.l*~#,,~"K%or~%,"=~#8$~&O"~&B1end(r,want~I\&~&A!(~(5#~I;-~G~#m~'`!~&1*~$P!~"m&~"D"<~#I+tru~"i"|~"T&~+*!-~"P"~"2"~"-#
~#0$ctual,confirmed~'t!~#~#~"I"~(4$n=~"L"~.i!~"O$~-1!|if type(n)~!7e='number~%K!n%1~!7e~%<"n<~"'">~"t"~#y"~#>#n=nil,0~LD$n~&{#|~7v$moved~=<&,n);~84%~"<"~'|%
~"C&~'1%'moving'; ~(D+~"9$~GJ$~$]!top~5|"ode=='roundRobin'~6E"~#^$||s.~EJ#~)G#%#~)t$+1~"s,=='pushLimit'~'G3if~$t#==nil~8v#~#m$error~$'/~"8%~(7-ef~2#"+~%w"-n
~%a!<~&''|~'j"0 -- parti~'%"zero: no further ret~Qp!on this~=h# i~"/#cyc~-h"n~*F$~,59blocked~+)!~$C#~!7e~&3%~$Z+~"L$~$6!~,=(~",'-~%s"~00!.received=~1g!~","~
4A"+n~Qj.if~'10~O?%offset=0,~'#%-1~4%&i=(~'L$-1+~"L")~'N)~0'#~+#!~.V!i~7c!~.n(~-.$~+B#~:-!~-o-~"T!~$2$~/I$~(j%i~#6(~'S%~O5(~?G#~$O#overflow~+r!~"4#balance~$
`#~"L&~"8*~:>"sort~6(!,~/D$~Vx%a.ratio==b~")"~Vz*~*V"<b~"("~V&(~"X#<~"W#|end)~#|!~7C:lef~/\!~TQ$~%J8~$l.equal~$i(~>B$~$R#~9L$~2;!>~2e"left>0~'N&~6f)~"{-~"g!
~DZ#har~A'#~:~"left/~"{!~%@!~"@"~*o$~$[6~'S!mainder~TO!~$A!~TR!~=?"eft=~"m!*~"}! -- keep indivisible stock fo~SH! next controller~,C#~#E9~:=!~#(!~%b"lse~$o)
~@y#~As+~Gw(extR~8O)before~.i!~'@8~,V'~3W!~'B'~#Y"~*n3~84'~#>$[#~"*$~8<*if~$0#~'<%~&@?~Ak"~@L%=~@\1+~$I"~A23-~$@&~YC(~#h%=~9^"~>[#~Yn%~9G!~"D$~)u% ~2X!('uns
upported ~R+(~)8!'~&;"~S7,run~R--,info,~ID#~L?%=~R\<~"v%~:H$~,f$~"j#(~AA"~So1~HY!~>."~IA.~%$$~;F5~H{"~3E!~KO%~!7e~SC#~[O$~K|),~3W#,~3I*~L.)~R"*,~ZT#~FY$~Pc5
~M+,,~Lf#~#!,~L}*~#!#~di%_,~Z0!~W-&~ZM#~V}&~\o"~$+#~","~$/&~#o$~5q#~#;$~%g"~Hq'time=os.clock()|s.interval~Pm"~%Z"a~*N"time+1e-9<s.at+~^]#~"P#Ticks/2~*l#~7>%
~@s%~"z'~6[!~`"3~UE(=~$#"~%v>~#.+~3O'~Bt$t=tim~#75~O7&~jp*itemD~)4'')~*_)~*\'~)$",s,~G+$,time~4["~$%/~^h.~U)7itemRule~-##~=[-~%8)~7}-~N%#tx=~$B,~+R(Transpor
t').prepar~,[&~$K-~E&%ctx~#VM~?r"~,7'~JC8~.j1detail~_O%,id~ee!Id~.@$~"g!=~_n2~.99~$<$~-N"~8u#~)41~$5#nil~4l'~/|>~#}#~&3-~(U/~$J/~%%"s~$R%if~"q$~WP/~.z"~,m$~
!7e~0W#~4](ow~(~'~"i#~Lk'o~X,#,ro~Y-(~/a7ro~[G%~._'if m~Br#=='~,y$~B\#~":%~/Y&~?G)~%n#~#`#~'U-prun~%t%)~eC#~00&~qg4~V%'g~'rY~$)"~#).~4R!nil~6f"~'`0~)i&~$K'D
| ~"!&~!09|||local Runtime = require('sigils.slot~">#')~"N#Cach~"L0Peripheral~"B!~"P%Pool~"O/concurrencyPool~"O%Filter~"Q/f~"9!~"H%Inventory = {}~$/$functio
n positive(n)|return type(n)=='number' and n>0~"("<=2147483647~"2"%1==0|end||~#"-each(group, devices, visit~#c$~"K%range(id, first, las~"F%d =~"`$[id]|asser
t(~$#%~"S!)~#R!~"4%~"`!~"3!~">!<=last~"0!last<=d.size)|for i=~#7"~"C!do~#e"(d,i,d.list[i]) end~$K!if ~$7!~'B!s.runs then~"j!_,r in ipairs~$_"~"H') do|if r.r
aw~"U!~$\#~"1!.p~'g!Id,~"/"slot~"+')|else~"Q$[1],r[2],r[3~#_'else~#K#s~#K2) do~"e#s~#4&~)T"~"'#~"o'nd||~&L%~(:%.new(factory, active~&T%~'2$requests~(g!, {}~
"A#inv~(z"~"x%inv.~)u"t(d~(v%~"w"(~&l"not ~#3#.missing[d.id]~">!~*|!.getGeneration(d.id)==d.gen~$,!~#@"cancelled=~#S%~#J%guard(d)~(L$~#7Z)|if~#z!~$-%~';!err
or(~#I%,0~%t&~$u*all(d,fn,...~%c$args = table.pack(~"='result =~-c!.run(~"q$()|~$@%~"L"ok,value=p~#*!fn,~"t"un~"v!args,1,args.n)~$.%ok or ~"Y"=nil or (fn==d
.dev~+#!~&V%~+[%~"O!)~$b#~08-afety').fault~%F!,'read');~%0"'i~.|%~"8"~%5!~'n#~"|!|end~$E'~";#~$r"~'D'~%d'spec~(W!if~'+3or~&c/~"z#'~"K#'~#L!~$_! =~'Y#wrap~'P
"~%:$~"@"~"`6if~"[#isPackageEndpoin~$r#~"`!) or~19"~%p"list)~!7e='~$8$'~##*~%@!~#a$~&>!=~(@(~&V&~)y%~&V%~/q#)|~,3$[#~"*$+1]={~-Z!={{~-P$=~#g!slot=1}}}~)V.ro
ute~2E$source~%"%~"6!~#})nil,~%&-~.v"fluid~&A$~68#.any~/7*~"m-~$p'~.8#ds, seen~.Q&~0-'~"y$block~05-~"c% = ~0:&~$3$seen[id]~2O"~4?2~'`$~"D"d = {id=id,gen=~-i
0id)}|~"b'=~$,$ok,reason = ~,:"~)g#,~(i"ok~$q"d.~"G"=~"'"~2c!if ~"5#=~.B%~"N+'waiting'~3Y#~,-:~,+'~"b&~&#'~&r#~"<$~&O-~"9%~"I#~'s"~-c!~*''pushItems~*,6~'>,~
&<$=true|ids[#id~)Y!~4f&~"[#{~'7!=~)9"~%x#=ids~)c/fetch(info~2&3~"s#~(b&lists,gens=info:FetchInvLists(~+5$~9=#d,d in ~7&"~#L#~8H$~"i!~(R!and gen~'`"~3V"~"4!
~5u*~(U#~-I!=~"]&-- ~#E) already checks entry shapes.~#X",item~#Z'~.>"~#Y#i>~."#~+s#~-g%item.count~2CB~(6)~#w!nil; break~9F)~5\1valid(~.,!~%R"_~%Q"~:X#~"9!.
~%X+~1D"list~$!$~%H/~&z$false~#J%~@Q$r~3h"|~:}'inv.~)T"~#8",stockItem,~$r!s,enable~8{&~$$,~6t$variants, byName, total, ~"r!~.~%, 0, 0|~A2!~$L"~A8,~7y%d,~&u"
~)K%~'$!~)G,if ~#l"~":"~","[~&x!name]=(~"3- or 0)+~'>&~"i$~$P#~8*%~"0#~"[(~*h2byNbt =~$_#~#-+{}|~"8-=~"R!~"^#key =~$B!.nb~')!~&h!~%_$~"x"bt[key~19%~6u"|v={n
ame=~"z%,nbt~".#bt~&l"=0,head=1,stacks={}~#T!~"r#=v|~&d$[#~"*$+1]=v~'w!v.~"V"[#~"*$~6*!dev=~5x#i~#)#~%V&}|v~")"=~"(#~%r'|~'a!=~"&!~"7(if~$f#ame==~(s%~%w"~"/
!~"5"~&_,~;I!~;[%~(p#~(g"~"P!~+P.destin~4<"~*%"pipe~)~#~)v=whole = pipe.mode~!7e='sp~-"!~($!~6c$~"H!~)q(~6h",~)m%id)~(5$~5_'~.W"~$9!~#2"~$)!,targets=0,{}|if
~#H#~G['~-V9 ~"_#[#~")#~&k&}~4}(~*y#~*/$~#''||~"Z#.~,R#~"/$empty~".%free={},{},~L""~"u&~.m#~"t"or (~%G!refillTo~+e">0~#0"~-4-~-3$~-22~-.!~36!~(-&~"~!~(2F~$a
*~.!&~-eY~%J+~&x"t~*l+~,3%~$&*~,<%~"7'bt,|~+=&~"9&~#7"or 0~'f!not~/m(~&b$~'G)t~;S$~$O%~/$(=~'7*~/*.~"@5~/2,~.C%~/0,~5Z!~.=&~0$&~.N$list|||t.before~#U%free|~
P+!#list~$1&~#W%~(q!~"-(+1~"<%~)=![~"=(~"_!~6q&)~5X)~"H"~-_",~&s!~5g#~+n#ele~(|!~N7"~5}+~"=!(~.L%pip~Nw%expr~-Z$~Us" or ''~Ax$tem = (~*T$serv~*e!~*S!~*m5~S~
#~***~"x(c~X<#~#z&~&c!~&&$~"7,=~"P!~*L!ache[expr~5(*~"8(~$}!~#*"matches, detailed =~XY#.compileItem(expr~/A%~#>$ = {~4;#~E9$v~/6'~%U$~<f%tem==''~MI!~,p#~)b,
ok~B6!~#N$~":!~5m$.~"7"~"O(s=~4x%1]~SR&=s~B>!dev~"4%tail=~J#%~"@!,dev.getItemD~"{"or ~"5'Meta~U($|if~C;#~"J!)~!7e='~O{!~$2!~"4"~$7!~!7e=~$?"~"7(bt~"6!bt~#}"
~?*;~#~"~OQ1ali~/L#~"{"'~*3"~$~$=~"'"~"4!ok=~'%#(~"?$~X<"~":)~"`"~Gf&~(D&[#~"+%~8m"~"/%~8;#~"0++~8K#~@f)~(`'~"P&~,&$~"1&~,;'in~9y"~"/#~Xm%| ~"!"~!09 ~!09~!0
9 |-- Immutable configuration only. Validate both expanded runtime slots and V2|-- ranges, without looking up devices during disk health checks or recovery.
|local StockRules = require('sigils.s~"=%')~"P#Nam~"K1name~"J*Item~"J0itemRule~$]#ion~"S%~#J${}~"1#mod~"1"roundRobin=true, equal~",#weighted~"/#balance~".#o
verflow~"/!~"x$key~"w!nam~"H$mod~"+$enabl~"o%limit~",#intervalTicks~"Y$ember~".$itemOrder~#2)~"D"K~#8#pipeI~#!$~$!"~"N)reserved = { _~#>$__proto__~"0#constr
ucto~#.", ~"@!typ~$," }|~"p#func~(^!nonEmpty(value)|  return type~"5# == 'string'~(d!~"7! ~!7e= ''|end~"u-integer~"_", minimum, maximum~#(7number~#((>=~"`$~
"5'<=~"l$~"5'% 1 == 0~#U"~#O%~(.!.validId(id~#@'~$a%id)~"i!not~%q%[id]~"k6ate(~"k!if~$)"d)~$u!~,J!' then~#($false, 'distribu~"k!must be an object' end|  for
 key in pairs(d) do|  ~#-!not~)8![key]~#(1unsupported ~#4)field: ' .. to~&w"(key)~#;#~"&"~#&#~$~%d~,;!)~$5=~"G! is~,P$d~$4$~'e"problem =~-D".~"0#~#!$~#;"~"E
$~#.B~$-!~"S$~$!)~-9![d.mode~%+2in~&m!~%')~"O!~#x$~&~%.~,n#~'("boolean~'*>~"W$~'2& ~"\%~#n)~*[$d.~-k!, 0, 2147483647~%~2~$"1~"_!~"}5~.^)~#'!72000~#"G~"b)~#*
'd~1\!~/:! ~!7e= nil~"t!~)?!~'F"ok, reason =~2C"~*s%~"W!(~"c')~)w(ok~#a0~"k#~)C+~&V#~0v#~+^I~"U$~+f(array~)Q*count, seen = 0, {}~,##index~,%'~#H&~,-*~&7$~"P
!, 1, 64~&*G~#i$~"_!~#^$ ~#Z" =~"(#+ 1~${(~"5"< 2~.J>~,-#s 2 to 64~4J$~.Q(i = 1,~"v#~$A#~4S# = ~$]%[i]~$\$~&@!m~&8)or~-y*m.~5$"~$o"~"Y!~1@%~&X8[~,v!i .. ']~
"d#~.:)~"k!~%-$~0T-m~&G%~-O&~6\%~0\B~"P"~0V=~#G&~'S+m.~7U"~'V!10~+c=~"N"~$/!pip~/]#~%E$~#'(seen[~"9$~$,2duplicate~2f*~$7"~$1#~"{-~"x+= true~(\%~7>$rue~5_"--
 Each ~,c$~%8%has unique IDs. Match by ID, includ~?*#~0B!~?`!ows, so reorde~?J!a~"p$cannot change~7,$ or group scheduling~?^$~7=%~@#!~.M!(d,~%\!,~"`$s~3y#no
t~/@)~)4%if~"Q!~?9%s~&e2~">%~)'#~0T+~"x$~,F&~0R!mode~:c!~?6#~:d"(~#3!refillTo or 0) <= 0~#=1~"[#~,O&~"Y" setting~,O%~&c*~7u+~$G?~$52~#9&~"^&on every~"v!~0\*
row~BI#~,!"_, row in i~,%"~#K*) do~"T![row~"7!~(~"row~.i'_, id~"d'~3M(~.y*row~"^"s~=/!~,"'row~'#;missing~BJ& ID~*r"i~+i)~(E$[id]~5S$and~"8-row.~)S$~/n6~#B&~
#-$.. '~*.%differs from~"B"~1>&1~0,$~.V)~#I)~#H)~)%<row~:B%~"0$~)3%~)-%~$+I~)J3To > 0~1y*~&]$ ~%X!~)N%~'""extra = next(row~,J$~"8"~'"4~&n"~'"(~#e"~'"$~"^"~/
Q6Chec~9l! final graph,~(;!each~Hb"mediate~1j"patch:~.{"ing~*W"|--~/=#'s priority together is~0W" even though~#7#rst~"s" alone isn't.~Do4Factory(f~"(",~/q"D
~N6!~"-#e~E4!~%Z"~,d(s = ~"W#.~"8)~=U#~"K*~=W&~%=(~<[,~"T(~8G,(textutil~P?!~(?#~"S* == ~"F%.empty_json_~<j! or~#X.~"O&~"I!null)~9>'~/J7~=m)~GU" map'~(s+owne
r~/:%~%X# =~"*%or~>('d, ~.m!~.l#~$s*~>,*~JN-~>(EI~G-%~Ag1~J\0~AX;~>(*~,B(~8\#~Ay)~#8$targets~6?&,~)M#= {},~"$!~,J"~1p%~7_#~1t(~A0,~IF%id =~"Q#~/M(~If&efix =
~#~7~8""~I=#~$4&~=p&~'%"[pi~;\2~#%#.. 'already belongs to~"w"~"b(~%#$ ~"6)= i~#{+ipe~+L'pipe~"K"~?L*~"G!~#W:~"C!not foun~'^'~:0&~24%container~F=1~"t'~"I%~L@
!~<3$~Jw!~>F/~#6(~(p)~Yx&~(u&pip~N(!~(z=~#Q&~(c+~#'>OrdinaryRou~#4#,~%p%~>*!s~/|6~#ZX~*($~"("~BF#~&5+~79!~!7e~"D#~"."~&4:sourc~7y0~"b"~9P'~#'!~;Y"~3N%~>:"~!
7e= (~"O"~"9+~7A'~0",~(O(~"U$~#G6~"e#~(i.~"K!==~"-"t~?m!~-H#[~"3#~+H<~E0&~"Y" or self-rout~>]%   ~"y.~E'%~%#)~``!Item or ''~%%(~";-or~Ar%~D9%~%W)~"8*~%VB~#(
)~=&6~%b5~*0)~EH<~)_V~R#(~:u-~"1#~+K!~$V% ~!09  |||local Inventory = require('sigils.distribution~"H%')~"Z#Cache~"V/Peripheral~"B!~"P%Pool~"O/concurrencyPoo
l~"O%Monitor~"R/pipe~">#~"}'lic~$(0stock~">"~"M%Transport = {}~#2$AX_PUSHES = 128~%'$function skip(r,reason)|r.~"*"=~"'"|if r.stats then~$$$.note~"W& end|en
d|||~##-indexed(ledger,v,spread~#x$byNbt=~"=".byName[v.name]~"B#same=~"G! and~"Q"[v.nbt or false] or~$X&a,b=1,1~".#list={count=#same+~#/#free}|~#j%list.next
(~#t!~#b$t|repeat~#O$=same[a]|if s~#S!(not ~$9" or s.before<b)~%9!|t=s|a=a+1|break~%.!~$V%empty[b]|b=b+1|until not t~$h!|list[~#S!]=t|return t~"d!~"-#lis~"0
"~&!,candidates(r,v)~&s"lastVariant==v~&|"~"i#r.~"R&~&y!~"Q!whole~$-"~"^),~"O(,r.first=v,r.targets,1~#d$~"3%~#i!~%N#~%6"= r~*)!.mode=='~"7"'~#="~"V#~'`#~#FG
~(_$~#N&~(b%~#X(~"\&~#['~"R$~&A!={},{}|for _,t in ipairs~"z&) do|if~&['~#j"~(h& =~$Q$and~#!$ or ~#$!~'+"#list+1]=t|elseif~"l#==~*;"~"[".nbt~"2!bt~(F#~"m"[#~
")#~"b#~+^#~#x.~#4!) do~#I$~"Z*~'?!~%gA~'--~'+(||~+'&~.L%.executor(ctx,factory,active,inv,src,singlePipe~+P$free,busy,stopped=ctx.available,~,r!~"&"~,q$ttem
pts=0~#^$~#O$(r,amount~*;!~"p# or busy~*:)nil,0~*3$type(~"Y#~!7e='number' or ~"5"%1~!7e=0~"_6~"E"<=0~.e!ree~"+#not r.remaining or~"/(<~"s+~"o"~(A#eft=math.m
in~#\#,~"\',free~$H!~.Q!~%Z%~"q"~%&&~"s'confirmed=0~-\-~4J!t()~%U$~&\"()~)"!~&q#~,8!s[~,@"Id]==~"+"~"D!~,V#enabled~!7e=~&V"and inv.valid(src~"q"~"3&r.dest)~
+m'~#V%push(v,s,t,n~'t$started~"~#~"4"ok,moved=pcall(Pool.run,~'\%~%,%~$J%~&C$~7O!.canReceive(t.dev.id~1s"~&@$~'/#~&u!~6k,afety').allowed(s~"b#,~"k6~$)$true
~%v$~"W"dev.pushItems~#O%,s.slot,n,t~")!~%4!~$9%ok or~)N"~$k!~)M+~"4!<~(y!~"+!>n~"+%~)b&|~+J$~#U!~*h!~#e!~1,#~$X4fault~$V&'unknown'~$`&|~%h"in~'8!ate~"N%~";
/~"V&~4}'nil~"/!~)`%~")$+1|if~$8#~$*$.~7k!,v~"("=~"0#-~"E!~"6$~"."~$I!~"G#~+X$v.head=~"'"+1~-1%~%{!~#$"~2D*~*("~4E$fre~+P#~"4*=~"/*-~"y"~"c",~2/!,t~#L#~2H",
~2=!~"5$+~#r"end|~,5%,~-4!~"/%~"C"~"5!~$B#~0N!~-D'=~#<!~"G"~"7'~$p&r.gap~6E$gap=~"&!~"@+~%0%r.p~>n!.fill~#!!alse~=V%~=u$~"^!(r~+q"~&~"||if (~.g'or~.$%~-2"~+
{*~#1!~),(;~0|'~4O"~"/"~%,&~-]+transfer~,{"~#<'~#/Hend|while~16!>0~"]!~(v$<~A='~']"v~6!"<=#r.sele~#L"~8P&~0Z%~-|3~#UD~$O"v=~#('[~#@%~?7!~*;$~,]$~">%=~"*%+1~
9=!~:j*=~>0,~@5$v.stacks[~*W"~A}%~:M!~2Q#~<|,~3a$unt=~*;$~".! or ~9K$~"i$hare=~;>'~5*"ax(1,~"+!floor(~5@%left,~"o#)/~"M'~"2")~D&%~Am!~*d&~;+!~=y!=~:B#~"R"~&
NC~'F$>=~'G'or~7!"~7f"~-u,~Bx!~&_'~$p%~BZ#~1e!~%$#~DF.n~7w&~$W(,~%6!~#<$~)q!~.h#~>%"~38$getItemLimi~/%,l~"4&~"-#=inv.~5s!~"a!~1m#~"g,~3p%assert(~3e!~"b#)=~3
g&~#K"~"7!>=~*j"~"/#%1==0~-."~$C'n,~"?#-~/\#~"B"if n~2)$~$w"~7`#~83)~$:#~";!~&`-~.5!~2r$~(H!~5C!n~Gk"~.M*~&d#1~+v5~)1(~#K!~/w&~@]"~&g!~3)#~BP#~"X'~"K6~#%"~<
A&=~)I"~,47 -- no compatible destina~./!for this ~"P#~#O$~(.#~$o#~#]-~$U&~"$(busy~82"~;o$~;i#~0c$)~"C"~<5"~A@*~9\#~8}1~??0~OO#'error'~Nw"~A;'~,?&~%9#~"`+|if
~1L0~,&)~$O(~6&&'push~)r!'~&f(~&;'~'5#~#d$blocked~#f*~#b*~(l!~Ex/prepare(~Es$group,info~E~#~,u$ctx={~EZ%=0,rows={},send=~?g&~CO)~Pi$inv=~Ul%.new~#2%~#'*~/c"
~G0!ourceFailur~'7$ready=~Q`%now=os.clock()~IX#member~I]'~$5!.~"7"~K["~#U#d=~"5"~CQ#~"7#p=~Cp*i~3E%r={~"J"=id,cap=0,ratio=0,pipe=p,~*K$1}|ctx.rows[#~"*$+1]=
r~(W$~:;"~Ft!~Un!'missing'~'6$p~Dn$=~:,#~"P!~W6".reset(p);~"a'dis~"P!~"b%~3$/~"M%wait~#0%|~W%#=~;)$begin~&I%id,p,'item'~/9!~#F#~(J!gured(p~#"%~<*"=~"C#~B%!(
p,now) else~"B&{}~Dy)~"7#~)c*~#g$)~#h"~"L#~'l!~+2"~.t"p|~'y-~3"!rout~)e%.~'P!s[p.from],true~1u&ot src~#@)~"p)~#D#~'Q"dest~Z"#~#*8to]~2N%de~#u#~[:,~&'#dest=d
est|~)p![#~"'!~'{"~/[,~#v#~"C"~24&~,g#tx~7K'ok~(~$s,total,~]G!~0-#~Im(nv.fetch(info~L8%inv.~$l"(src,~%u!~^,"Item~H2-~&<"~+W!~+R(~#k!~S1!~0L7ctx~@X'reserve=~
#4"~".# or ~N0%~D{!~"8"~5q$~;l$0~$J"-~"?#~K~!~$b!~M6-~/T"Row(r~.8$p~=x#~WQ+~'>!~Z4!~'=!~4b'~N9#,p~$n!(p.refillTo~#q!)~8=# r.~-A"dest/~"E'~PY'ap,~Dr#~'i#,gap
~*{$decide(p,~E@,~$Q"~#c!)|~E].~"("~F)!~"t!~'x)~(y*~I=%otal~(E,~&c%mpty~&c#~@L#~BY$~$~!~"."(~(c%~${"~"D%~>j+~"}+filter~4K&~\,%~^8#,~H1!,~Co'~?<$~&D",gap,~"<
%|r.cap~<k&cap~V%$~U"!~"J&~<z$~I~(~"]!~-3%~"J%includ~O3$~"8.~8\"~*5"v~*5'~"J%~]@(v~"o+~Yc)~Yq*+~F0#|~"T&~#-"~--(~1^$finish(r~/;"~+d7~3p%~-'!~*@&,r~H%$~,&/~M
_!~#l)~%i&~[h*~Xm!ctx.~8.!~\yI~.<%~-/$~"/#~"e%| ~"!~~"!4|local PeripheralCache = require('sigils.~"B+')||~"["Machin~"S0m~":"')~"J#Utils~"H/utils~"F%~"p#Merg
ePlan~"y6~"C%')|~"!&~"f"SlotCodec~"_/s~"<$~#6%Item~#\0itemRuleValidation~"S%Capacity~"V/c~";#~"L%FACTORY_NAME = 'factory-v2.json'~"G#function getF~"C"Path()
 return~%G".absolutePathTo(~"}() end~"n/Backup~"m*~#'-.. '.bak'~"e!~%P%~"h%roomFor(path,bytes)|if not fs.getFreeSpace then~#*$end -- legacy in-memory hosts~
#&#n=~"b+~#'!)|assert(n=='unlimited' or type(n)=='number' and n>=12524+math.max(500~#m#,|'Insufficient free s~#p!for verified ~&D# write~"v!safety reserve')
|~%%"~%$+~"P!TextFil~$#", contents~'R$handle = fs.open~"G#'w'~%P%~"C#~%G!error('Unable to open fil~#u"writing: ' .. ~%7!~&b"~#/"~#S!Ok,~")"Err = pcall(~#v$(
)~#1#.~"C!(~#q% end~#v$clos~"g!~")!~"g:~"C!(~"_#~$6$~#J#~$7(~#T$~#r"~"H#~#+#~"H(~#5$~"H"~$@'~)"&ead~%{)~)!(exists~"7" or fs.isDi~)P")~)3)nil~*k'~&P4r~&P2~"d
+~"e#read~%>!~%\#~%>0~"Z#~%E#readAll~%G$~&()~%|D~#a#~#?" or~%a)~*i$~'3&~!7e= 'string'~$01~"/#~"Q$~&,3moveIfE~%u'|if~&*-~#"!fs.delet~&V#~'#&~'%1Document~&)#e
xpectedB~.5"~%'#~%f&~'X/~-X#~"E%and (not~"l* or~"h'=~#++, 'missing or altered V2~+]!')~%+$text~4O!.unserializeJSON~#@%, { parse_null = true,~"3#empty_array~
":# }~.$$~%",sameDistributions(a, b~%|!a == b~&u)~"l!~+<#~'J!a~'C"table~0K&b~"6)~"a(fals~"b"for key, value in pairs(a) do~(i$~#`.~"N!, b[key]~+L*~"|&~#"'~"y
&b) do if a~"\! ==~)*!~"b1~)@(true~)<1is~4z#Healthy(fil~5q!~(K+~"/&Pip~"/(~$>)~(q$o~+s0~"<#do~93"~)]'~#6$ or~6P-~)u-~9y%.v~95"e~"P#(doc~'>!~#]1~%*!~*0$~&;.~
"T1, doc.~5)#.d~"o)or {}), '~"7*changed in JSON~5E#~#W'~%E!~#O"for id, pip~(('~"I)~(4!~%>"saved =~#U)pipes[id]~$=&ved~,J!~<X!.same(pipe~<P%s,~"j"~"1&), '~"-
%~$%,~6#!~#c!~5}!id~-Z%~"f"mode ==~"C!~"-"~80"ved.perContainerLimit~"I%~":.and|~"V"rotat~"t&~"/#~"v&skipOffl~A#!~"E#~"4(~"j'ecipeId~"l&~"1$~"n&~"3"Ratio~"G+
~"4!, 'alloc~?g!~%"?~,-$~3_!~+N#ok~:s2load~)I$~"M%~)l&decod~)j%~*`)~*T,)~;w3promote~?i"(b~"'!Tem~?t!, ~"0"~,`/~+|$~"A#revious~+s!=~"V'~@>"prev'~:.!~4e&~"D&~
/7"|if~.!.~"E-|~5`+~#A.)|fs.move~"]'~$,%~"H)else~"q4~"A"~;4*mov~<j!mov~<i3~#=+~%M0~"v!~<~&~"t"~$e%~%%6~8?,~"@(~-T#~%D4~$Y(~#,"~:g-~%9+~"R'~#~)~;""~${!~A&,~(
3#~Bl%~"V"~A'#to~;#"(~%A#~(x$~$i#~'A7~(b,~$$"~&\7~$l~~$l0P~$b"~EQ&~"M" failed ~3g#~J|"~$^!~)U?~Ey6~+~"From(sourc~5>!~+c+~+["~J8+~"C)~),$~,$/tmp'~#e2~"U$~Oe%
~#C"~=H"~>&+~#^(~:7$~"N'~G:*read~(8!V2~%C$~"M"'~)n=~&F!~"z'~:}*~:1!~L;#~+i+#~"U(~@7%pied, copyErro~,['s.copy~#-$~'_(~$z&~G#$~"f!~.k#~(S#~%V*~"[.~GJ#~#:$~8!%
~*R7~-w&~$c-~&g<~&!#~"w#~%y$copy~)C6~2kF~%_)~AN#~AO.v~4>%~*g#~&-$~"/#~)S&~4N)~"E#t~)N&~"P(~)O&~"G"p~3}*~"K-~3~#~"M"~$X!~<f!~'A%~65&en~65',~"j$~'>%~"\!~)d)In
~"4"V2~"M$~/j,doc)~TE(~#%"Ok, json =~U%#~Ea&son~?=%~F{!~"Q#~D6%json~Ir.~1N.~"s%~#]$~Vb$~#e,~"q!~F=+live~(D"~MG"~48#~%b'~#c!~"G'~T/!~)W0~"T(~#m)Refu~Hl!to ov
er~T!$ unh~"\"~#|,; run recovery first~@x&not~#S,(~#}&~(9$~P1$~L:$~2t)~";)~0W+)~$"6replac~/4!~#_%cand~D<!s~#x7~,7+~#f%||~5a!~$2'~#=!~1{(Ok~+c$~9X(~2~+~)R%~.
t)~"a$~(%3p~X!# last known-goo~5!&confi~Vk$~(3%~#O%~(8#~5,"~16#~$>$,#~(Z!~W8=~Y'),~,~%~*f"~$-%~VN(~%R6~$E-~(U"temporar~(R-~$=,~WC%~:$;~#g*~&#%~G)"~"/&~Hm0~$
&B~(_0~#~-~$;&~DA"~9NC~*8)~?#*~,5.~0t*M~@R#~"0(~[E3~;p$~"s'~"X&~;k'~%i#~#$*~CG6~#d-~@h,~,q&~?U3~*"#~#3$~']<~$O+~*"(~CLM~(#&~+~)~$l(~CF+~]@*~$a)and~%%.~%g*~@
4:~"L(~#T*~@/&~B|6~+&-~-B3~C(C~'q)~4|"~*Y0~/>,~$e}~$d#S~QE!~'u+~+D.;~(C'ile restored~Wk!vail~YJ!~6I+cleaned=~>21~,!-~`,"~"R!~*0"~"W"print,'[SIGILS] ~#s!; ~:
b! re~QX!d. Inspec~hj(.~AR#||~Y).~<{-~29"~O^&~&v4~&"$rint(~#W&~%F,is corrupt or ~^|$- skipping~#2#~^{&~Z{!~+O(ok, e~5;8~Pv-~#v$o~+7#~#f,F~&|"to~#?! ~H$!~-79
e~)k!~#c.~%T.~%S+copyAndVerify~FI', destin~(>!~H:(~$Q,~-x'~1d"~o^/~6]#~"r+,~"M"Siz~Gd)~'T"~Eb#~#T:~.l(o~g3%~.c&~"Q,~_l.,~%I) or '~DV!di~>6"create~#<(~)8#~Iz
I~H5(~"M1~$>-~cg$~Fn)~AB(~fT!~"p&~!7e=~Jz-~'X),~$<!ied ~rI! do~2)"atch~K)$~=X#~bZ:uniqueArchiv~$B!(tag~M]&se~FG/~E]"~)?"ag~".!-~)M*os.epoch('utc')~%8%~?N$~N
J!se~%|$uffix = 1|wh~rI!~'<%~"R%~_}!~"I%~")#+ 1|~"t,~#Q0~"O"~@O$~lq"~"W$~$z1a~$t"~'C+, ~%"!~5h-~'e'~q0)~"8(~n@+, '~">"~.Y$~,u#~"S&~)$'~#P#~In#~&Z9~,B&~,}6~"
o'~.q-~<M)~"I(~2W(~4z*~oT#~"M)end~+)"~$V(err~&*(~"Q'~MW4~E:#~2[&~MS~~MS2~VAk~`uM~KgF~vo$sult = { status = '~K'#',~%^$~hu!~-e#~&6#s = {} }~#4'~.:!=~K++~/H)~M
,?~"i%~/%$sult.~#^",~".#reason='~:Q"','live-u~XE%';~(&#~"P"~5&)live~84# =~#C,~n{6=~tc6~#t%,{~tb&=~t`!~t_-~"7!}~o/=~bx"~%($~#q$~bz:~PS5~f!-~-B)d~)*"~'"%~CF"~
/1(~W7('~;##-~:k%~--#~"n*~&d/ = ~&X$~"9$~&o" = '~"^#-~"A"~:3,~#\&~:9%~'#'~"m#~)%$.~Ym#~$(%~#U#~R<$~%%>~Z~;~am@lse~#-6~"k%~&6(~uh'~[M)~]R,~hl*~12&~Fw1~e35~e{
7~eN_~$b9~#P~~#P*~,~/~8o+~/$!|{ p~0T"~K8&kind = 'tmp' },~"C&~GD*~"G$~0}!~"H)~*j(~"F$bak~"E0~'*&~"I'-~#<-~$[0~"Q(~#F%~16$~79(~","Ki~~A#_,~;Y'in i~y>"~$|&~;<!
~&r0~"C%.p~&n&~#,2 =~#'&~"N!~#7'.kind|brea~uX"~LV(~:/'~*V'hasR~Zn#Artifac~4f+~\PC|~0?2~"T)~,!,~"=/~)Z*~"w)~8+-~L@#'~36%ire~OS"~$$!getDir~5G*~&M#nam~&H(fs.li
st(~"a%)~&P$name:sub(1, #FACTORY_NAME + 1) == ~"5)~AZ#~%e!~%_3~Bm!~&I*~1s,(~`i/not~&S1~4)"'~_R!-run~Dq!'no-~(`&~2].~#3)~,C0~_z6~2B$~4a7~Ry)~4b$~4[.~4U~~4U6l
ive~4S'~PX*~"6$S~*`!~+L$~BT#~$S.~+w('~<q%-from~EP"~,.&~$h-~#%"~$nj~#q,~$t@~EU#~$v&~#["~tJ%taging~Aa0~+V$~3T,~"S#~+m$staged,~"("~%J"~Ej6~"\%~.q$~"]!~O,$~07-~
"O$~4~1~"l%~%eF~$7#~%e%~"c#~%n-~$/$or~B?$ check~Y3#~UJ&~+,)~o%$~|L#=~B-)~&'*~o!&~"M# or~PT+~$B#~!7e=~"C%~BCG~$M#~O`#un~Z`&~BM/~&p#eal~Zi'quire('sig~q&!afety
').beforeR~#!"~&o&~"\!~LA$~#c@transport marker~#Z+~Zv#~ev5~!7e~F!(or~0O,~F/5~"X"~ExTst~%I4~0Q.~eq,~_l,~duE~<Y%~'\#~`Y0~dt*~*~4~1\)~(B$~+.%~*tT~A?#~d/3~*sJ~#
H-~0q%~#K'~Kv&~69!~"T$~/B$~.'&~(,!~;O(~>v$or~"7,~=@"~&`0~T1(~@>3~Q>-~o%(Set~&!$, id, value)|~oQ2~1%%~oi0~EC$l~NX"~"H/[id]~"z2[id] =~#?"~;F$elta =~|W$ue~*k!{
0, 0, 0} or~#-!~"5$~"C!~"6!{~"+"~$o${{~$(,{~#0#~#$!}}}~%-4etachMembe~<`%, pipeId, diff~<j"~~q! in ~<g#~rq8do~"S"ndex, m~"|!~=E'd.~"3"~Al%~"/"~sn!I~'U!~"*#~:
h'~s5#ment|if #~"d% > 2~*n$~"C% = U~P5!shallowCopy(~+u"d.itemOrder~(W$~"W%~";'~"a1~"@&~(s$~"[&~#Q$= {}~$b", m~$Y5~*F!i ~!7e=~%+"~#L"~/3!.insert(~"|/,~#V/m~d
g#~"$$diff~)]-~*;9~#+')[1]~"]*~(K#~#!%~E:%~(6/pipeAdd ~(2*~+7&~xw![pipe.~)("pip~:S%diff~JE!~"F!~"*!~"K({pipe}|}|~*!&diff~)c%~#O1Del~#O+Id~^d%ldPipe~,8'~#a&I
~,4'~"6) = nil~#u<~"I"{~#%$~,>" ~$!"~+@@~$E3~$F0Edit~$G-, edits~$N$p~$K8~$/B~#~"~)d!k, v~,z&~#+"~,:#(k~1d!nickname'~.m!v~"4!'~IZ!~"A#itemRules~"B'~\}!~5,#|i
f~#w![k] ~!7e~%x!~"8"~)i!~(1*[k~'g%[k]~00#~$)!~":"nil~R`%~p}%ldV~0e!~(m"[k]~"z6~"L&~#J"~1%!v~0|"~"<$, v~#5(v~Mn*ext(~#!/~JK!~$>$~fc${~_X!~4e(~'N-~'O,machin~
'R,~"6#~'U-~"8#~'X'~"2#s[~"S%~'^.~"D$~'a"~"I&~'dC~%|-~"b#~&!%~#F/~&&K~"r&~&)%~*vDgroup~.n*~"3!~%K'~P;&~$u#~"A!~$s#~",!~.]$~"-!~$w$~%h#~"M"~"H)~",!~'i!~#&%~4
o(~"5#UpdatedG~#/$~2<.~&m7~#9#)|~36)~"z0~$T#.id)~%;%~#-"concatArrays(|~%O",~%r$Edi~3*'~(]'{~"p"s=~$+1})|~~$#~1eB~"e#~1h*~&B-oldM~)iA~"<7~1z3~*-8~#:'~2%)~$?1
~"x"~%"!Edit~"0(De~#:%~$]%same~&#! (a, b~9i!#a ~!7e= #b~yH.~zV"~;e$ = 1, #a~16#a[~"6!~0I!b~",$~"c2~w?1~"!-~&L2Merge~&N'~Ar"~%&#Id, target~"1%~pH%~"7!~&a0~"Q
+]~4U$lan = ~"8#~#9!Plan.plan~#AH~'5'~<K#~K[$~&$$(~"T"~*}#~?X",~#B!.merg~)d$~4<#~"i$~*n/~";!~*l3~#Z+~*r& =~#-. })~*p#~\>#host~";!I~A[!~>E#~"X!host~?'#do~#`?
~)*%~#^&~"~', Capacity~#S"Edi~Kc&~$y"~"P))~#k$~'x+collec~"F"~,K!~#9!Id~^T%~EX"~$0&~*S$~1?+Id~^]"~cv(D~F5#~"c!~(4%~2x!~"3*[~'h+]~Is&~"d#~9&+s[#~%G"+ 1~F=%~iE
$~"Y'[2] == 0~#6!~"8(3~"8#~:2"~"t8~+E!~+_$~$x#entry~'*,entri~ey&~"D!~'?!~'Z$~;/'~%},(~"N"~%P$~,q%~Rm!~+Z,~%3,~<*-~(D9~1b'~+p5~'v#~.3#~"X!~.4&~6t*~2K*~()%~2I
%~$F!~-d'~6H(~2C(~"8+~2?3~7U-~2;'~#,!~29)~"_$~D!#~H9'~AX$~AK!~KW-~=R!~&p$~=Y!from =~87#I~Z)!~"8!to~"6(~&)!~7L)~#<$~#,"~%y)~EF#~pm#nd~?.!~#h#~&e/unpack~"q%))
~$B%~7C)~$H'~7o'~>A$~$N-~(@$~Mz%~$/#xIn~5p%~"3#~"2%~*('~"_#~:.$~%8#~"Q-~%),~#z"u~;C=~#!+~%a#~TP"(~"_)~#h%~#{&~6k"~#'+~,g%~;z6~*R3~:5&~x)"~"bA~<*= =~$k+~32$~
pO.#~'2+>~$/$~"K*~'X-~(86~"K*)~>HB~)`%~#,+~=~$~-9/~ET+~&R#~ER+~"6!~->7~"M! =~4z'anual~4{"~C%#~"q#~-KD~EsP~"`!~Eq%~#g+~EmK~"l$~Ek=~<u2~El*~"5#~R_&~@p,~E3#~".
#~@uB~F1$~"/#~Rq9~#h-issing~TF+eriphId, skipPresenceCheck~,$!~"6-~)q"~$8%~"t"[~"g$]~`L$~$2-~"I"~Pv#~"N'{tru~$,8~7K#~(z"~0+-~/B'~"I#slot~"H&~GE"slo~Qd&~#?$ =
=~"M!.~"1%~$>~~$>&~-_%~";$~(J7~##"~WW+~#+#~7C'~*B$~$&5~$@9~Gf1~$?5~#2%~Gb>~$5.~m}%~(wG~SO"ot~(}5~'q~~'q)~&_*~&z)~#7$~$K%~(0>~"K%~*PN~%d6~'{M~#s/~$1;~(!0~$08
~(#Y~"j"~'~4initialOp~b7!~$J$new~;)%new~:+%~"5#~=}!P~"d#(~%)&~'p!o~"k!~3j)~#'+ do|~#$&[~"Q"~2~'~?g#~#z"ttachD~K^&~CL(~%d0~?6/~"i,,~'7)~'6/~I0)~4*&D~&T"~"1&~
"[&~$3&)~3d$~"Q&~95"freezeTable~9`$~"C#~VV+~#r/~"P,~?](~,2-~&Y%~7d'~Y}$~#T#~"/$~9{+)~75"~#|8~"A(~#z>~"N*~1W(~Bz7~"g,~&7$~)m8~,):~Qi'~IW)~1n-~().~I:$~3/%~'y6
~&<8~0N/~+<#umSlo~=H!#~0K'~">#kept~"?$~n7&~1#$~Oc(~1$*~0v*~!7e=~15&~$F.~#&%~"y"~GR&~Ak!~#D'~Cv%~YQ*~(?(~Q-1~%W1~(F3~"p#~D@#if~%&&~!7e=~#O(~#J,Edit~#K(~DU*~&
>%{~$G!s =~%`'}~#cI~#+$~J`'~)a>~"s!~)U&~#z"Atlas = require('sigils.atlas'~)I$~D&&et~0n"eralIds (~l}%~"7!~'m'_, nam~JP(~"C"eral.getNames(~UM"|if~#L".dis~}3!(
nam~l'$~"{#[#~#&$~Su#nam~];"~Q<'~"C#~+~%~$$;InF~&G"~,,%~$45~+'G~*RB~$;$~*W)~8r%~$<:~8C,utodetect~$3%~&c%~"1#~D:,}~[E#~"-$~q:%},|~}#-},~>'(},~84*},|~-,%~,W%~
$\'~%z+~'>#~4\)~%\#~7H?~if&~BS+~G+;~&k8~&c(~VI5~"+!~B_1~"T#~:M6~O/"With~$5"Changes~2l'c~"2!d~2m2~]|$co~v4!type(~"Q&~tz!string~tw"~*y"~Rx!s~"H(and~#*& or~=7(
curren~&P#S~e7!~2*&~&|F~"g,~@Y.~:#'old~#2(~+m5~+l&~H~#~"Y%Id, _~&o&~"q(~3f$~#T-~"]'~_o!~NL$not~6[-~"L)~(Z!if~#@( ~!7e=~&>#~_@!~&I$nil~_-!~7-7~:F)~$4)true~1u
(~$W"~$+)~$[+~$G,~$_$~$s([~"a+~$_5~?G&~"R-~$e$~"9+~$iO~Hp(~*4'~$H,~$o-~_&!~$g0~&a+~'G5~;V+~HV(~&sU~<"8~#yC~$t%~#{?~h((~$$Z~D#A~$&"~"_0~Y)%reconcile~f)'cope)
)~9BK~Hw$~3b)~-3"~"2+~43"Add =~c<!Add~[~%~"3#Del~"3"~[b!~"4"Edit~\>%~"^"~"-&~"9%~"d"~"-&~pV)~":&~"m)~t#"~"<%~"/!~6)#~#*"~"+$~"5#~#&"~"+$~ox'~=q(,~8/#~$L#~",
$~"7$~$P#~",$~6k%~$=#~"-%~"9%~$=#~"-%~71'~"T"~"/(~"='~"X"~"/(,|~8~.=~94.,|~4~4~bI$~":-,|save~"t&~".',|load~";&~".',|is~"+#Healthy = ~"3,,|backup~"b&~"0),|re
~>S!~"@&~"1*,|}| ~"!"~!09  ~!09~!09||||local PackageGlob = require('sigils.glob')~"M%function modNameMatch(itemDetail, filter)|if type~"<'.name) ~!7e= 'stri
ng' then return false end~#-#~#$# = ~"N".m~#.+~"p!, '^[^:]+'~#5!not~"Y%~"}2~"1#~"t)~"-#lower(~"_#),~"D$sub(~$:", 2)~$%!nil|end~${.itemId~$zw~##"~$yD:(.+)$~%
!&~"^#~$~S~"^"~$}Rtag~$zItags~$z"table~$y4for tag, hasTag in pairs~"k.do|if~"G$and~#4"tag) =~&$'and|~$f6tag~$c6then~%K$true~$m!~%_'~#x!~%$2nbtHash~%(6~"P"~"
G# =~&q!~';$bt~%G%~"A#~(;@~'80~"_#~'+Qdisplay~-+M~"X'~#y.|~*aX~)^A~"t(~#j%~$M(~"fH~$0(~"m1~%=%GLOB_CACHE_LIMIT = 128~"=#globCache = {}~"5,Order~":"~&,,getCo
mpiledGlob(pattern~(+$cached =~"l&[~"B#]|if~"?$~#q"~%Z)~":"~$a"er,~"0$error~%q!~1Q$~"A%~#H"E~"A!=~3E(.~";#~#^&~#O. = {~"l$ =~"*%or~''", ~#;"=~#)*}~"j&~%)![#
~%9++ 1] = ~#(#|if ~"B,>~&@.~(r!~$B"expir~%F!~.K!.remove(~"d*, 1~$7(~"T#] ~(=-~%21~'o*get~%@#Address~6h/p~"A)').rea~"c'~3{&sBlank~"H#(value)~.f%ype~"3#~/g,~
*)*~"D!, '%S'~"J!~)f%~#0+creat~#W$~-%"~#k*~*N$~"/+~"K!~-?(~"V*~,j*or~"D"~"j)~-Z/~0{-if~$s,~"c+~*,(~"J+~#S,~"p#~"a)~%J!*~#c!~"O*~"9$~#"(tru~.g"~"f0~"_+~"X1~'
6%~"M#~%J#|if~#@0~$x#~"L* =~&c%~'Q$~#(#~".!~"Y#~4S!lse~"].~.0.~%+)~9,$~"X+~1T2~$o#~"L*~&I8~$m'~%I%~#%$and~"2*~&h-~"j1~6y/~)p,legacy~)p)~4u(~0v+a~)u$status~%
9"~,P*~"_'~%7!~"J#~!7e= 'ok~4g/~"l%~4).find~4(*~#B#~9j&~"7"~#h$, 1,~$b!~41$,~#7!~$_3tokenizeF~%_!Expression(e~"+%~$\$groups~4K(currentGroup~"8(~"u!~"1(inQuo
tes =~&0#~1##scap~1#!~"6"~#_,flushToken(~%M!#~"y"> 0~*)"~#B([#~#P)~2`#~1{"concat(~"^!)|~#`'~)2$~#;1~"i!()|~#H-~#+)~#O%~%%"[#~%-#~#C#~"L(~#r)~#C+for i = 1, #
~&#& do~%q$har~C+&sub~&I', i, i~#^!~%X$~#T!~$M![~%;#~#R#'\\'~"91char|~&9,elseif~#?#~"]"~"{"~"I&~@9"~"H+"~"G#~'B'~DV!~"/#~"P$~"4(~,S!~"a%~!7c~"a#~&1)~"V4~4Z)
char, '%s'~B%#~&g)~/M!~$c6~&6$~%P+~)_"~%P/~2,$~#Q%~,N(~+M"unclosed quote in~.|# ~&h&~"g"~$O)~"c#~(8"~Ab2getSingl~,/#Fn(raw~",", fields~Cm%egate~&~%~.I!~(4%~
"V'1, 1~8A"!~&(#~"Z%~'1!~"K%~(v*~"b'2)~-~$~#'?#~'/$~#o!.d~0,!~#.$~5-$~//!~#28~?()~".#blankP~"\%~7a-~1n#~(9#~"N)~#T!~?*&~AD5~O:$~5&'~3M%~6G$~6B%~58*~3x(~"K$~
2q(~3I\== 'unknown~F74~"M*not_~5r#~"Q*~'I#~RH'~$S!~"`!~%<4d~%w.~46$~+Q"~"G&~>2/~$Z%~%o#,~%h$~(E"~#Z*and~&-'d or (not~"?(~";#~"^"~*x(jei~(1"~*u"~(N&~5t"~"-#g
~(\+'%s', '')~&N$~,A"F~JM"~6{(~#"+, '^@~.K%~"U#~<?(~&s'~&&$~WA5~"|+~?3"~/x#~#F;&~#FK~Uj4~#EW%$~#F&~,m/~*J8~T!W~=M$~U!0~$1-~!7e=~(0#~(#"~$;A~!7e~%`K~SI5~%aWa
ddr:~%d9~-r)~/|&~0Z'~"w-6)~$7<~-3*~.j'~@u;~#I*~.{K~@C%~"Q%ok~JV"~-%'~HT)~--#~1I1~$2~~1/a~Dz,~/X'~/<%~0a!~F(#~'L!item~$}!~'%+:~;$"'^%^?[%w_]+:[%w_/]+%$?~+w'~
'F2~-9)~V|!:~07")~"x#~+(1il~II&~,sE~%R!~$1,~,|%~Yd:~(%5~Zt1~-">~=Y'~(<C~,e%ot~2o%~"@)~7~,~35$~D>0getUnion~=+%~>l!~QR!~=((~&*!All~Ch"for _,~G!#in i~aU"~"["~a
L!~"P$[#~"Z%~?a#~>?.~"W!~#3&~#h!~+!8~#@#sub~=s#~#D&~#/$~br$not~"H&~%*)~NX6~bE0~%=0~$$%~',%~$(&~"(" =~"1# or {}|if~'X&~V)# or~0($~8'!~"l'~8'%~Qy(~=H5~,=%~'/'
~BN"~&P#iz~\F%~LX5~#@%~>g%~IK#~>fH~'|)ny~'|)~"o!~&X'~#!"~'|'ny~'|$ny~'|'~)1*~"V!~'{hny~'{$~'w>~%o)~S.-~PQ2needs~A)#Contents~PM)~%t#~L]'or~"2+:~6l!~\1"~n<8~Q
4%~QhA~'1.~$L-~&c>~-%3~"B!~"A!~#\"~#W%~1v%~*#!'^!~)v"~#O$(s~3+%#')~*R!~"1%~9?$or ~4^"@~BT"~\$!~"2"$~"2":~4t#s'|~";%&cardboard~54&~"=&~"3.~"O%~Y`$~&$+~'V)~Xh
2~"2#{||~bk#Item~5!(~U~.~-S%{item=true~U^$~6c"~GF#~*@%~R:(~*E$~d-)~1m%~5B#|end,|~)$0 =~);1,|~#2'~#@*,|}| ~"!"~!09  ~!09~!09|-- WebSocket is ordered. One ass
embly per connection, no retry/replay on failure.|local F={MAX=2097152, FRAME=49~"-!CHUNK=24000}~"P#hx,unhx={},{}|for i=0,255 do|  ~"E"s=string.format('%02x
',i); hx[~"<#char(i)]=s; unhx[s]~"W$~";#|end~#9#fun~$7! sum(bytes)~#0%a,b=1,0|  ~#Q"1,#~"B! do a=(a+~".!:byte(i))%65521; b=(b+a~"/# end|  return b*65536+a~#
D'seq=0|~#J%F.send(text,reqId,send,serialize)| ~&?!rt(#text<=F.MAX,'V2 message over 2 MiB')|  if ~"K%~&/! then ~#*%);~#a#~#n"seq=seq+1~$m%id=to~%I"(os.epoch
('utc'))..'-'..seq~"O%n=math.ceil~#f"/F.~'<!);~"A"checksum=sum~#D"~%j%0,n-1~'="~"o$chunk=text:sub(i*~"n#+1,(i+1)~"0$)~"T'ok,frame=~%>%({type='V2Part',v=2,id
=id~%l"=~"&! or '',i=i,n=n,~"q! ~#q&~")$,total=~$@!,payload=(~#j!:gsub('.',hx))}~#V"~&X#ok and type(~#`!)=='~%]"'~":!#~"6!~&O%,'bad V2 ~"7!~&s! ~&^"~"^"| ~&
Z!end~(+(receiver(~)W'ctive,done,queue=nil,~+<"~"D$~"b%rea~(k#pars~#(!~(^.~#b#oversize~#d)~"p"m=~"_!~(M#~"a$~$`!m)=='table~$["m.v==2,'expected V2~"k#if m.ty
pe~!7e~&a%~)J"~"o#not~$A$'interleaved~*9$'~)h%m~)j#~$.%~#K".id~&,-m.id<=64~#]#id:match('^[%w_-]+$')~"<!not done[m.id]~%.)~"~#~(@!~##/~"8!<=96~"h%~"4#:find('
[^ -~!7e]')~"t0~(g!)=='number~%H$~"7!%1==0~"1(>~,e$~"4'~-G#~"|)m.n=~,)'~"J#~,+%~)E&m.i~#>.i~#:(i>~"+&<m.n~$(0~*c#~$~/~*}$=2*~#Q!min(~#H#,~#X#-m.~,w%~%(*~%O"
~"c#~%Q%0-9a-f]~&]#~#D#~,>$~$1'~(^%~(A&~(X!~,y#~%0%i==0);~"B#={id=m.~-\%~&p#~-7#~#t#,~-W%~#;&,parts={},deadline=~0V++10~5E!  ~,["~+-&t=~#?"~%`).id=~#L!~$K"~
#J"=~#S$~"5#~#Y"~#Z$~"5#~#`%~#a' a~#4#  ~$V!#t.~#s!~"S!~#k+<t.~$($,'out of sequenc~-)$~"^#[m.i+1]=~&M&~0*#.'~7g!~&+%~#1$<m.n~,e"~,<#nil~$q+full=~-c!.concat(
~"\#~.-&#~"D!~$Z)sum(full)~$Y(,'~$c%mis~,j!~/-)result~/2#~"^!~)j-~"C"~/:+~"5"~/?!~"0(~/2+and ~"`#~&\#~3o!)==~"0#~#0"~.*&=true; ~1o![#~"'!~%c"i~%&"if ~"6">12
8~%L"~"]!~%3"remove(~"A!,1)]=~%a(~)k#nil~0=$~#["~3T#~9~%{read=read,timeout=~3*$~3a!~#G!~*|'~"X$~,P"ax(0.05,(~"B"~(2%-~8p,/1000)~#=#end}~4x!~"l#F~)6#~"!N~!09
~!09~!09 |---Create-compatible package-address Glob matcher.|---This intentionally implements ~"q"'~"X#syntax, not Lua patterns or PCRE.||local MAX_PATTERN_
BYTES = 256~">'TOKEN~"7.EXPANSIO~";!64~"p$function decodeUtf8(value)|  ~"C"chars = {}~"3%i = 1~".%length = #~"Z!|  while i <=~"=$do|  ~"Q$first = string.byt
e~#7", i)~"H'wid~"x!1~"4!if~"Y#>= 0xC2 and~"2#<= 0xDF then~"L! ~"\%2~"0!else~"`*E0~"`,E~"`13~"`3F~"`-F4~"`04~"`"nd|~$)$i +~">#- 1 >~%($then~$V&~"R!~$n&valid
 = tr~%f!~"h!~"L"> 1~#9(for j =~#'!1,~#.+~&-#~"w&byte~&02j~&0"~#-#~"H!< 0x80 or~"/"> 0xB~%9"~#a%false; break~$&%~$b"~"l%not~"P#~$V3~%2%~#f"tex~'v'sub~'u%~$C
+~(&(codepoint~%3*==~%4*~"G% =~&r"~'7(~"S%2~"S4(~'H"- 0xC0) * 0x40 + (~)g0 + 1)~"L!80~#m"~#*,3~#*?E~#*#1000~&J%~#4@~#`#~"T?2~#h.~#V:F~"~%~#WQ~$/C~#Y&~$/F3~$
/+~(N#~/,![#~/3"+ 1] = {~(U$text,~$O)~",&}~(;"~+2#~&a!|~"w$return~"|"|~)R!~0^+parseP~1w"(~2!#)|~),!type~"3% ~!7e= '~$5"' or~2L$ == ''~'m&~#2#nil, '~3g$~"L$i
s empty'~#a%if #~">$>~3)/~"xEtoo long~"{$~2h-~3,'~$J'~2y#ndex~2})tokenCou~%p!0~"n&~%=%addToken(~"J!s,~"R"~&y"~"])~"-'+~2s&~"6'~$["~5F#~.5!error(~$J-ha~$K"ma
ny~"a"s')~(*%~"1"[#~"("~(,$~".!~$w,~'=!Sequence| ~"0* =~$I%(stopAtBrace, in~")!~/*(~#.#~6M#~6)%~%T!<= ~)Y#~1~%~&9#urre~)P"~*!!~"O!].tex~/B"~"H%p~"C,~0;&~1V&
~"n%= '}~(t'~"?#~$&'~%b"~(4#~&^$'}'~2H' ~&##"un~;%"d~"A!i~'9!~&4("~3j$~0)#~#H(,'~6K!~%5#~#T*~#@,,'~"h6\\~$3,~)4#~"("~(9$~7)$~"5!>~%z$~(4(trailing escape~$3/
~(3'   ~)j.{ kind = 'literal',~.P$~&l- }~6l'~#t3~$R/*~&d.~)Y$== ~7J!~)p*].~#V!~.N"ar~"_+~$)9~"P"~#j'~$a(~#vG?~#7+~#57any~#4)~#(G[~'QE~*h"negate~:H%~'o.~+l&a
nd~&i/== '!~%V-~"w&~=$%~#R<~%](~#^"membe~Au&~";(clos~#x/~-i;~,z$~$)1]~$)- ~#)&~$*+~$,8   ~=s"~"2'~$@(~Ct&f~*C,~#i*left~#a&~,U-~#H>~,]Mcharacter set~,[+~#{!~
#u9~"N*~#].~$B*~"8%~(NA-~0#"~"='~48!~"A"~!7e~&f3~%n"righ~#x+~"\!~%1,~"H!~%v;~#|)2~%^Orange~%`/ ~#i32~#i*~%].~Ge"~&+%~*=(~"Q2~Hx"~"Q%~#J+~(c$~=e&>~$}#~"2&~$z
/~$_#descending~$W,~3)1~#L9~,q#[#~,z$~?^%~L.$~#k*, la~"7!~#q,~-Q&~%&/~#(U~%,+~#')~8.(~2l(~Hd"~-j#~'}'"un~"5#'[~8L2~"h,~#q%~4r!~(j(~@N!~,=*~7-Yclass',~1o'~"*
#,~1='~"*$~47%~3{/{~6{.~:E(~$$$nested b~"9!groups are~%@!suppor~"?!y~T@#~T>!~$2+~4w<alternative~3>+~3!"true~2t*~"X-, delimiter =~@.*(true,~"e!~)o(~#7([#~#E)
~(_#~"4'~0&*~#-'~?1/~3oO~&E"~"w*,~"wK~*z-~)Y-{~@'9~2q/f ~$|*>=~XA,~#d-~0o$~E.$~#0#-~EK$~"p(~.()~+v4~<)8~"l(, ~LV!s~&`*~*2+~@?R~*d#~=5@~T1,~Dg0~&@D~"n%~Cx+ni
l~H>,ok~J1#s~*8+call(~*>),~<5"~"'#~N"#not ok~FJ)~L^!to~N*"~%-#~#U$~):)~!7e= nil~"\.'unexpected~'P-~"^%~GH$~$G)~P$1expan~&]"s~#Q$~$d%~"="~/g!{ {}~2=!for _~${
# in ipair~"[%~-e$~M"$~D2"=~(B,~)o(~.d:~#1#~"?'~#7,.~)/"~#=%~"t&~$#$A~"]'=~$V*~"x'~(s&~#6#varian~38!~#2#~"q/~#9)~/X@~"v#~-&9~-%~~",*~"*&~\e$mbin~'B"~&1+pref
ix~$x/~$m)~"M#suf~"M*~#Z(~%@+~a9$~%z"~42)~#?&ar~&7(~#N") do~"X$[#~"a$~%t#~"R!~0{*~"l2~#m"~"lL~%/$[#~%9%~'19~"F%~'-~~'-5~,I'~#Q$~0Y"~1g&~*1=~%.9~-1"~1R(~\J+~
"f$~.I1~T&"sV~"t"(inputChar~Y:$~.W'memo~k=+nputL~k4%~"]&~ZR*~"B&~/t#~ZY.~#I!At~-y"Index,~"~"~",!~X:(key~$Y$~"<! .. ':' ..~"Q'~"P'ca~VJ!~>%!o[key~E@"if~":$~2
:/~":#~g7+resul~f]%~#D'>~$K)~(G'~"R"~6*!~#\$ >~%<(~'T,~%;'~$I$s[~#,&~G?$~2/.~TA/~#?%~%b.~kR#~%f+~"!"or ~'P"~"J"<~$!#~$A#and~&T;~eJ!~An+~$c4~#s3~QZ(~"b#~4b,n
y~$RV~#d!~#!9~;/$~#%3~)v&[~"v&~NM&~"m"~^b'~4.!~%?1~#]N~E~"~#[*~_d'~#]3~n+*~3\(nta~3]#~UX*~.L#~Fj"~7n-~G##~36+if cp >~GB$.~J["~Q>!p <~"7%~JZ!~Uy.~#M'~U|-~U^8
~J3+~#c"~I%$~,J!~"{(~K<!~"0%~"\(~')%~"?&~&]R~)_;~@y,~.P% =~-y(~.C#~"2%~"P#~"7#~#X$1, 1)~1w1compil~l.&~11*s~6Z!seErro~I9%~lt2not~g-$~@:-~"d'~B*-~4+#s~B!%~=@(
~3@(~Ax@~"m$~Az"~$l&~i3%~}N%~nl&~"3"~nj)~##(~&=!~yy+~*o&~mB*~"~'~6u5~#e&~*E%if~6(8~"Q#)~i!*ru~#W&~F#+~(3$en~76#~"8#{|~:k!pile~8r"pile,|~<f(~"!p~!09 ~!09~!09
~!09|-- Policy adapter for an ordinary multi-item group. One physical transaction|-- spans every item; the legacy allocator sees a fresh eligible set per ID
.|local Inventory = require('sigils.distribution~"H%')~"Z#Transport~"Z;~"H%~"Z%Items~"V/itemSchedule~"M%Monitor~"O/pipe~">#~"N%Group = {}~"1#fun~%A! quota(n
) return (n or 0)>0 and ~".!math.huge end~"a,clock(~"`%os.epoch~"^!~"-$('utc')~"l%floor(os.~"]#*1000)~"~!~#!,prepare(factory,~'U!,info,active,time)|  ~"Y"in
v=~&=%.new~"Z%~"O"~"J&tx={members={},source={},left=~$|"~(e"limit)}~"Z%src,failure,enabled=nil,nil,{}| ~)Y!i,m in ipairs~"i#~#1#) do|  ~"o$p=~#e#~&c!s[m~"(!
Id]~"D'b={pipe=p,id=~"A$,remaining~#q#~#m$,rule~$:"tate=~(F!.~",!(p),~"x!  stats=~'u#.begin~%3%~#%%p,'item'),availabl~%*!sele~&I!={},target={}}~"z!tx~$M$[i]
=b~$*'any=false~"4!for _,r~%,'p~)z!Rule~%*&  b.~$3![r~">!Id]=r~":#if r.~&*# then~#$!tru~)8"   ~"(%if not any or p~"V$=~#R"~"]"b.reason='dis~"?!'~"d"lse~"`#~
%P%rt(b~%X",p~(o"~"d,interval~"d&~#x#tx.attempted~#o!~$2&not src~+M"ot ~(R#~"{"~(c'=inv.rout~*I%.~(N!s[p.from],true~+$"~"}-~#j*~"r#~"G#~#i'  b.dest,~"K%~#77
to])~"X%if~"[#~#-!~"7%~'<?~&z/~"-#~'H'~'*$~$B'~'2&~"*&~"("~"&"~$b#next(~"q#~&X#~.o#tx~"J$nv.fetch(info~-D&variants,total~$o!~-H"(src~,n!tx~"2#~-*$)|  -- Bui
ld a shared by-ID view~$s!each distinct filter. The~#4% point~"l"to~4[!same mutabl~58'stacks; condi~1:"ounts never~"P!te.~0&'dexed=~.j!~0r+bind(b~&z"~0*#~,X
!s,_,whol~(m"destination(~'v%pipe,b.~"P"~"b"~".$s,b.~"^"~"0$~".!~#('~-m"ed~%f"~"-!(~&"%~"|"~#W(~$'!=~$-#[~"]$~04"~'=#~"=!~(t(~"T"{~.y)~/5(~.|"~):$v~):'~#"$~
.S'~#K$list~#J"~#x#ion[v.name] or ~%j!~#B'~"F.=list~"v&ist[#list+1]=v~"]+~#q%~"]%(~"93~76"+v.~'T!~*Q+~"o#~%@(~$("~05)b~#n&,b~#$&~$R,,~#D+~+M%~%N"b~%N'~2`&~%
P%~-H&~/T$pcall(bind,b~0W-error'~,V)assert(inv.valid(src))|~0j!execute=~;e%~"2#or({~$5&~9H!min(~,V!,tx.left)},~8M*,inv,src~0^"| ~-X&|~9n'status={~+^%='waiti
ng',unknow~$+%~:#"Limit~"E'pipe~"4,~#/!mainder~"K(ush~"K,~3_$~"3'~4X$='idle',partial='moving'~=Q-dispatch(tx~;i#s,item~$m$s~>l#~0!&~8z"~?,"s[item]~"<%ctx={r
ow~9E!~%|&0~.6&included,stock~8e!~0O$~"l"~)\!~;Q%~(?;~"t"rule=~8M$~#S$~"=%~;G"Id=b.id~%y!=~.y#~:l"~7L"s,cap=0,budget=b,~.J#=1~,J"ctx.row~:>!~9H"~#!#~)<"~)E$
 or tx.stop~.Y(rule~4v*~93-~9s(~"="~!7e~8k'~/7(r.p~F=!,r.obs~=.#anno~=1!~9_$rule,~#W&~'m%~7,$~#\$~"B"~7.)b~&9#=~&C%~/d+cap,why,gap~#A#decide(~#]&ule,b~8b!~?
8#~8F&~$_#why~8Y(cap~D3#~+g#==0~%1*~*s&'; ~&V!~8))~"d%~9>+r.cap,r~#L&,r.gap=cap,cap,ga~&S"~"N$~4g!r~4R%r~4R#~5"%~4k+~"\)ratio=~'8!refillTo~$9#~&T!~"\#/~"A)~
*!$~"f&~4;&~16'~)g'~"!"-- A~8L$~5z% b~Kf#ple ~*^#~8.$only onc~8+!~%<'~5h"~+i"[~#@']~%P, ~"G2~?Y(~"!"~5}.~"P'~6")~#G2v~#="~"1(~#'!;~+Y!~-n&~".)~5'$~'_)~51*~"
.,~",(~&I"~(X#~*h/~>Q1~'>!~"S(~4/%~#k*~3Y%~"7),~"7"ax(0~/i"-~F>'1]~/+(.reserve)~47%| ~LS'tx.send(r,wan~<%#~$5)'pend~$+%-- R~"p" both outer balances before a
 peripheral is~Q?!wed to yield~(3"~J+$r.~07"~HJ$lef~CX"~J.$~"4#-wan~"9)~"1!~Hl(ctual,extra=~7C&~$@)~"J"n=~"L" or ~"O!~*{&if~"h#~!7e=nil~)W(~#]7+(want-n)~"=(
~"5%~I8-~.#*~Ku$moved(s~(x"er,~"Y#~"A.~'3$r.~;H!]~"R<~0X$~"H.tx.first=~")$ or~V(!~2q%~"b!=(~")#~=g#~#|"~$6'~%8"=~%8%~(D"top~9t$~K;(~&H"='~9G%~4("~"T'~":'~*^
&~)"'~"J$ or (n==~0%"'blocked' or n<wan~=f"'~9y#~"8!~9}$~)x#~<1"~(%(~+Z%~9n$(~5<"~:3"ctx~SL'if~#w%~$'"~$&$~"6%~I.%~":$~>v%~Lh"~F\!~:h"~?1*~J|.~8T$~9q+~*p+~6
e$~8b$~3$&~%B#~=)&~E=)~#d%~5`#~"S(~9E(~&n%~5=$der~"S/'~"=%~&k&~"($~:O)~"V!~#h- or~$'%~$;6~:<$~'B%~"6)~%n(b.candidate~S"*~;%%=~"g'~&s$~"1#~"R6~#%'~+#&~"5!~R9
+~'2(='un~1g%~'R=~%=&~,H$note(b~>[!us[~#N"~?v!~"+"~)g"~&I!~,'"~##!~"]+~*6%~Ek'~DC!~2Y%~^+!.ru~X@&~\/.s~BD%~\:+ok,tx=~G."~\v#~Em%~\v6~W.$~"6!(~Q_*~R()ok~%y&~
ZH#,s~5Z'~F"$~1o"~*z"entry in ~La#~D)"~Sw!~";!~"g#~","~"k/~&/%~"o"~]3(~1/%~9N'~]1@~$4!~YY%~!7e~YY'~8g%m~'^*~"8%~&w){~\~J},~"n#~@t&~G)(~^%*~@@(~Xm!~)7!~-X#~W
jN~Ct+~Cr#~#S%~W]A~1T$~1G%~(`#rder=s.~"(!~0=#offset=0,#~"6!-1~07*item=~":![(s.cursor-1+~"V")%~"U"+1~&V"~J_H~)Z@~"&"~AI!~em!-~A#!skip is~"]" zero-receipt opp
ortunity. Advancing ~/{!-- those ticks would starve~kG#oth~jr!~l<" two-tick pipe ~HY$.~40%~_<%~'.&~Ki"~le!~'+&~%)!~\o$~%V!~8W&~/4"~%^#=i; break~\o)~">%~")$~
%{%~6O&~+`'~M4E~SS!~23%~#L$~"i&~",'+1~#P'~d}&~+K#b.outcome~8H!~PV!~^N(~7@3~,*-~5Z#~%!,~"G#~1+#~"H)~"[!~"o>~4'#~"I+~4N$~"K&~$U'~>U#~"N&~DL'else~"9&~4,)~2c%--
~2]"/~%3"~'@! ~U{!s~`!"~_>!~*S!'s ~mw!. Pipe details kee~8s!ir|-- own lifetime across changes of~"i" strateg~gh!~&M#hip.~44,~#$#~/X%id~+~)I~as!~)8#Id~Y<%~TW
(Id~Ho#~,"#nil~-~)~Th#~<7%~*A+~.9#~(v(~Io!~#3"~@z#Id==~%="~0=&~"~"~3b!~V+-~;('ow={~"c#~.6!~&S"~4G(~)t&~4Q+~^}$row.~ZU"row.recent5~",'60~3.%~'!"(~"i"~C@#~S)+
~p7"~Tf*ow~Sm$ow~5s(paused~6a$~)+'~.9$~"`;~Z=%~R@(~&w&~3q)row~,C$~&W"~4(&~r<@~71H~5"'ule~p-=~#y%~RM!~'Z4~#E*~)g"~V;%tail(p~V4"~&--~6}&~"!"~"O"~#v#~t"%~"E+~&
/*and~'#+and~"i$~@~%~Yp&~&_!~"?)~Yp(~Q5,~#U%~(r"~"X%~(u"~"/)~(x4~1G'~)%+~'J/[i]=~"v"~"D+~3s!~"4)~Rr@~"*&~]M!#rows+1]=row~9U'~"&"~-[#{~~m)d=id,sampledAtMs=~{
Z#,~-r!rows}~0g!~"]#~/5!~#X&~!09~!09~!09|-- The runtime owns plain Lua arrays. CC JSON distinguishes [] from {} only|-- with parse_empty_~"b! and the shared
 textutils.~"E"json~"J#sentinel.|local Items = {}~"1#rowKey~"3!itemId=true, enable~".$refillBelow~"2)To~"/"|  reserve~"?#limit~",#match~",#conditions~"1!~#H
$~"7%~#N$sid~"k$~#Y)op~")#valu~"B"~"d$op~"Z!l~#9$l~"a$eq~")#n~"2$g~")%~"M"~#I&unter~"h!'~$X'', ~"/#To~","~$P!', '~$M!'}||function~%i".validId(id)~%#!turn ty
pe(id) == 'string'~&u!#id <= 256~"/!id:~%;!('^[a-z0-9_.-]+:~"-%/-]+$') ~!7e= nil|end~#C2Count(n~#E,n~#D"number~#D"n >= 0~"+#<= 2147483647~"4#% 1 == 0~#/"~%6
"~#5%~%?!(list, max,~)W!JSON)|  if~#8"list~#u!'table' or (~)J%~#)!list ==~)`'~)Z!null) then~$+$nil end|  ~#L"n = 0|  for k in pairs~#5#do|  ~#J&k~#G"~$b$~"R
!% 1 ~!7e= 0~"."< 1~")"> max~#;3 ~#7!n + 1| ~"4#for i = 1, n do if~$7![i] =~&S!~"l0~"\#if n~%h!~$n!~%G$~,`"~%+.~!7e~%+(~,k-~#t2~"1$~&k1object(~+*!, allowed,
 path~&m(~"@!~&n)~#.(false~"U" .. ' must be a~##$'~%0'~&Q'~"w#~&R&not~#G$[k]~#':contains unsupported field: ' .. to~+?"(k)~#A#~%y&ot~,&+~#M!.~.."~(a*~#;,~"E
#~$I& lowercase registry ID~$W$~+T$rue~&*1~#C!ateC~/g$(c~&(&~/>#k, err =~&W$c~0O'Keys~&Y)not ok~$'0err~$g&c.side~&{!source~-("~"7'target~'5:~"N"~$o$~"i" or 
~"\$~%x)ops[c.op~'#:.op~"q%lt, l~1k!, n~1a! or g~"y,~/V-c.~(G#~#+9~"D!~);(integer~6Y"0 to~/k'~&x5~7g#group,~)P"ny me~-~!s~&k#row order,~8*"~72!cheduling~";"
.~1k1ateOrder(~"D!~'_&n =~0}#~"x#16~'K'n or~-o$~$h/'item~"w!~$c(~-\"of 1 to 16 IDs~$[$~#7"seen~8T"~/P#, id in i~,E"~#f"~,E+~5A-~#T:[~,1!i~&K!]~+8D~#/!seen[i
d~(K1~#"4duplicates~-K"i~17$ ~"o&=~'8"~-V$~'L-~&_3(rows~5;*~&c,~"B"16~5a-~&lDRules~&l9row~&m<~4?&~$\!~)@%~*\#=~"d![i]~#6(~%L)'~"X'~.e-~"i!~>I#~.a&~.cE~'$&ro
w~0x#~-W;~1?#~'%,~"`&~'-*~"x(~'5% ~$`$~3S&(~"f,.. ')~$`"~5O$row.~@a#~5U"boolean~0B;~"S#~)|'~"X%~#m$for _, key~+B'~?5$~+E%~/m6row[key]~/n;~$H!key~73-~/v@~*R$
~#H!~$p!~@k'~;\%~"8&To~"5!)~>E"ot~"T.>~:i#~"8,<~"f)~$8"~$e#~$>4~"_(~"s!~#E$~$I"oth be zero or satisfy 1 <=~EO( <~"Y%~'D"~$V'row.~B"!~'D!all~5y"~"7+ny~'W;~"L
"~&#%ll or ~"W!~#.$~,<#ize~-`(.~FO&, 4~-i*~'b%~"U!~#A9~"f&~-n1~'E!4~G]'~)1*j~-c"~#)!~)"%~-*&~:>.~#{*[j]~#N2~.("j~.(#~$7"~-ZG~=6(~7,0Use~L3! ~<&'~&b!s. Never
~L*"~7""~Kp#~L\"~MK$state:|-- os.queueEvent, transa~2a"staging~B?*.serialize lose its identity~7~-copy~2w#encoding~3;&result~6i+row~-H'row~-D&~"V#~"Q$~A^#, 
v~Aa&row) do r[k] = v~)~(#~&d*~4.&~&F&~#f$~Du+~"E'  r~"d) assert~HO&~E.-, '~Q)$~";!~)*#~Be# required~'o%els~1p"~#//~$\#~,;&~"M'~"K4~)u!, c~%\*~"M'~1,'~"f*[j
]~P#%~A'"~P%%c~37#~P)!c.op~P)$~?E#~#j-~"(#~'="~I9! r~)q,~"="~)s%Both ~GJ!s have already passe~T!#trict~>t!ma. A structurally~*K"|--~U/#ocument can still~)O"
an entire policy, re~=P!~+#!~2C!eplace a|-- non-~&q"~JT!~+(![], so compare~"4"t~Vk'intent before promotion~*_-same(a, b~;J#a == b~-D)true~CQ*a~;k!ot b or #a
 ~!7e= #~"U*~-y!~MU(~+:,a~+7+other = b[i]~+=&~77"~(0%Key~75+key~2v!~0k(~36#~78! ~!7e=~"{"~"."~#e4~4+)~,+,~!7e= #~"d!~"5(~"j6~*/H~$I-~J')~*X)if c~$7*~*i*~$E<
~*K,~2,3~"1#~'h!~#>%~"!V~!09 ~!09  |-- Runtime-only state. Neither the physical snapshot nor a latch lives on a pipe.|local Monitor = require('sigils.pipe~"
>#')~"N#Policy~"M/stock~">"~"M%Rules~"L4~"=!~"K%Schedule = {}~"4#~$F!s = setmetatable({}, {__mode='k'}~"b$function now()|  return os.epoch and~"-%('utc') or
 math.floor(os.clock()*1000)|end|~#!#compar~#b!|  lt=~#2$(a,b)~#/$a<b end, le~"A4=~"B"|  eq~"D3=~"D# n~"f4~!7e~"f&g~"D4>~"f$g~#o4>~"e#}|-- nil map = unreada
ble; absent ID in a known~"G#zero. A decisive|-- true (any) / false (all) wins over un~"e!, regardless of order.|~&n%~'[$.evaluate(rule, source, target)|  ~
&H#hecks,~#!&~#Y$~(>!,~#O"~"'#~"U%all = rule.match=='all'|  for i,cond in ipairs~#D!.conditions) do|  ~#D%ount~)=!~#e!~":!if cond.side=='~#w"' then~"P#=~"4"
 end~"l'value, result~"j&~##!then~"3! ~"G"=~"8"[~#+!itemId] or 0~"E#~"e"=~)O#~"G"op](~#&"~"/!~"+!)~"P#if~"S#~!7e=all~#n"~%S$=~'+!~#n$else~%w$~":*~&6"[i]={in
dex=i,~#n"~#7"~#U#~"'#=nil~+p!'~"l#' or tostring(~"F")}| ~#!#if #~##"==0~#b"~)`#~#F'if~'L&~"C(not all,~"a"~"M&~#=#~"L*i~"H+~*i$~"`%~-8(~)I%unchanged~+@!~#!"
a.enabled~!7e=b~"+$ or a.refillBelow~!7e=b~"/(~"@(To~"=&T~(b" ~"@$serve~"?"~"+!~"8"~)_!~!7e=b~")" or #a~)K'~!7e=#b~"/'~$\)~,-"~$W"~*9"x~*6'~"f(~*3+y=~"t([i]
~)I$x~*2!~!7e=y~"(! or x~)9#~!7e=y~"*#~"6"op~!7e=y.op~"."~'y!~!7e=y~")"~#g5~&F)true~&@"-- Layout edits also replac~"l!~5.! ~39!s. Carry~.\$~&j# rows by|-- r
egistry ID,~(3"rray ~)n!. An outstanding receipt may still arrive~/<0commit(old,new)~%{$d,p in ~%{"old~%r+q,s=new[id],~5P"[p~%v%s~+"!q~"&"~%f!~6T"and p.from
==q~"(!~"3#to==q.to~-t(~#*"nextState={rows={},cursor=s.~")"}~"P)~)k#=p~*"&~&S"~#N"~"5*~.+&~*D$~#Q"intervalTi~,Z!q~"1*~'R"~#[%.due=s.d~.8'~#O$previous={~#g$f
or _,r~)^'p~%&&) do~"T%[r~0J$=r~"y'~"a.~%g'~&L%~#E&row=s.row~"q'~"C%if row~$Y"~#9-~"7!~-c&~"A.,r)~&X(~%P+~%++~#D*=row~"W'~1h!~"L5{~3D!er=row.~",#}~$w'~+S$~"
**~)##q]=~"y%~2v"~,'%~090annotate(s,r,reason~7O&~%R3if~+b!row~-8#ow~#v&~?<#~#z$()}; ~"d,=row~-[$ow.observation={~#F"=r~1T%and ~"5" or 'dis~"8!',atMs=~>V!}~.
F&row,~"t+~$\!~$[+markAll(s,pipe~$]'~)>/ipe~)A+~%;0~%h5decide(~#[!,tx,remaining~%n&obs~'6!~#w(~"<$id=~%>$|  obs.~<'#obs.~9{"=tx~"5#[i~9:#,tx~"=#~"3%~"^#avai
lable=~AH!min(tx~"6&~"b&~"?"ax(0~#-!~##"-r~4z$)~$#&allowed~6l#=~>#/,~#d%~#[&)~#S#~"V#~7K#~"t%mount,filling~%k#,gap=~E;".~%]$~'8!~"G$~%%1~DA!~"E&=~"(#~85#~#~
"~:e"~4t(0,~:o&~9d%~9|#ow~,d$~"M&~6P%~"O'~)E#~"J*~"5#~"E%~#v&~;Q,0,'empty~"r'~&j*~"P.filtered~#G)~(\#~"O/pipeLimit~"P$~";#~'e%~&/"~GB%hug~%`"~#F%~)]',nil,ga
p~7w%Group disp~:c!and solo~"2&us~8$"same per-~8-!~KQ!es, row|--~AF"er~5t"~H]!, inclu~7d!across a membership ~1a"~7f0~0!!(p~)J&s=~77% or ~6<$}|~0M%p]=s~$~&~
>["~"y1rt(s,p,tim~B<!s.waiting~5R"~!7e~A5%time+1e-9<~"9!~&N"~"N%~;g5~"M!=~"]!(~6z+~,%!)/20~<*/~#d%~.m$=~")$~";&~*|"=~"'"~.y$~$c"ForPipe={~)n%='~#l#',~D0$'er
ror'~0H!~(;!~"D'push~"4,|  ~$$$~"6'~1x$='idle',partial='moving'~OB$~&%%execute(factory,id,p,info,active,s,bud~J')rules~&K!=~96',~O$&~.9&nyE~;M#~;-$~2\.~"o!~
2S!if ~47&~&k!~"a'true; break end~-f+~"H%~8i&~4#',~4v&~H^"~6)$note(~$D",~%8"~"@"~'K"~GH(not~)75~#6&~"x1~&E$~"{1~%/"tx,err=~T9,itemTransport').prepar~&U7~#5"
~+t!s~GP#not tx~${2err~7z!~(g"~%!6~"H0~$,1first,~%%!,stop=nil,1,nil~G!%~'E7~6j"=~Ac%~'N"~"n!=i~'?'~(s#~12%(p.limi~0_!0)>0~AO#~"4%~0s%~#G#offset=0,#~#C!-1~?|
$~(:$~%S!(~'""~-#$~P)*i=(~#Z!+~"l"-1)%~"m"+1~"F'r=~"4!~I#$~=G%,obs~-Y%~:Q!st~Hk"~(q(~*?)and~#^!~"I!~E7-~7T#~7L'~;$9    -- A read~\o#ample~H(!~H"" while push
Items is yielding. Do no~Rf"~"k!advertise a positive~H}%until it has actually~%^#ed.~Mp$bs.~?3$~?%&pe~Ik!'~F^&~$P">~6P"~D]+moved,failure~<g!end(~(F$,~"["~$f
$~"n!~"R!~"m,~*6&~"?!(~CF',~"2!~"c& ~(t'~"*%-~"E!~"D'~*H!=~"&! or i~ED*gap==~"S!~Bl%~;[&~4B'~DR,~"]!~$Q$~3#$ or~"4'~2z%~Wk#~+g!~"?#~"j)~&&'~(x$(~#U!==~+""'b
locked~##!~":!<~:)#~">!~3K#~">!~3O$~%,$~W&%~"(#~-y0~5P)[~#P&~8^!~"/&)~.)%~-;$~+5#(~%c%~+j!~+a&]~BY$~;D!~9#.run~0L/curre~'u"~:4$~:P6~$'"={~0s!~GG%begi~"{+'it
em'~FS!~Ho,~.+$~.&#~#B#()~%d!~"e#~ed!s[id]==p~/?#~OK+~5<*~/"6~Ez#k~3Y!pcall(~an%~&_"assert(~7F!.valid~$Z"~">"~8CIen~*a!~#X#ok~5V;~3H(if~$*&~=.!ype~P:)~_\!bl
e~)n#~$/"~4h#,~7e!~"o#~(j%~=M(,err~W69On-dem~gQ!nly: no~jb&reads,~jZ#~G2#ion, ~4B#or due~@e#s~@f0detail(p,r,paus~-n"~@p-~NC*~Bc"~NI.~Jv)~MG"~J~*~AY!~(g&~#>"
={~6=#~/~%~,y#~+E&~3y&~N&"~D_!tMs,~FY#~H\'~%f!~Kb#~Hh&,~FU&~E=*~J&#~J1&,total=0,recent5~"*%60=0}~Fs#~Pn$~$%".~"S!,~"-#~"X#~"/*60~+f%~"M!s~1n(~'b$~Qn$~`E(~+0
%=~+0#~#:(~%.#~>2&|~TW"if ~&t"~"N1~";"~"L'~&x$~D^)~"U+~BH$~I/+~"F"~F44~qm#~+t'~(I&p=~-h-~$g&~2<!~")!~\Y'~dG+~;{*ows~)N#={},~BJ*g~^(&~#6$distribu~be"~)$!~Yr%
~#F#g~Bg)~ZV)m~=v'g.~J!#~=z$m~$5!Id==i~&(#~#Z#~C@2~X%(~>x0~\;,~+G!i]~2K&~,5.~&K*{~#Q#id,~;S"dA~Vy%,~K9!rows}~&l!~"S#~"|$~6b%~!09~!09  |-- One ordinary pipe,
 one scheduling opportunity. Decisions use the immutable|-- per-ID counts below; only~"K!private physical ledger changes after a push.|local Inventory = req
uire('sigils.distribution~"H%')~"Z#Transport~"Z;~"H%~"Z%Items = {}|~"2#function prepare(factory,id,~%;!info,active,stats)|  ~"\"inv=~#`%.new~"]%~"P"~"J&src,
reason=inv.rout~#,%.groups[pipe.from],tru~"]!if not src then return nil~"n# end~#'%dest,failure~#);to]~#"'dest~##-~"i#~#$#inv.fetch(info)|~#7%tx={source={},
target={},available={}}~"N%enabled,rows={},{}|  for _,rule in ipairs(~#i!itemRules) do|  ~#t!rule.~"i#~#x"~"-#[~":!itemId]=tru~$!$~%+(variants~%'!~#{"(src,n
il,tx~"2#,~"r#~&i&~$="s,_,whol~%e"destination(~&$!~'z!tx.~"M"~'H'elected~#6"~"-!(~#J$~"U!)|  assert(inv.valid(src) and~&$!~"3"dest~"4"~&}$pipes[id]==~"i$~%U
"v~%R'~#B$~%L%~#Y"row=rows[v.name]~%g$not row~%b!~"4! ~"K!{pipeId=~*I#~#2!~*B"=~"&!,dest=~$m!~%4#=~%<$~%:"~"&!,~"r# ~$z#ion={},~$s#=1,remaining=0}~#@&~#g%=r
ow~"7!~&}"~"=!~%Z#ion[#~"/)+1]=v~"F%~"z&~".)+v.~/0!~"H!tx.~)H%~#5(~"O&~(<#~''%free=~%h$~"j%if ~)Q"limit or 0)>0~)="~"R!math.min(free~%W!~"K")~)<)execute=~/$
%.~"2"or({~+4&free},~.4*,inv,src~-b%~(w#topped| ~/S&tx.send(~*i",amoun~)K!~$*!~"Q#~-5)0,~"6$~&-$~(=+~+V#~(=0~"d&'blocked'~"f%-- The policy enters a~"[!at mo
st once. Never replay a rej~&&! ~&M"der.~'?$~#N%=nil~#m'moved,extra=~%k#(row~$b,not~"K"~*=(~$a#='error'~)3$~$<"~"s!~%&%-- prefix of already ~,@!a~#r"ceipts~
)_)if~"e"~%5"~#/$~"3!;~#($~$#"~&.,if~"9"==~(V#~%r7~"i(~/}%~"5#tx|~)q!~'m%~5]!.~5H6~5)#I~5Q6ok,tx~5)$pcall(~"o#~)F%~"oB~&=#ok~45-~&7#~$/,~#7#~$6!~"5#~$3!~.@%
 ~!09  |local Utils = require('sigils.utils')||~"G"logFilePath =~"U".absolut~"5!To~"Z$-log.txt')~"[#rotated~"[D1~"]#~"^#MAX_FILE_BYTES = 4096~"<'BUFFER_LIN~
">!100~"='LIN~"Y&512~"t)ELD_LENGTH = 2~"X%ALLOWED~"A"S = {|reqId = true, type~"-%chil~";&index~".%reason~"/$|cod~"X&sourc~"/&p~%#"~"-"bytes~".%diffKey~"1%||
|unicode_string~":&}~%;$LEVEL~#~! DEBUG = 4, INFO = 3, WARN = 2, ERROR = 1, FATAL = 0 }~'?&Buffer = {~"5$droppedLin~#g!~%=$fileDisabled = false~#P$OGGER~#P!
level = 1 ~#n%function safeS~$6!(value~(,$~"-!~"9" = to~$Z"~"D$if #~"B(>~'(.then|~"f*~"d".sub~"h"~"9", 1,~"_-) .. '...'|end|return~"a$g~"b-'[\r\n\t]', ' ')~
"U!~$O,formatFields(f~"'!~$.!type~"0$ ~!7e= 'table'~$&! ~#<#'' end~"r#parts~&F"for key,~%6" in pair~#!% do|if~)l+[key] and~"U#~!7e= nil~%7"~#=!.insert(~#*!,
~&%&key~$|"=' ..~&c.~$["end~"g#so~"e$)~%H$#~#~"> 0~#C!(' ~"k!~"P"conca~#9%' ')) or '~&,"~%U-ileSize(path~%O!not fs.exists~"7" or fs.isDir~"2#~%](0~%\'ok, si
ze = pcall(fs.getSiz~+}#~#&%ok or~&_"size~&]"number~&^*nil~##!~(+$ize~$/1~0)"IfNeeded(incomingBytes~*A$curren~#Q! =~$a&~1A'~#b!~"G)~'#&~#T$~+t!, 'unable to 
inspect log~#c!~(U(old=~#,%~1p'~$n&ld or old>~1Q+or~#M(~">,~(X!~#U)'retain legacy logs for manual archival~'U"if ~&E"FreeSpace~"r"~&q%n=~&k(~"F%,~%4,~&v&n~!
7e='unlimited'~)+"~',!n)~!7e=~''%or n<12524+math.max(500,~&Z*~(P"~$D+factory reserve~$-"~$1#~"_)~/'%~%4)~&i,log batch exceeds~']!~)O"~$*!~&p"~'\++~#-+<=~#.8
true~"f!~*R'err~*Q&~)N#(~%R!~+L&~'t(~"q"fs.delet~(2*~#d$~"Z&~&H(~"Z%mov~)v),~8i(~"e"~9")~*S,~)G,~"G)~*S'error(~*K/~"Q#~*S&~#|%~"k(~&_2~"u#p~'A# oversiz~"n"~
"i#end~(z(~'9/~1!%err~"T"~&K'~/x2lush~72"~&G#~6s(or #~7R'= 0~#8)~"q!~"r#~9F!,first=0,~"V&+1~3_!i=~"3&,1,-1 do|~"T!=~"&!+~"?&[i]+1|if~"s"~-)+-128~#F"break~#E
!~#7"i~$D!~9/(=~"-(+~"F!-1~9l$~9P#{}|if~9e*>~$J#~4i*~"Q!~%h'os.epoch('utc')~4u" [WARN] logger~"w$ b~$<!ed~#8#count~5B"~"o%~#D(~5G#~%="~#y!~%V' do~5-#~#[)~%D
(~)z(payloa~>]!~5b(~$2#'\n'~#|"\n'~&r$checked~*o$Ok~"*$E~,H'~3m*,#~#*#~).%~"e#~/d!o~*K$O~)C"|~=E+~)+!print('[SIGILS] Logging d~"H#:~7l#~%7$~##$and~#a'or~#-%
))|~>{+~>u-~)U"~*H(~.s7~"A"handl~-M!s.open~.)*'a'~$f%~"J#~-I2open~->!fil~->$~##"wri~%z"~")!~%y(~#N&~"|#.~"C!(~&#$ ~-6!~&l#los~"f!~")!~"f:~"C!(~"_#~$!#~#H#~$
"(~#R$~//%~'1!~#*"~"H(~#4$~.l5~'IQ after~%5!system~#0"~'`,err~*n#~'F<~/g0enqueue(~D-!, message, ~AC$~-Q&~Cn(~,~3~#[!~Dw".. ']~#l"~@)'~#!#~"P!~BT4#~#/!~2s"~I
~'~%u!~#J#~DR'line~DK%~"O&~&2"~-K*~1*%~"g!~#.#~%9%~#3"~KP)~/l're~63$~"d$1)~%g,~"/)+ 1~9u%|~%t%~H&":~3d!()|~3l*~"K1setLevel(new~")!)|self.~He$~"7$~"^2debu~%|
%~&}&if ~"e'>=~K2#.~K."~%p!~)+$~"3!]'~'d%~)q$~(""'~"?!~">&~#%&~#Q1info~#PF~LS!~#O)INFO~#N6INFO~#MEwarn~#MF~Mv!~#M)~4y!', ~*:+~#^4WARN~#^0~'L?~-y"~#mE~O["~#n
)~"3!~#oG~"P!~#pSfatal~#p.~"|%~Q3!~"|?~2~"[~"O!~-^#~.6%~#x$~#E#~'L-'~0N"~9A$sess~Q.!tarted', {~T3&'l~0r".lua' }~#J,~>%${~R5&~")",~Sv&~")#}| ~"!%~!09~!09|---
machine.lua: Functions for initializing M~"H"s||---A data structure~"O!a ~"l# with slot groups matching `/server/src/types/core-~"+!.ts#~#)#`|---@class~#<$~
#;8~#)! of~#7!~#1HGroup~#/(~"1!~#-7n inventory~$F"on a peripheral~#>XSlot||local P~"r%Cache = require('sigils.~"B+')~"[$~&.#Templates = {| ~"`-~"G#s.package
r'), -- before any size()-based t~"p#~"k8chest'),~"D8generic~"F"(~"G5fluidtank')~#Z"discard Lua 5.4 loader~&M!|}~$`$f~)O# addFluidTank (~"v#,~&Q#Id,~)(#)|  
~"Z"~"0!Id =~"D% .. ':~#J!s'~"H%~"0!~&c!~%^#  id =~"`$,~"2!~(s"~"@$ ~"(% ~"}&~#*&~"S"~"W$ = nil~"4$}~"(!}~"/"nickname = '~$A! ~%&!~"="~#Z! = true,|  }|| ~$I
#[~#^#] =~$#'|  table.insert~%*$.~"T"~%'#Id)|end~*A!I~-%$e a new~+k$ from the given~*=(ID~)m!param~$_&string~)q' ID to~.(&e as a~,m%---@return~"3$~!7cni~)v%
 Newly~"]'d~"Y0~$W![]~"Y!~.M#~"X.~"E!s in~$2!~"f$~(F+from~#}"Id (~$9$)| ~-7!_,~*Y% in ipairs~%b$~+e%) do~('"f~"O%.can~%i&~"y& then~'Y#~,U)~)R$ =~"d&~$2&~#\)
~#-#~%8$and~"\$~"}'~#!$wrapped =~.=,.wrap~"x-~"z!not~"X%then ~%}#nil, nil end~"P(type(~"Q#.tanks) == '~%l$'~#[* ~,D)~,C:~"!"~#2(~#N#~%=+~"?#~"I$~"("end~)~"~
"T#{| ~';*=~"/),|~+s"~"!$|---machineMergePlan.lua: pure planning for M~"H'.|---|---One fold/transfer decision algorithm shared by factory.~#6( (which|---app
lies it) and BatchValidation~"J# rejects slotKey conflicts before the|---handler runs). Pure Lua; it reads the F~#V" tables~#:!has no CC API or|---module-lo
ad dependencies, so b~#k+tests can ~"P!it standalone.|local Nickname = require('sigils.n~";#')|~"M#~&%(Plan = {}~"=$func~#9!shallowCopy (tbl)|  ~"C"copied~"
V" ~&w!key, value in pairs(tbl or {}) do~"T#[key] =~"K#end|  return~"A#|end||---~#9!one~&@! record. Th~(4"'s grown~">"list must n~"L!us~&^!~"=!|---~&5#that 
still liv~#l!the host group (oldSlots) or~"@$incoming~"D"~"p!ha~"R#Del removes~"]!Group.s~"c!: CC's textutils.serialize~(`%a~#`% graph whe~(^" same~(2" obje
ct appears twice,~(G!controller.lu~"m!freezes ever~)Z"irm~(3"diff with it~)j$saving~(1$~'E%copySlot (slot~'CL~&<!~'DVDo~*i!y pipe reference thi~'@!up? A~$_!
ainer~'!"pipes hang off~'W%|---be dissolved, because~&g&would take its~"i#~%-#~$}-~"V!HasP~"F!(~.:#,~"8"Id)~$z#_,~$!"~$w%~.c$~"~"~%"%|    if~"M!.from ==~"l$
 or~"8"to~"6(then~%?$tr~%Q%~%W)false~%V%RFC se~$$"2.1 identity key ~#7!~(\!~0S"six-byte trim rul~1<"nil mean~/?"~&$&~/6#~-y$~)#!~&$!be ~1c$red~%N-norm~*;!d~
.q%(~$F!~(X&~"t%~$`#~"|!~"*!~/,%~"L%trimm~)'!~"o$.trim(~"I$)|~%m!~"G%= ni~.U!~"2'''~%b)nil~%[*~"K#~%]%Pick~$r!~#`"on `~3k#`~)!"an~-Q+ may b~4g"ed into:|---~
,_"~#L#~#u$,~,v"fluid kin~/W#~.e!may already have~)C": i~)~!keeps~)Z!~'4$~38!thos~"J# surviv~.!"fol~&H.findHost~/*!~)v'~$F#,~$>%~&X1~'(.(~"P(if~"M'~&3"~&"2~
*{#~*+$in i~+!"~#I#.~":!~+",~.c#andidate =~85%~"O"[~"p#]~+P$~"K%~"1! ~(U!~$'/~"G%)~#x"~(p%~"T$~"B&.~&_"==~+u!~"P!~$f%~"<+~"`#--~')&~&F#~+>"fold~&h!its own~&
j$tay valid~#=!do~5!!block~"r&folding~(&"~(x%card is deleted~3,"~/i%cascades~)-!~)W!~"p&card'~/}#~#V!~)q(~"w!~04!~#d"~6X%~*"%.~%f)~5h#~0I$~(P&~%/%id)~'c!~"W
#~'i#~&f#~"5!~/V/nil~+u%Buil~0.! ~/^(3 ~:I&for source -> target~$)!out mutat~5E!---@param~(7$~6b"~"8'~"e"~;K#Id string~"A'~"|"~"A1~-w$~7W!plan|~+Z%~<>,.plan
~+b'~#9+,~#),~+q&~$J#~*=&~*t#s[~"d+]~0R&~$s"~"S/~#(+]|~"T%~#b!= {~&G#tries~8<!,~"2!hostAppend~"6,Order~"4+~;}!~"4'~34'~"6'~)V#~.c!~"N(expectedPipeDelta = 0,
|  }| ~#j!.merg~"Y'~?k'(~$F"~-H#~%L&~$$&By~/v"~@W"~.d7~%e"~.c8~*s%~.b:~#D&~#<!Id =~"[&and~1S*~'n&~$/"~1Q' or~*W!~"u&entry~&_% ~$*%~9%%~%X"  disposi~)*!=~#N)
and 'FOLDED' or 'TRANSFERRED'~"_$~$!*~".'~"A"}~"&!~&C!~('#[#~".( + 1] =~#q"|~1]$~"u)~31&~#5#~"`!~(%'~"r#~(7(~"v#~-o(~'k/~"Y#~'~)~"Z/els~2T$~"P!~),)~"d#~)@*~
#A1if~"_"~*7%[~$K']~$L/~Aa*~*j&~"?%f~Dv!dex,~E{"~)0&~(a+~#+(~Do"~)D+~"!"~#+'[~"x!] =~C;%~C:%~"!"~1@"~$z'~$;4~"v(~"R.~-:!~%J#~-J&~%F#~"i'~"Z%~,#-~#1,{~)!7~&:
$~%N"~)+#~#R)~/$#~#T'~/6$~#V'~#B6~"q#~%#&~&j"a~"Q!~/=!0~"9#~-s#~&`+~5O%~&M4~2:#~'V#~&!7~"R%~"L![#~"S"~$)#~&|3~#i'~"+%+ 1~$9-~,!!.~"C$~)'$~"0$~$^)~%5&~%BD~"E
&~)L"Ids[#~"5/~+|1~8I%~8J&~6F!~"3!~"1#~Pg-~"!2~!09  ~!09 |local PeripheralCache = require('sigils.~"B+')||---Determine whether the p~"L% is a chest-like inv
entory.|---@param~"P#Id string~":!return boolean|~#i"function canInitialize(~"`$)|  ~"I"~"2" =~$=,.wrap~"P)if not~"Q$or typ~"r$.size) ~!7e= '~#<$' then ~#`#
false end|~#<%~$E%Size~#C/getI~"C(~#O,~#A!~"e)~#C"number~#A7~"4#not~"$!(|   ~%W#.match~#,%, '^create:~"'!ive_crate_%d+$') or~"](find~"\(minecraft:~'"!_~"QGt
rapped_~"YMbarrel~"RHdispenser~"UIropp~"SJh~"R,(~"S=') an~){$~"H-_shulker_box_')~"x%~(E*>= 8|  )|~'H!---C~&y! one group containing every slot of this~+ZMMac
hine~!7cnil m~","~"?(Group[]~"?!~#A!s~,&,i~,#8~*e|or~#%+< 1~*z)nil, nil~,@*~$M# = {~&+"d =~%+%,~"3!~$Q" = {}~"1"nickname =~"u!|  }~"p%~"M'~"4*I~"y( .. ':g1'
~"D*~#H*~"W#~#6"slot~#F3'~%>%'~"<"autoFull = { [~#6$] =~%(+~"k!}||  for~#$!Nbr = 1,~"I+do~"x!table.insert(~#`!.~#Y!, {~$>&~%D'~({"=~"z%})| ~&&$~%."[~$H#]~$S
$|~#(+~&G#.~"O",~$x$)~/g&~"B#~";#s~*]"~"<#{| ~3)* =~"0*,| ~)D'~%'!~";&}~$Y!   ~!09 ~!09~!09 |local PeripheralCache = require('sigils.~"B+')||---Determine wh
ether the p~"L% is a fluid tank without an item inventory.|---@param~"`#Id string~":!return boolean|~#y"function canInitialize(~"`$)|  ~"I"~"2" =~$M,.wrap~"
P)if not~"Q$or typ~"r$.tanks) ~!7e= '~#=$' then ~#a#false end|~#=%~$F%Size~#D/getI~"C(~#P,~#B(size) =~#A)and~"D"~#+)~#g"number~#e"|   ~#i)| ~#k!~#j%s~#I% =~
"r1=~"r'and~$>+> 0|~##%not~"q(|~$v!---Create an empty machine;~")$.lua adds~(4!~($"group~'iCM~"g"~"3(Group[]~'|,i~'y2~"U#{~%4!id =~#0%,~"3!~#O!s = {}~"1"nic
kname = nil,|  }, {}~$V"~"n'~)0) =~"0*,| ~#S' =~"-',|}~#*!~"!o~!09   |local PeripheralCache = require('sigils.~"B+')||~"["AUTO_GROUP_NICKNAMES = {|  furnace
 = {'Top', 'Fuel', 'Result'},|  brewingStand~"L!Bottle', ~"*1Ingredient~"8!laze Powder'},|}||---Determine whether the p~$(% exposes a non-empty inventory.|-
--@param~"T#Id string~":!return boolean~$l#function canInitialize(~"`$)|  ~"I"~"2" =~%{,.wrap~"P)if not~"Q$or typ~"r$.size) ~!7e= '~#<$' then ~#`#false end~
#;%~$D%Size~#B/getI~"C(~#N)~"v#~#D!~"i)) == 'number' and~#*+> 0|end~&?!Create one group for each slot of a generic~&6MMachine~!7cnil m~","~"?(Group[]~"?!~#>
!s~&`,i~&]8~%BYif~%>1~!7e~%>'or~#%+< 1~&w)nil, nil~&z!~#Y%~$M#~+B#  id =~%+%,~"3!~$Q" = {~+?!  nickname =~"u!|  }~"p%~"M'|| ~&G!slotNbr = 1,~#f+do~"q!~"["~"
w$~"^#~#P!f (~")!  (~&Y".find~%"%, 'minecraft:')~()!~"H3~-a#_')) or~"u#~"t=smoker_')~"Q!)~%W!~"\#~#q(~.{0.~#4#~"O!elseif~#2>~/$#_stand_'~#3J~/a(~#8"~'4"~&D)
I~'+( .. ':g' ..~&O$~'='[~"Q#]~'h%~'j#~"8#~'X" ~"Z!~&]!{~"y&~(1'~+m"=~'R%}~(3#~(5+~$A#[~"G#] or ('Slot ~#b()~"]"~'j"table.insert(~)Y#.~$!",~#h$)|~$m%~*:#~"I
#~"B#s~-s"~"<#{| ~0|* =~"0*,| ~,]' =~"-',|~#X"   ~!09 ~!09~!09~!09|local PeripheralCache = require('sigils.~"B+')||-- Standard item-group schema: merging, W
eb editing and old :g1 links work|-- without persis~"M#y p~#:% handles or inven~"D" new slot type.|~$5"function initialize(~"k"Id)|  ~"F"~#s!Id =~#)#Id .. '
:g1'|  return { i~"B(,~"V"s = {~"a%} }, {|    [~"4#] =~"2# ~"a"~"8#,~"4#nickname = 'Package'~"<$slot~##"{~#\&~#E(~$T!= 1~#;!~"U!~"'!}|end||~#{$|  canI~$f% =
~'3,.is~#>#Endpoint,| ~%:' =~"-',|}~#b#  ~!09~!09  |||local Frames = require('sigils.f~"9!')~"H#Util~"G0util~"F&Item~"F0itemRuleValidation~"S%DistributionRu
l~#N1d~"D,~"^%Monitor = {}~$7$function validSelector(id)|return id == nil or (type(id) == 'string' and #id > 0~",%<= 512)|end~#.-sample(factory,~$'!est~#j$i
ds, manual~$D#est.groupIds~"O%.~"C$= true|assert~#d$s)=='table~#b%s <= (~"V#and 1 or 8))|for i,id in pairs~"a! do~"u*)=='number~"t"i%1==~$W"i>=1~")"<=~#-!an
d ~%3$==~%1,<=~%#%~$X"pipeId, ~&f(Id, itemId~$k'itemP~"M#~"4(~'e(~"<(~"q)~"m!~$8$~'<*~#C")~#c!~":*~#U*))~"`$~"8*~'o(not~$5#~"o!~)D-.~##!Id~"{-~"|%~$[$~"t&~#
0+and~*q"~"l%~"S"))~(2$deviceId,offset=~$u%~"8!~%I#~"5*O~"J!~%&2~"o$~%("~$G!~"3$~$X0~"@!~#u.~*##.pipes[~"a$]~$^'~#p#=~$\%~#'$~$V+Coun~"N$~$Y&~*U!s~,V"if~*%"
> 0 then~"=&~-I,stock~-4#').~+q+ids,~*e") ~)?&~&}(~.>;~.9%Pip~.k1pipe~#A%~.0$~#p",~"U".snapshot~#X$),~#D)~"@/|~&6'~0_0Schedule')~"]-,~*=$or nil,|~&r/~#@)det
ails~"`%~,:+~))#~"o&~&|(~$D"~"3"~"b'~)L*~"\$~0K"~0E%~%;#.reply(ctx,~"`$~0O+socket = ctx.ws|if~)0!~"7#or~.c"~"U$~!7e~06%~":+.reqId)~!7e~/*&or #~"=)>96~(Z"~&o
#~'|&ok,~&|#~*.!~%+)s,~%I#~"6)D~"4$~%#" = pcall(~)/"~$P.if~$6$~!7e~$N$~#N3result = {v=2,type='~%S#S~"}!',~$2!~-L%~".!,ok=ok~+,!ok~"z!|~"i"~4!"~3}!~"/!~$E"~"
.$~$M) =~)h%~"F#~"?)~"q$~1q!~$c#~"h0~"<# = ~%?$~"h)~"?#~"n$~%G&~"*#~"9$safety~-)0~"9!~*L(~42(encoded,text=~:>!.serializeJson(~#!"~&:!~"L#~57&text~59-text<=~
;S".MAX~%d"~"0#send~"W!~1N%~&7"~*8$(~;r!)~'G#~"O"~"3#end,~#c/~$1"~*}2listen~*~(~*v$last=-math.huge|while~9+! do~"D#_~#f$=os.pullEvent('cc~'9!-~#(#Get~/q%now
=os.epoch('utc'~%?!now-last>=500~,t!ow<last~%""~#O!now||~*E"~-"),~-"1~$X$end~0b$~"V#| ~"!7|-- Persisted user-facing names: same BMP and UTF-8 constraints fo
r editor|-- mutations~"N!offline distribution recovery. Runtime capability is checked|-- separately by the caller: an old CC must not reject a healthy backu
p.|local Names = {}|-- 24 CJK characters are 72 bytes,~$"!Lua's `#value` counts~"A$neve~$V!~"c&, so codepo~$~!and~"N"~"|!~$;#~$8'~#\$MAX_NICKNAME_CODEPOINTS
 = 24~"C0BYTES = 72||---Count~&A%~#@%without~%<!utf8 library~#h!this module stays pure|---Lua~#{!keeps running on any interpreter.|---@param ~%'! string~"7!
return number~!7cnil~%C" N~"1! of~#k', or nil when~#p!~%:&invalid~"t3badByte ~"%!offset of~"c!first~"_$ sequenc~$D!~"h$boolean hasAstral True~#G&text contai
ns a~#s& above U+FFFF~&G#func~)j!~$K!C~$@%(~$~!)|  ~"H"index,~"F",~#='= 1, 0, false~"N%length = ~(n"|  while~"f" <=~"A$do|  ~"U$~$^"=~&6#.byte~#H",~"X")~"L'
size~"/!if~"X#< 0x80 then~"9! ~"D! = 1~"/!else~"L%>= 0xC2~'x!~"^#= 0xDF~"_/2~"_3E0~"_,E~"_03~"_3F~"_-F4~"_/4~"_%~"8#~(8$il~$z#~&#&  end~$y$~%p"+~"h"- 1 >~%z
$then~"g5~"c%for~)'$~'-!~"h%~&[#~&]%ollow~&^7 +~"h#~&g"~&Z"~"U"~&[#or~"1$> 0xB~%L"~#d.~"i%~#m,~"($~'d#econd =~#t"> 1~%n!~#`71)~,;#~"e!-- R~1,"overlong encod
ings,~.c!16 surroga~,`!nd out-of-range~-h"s.~&0$~&p"= 3~'9'=~(,'~#q#< 0xA~)L"~&D>~"w9D~"w(> 0x9~%W4~"w74~"w,~)=#~#p'9~#pO~"w.~"2"~#p'8~#pQ~"S!~.M(tru~"K&~1`
"=~"(#+~-(#~'J"=~*Z)|~(:$~#A#~/I#~#H!~#!%|end||~05%~6f!.hasNonAscii~07&~"f#~(i#find~(i$'[\128-\255]') ~!7e=~(m!~"y!---Describe why a nickna~8z!nnot be store
d~3c*it is fine~4f4~!7cnil~3,(~"6& problem~$;,~"7#~#y$unicodeSupported)|~&1!~#&"=~$)!~&g,~%W#~+o"~%V#~5%#~3**~3c5if~:u!~&f"~/}%~#$#'is~">!~5U"~8W"(byte ' ..
 to~$H"(~#5#) .. ')'~'3%if~#G'~"}-~5l%~;`(~5k' (emoji~7\!not s~$}%~#$)~%=, ==~)\#and~(-5~#Q7non-ASCII~7W"b~:}!is CC:T vers~7<!~'x"~'u! it (1.106.~0m!newer i
s requir~#s,~%r">~<t5~&.0too ~0,!(~&"*~"l!~%~"~>J)limit~&N+~#23~&^0~8f"~#f,~>9"~#aH~"h"~#b#~@>#~#]=~#)!~#X-~*%&~,>"~"0#~'*!~5##~"!h~!09|---nickname.lua: the
 single definition of~"9!RFC sec~"3!2.1 ~"[$ key.|---|---Pure Lua, no CC APIs at load time, so both~"t!CC runtime and~"3!Web|---deriva~#/!contract can share
~"I!exact same six-byte trim rule.|local N~#g$= {}||---Remove leading~#9"railing ASCII whitespace from a~$O%~$K!Only~%0#x bytes~%%%fixes (~"\!, TAB, LF, VT,
 FF, CR) ~$"!rimmed;|---U+00A0 / U+3000 / other Unicode ~"l!s~"W!significant~#y!must survive.|fun~&D"~$W$.~$q!(value)|  if type~"1# ~!7e= 'string' then retu
rn nil end|  ~%H"~#o# = ~"Y!:gsub('^[ \9\10\11\12\13]+', '')| ~"R'~"*#~"T#~"S.$~"T%~#?#~"Q#|end~&U!True when~&-' is prese~$k#not empty after~"d"ing~$w0isP~"
Z#~$|&~$K,~%F)~"G&~#d* ~!7e=~%0!~(+"~"3%''~#}"~"M#~(j%~"!"~!09    |-- Extract only strings; never cache a live PackageLuaObject. nil is unknown,|-- not the 
same thing as an explicitly unaddressed p~"u" ('').|local Glob = require('sigils.glob')~"D#A~"b" = {}||function~"7$.is~#p#(detail)|  if typ~"2% ~!7e= 'table
' then return false end|  ~#."name = ~"X".name| ~"N$~"5#~$+$~!7e=~$y!or|    (~#2!name) == '~%d"' and ~"7!~"6!create:~"c#'~"]$ ~#:!:find('^~"E#cardboard_~"O$
~$,!~#6"~"Q0[%w_]+~"N$$~"O%))~#g*~$,#tags~#n"~$~#and~$H$tags[~#p+s'] == true)|end|~&G#~&9%fromMethod(obj~&/(obj.get~&Z#~#7"~"W$~&:"~#a!~"p"ok, value = pcall
~"_,~"L!if ok~#u!~#$!~"Q!~&"*~'3(~"p"~'3"end~$#"-- Preserve~)V!original case/spaces for SIGILS # filters. HBF routing trims|--~#O!compares~"d!-insensitively
, separately~%2!~#7!~"s" grammar.~)m.read~&[#, held~)n0~(^,held~$e)~"a$'ok'~$l#~*TCn~"W!not~(s%~"`&not~#-"~(''~)z!and~"=!~+v5~#%B~'["pkg~+e&~"B#~"=%blank~".
%~%D%tak~'_$~'y$~'r(~!7e~'r3nil~#=#~"S!~"N!~+8#%S'~#x*~(@( ~#J" =~"6"~(R#~#X$~"4$~#G$pkg~+K)~*1%~*'$~$"!~+!'pkg~,9!~"9"pkg.~0R#)|  else~"^.pkg~"=!~#I!~":$~"
("~"h$~##'~&>#~#&!(~&z%~"F!~%~#~#3$)|  -- CC:Tweaked normally~$|#~2B!opaque NBT hash. Only inspect actual~"i"NBT/tag ~$o!s exposed by integrations,~4)#parse
 that~"x! as NBT.~(z&~$F"~--%~)"$bt~%w-~%5*~"I&.~.^%~)u)~"y2ta~&r.~"y1tag~"y/~&8%~(*"~(J.~";$~,-,~&K!or~+2I~7%#~"f$~+N5~/w"~.@-trim~+$&~#h(:match('^%s*(.-)%
s*$'~2c#--~0(!V2.3:~9%"'*~.["'?' are metacharac~0W"Reu~'-!e UTF-8-aware~8|!bounded glob engine; quote all other syntax (including br~1g!and sets~9)%~$F%~$#!
es(pattern, text~0b#not ~"8#~,|#[*?]~,~+~8S.escaped =~"]%gsub('([%[%]{}\\])', '\\%1')~"W%~#L"r =~:h!.compile(~"n#~%~'~"I$and~",$(~#x! or~#Q"~&n3allows(~'6#~
"6#, destin~+>!~6.'~.h%~"N)~0:*or~*A$~"b-~0b5~%6.a =~(U*~#5+:lower(~%0&b~"Q,~#B/~"U'~#;#a~+~!~#w!b~"+&~"6!b or~'T%a, b~%Q!~"1$b, a~)`#~"k#~#'#~<S# ~!09  ~!0
9~!09|-- A Create packager exposes a working inventory as well as a held~"W$.|-- The latter is a single virtual slot, never the contents of list()/size().|l
ocal Endpoint = {}~"4#kinds = setmetatable({}, { __mode = 'k' }) -- same lifetime as~#:!wrapped peripheral||function~#6%.forget(device)|  if ~"-" then~#K"[~
"2"] = nil end|end|~#n#~"u%classify(id,~"e#)|  ~&'!modem can advertise several types (e.g.~&-'first). Different~"k"versions use~&}#_P~&}#, c~"1!:~'0$, or un
prefixed names.~$J"type(~%#&.getType) == '~$8$'~$j!|    ~$Q"~#n"= ~&:!.pack(pcall~"j/, id))~"\!~#1#s[1]~"q&  for i = 2,~"?".n do~"<#~#f&~"Z"i]~#\"string~#Z'
~"!"~#`"name =~#.#i]:lower():gsub('^~%$"[:_]', ''~"8$[_%-~"2#~"r'if~"o#= 're~%X$' or~"8&~"6&~'w!return~"?"end~"m*(~"V%frogport~"l+ostbox~"5*mailbox') a~"p) 
~%!"~(Q".getAddress~&f,and~"J)size) ~!7e~',2~"!$~$+#'~#f!~":'~$7(~",&~"*$~"("~"&"~&c$~#b&~)1#~#b,or~"I)push~"J5~#(!~"N*ll~"xBmake~"J3~$b%~$Z%~&|$~$2%-- ~%h&
 alone is not evidence of a~0Y%. In particular, an~"g"a~"d"able~,^'must keep its re~0A#s~&f!ordinary item rout~,6"~#q#false~.F"~/7.kind~.E+~&B*~'U"~,@!~)Q+~
/A#~++$kind =~/h*~"n"~":"~/s"~%R%~"O#~/k3~"@"~0R(ki~()'~#E#~"d!or nil~$D"~"8#~$B$~)A)~"!3~!09  ~!09~!09|local Runtime = require('sigils.slot~">#')|||~"P"Add
ress~"P/package~"A#')~"Q#Make = {}~"0#nextAttempt = setmetatable({}, { __mode = 'k' })||function~"k!.held(dev)|return ~"?$(~#4$v = dev.getP~#V"()|assert(v =
= nil or type(v) == '~#C!'~"6,string'~#-%v|end~"$!~#W+a~$Y"~#Z:a~#Z&~%+#~#Z&~#8!a~#82a~#84list~#5:list~#8#~"M!)|for i, v in pairs(list) do~#M$i > 0 and i % 
1 ==~"/#~$~".name~#k)~"=!~"8" ~!7e= '~"1$count~"m%~"0$~"s$)~$6!~#{#list~$J&~(X$~$R%matchesContents(items, ~%|#, filter)|if not~(O!~"D") then ~%%$alse end~$j
!_, raw~$l&~"Q#do|if~)u$.is~(/$raw~"n4~#p"item = { ~$m!= raw~$x!, displayN~"8&~"2', ~$|"~"9"~",!,|tag~+5!aw.tags, nb~"B$nbt, ~+>#~#1!~$j# =~"*%} }~$o$~$~"~$
@!~$"4~&/'true~)m1ccepts(source, held, detail~&&$, need~&L%, call~&;'~"<'~#K*~#d"~"m")~%V'pkg =~(a"held~+z)and~#G! or nil|if~"O!~)4%pkg~.H$~"X)~#;!~"y"~"C'~
#7!~#k#pkg~,z%pkg~*g!)~)e!~$w$~"f#~'P3ok,~'T!s =~$f!~%:%~,&&pkg)~,'%ok~#x!~)p3~$z"~#j$~-}$~*!&~&T/try~#6%target~"h!stination~"^%~&J"~"<)For~-P$dev = ~"i".de
vice|if~"1$kind~$y!~#\#r~07&dev.make~*h#~%B,~"G(~%b/|or (~2c'[dev] or -1) > os.clock(~)[*0~&)'dest~,T$slot in~4i$.iter(~$y#~,^!~(V#eer =~"N!.periphI~$B!~$Q#
id~&K!~%.*(~%Y*~"\)~*&!~"u!and ~1z"dev.push~${%=~${+|(peer~%`"=~%`)~)d&eer~&4#.pull~"l2)~"m&~-'$~14&~)q!~";':find('[*?]'))~%\"~43$~-n%''|if~&_&~4D&~$*,~"^'o
k, value~*81~5V(~-:%ok~&}/~#H&~"n!~*"!~1>'allows(~*I%~$@(~$2)ok, c~.8$~+m5~#R,or~"*!~+p,~"i$~3e.~$&/de~6L!peer|break~4m%~./'~"E!~"\.~$!#ready~0s"~#~1~:d%~#~
%~"R! or~"T"~!7e~:D"~#".~+<-=~+5(+ 0.2~%F'result~#D,~,e+~-g"~%K+~"Z$= 0~$J0~".#1 -- one a~(<!, NOT evidence of a physical mov~'W"~"\#Make| ~"!G|local Runtim
e = require('sigils.slot~">#')|||~"P"Cach~"N0Peripheral~"B!')~"P#Pool~"O/concurrencyPool~"O%Endpoint~"S/package~"B$~"S%Address~"R6~"A#~"Q%Filter~"P/f~"9!~"H
%LOGGER~"H/logging').~"C"~"P#Monito~"y0pipe~">#')~%P$Safety~&!0~"9!~#I%Mak~%w0~$A#Mak~%s'~"4"Transport = {}~%-$DDRESS_TTL = 5~&w$ACHE_LIMIT = 512~"8#a~%:"es
, ord~%4!{}, {}~$"$function snapshot(id, round~#P$device =~'~".wrap(id)|if not~"?$then return nil end|~"/#{|id = id,~"l&~")", genera~#D!~##$getG~"6%(id),|ki
nd =~(B%.kind~#k!~"g")~#t# =~"(",|}|end~$H-~)9"t(e~"h#)~#d$~#;0~"E$.id) == ~"0%~#u'and|(not~"=&~#J"or~"2+.active())~#["~#].all~#5%, fn, peer, expecte~&6%sta
rted = false~"6#ok, value = p~"l!Pool.run,~#&%(~&[%~$l- or (peer and ~$6!~"D$peer~"@!not~)z#.allowed~%)(~#q".id)))~'V)end|~#v&true~%{$fn(~$r!~#Y!~#?%~"L$the
n|if ok~#V"~$B#~$[# or~$T$= 0~#4#~$e$0|else~$P#ok~"L&~!7e= (~%V$ or~#P!~"\"|~&W+uncertain~#v$~$^#faul~%>&~$\!'unknown'~$g&|ok~&H%~#M'~%}1~%r.~#RAend~"{$~%8$
and~$V$~$s!~#u7read')~&D!~%-&~#:!~/9#.note~"U&~)d"and~)e,budget, 'err~/o!~*z"invalida~"d(~-I#~'3!~#b!~"K-~%E$~#Z!~11":warn('Create ~0(# API failed on ' ..~#
Z&id .. ':~"7"tostring~(+")~,e%~&D#~.\&~%K(~*:"~!7e=~/"!or~&`.)~+?#~,@#~,?+read~40#(detail, hel~,6%pending~)7!~,z,hecked(obj, pkg~%8!type(obj) ~!7e= 'table'
~+5)obj~%9!~"m"t = setmeta~"L!({~%=#=pkg}, {__index=obj}~##).get~#{#~/L!'~#Z$~#1"|~#i%t~"J'()|~$5&~"*$+ 1~3c$ = ~"{*~.?"~#6!a~#)"~&K"~$8#~"m.- 1~30(a~*,"~"1
&t~"-!~"t$~%x"~"y"~%2(~"8" =~%j%~&C$~"0*~6X$)~(r"~$)&~$"#.rea~"\&~'!"~#[$ssert(~$%%= 0~(;!a~24%~'9,inventory~%!$source, slot, item, needsContents~6\-~"R".~"
0"~$i'vic~4U!ItemD~$w#~!7e~&{-~6y,~"}"key, object~-5$~#G)~$:!~#*!item.nbt~&p*and~#~!.nbt~#7!~(,#key = ~&=!~=o!at({~$%$~5{&,~"3$id~$m(.name~"+$b~"5$count }, 
'\31~;2%cach~3Q!~:O%[key]|if~";$and os.clock() <~"8#.expires~%#)~";#~"l#~%.!~%2&ok,~#($ =~70"~&m$~6@'~&]$~(o#~&G0(slot)|~(1#~)Y4and~"g#~$t! ==~%#&~"]%~<*"~"
E!~%&"or~"0*~"V$~".!~#60~&|"~!7e~&|'~4.#~'!%~"s&nb~"q&nbt)|~(&"~$K!tail~*O$~/q.~7h&~6q&~%R%~0z"~)30if key~8-%not~'2+~";"~?j![#~?q"+ 1] = key|if ~"5#>~@S)~#-
!~"i&~)5"remove(~"P!, 1)] ~#Z"~'O$~#;+= {~'X'~"*#~<X!~(B!=~(`(+~B+)~?+"~-`$~"Y$~+W#~?F0~.`#~()#~"R%item~.J%{|~'o"~"6!~+i'am~;3!'c~5}!:cardboard_~"u#',|displ
ayN~"`"'C~"C$~D@$', ~(8# 1,|~'N!~#(,bt,|tags~$z![~#/$~#%#s']~9y# },|~7C$~%F1 }~B0%~0?.destin~-O!For(~"/'s, i~Dh's~(~"~"?&[id~-(!~";!and~7Q%dest~?>*~"C!end|~
"g#~Er'~EM'st~)=,, 'miss~*q!~4(*st~1Q#~6<<~-|5dest,~I#!~.R$~"w()~+)(~#X.~<B"~$7%~/6%~4k&trim~(B$)~>B!~"J,''~&<!~%Y,~%l#~(o$~",!~&d3labelBlank~00%held~$O%,~"
^!~%h*~@N+~&T"or~#z2~3_'~$d$0~&1$~$2*~"H!~/.!~"6&:find('[*?]'~'Z*~"e"~<b#kg =~'!"~7x!~1L,hel~Cn!nil~?y!kg~5e&pkg~8|%~9_-~"y"~"C'~Am(pkg~De!~"f$s~(2'~7Q6~#z(
ok, result~4<=reply~#N#~#+&~(["~'m%||if~"J$~/~"~$K)~)u6and|~&w$~#E")~+a/and~#B!~=~( =~(X"~&o%~"kB~$v(~.9!~0v'~$%!|en~NS!~(h'~4!"~%6$= 0~%^/~Dt-~9v%~1/%1~MT3
transfer~*8+~"."S~:T!~*D%target~*M#~+L$~&S$fallback, attempte~':$seen, deferr~:l!~S*#~SJ*d~,w4~*{"~#z,~#'#~9j!, ~Mm!~,D!~#Q$~Rx!slot.p~YF!I~)O!id =~?4%i~MA"
~N'(~1Q&, reas~S>!~2)=~1&-~J;)~#0#~J&*~"}"~Jx%~2J%~$r&~Kf$~$?&~;u#~-S-~1L!~%e$[#~%o%~9(#slot~Le$~#*%~%p$~"~!s~7/&~+,)~2H(toSlo~4M$~Ul!~"h!1 or~%m"~#)!~B&%~V
}!~K!!/~J~*~"h"~%:%seen~;,'~"/&~Ne#~'@#~;a!~/*!~,O%~D#).push~8,#~Hm2n =~-u'~'>$~"e5~X/!~#n#~;e"~%G&~$b"~!7e= 're~/{#r~0n"~6+-pull~#Y8~.s!~6a0~"U8~0B&occupi~
*k!~6b,held~6_5or~"[&~Ne#~Qa.~)F1~Uz#'blocked~4>!~Q`%~,m%~Vw*~KH%~&-3~%73~.}&~.G(~&6)~'\%not~.9%~*W.~6T"~"H$~61:|~"g%~8Z#~+t#fn~"?"~$H-~&6&mov~&3&~4W%~/U!st
, 1~:i-~%u>~%a$;~20%,~23#~&T%~#8!~"^2~";!~#8!~#]">~2}#~2p9~"<-~3''~"g!, 0~&z%~*J+~(2D'~fP"ed'~O;"~'g!or _~L+"s in ipairs({~3W'~/2"}) do~"O( in~j5$.iter~2T!s
~"F!~[1+~6b$~5h)~%X$~&q"~$G#writ~E}!~3J*~#`"~7g!~#O"~%d'~*y'~"|$~"m*~$N$|if~2(+(~(B&or~)W%~#j#break~"]*~"N%~$-1~"0&~?a>~#.%~"}"~6'%~ht,.isApplic~X$!fromGrou
p, to~")#~'&"~cn%een~iJ"if~";#~$2#~",!.~Za$s~Y!!e~6F"~&|#group~'M( ~#2. ~'P9~.V!s(~"i!~3{!s or {~"T"~8,8~3u%id~3t(~C_"~,c'~jI7~$Q#~eT%~"K#or (~$`#~G##~"C!~"
3*[id]~eK$~":*~pR'~=o%if~jG6~>C2~"$(~_I-|~'I8process(pipe~&J#Ma~'@-~&P/=~"M%[pipe.from]~"b&~"5"to]~"b#limit = ~"7!~"-"or 0~Dd!ipe.enable~<Z!~gX%~2=!~#<$~"1$
~#B$~"/#~'d$any(~";#~'c") or|~6J!~#0!~>F"number~4a!~#F"< 0~"-&% 1 ~!7e~AG,true,~+V!~-f*~nV${~'c$=~")$}~%u&~m?*~&C$not~":#~gN&~D1!~$m(~!7e~$m$~(]%~#!#or~"*#:
~n9*~&R#~uh$~uq".get~"*"Fn~'.!~up#~'#$~\Y*~"V%~"7!~'v#~">$~"_0~.5"~C;+~Bi,~0)#~.l!led, mad~lH!~%Z"~229~'I%~,b-~,I#~%h*~+`!~&u">~a)#~1b"+~#A% +~#B">=~'@"~1+-
~-]5~$W(~a%%~Rt%~"8$~;h'~"K&~vQ/~"_'~"m%~2e#s~at!~.k!~"7"~8a.~69%~S/$~Ct%~"S#~pt!~6k"~?P!~>n+~@<*~>pAhel~_\J~<Y!~d3+~#-'~h!"~"E!~6*/~]Q(~4_"~qx"~/@#~"\!~?.#
~#*"~%~'~(L#~"'!+~@R"try~#e%~-=)~)I*,~*p#,~$9!~"<)For)~:R*~<"%~(;!~([#'idle~@Z#mp~}b!~;:#~#p#~%>$~;D.~&|%~"c!~$F!~W6"ccept~h6&~$s"~]#1)~$%&~,N)~$4"~H$)~\?!~
:`'~N(31~M}(~%?6)|~,Z+ =~+L%~#,#~+S'~#7"~XO"~$g2~=~,~%I%~%=7~DR$~?:+~*A'~*+/lis~iy#~Fu5c~/y&~)y)~&E!lis~>W$~Fy)~Bk$~";#~"d(~"+#~#b!~,J3~$/#~7F)~,P1~"x%~TX(~
@*(~/)$tem~+^&~"V$[~M7%~.{!~gX$~.(8~)c+~Ng$i~2n$~mV!~V+"~me'am~-p#~mf(~"@&~iC"~"A!~6j$~c6%~cU"~E(%~S~)~eT$ =~pt:~$G!~py3~h[*~$_9~(L$~$_"~+n1~#R"~+p3~fs#~+v@
~-/9~,5'~,-0~b0!~$['~,4G~,*,~2q!~&**~4|(~jj(~,@I~"JC~x!+~;|!~8Z1~?b"~"H#~?^,| ~"!H~!09~!09 ||local Safety=require('sigils.s~"7!')~"F#Runtime = ~"I-lot~">#')
|~"O#ItemDetailAndLimitCach~"_0~"J3~#;%PipeModeFluid~"`/p~"@#s.fluid~"X%Filter~"Q/f~"9!~#")Batch~"M1p~">&~"R%LOGGER~"M/logging').~"C"~"P#ConcurrencyPool~"Y/
c~"B*~#^&eripheral~%D4~"B+~"Z&ackageTransport~$?0~"C+~"\%Monito~$r4~">#~#,&olicy~'b0tock~">"~(2'les~"L4~"=!~"K%Snapsho~#|0~"N!~"@$~(`'TEM_PIPE_MODES = {|nat
ura~%z0~($&~"D#'),|sprea~(R:~"C"'),|}||~#=$DEFAULT_MIN_CYCLE_INTERVAL = 0.05 -- 1 tick~"1#s in CC|~"d&MAX_PUSH_OPS_PER_CHUNK = 30~"D%consecutiveErrors = 0~"
`'CONSECUTIVE_ERRORS = 1~"B$~"2!_BACKOFF_TIME = 2 -- seconds to wait after many e~#*!~#C$function get~(h&(p~"+!Id)|return~)H,.wrap~"F'end~"r0InvSize~"o>~"L"
entory~"R+~"{0invalidate~"i+~"X'~#%,~"T&~"}<sWhole~#R%Group(group~$$%~/z#.whole~"<"~04!s,~$Z&~"~4ValidFas~$V&List(list)|if type~"." ~!7e= 'table' then ~#@#f
alse end|for slotNumber, item in pairs~"e#do~"v%~"K&~"|"n~",!' ~"f) < 1~"2+% 1 ~!7e= 0 or|~"i!item~#a)or~#$"item.name~">"string~"?!~":% == ''~"k).coun~$T#~#
V'~";& ~!7e=~".(or|~".'~#r#~"2'~#r(~#U#b~"d!nil and~#n(b~#:#~#m#)~%p!~'2$~%p!~&p!end~"5$tru~"4"~,;%~'(%newBudget(factory, id, pipe~/b$b~"@! = { missing = ~"
N#.~"2$}|if (pipe.limit or 0) > 0~'S"~"e".remain~"c"~"M'~'d!~#U$~"K":~3r"t()||~$A&~#7"pipes[id] =~"g"~%)!~"p!enabled ~!7e=~$o'~"{,active(~)K!not self~#2&~(7
!elf~#o(~&C"~"7"uncertain~)q3if~"H"generations~&K"for name,~":&~*+&~"S,~*7$~"8!~%l#[name] or~.G0G~"\%(~)]%~#+'~#D!~5a#.note~#4!,'~"{#');~$.)~(/%~(30~"0#~%T"
~(E$~(H%drain=~"f"~(Z+paceDepot(b,order,k,moved~(X$p=b.pacing~&D$p or~")".cool~".$~"^!.iron~"2$k:match('^create:depot_%d+$~*T#~&S.~#7"now=os.clock~'_"~#V!~!
7e=nil~%>"~#>"[k]=~":!==0~(^!{untilTime=now+0.5~'%'=~&L:k)}~#|!il~,/.~#Y"t=~#9%~/j!~,|"~'n'=~#%=~"S!now<t.~#m%~$6"b.stat~;v!ed=true;~'g)b,'wait~'d"~'J3~#s&~
'2,executeOrders(~&T!s,~'z#, fastDestin~#j!~'F$failed~-r!lse~(;%rejecte~$z$~(8&ush~"{"~&[!~'["~-e"~,#!~'<(~%[&sourceId =~"R#from.~6($~)P$est~"C!~#l+ or~"V#t
o~"T&~)7#~&4,canReceive(~"p"~(q#~%m*~$w#'blocked');~$l&~&>!~$'.am~2s!~$%$~$W!|if~0_.~#1!~"N%math.min(~"2#or~"R-~&K$~"2&)~/,$~"9#deviceLeft~"~:,~"P-~"j"~$&"k
ey~$#%equivale~#T"~$u#.vaultFeed~)P!~"J"~"4!~'6!key~"8!~'e$~"-)[key]~"2.[~#["]~'b-~&g#~2[+ or~.f(~&O"~.k"~&v)~(M3 =~>x+~(d$~3V&~"H"~']7~18'~']<issu~*k'~"5"o
k,~/#" = pcall(~H4+.run,~+#%~55&~$o,~$M(nil~%<$~1!#ngredien~'\"~,+%x=~$F"~@F!~Kt%~,%"~+G"slo~=v'x)~!7e=~<0,x~<-"~!7e=~<+(~":#~;s"~!7e=~;q(~";#maxC~">,~#^!~N
a".fault~&:%,'~F7"~/@$nil~/.!~'b6~#Y"~!7e=~$e-~"<"b~=%!~#d#~"F$~:e%~#a&~";$stack~%k1~#I'~#}#allowed~$!&~(y4|~-(6~;}/~"3--~,N$~#E!~(J$~2A!~'D%~P*!Na~34#~#?$~
'@#push~Pm!~/W#,~"q#,~"],~-x,targetSlo~-x#~"w.Items~"w%~(=+~#*&~"p-~#,%~1t,~#*X~"u"~#gU~30%~*="en~:Z%~H(! = ok~B`&~:{"~D3!~)f$and~,Y#>= ~9D"~"/"% 1~5."and (
not~&z$or~"B#<=~$($|if~#2#~$o!~/R9~<D#~%R$~'f#~8t"t~"f(~+?3unknown'~)H%~)s'~"m+o~*F#~,+9~)|&~"^,~)30~0f$receip~$E%~8#%,~7f#,~$.#~%V&~<@"~#q%~"?,~E/$~A!%~"7!
~#"%~?_#~*l%bas~CB#~'9$=~)>#~?x".batch[~#Y$~=7!v~"P"v.n=v.n-~"s!~"8!.n<=~FO*~"e2~?J!~B8(~7B5|~"7.~-;%~"4'-~$<"~"h'cursor~#N)~"3".nex~"e'successor~/B(~$!$la~
+f#~"1':~&Z!~%Y&.route~(,'~"7#gap~$&)gap~#8&gap~#v/gap <~=h%~#6$~Y%!.fill~Ja$~C7$~"$$|~(c"~)G'~"a!~6t"~@o"~8t/~*R'~#-#~H|&~0^"~9D/~Ij&~9l/~%n$apped~;&%~%o$t
at~IM#~"2(.feedResult =~#Z'and ~+u%~-A&~-_%'zero~PG!~-Z#~-l$~"=!partial~"Y!'accepted'~')$~$^&~FK%~Ah&~Ii*~@3.~=-$~P(#~=.#=~=9&or {}~":%~=;"~"?&~"0"~"D/~=M%~
4b#~''!lse~#&(~7|'~5xV+ ~A7$~(n#~3q:~Ds)~".)~"_#~(w"lse~%@3~[h!')|~=q)~YR8~>z&~"E7~1S#~*4&~$x0~C\&~*v"~"1'container~"4(~)G&~=x)firs~-I'~"/!~H~! or 1~Q,!i=~"
6!,#~I1" do~?v$~"H!~%?#s[i~0=!~///~RX#~&i.~"9*~+u&~Ne#~+j2break~@;*~&\"~X'!~6$"~J&&~'J&~&J!~E/&~@o+~"w6~+i%~%1#= i~.<#~%A#i+1~0](~(V,~5Q$~#D#~)Z(~%t'=~"o#~(
]%~cL$ros = {}~&3!_~9{# in i~U9"~&%"~U/$~%Ql|~#C![#~#J"+ 1] =~Dq'~%p0~"L#==~eq4~Rm"arallel.waitForAll(unpack(~"`!))~#="~$`"~5v+~#%#~[*%~"m>~&I%~B]$~&9%~])3p
inEndpoints~9o+~9m"~Q6+~Yv(~&W'~cF!~&V'{~"c#~"b'}~&d!~"O"slot i~d-&~18!s~d.(~"M!~I^#d =~b/!~Pb&~#H'~]0"~#Z(~"2!~Zg=i~.1'~7&$~$@)~".'~%B3timerPair~_e!, ~$#!~
T_%~3H!~`!"intervalTicks~`)#~81!or~"B#reserve~"<#~b]%~"<#fillTo~"=*~"Y%fillBelow~"]+~#<"tem~p""~"R%~oI!Item~6!!'~cA"~6.!~"@"mod~`_'~".!~d}!~o1$~#[&~u!"~"g*~
[M8~%?%sing~iG$~(E$id, size = next~'V#autoFul~\~!{}~NM%i~@_"~"H.,id~Kh!~-"&.e~)m$~'b!~:C/~j~6~,u%k) if k~/o!~/5#~G0$iz~$G! en~KK+id,~"=$~\\'a,n =~$e)s[~%S"r
om]~$q$z,m~"F2to]~$i%a~$M$z or a == z~&(3~J/$imerSiz~u[!{[a]=n,[z]=m}~hI?~B`!Basin~)}"b,names~,W!s,from,contents~b!A~"p!~5=!~73+~7S(~7s*#~#.!~!7e=1 or|~",![
1]~!7e='~bD#item_~X%!_6~)_!~)4'~!7e=~bk%andesite_alloy$~>Y!~*+'or~){'~!7e=~",%~('-~/%"k~/P'~$u!~4'$~d+*~G.!~d$$~$h#~Lw!~)p(~"1)[k]~!7e=18~#9-~B1'~)H*~Mh%~)G
')~"Z$18~)0.~e;4;~"5"hold=~2"%~$L2~"_#=0~;4",x~j4&~'W$[k]~$w$~UR"=~&Y%~&2*~Nx"not~U^#and i>=1~9D"i<~$q%n=n+~Ux#~+0+v=~(D#[k]~$*#ge~fe>~%V!=~Jg$~"c&=~Ak!ls~T
l!~D|! or v.gen~!7e=g~@u! n<v.~A%#v={at=now,las~")"gen=gen}~Fo%~!7e=~"O&.~"G$~">!v.n=n;~#?'v|if~kR"~#8"releas~)/!n>=7~(2"w-v.at>=3~"/&last>=1~#'$~"W#~Hp!~$1
!~'#![k]~I$"~h($held=(~".(~32"+~(b&~$($ext(hol~dh2~hW'~U4(hol~91#~9/,rocessPipeFast~3g"~5r#Map, ~,4"~5|&~"`#rom~zk! =~"L%~0E'~kH$o~"D$~/\#onlin~%I!~"U*to~B5
!~+h$~"V"~+y#~"e$~[H-~bD(N~/f! seenS~"1!~:o",~?L'~:E3~#2%~:I'~tO%~"n%[~:Q)~4L"|~"@7~G-#~#_'[#~"-'~?]$~;I*~O'&~jk'nv~<~#~$S#eenDest~Al*~$@3~%A#~$>*~GH-and~$O
<~e\1~Ie$~PV%~P-,~#n%~%D5~">1~%B#~d$!.insert~Iz"nvs~$O"~"M%~J-*~4$!~%7"~nm0~JQ(~6S'~x[%id,~xP'~"I-~'d(~f~8~$j%~+>%resh = id~u|,~5X'~3}#~~~"|if~@[0InventoryS
ize(id,~"z!~"U"~\2/i~f7&~&hK~1t*~%\!sWholeIn~/p!~(/-~[/'s~:0#~Tf$~"/!~R-"~%k"~%i-~=X%~%hM~NT$x~PQ!~%f.~yd)~#?!~7{1|~#g!~Dn#~",&~Dh2~&--~.n"ix~^,#~*)!~"d%~&>
O~}{.~&@)~%^)~#q#~<!!~&K& =~9I+~,|)~9L&id~9N%~#t&~e=!~6=!~"u-~#=#list~&{!~*|.or i~"R%~%-"~#<!~#D$~,$"~%,#~#"+~9,$~(I2~@p) -- signal caller to fall b~ls!o fu
ll path~@j+e~'t!~1))>~QV#~-T&> ~;B"_,~)<"~;i#~"U'~)8(~,K@~RI"eed=~$%!;~PO'~?E&~#/)~#O$~#,((~)pU~#D=~Ed#ggregate~%*.1~Ba%~%)#1~~+%~KM!~X@"~'n+~j_!~Kt0>~KV"~#
2%)~'H,gap~UK!~`^$~'v/~-U$~Db(~*N$~D[&~l&%~ZV4~)L*~$2(~%<#~"t$~Zk'~^x'~38"~%3-~W)(~$J%R~)R"~c\'~9q(C~Ao#~+;/~7h%listC~Tt&~"5&F~^2$~yc"~8#$~#X%~)U7~{]?~s>!|i
f~#l+~j>#Name~7>#~-O!~"H%~"4"~72)~$%%~z|)~{V&~DZ$~{Y%~"F'~,w#~{k/~"F'~s^+list(~@&!~rQ#if~rF$isValidFa~)a!~.e"List~F"%~'I#~$X7=~#r%~b^@~&P)~(-!~q+/Name~2a$~c
$>~&A"~,9#~1U#~#G2~38%~#I/~;6)~(O&~q%%~[*7~"N%)~1y)~7(Aif~)I(~Pv2~8y0~,01~90'check~.E(~92%~"W-~=.$items~9G&~'=*~[k%~x{!item~"J&~"Y!~1B$~AD!>~#B$~8P$item~K@#
> 2147483647~<Eq~>O(cool~u/*~o&(~tZ#cool~0x,~/}#~dp!eed|~0?!~Y`.=='~N+&~Zk"kipOff~Gm!~#-'~1+%~"j"~1i+or~1h/and~9qB~Q?&~,X!)~-b$~Py!~V;-~%M"~H^(~CZ%~H3%~"?#~
'G%~VT$ending~~c!, occupi~(P!{},~0q+~Ft+iter~I41~\M#te~Y[!~-|+~EY)~"/"slot~K9!~"S!~o4"~#J&~+)(~Gm2~"d$>~*H)~Gyb~#U!~64,~"5!~*2$name =~+f%item~0]#~9*#~tg#~ms
)tail~#T"-- actual tags, NBT~YQ!ackage address requir~"f"~CIK~5(4~I>*~EY$~#\!=~3oC~-g#~CA!temD~"^"or~4*$~"8#Meta)~#3"slot~4;#as~Jr#~"U!~:]"tail~%X%~%e&~"=(b
~n|"~"<!bt)|~%f$~n;!lter~"r#~2v"~&'%~"?&~&J"~'*#~"?%~,e$~TF!~".!~U5!~(1+~(\*~Y2$~@J!~#S#~6K"~#|$~Z$5~'m)key~|86~"y%=~KU!~'4"key~QD, .. '/' ..~%?'end|~,V([#~
".(~R.${from=~2F!~p<!=~1y&,equivalent=key,|~A<!=~%+%~$q.~"2%~\-!~$rB~%L-,|iron=~1d)~%h5minecraft:iron_ingot~"s"~%')~#@&~Dl'1'~q<*~87!~%*)~uf%~FE1~'}*~ZS&~'*
#~9b1~/7%and '~)$"ed~d>!'empty'~9""~4v%handled,~v,", rang~K7!true, 1~OU6if~4F"rotat~le!~91"~5W(la~QC"~Bp%ursor~8r&plan:~"5"~4U$routeId,~3`!~G\%|~|!+~"T".nex
t~K17~|c#~$8%~XI%~3R1~XF.~m}%~kS!~';(~"b!~"J!~#=! ~2`+~Oa%~2UJ~D@& =~&2#~:b${};~"2(=~"F!~"Q$a~"Q!list[~>d!~4v!~"6!and~")![2]+1~,[!~#Z"~"4#=n ~/$!~"[&+1]={n,
~cA#~"$(for offset=0,~JF%-1~<]#~&h$~|M'or 1)>~*#*~{g*~3F*~Kq&~&!#ndex = (~"t!+~#?"-1)%~#@%+~Kd$dest~G>!=~]x%[~"_!~$o!~)O2~5X%viceLeft =~)`"perC~"K$Limit~Sc%
ucces~)P"~"~!~#L)~(t#~(Z#~[U%_,~"2!~Hz'~&p#~#v$~iz"~@I$=~">![1]~"W"[2]~_>*~#q(~wA$~&#h~BP$argetSlot~*+#~+5$execute~#)!s(~<w)~)n#~$<$~8F*~DD&~"$%~Jh"~"uQ~.o#
~Lq$~"x%~h'$~"?"~h*8FluidPipe~h+.~H$#~:!"~|1'~[m$~B1!= F~")!.get~"*"F~@O"~BR#)~#;$ok, transfer~$E"~L]%|~#W%~L_&PipeMode~#b!.getT~"\)~wE"~iH*~#~&~i(%~$).~jD,
end|)~3v!ok~);"~&-*~#u*~"X&~/,$finish~(g#~KY9~M"$LOGGER:warn("~#k!lua#~&7,() caught ~"X! " .. tostring~#X+~KS#~m:<ull~'/.i~OZ$Info~'.,~X\!~b3(~"1#~&{$~6.#,~
"I#~(t%~D{$~#P,~=U(|~D%+~B,+ =~BpKand~#r$~###~>T(~*^!~#h&~3M%~(Z#~CD%~%J'~)?D~Go#~)># = ITEM_PIPE_MODES~(y"mode~4F!~">,"~zv#"]~#O$~"k$~*&W~&~+~*%*~Kh&~*/0if
 #~$[,~ke$~`i&~S'$~#+).unavailable~+C#~8H% =~<O"~"Z"~&E!i~<3"~h7,~8B:~*x&~04#~"f#~"}', i~v)2~"b$idle~"a&~'`$~"Q7~q2!ed~"T&~)J%~"U7~>N%~"V%~;Y$any~&r0~;d$~$`
8~?6"~3"&~.d~~.d6~._X~(6&~*z$~R,!Barrel~%#"~ke%~".!.auto~.{!~y0$.flui~XI*nil~;*(d, n~(d$~"e*~"|!type~jy!~!7e= '~#t"~C$!~gd+~EB&b~#`!~f['n ~!7e= 2~~("~#'.,~(
s%~#a+~'U'~Tf"~"X"~Td+n~7Q!if ~La%~$Q*27 end~M?!~"8)i~"4!~2N1isolatedStock~2K(~'w'~Dt$mod~Di"~".&~!7e= '~.f#~%/!~X&/~"D!'~:B3~2"#,z =~'9.s~*:'),~"?4to]~'b%a
~&U$z~h}! ==~"*"~2w'~-k&a~0y!~";1z~.'#~#r-~D<'~%U1run~%P0i~5p)~Sp?~W%*~h'"~a<"~7('ast~#*"~#)#~6Z*~"/#~,I#~7`+~"X)~#`!~:N(~pb*~$@$onlineT~?y!(p~$A&~;B#~4{$~@
<" =~"@#[p.to~Cn!~]P!~]M)~'{!~mc*>~Av"p.refillTo~"71Below~":%~W1)~#@"~W3'lo~hm!~"9"~+$"~S$%pt~Jl)~k*(lots.run~B~!~Ji&~$,#~$X#[s[1~(2!s~[&,kept[#kep~Hd!s~+R%
if ~"6! == #~#(2~$33~"2#{~"F!~SZ!~"Z#and {runs=kept} or~#@!~QA"~=43Batch (~`0!e~>6!Ids, factory~8:-revision, plan, ~c2"~'<$itemPipes~1+!= {}~w>!~"3! that ne
ed~w0"~ZE*~w>!~"e,~Lh"~"e.can us~n@! fast~"^1P~]9#~"a!-- C~TA! 6.0.8~]V%~,]%~"p!dedicated API~'f$pipe~o5#~*J"~Pb", {}|~b<$p~%=!~(!'~%U*~'z$P~f*!.~%J$(~%k#.p
ipes~/y!~";$~,w-~#N&~@d!~"X'~/V!Id~++!~"@!~16%enabled~T;*~w!$c~#u"~g>'~[D'~$M"~5E!wB~",!~#n$~$P$~"(")~J{#~#G"]~Bl%~wN!~#g#~1_-~hn"~">/to~sQ#~)8#~7-!~$R&~"i-
~7O"~3w)=='~O\%~Yr"~iP-~Or(~/#"=~/**ipe,~#6*~"/%~/;%~,q#~<I(~"s)~<C)~1,$~"]"E~(_#=~lZ)~.[#rc,d~*%!~$Y5~1z$~#*" or~%Q4|pin~#.$s~<R$~###~D=%~*7"Rou~}R!not~%|#
and ~*q#~Ch!port.isApplicable(~"j#~2n%~"q"uni~$"!~"e%'~"+!~7|!~#/)~"<!~"2#~\O"item'|if~"d#=~"2#~&X)~.,"~[8* =~.C$~)'!~"K$~5"$~ha+~O-%compileItem~O-*~Ra'sta~
,b!~@$$begi~,*%~*:*,~#y!~#0%~'6+~*X$~"r".held~&p$~"2"paced=nil,nil~)`!~qx&unit==~$r(~L5#emo=~r0#row~+V#~3z%emo~"N"~"H!{~rw!~r^,{~2d!nil,~.i!~"@$~"-!~"A*}|~#
,-=memo~%5(~"B"~"7-~$F"starRank~&W#~+n"lan~"9&~"2$:~"2$~&@!Id~@j"~${"~%e2~E\8~zq%~;<$~?-&== ~-D(~J5#~(n$~!7e~(n%~=R#Rules.~|>$~)U!~-C0~d_7~Im,~>J'~$60~cT%~\
h%~PJ#~3-&configured~#M!~.)*~w[#=~"M$star~/:#os.clock()~$|%~"r4~xR2~bZ6wait~~j"~$J#~3T$~<p/~"9"~<s+~)q'ok,ready~Q;%Snapshot.prepare~f+"~1L+~9a*~#Z#true~1V%~
Oj#~d_9~$#$~#C"~"O!table.in~qW!~9U)~#J!~L/#lse~"JC~]W&~&w8~3O&~(l(~"A#or~0i#~2I6~J|#~0~,~)4l~(Z7 ~(['~E:*~(;(~gt*~-S,t~*'!~"=!~!7e=~N}$~h(%~L["atisfied~"8+~
(g#d~,W#~)D<~&>#~#Q#~%S"~6Z-~Mz!imerPair~Fd/~&c#~'R<~Tm%~L1.~"o=~>q&~yH&~H~D~+1$~++%~"c'~"<"run~.*"~{m#('sigils.c~zk$t').~s4"_~"M"(2~Bh%nfo = ~B@&And~i4!Cac
he.new~;!$~(>#,nil,~"f"~$(!~,\,~It4~,K"~%#"~L&*~JB7~,{I~%5!~V-4nd~Kg#~^/'~.i@~.a8~*M'~|^$~.nY~(!?~>U#~mP"~#}%~%V$~#u=~#c%~"b$~%[_~qw+~$:#~X"&~$:4~JP&~*="~*9
1~fx-~.^"~3)+~"0%~)2$~R7$~1[$~%s%~0T.~,l2~@n#~F$$~(&"~Q=%us~RI!Path =~5C#~9V$ni~Zl!~"4)~c_%~6l!|~($-~"6!i~xv%~&_"~xK!~IG%~VF-~:N!~#J'~.}<~$.(~"G3ull~"G%~&~,
~T""~KW'~KU'~%<,~KW!~'@<~/\,~?%#~/c>, err~*+%~EA-~'|#~BL$~'t,~#/)~aR3~">%~,B*~3q0~"K#~aj3'~Od#~O^$~aG$~gC$f~'s# '~an)~'/!id) .. ':~"=+err~b"&~")"~XD'astFall
back~Qd"~V3'~&_5Fast~&\D~Nn+~$j)~4WL,~vA'~&v"~[\+~&m:~He,~fJ5~&o>~&h4~U>!path~&ZX~$I#~&^#if~q0"ok~DR$~"@$~l;'~%B*~F7'~9w!Size~Yk!~Cx-~"4'appedFee~>'!~"5#agg
regateR~Z:#~4(A~@?*~(O-~-I#~|!(~)%$if #~YW*>~o]$~4"):Fulfill~"H!~.I,~G>+~)[=ull~)[A~3Y)~.62~b!1~(z-~wf1~-Z$~3d'~0C$if #~#R%~$v&parallel.waitForAll(unpa~:w#~
"N!~(0#~"c!~,`.~%c@~&g/~%g,~-a$~"E"~#h"~-]7~"r-~&&.~"l)~2Cm~&N+~-K4~&O9~2+^Full-~-A#~$R"~2&k~'>"~&=(~('@~"R)~r{'~dL7A~'v#Forever ~VO&minCycleInterval, starF
air, option~(+%~T&"~zb!~"9"~`/"~"-#.depotPace=~\1"or~"H$.basin~er!~"<"~/^#~Tw#~V&"~"g3~V$#~"j4,rows=setmeta~)/!({},{__~_J!'k'})~gK"~JO#ease=Safety.epoch~5&%
~(8)~F';~_L-~Xa$~%S+ =~"3.or DEFAULT_MIN_CYCLE_INTERVAL~7`%~ce"~+w#~"3"ca~e[!la~w$!il~"7)Inpu~[`!~"9'ycleCount = 0~o#/~a$!~s&"Id)~k+$~>v+~"?#~cz1~"<$~md#~(l
0scheduleUnchanged~-7&~#{)or~"0).map~fb"~g6' or|~"E)~gz%~!7e~P4%~hJ4~v?8c~%*%for~zl!~/i$~/h$~"k)~i\"~hP2~Q('prev =~$:*~iA"i~i="~rH!rev~C]!rev.priority ~!7e=
~#!"~"1%~"B$from~">%~"-!~":$to~"8%to or|~"6!sourc~yL!~'6"~"X%~U!!~"C!destina~&U!~"H*to~M1$~%='~'/!~%7$~"("+ 1~.7%~"K#~"A#~$b+~"6!~'p1get~,H!es~+a%ok, ~m^"s~
pj"~Pi6~(P$~%t%Pla~Wb%~"=%~<.#~(}/~$J"~"f'Pipe~#R"~e0%~0-&~#%&~0'& =~^4"~1*"~$i#~"q$:~$+#(),~"4%~PE%o~ax&~%6&~,X!~)@(~$m*~2z#~4\$~-.)pla~"2$~-)%{~)p&~)i"~qb
$map~pL,,|~+'%~+&=~8J"~*`^~*S2~#{!~*2%~*B+, ~*.!~*:', to~"0$to,|~*+#~**., ~*#(~*"-}~#Q*~)y%~"5.~*(/~&P)~LL"~'y(~1I.,~1N!~9#("~#L!lua: F~8x"to~"x"~&c": "~8b)
~#5#)~3f%~9Y%~<t(i~vg(~)m(order~vs%~&c$)~&^!~"j$[~9R% + 1~&A"id ~5~"~-3&~"B!~97&while~*F! do~3u(Start =~_Q'~^t!ease~!7e~6c+~0L#~6}/;~5G#={};~%i&=nil~"/#~%l"
=~mg*~Bb"~l?&~8E:~+;"~8#(=~8!I~&$"p~*I7~+4&set(p~FY&~7&)~"-'+ 1~Fl"~"4'% 60 ==~=o# -- every ~!7e3 seconds at 0.05s/~"W!~CN+updateM~#x"Periph~#m&~:2&~?m!~">!
Id, _~$:.~"K$~,e!n~fR$~"q"eral~%0!(~"c$~F%'~'f"entered~'2%nter~0r%~'M!~2[(~C/(~H*+not~"m$~Cp-~&;#~.gK=~.g$~3&#~n79~&{*~KY)~8%#~0~#~#:)~=-%~0y5~#a"~R-$~5@+~5
g/distribu~Ah"~#1&~"8)~%X$wners, seen~2\#~>O%~<y!ed, r~#,!~"<#~2:#~)k'~%E&~"X"key=p.~+y"I~45!key~4q!key~!7e='~h|#~#!#[key]=~"-( or {}~IC*~"@(,i~(0'for k~#N&
~-3#~+5!~'\#~"[%]~'_$~"C![k]=nil end~5~$~%?*~"M#~gP*~"C(').prun~8.%~'9"~\-#id,~#<"~#^&~#!*~$I!~0j"~1H"member~1L'~"_!.~"7"~$6"~&V"[~"3"~(+!I~5U!i~$'"~(V&~*I%
~iA#(~BE-~(x#~5^"~GZ"~'r1 ==~$|+and|~)12 ==~)V%~,U(sinceYield~A*%_~<x$~3c$~$\'~4]$~+c#~C4!~$+$~wS#reak~N=(rdinary~)9!~ai!~)>#~?4"~P''I~55(~#D*~)P'id =~%s$~%
l#~,7'=~9X"~"9*~*%!ipe~<i"~wK"~*1;~$@#ran~*'"and~$M+|~"<$,~$<$~Jk"~z^!~0+#clear~/Z"~"2#bind~0<%~*i(~B6%~*1#ey]=~"-(~+K#~*$,~"C"').ru~=@%~"x),~"e(,~$'#,~-q#|
newB~Yw"onlineTarget,isValidFast~fN%List,executeOrders~O~'~v^&id~%l%~%u&item~x7!~!7e~,K!~$N!||~%>)~%9C{~'$"}~93$~m<(,reason=~%*,itemS~BC#~%0+~"n"~md"~T{*~%0
#~#K!~#"#==~@;& ~TW)Item~Dx&'.~,s#..': '..~=M%~#c")~{]-~%?#~"y!~*`$[#~"*$~<t$~"u"~"T(seen~AT!~)-/~"<%~EK"~2x( ~-M+~Jl!~&(+~-6$bind~?/(~/d>~+`$~#t#~/m,~Kw%~J
]!~D!2~#8![#bind+~$_!~#8#~%=$if~$-"~"^%and ~"O!~WU!and~()1bind~*M".i~Ry#Tick~O##~(|%~%8$~3B;~(4(~35&~[1-~(5%~X](if ~')&~#u$~&i+~&9+~99$ady=~&6%~CD)~"q$~1;$~
*p1i~*l$~"k"[#~"'!+1]=~4-'if ~"8">~?9#~ZA#~9|!(~":!,~"r$~$S*~3E$,plan,~B5"~)}&|||~3R)~"-'+~$u&|if~2l&or~"F(>= 8~)m#~4<*coroutine.yield(~%u)~s&"~>V)~%"#leave
(ok~CX#~_U*consecutiveErrors~Q;!~"4,+ 1~HW2#~]\2() caught ~`:!~He+~_I"~CO"~#-->= MAX_CONSECUTIVE_ERRORS~#r"~J!3Too many~"q(~#>"s (~#@!~#,... "), backing off
~a[!~"N!~#5!_BACKOFF_TIME~"O!s")|os.sleep(~"D.)~%U10|~Pe*nil~Pd,nil~0'%~$|4~b?$~#%2~(j&~J`'Elaps~q/!~Jb& -~J|'~GZ%~"J$<~^N.~#7!~$Y%~"?-~"o#~"a#~{O$~)99|~=B$
{|setDrain =~h4&on) drain=on~bq#end,|~d53=~dN3,|}| ~"!%~!09~!09|local PipeGraph = require('sigils.~"<%')||~"O"function orderedPipeIds(factory)~"G#ids = {}|f
or id, pipe in pair~"N%.pipes) do|if~"C!.enabled ~!7e= false then ids[#ids + 1] = id end|end|table.sort(ids,~#c%(a, b~#Q$pa, pb = ~#;)[a].priority or 0,~"@+
b~"@+~#h!a ~!7e= pb~#["return pa > pb~#W!~"3#a < b|end)~"2$ids~#t!|~%R-eligible~$|$, p~#|$groups~#|'~"1#or {}~"D#src, dst =~"O#[p.from],~"0&to]~#J$src and~"
R!and not src.fluid~"2%dst~"2&|(p.limit~$k!) > 0~"I!(p.mode or 'natural') ==~".&~"^!not p.itemRules~"[$stockItem~"`!~"Y#~"R"(p.refillBelow~#8#==~#9&~">"To~"
;1serv~#W!~":#~%}3sameRing~'u#if~$]!b or #a.ids ~!7e= #b~"*!~'8(~)'"end~)l",id in i~)i"~"Y!~)a$i~)W!~"b![i] or a.dest[i]~"9"~"-$~#!2~(;'true~$+$~$-.tarRing~
++%, ~*<!masked, member, previous~(I$Runtime~,n/slot~">#'~"N$Policy~"M0tock~">"~"M%Atlas~"L/atlas~"F%uses, degree, single~-N!,~"$#~%h!_,p~-Q8use~*"% = (~"0)
~'O"+ 1~"G$to~"E(to~"C(~&{$key,count~#9&us~#0#~+i#~+d-[key]|if g~(t!g~%I!~($"~$)#s in~%y$.blocks(~"G#~"z!~$k"[s.periphId~#k!~"6/~#s$~#e!~'_#~)K#g~,(#~#9%i~#
9*iter~#7)if i > 1~(n"~&*"~$/! = nil; break~(z!if ~'c" == 1~$J!~'0!.allows(~#e&)~"n0~"?&~)j%~"$(~%_#candidates,~)e!~3)"~'U'~+?)~+=$~2&#~2!-id]~/~$ource = ~.
j#== 'container~.,! p.rotate~3^&~"6"perC~"J$L~/_!== 1~"x$ink =~/cC~&K!~#)%~.g#~#!.~.q'if (~#}#or~#/!)~"i%~,R"[id]~"3&~,]!~"3%~1S$~&X$~1'#skipOfflin~#G"~1=3f
ilter~1:3c~7b!~"=-~0|"cipeRati~1<,|~259~#J!~-]".configured(p~(:"~'j$enter, outer~&w!from, p.t~)[!~&8!~(j!~"J,~"(!,~"7#~(o!~"r"hub, leaf =~)@$~"D"]~.J$[~"[!~
,Q!hub~#m!~"P!~5k!~+q"hub]~*w!~"4'leaf]~&$"~$%'ti~#z#~8f*~"="lane =~*5'~"y!~,Q$~">!~"k"~"H"{~#k"=~$O$~'t"=~"'",~#-!=tier~2O!={}~7z$~"+!leave~"+"next=1}|~#:+
 =~#5!~+q!if~",!.~%E#==~%O$~$r!ane.~+4$=~+>$~":%~$W"=~$_"~$o'i = #~"B!~<o#~$<!~5S#,~"\"~0Y#~"0%~#x"[i~=<"~'(#~&h"~-i-for~'(!~%4!~1h%~$I&~-Q!~07!~#H&==~&{)~#
p'old =~5i%~+2"~"-#.~.b"~"3.~&g%ol~;L"old~%I'~%X(~">$~%M&~%\(and|old~%Q%~%^&and #old~$"$~$/&~#~!|~%Z"next =~##!next~9g0~"X$~2W$~"t#~9Y#i~,`!old~&:& ~!7e~#J#
~"2&~"C#~&M&~"C$~"2&~)N%~#V$1~3F#~&c)~%D&~(q(~:`'~"A!~2y(~:]%compi~@h)~&;#~33"Fair~@y&aph~*M! =~EO&.new~Dt%,~E/;~;U$lanes~;\$~9q0~%+!~9u.distribution~B6#~&)
!~"U"m~&H'~"a!.~##"~&M!~2A$m~4q!~8;"tru~=q&~5WS~.&#~3A+~DH-~16*~/14anes[tier~&q$~".$~De(~/)#~"?'~<T({~.u#dest={},~.f$~"O0~'w#~-^%~*>%+1~-X$~A1!~"8"dest+~H}#
~3%#~%B$~#["ring~J9#~(R+register~*g!)|~"I![#~"'!~"r"~#J!~+9;~6x(= {lane=lane,index=i}~&s)~1h!~-&"~<h!~"p&~&|(~._8~%8'~"r!~2i#~/z*~#$#~,{$~-f&~=\$~/*(~F+%~#y
!old[~"_"]~=9#~.5+~">$~"3"~,C"~%N)~,x(~)2#lan~%#$s~%$!s, targets={}}~7_!~,L#~3G!ru~5K#plan~18#=~Ei/ids,~,2#~Ef#~Ee&~*j"~$|*~"o&~&c!~#{*~&Q%|~+HW~>sH~3{C~%/#
~"51~#9$~3~(from =~;I$~"7%to~"5"to~'!"~$p!~"g'~'("~B8)~*Z%plan:cursor(id,p,name~IQ%~$!"self~#Y4~4a!~"T!~4c!~"*"~$c'sa~J2!~K3!~+B"k~&#'~#/" do if k ~!7e~5*#a
m~3p&~"b!=~%]!~E5'~E9%am~TI#~3\#~$M(~>l#~$A! = {from=~>k#to=p.to~$S"=~"&!~.s%~$T, =~"e#~4c$~".#~MG#~%R*~)Y!ank(id~3h% =~-b'|if ~&d"m~,g!~6F#~"2(first~%L"~#4
#(m.~..! -~"D)) % #~"1#~<:$~'-2received~#Y;~%Q!~"q#~-/#~#<$~#,-~/Y&~#,)batches(~#)$changed =~U1"elf.cache~5($~,<$~']#~1C!~/9$~$r'~9Z$~#X!~CE"~"y%~5~)~5G#~">
$~'g(~#?'~Ce'~#s#, last~AV"~9;"t~JN,~Kq!~-O4m, id~%Y&slot], slot~%a&~5x*~%U"|~"V!~5:%~3e"~$J!+~&$%- 2~'5!~&'(]~1%(~7A$~.t/~[W.~7x!~!7e=~"V&~%*!~$\*~"<$, #~%
&#~'=%~<h$keys, ~#c"=~<B":re~4%#F~-f!)~"q#~R8$~1N&key~'0'st~O""~D9"~".$>=~"~#~^~"~#+#~"@&~(p)~##4~"P'~"o$end|~$9#[~"2!] =~'P$~"1$~:Q"~_y"insert(~"B*,id~57"~
)T:~)Q(~)P(~@c!~({'~#C%~,f$~"/$~@r'plan~.-"~"1#{|~@k# =~@u$,~$>"Pipe~_R!~an$~@5$~*;$~AF+)~,+& end,|~@t* =~A'+,|}| ~"!w~!09|local Runtime = require('sigils.s
lot~">#')|~"N"Monitor~"N/pipe~">#~"N%ConcurrencyPool~"V/c~"B*~"Z%PeripheralCach~#`0~"B+')|~"!"~"`"function tankHasMatchingFluid(p~"\!, filter~#6$m~"D(s = {}
~":#h~"a#es = false~"9#tanks =~$M,.run(~#E$() return ~#9".~"U!() end)~#s%tankNumber~#<#for n~"1!, v in pairs(~"]!) do|assert(~"D" > 0 and~"S# % 1 ==~"4#type
(v.name) == 'string'~"=!~"8" ~!7e= '~"1$amount~"s%~"1%~"u$)|~#p'[#~#}(+ 1] =~#H#|end|table.sort~#~!~"I#)~$D!_,~#r$in i~$E&~"E$ do~&x$luid =~%w"[~"U"]|if~&k#
(~"@!) then|~&V)true~#F#in~%7!~'1*,~"{")~#n!end|~&T#~"e&,~'c+, ~$V)> 0~"X!~(k2getTransferOrders (origin, destination, missing~)c"s~)($, budget~)0$o~"c"~'j!~
%G$~"o"Slot in~,B$.iter~#,#~,<!~%R"if~#++[~"^&.~),"Id]~%L"~,@#.note(~#I", '~"_#')|e~*6&~"e"~"s" =~,0,.wrap~#N#~#+))~%4$~%r6~+A$, {}|if~#,*~)i%~"6(~+0"~)u"~&
.$'~$6"~#o#k~#'#ed~'F#s, occupied = pcall~(r!~-M,~%r$~#+"~-T&if ok~(g,~$./~#8+|if not~"7$~"a!~0\$~%|*~#`%and '~#9"ed' or 'empty'~-c!~&;"~&`2err~16!~2$-afety
').fault~&N0, 'read')|~'",invalidat~&*$~'(+~#U:~&s-~#f#~$:!~(S'nd|if~0~(~%o!~*-#dest~*+1~+/'~*09~"a$~*.Q~#G#~.T"~.z&~'C*~#;!~.9)~,:", {from=~%A&, to=~#S$~"w
#Name=~"*!~1E!}~.`&~"$,~.q$~"~"~"3){|~.?.=~.S.,|}| ~"!$~!09~!09~!09|local CacheMap = require('sigils.~";$')|~"L"Utils~"I/utils')||---An inventory slot on a 
peripheral in the network|---@class Slot~"/!field~"S#Id string CC~"f(ID~"K'~#*!number~"f!~",$o~#-"~"W&~#e"~$%!est to transfer `limit` items from~"\!`from`~#
$"to~"3"to~"1"~#~'T~"g#Order~#\'~"h!~#U!Origin~"X&~"@"to~">"Desitnatio~"C-~#Z!~$6$N~$=#f~#j#~$&'|~&N#func~"h!popBestPossible~#*!(p~".'sEmpty, ~"4)Full)|  re
turn table.remove~"]*Full, 1) or~"F7~#%#1)|end~&'!Check if two~$*! stacks can~"+" togeth~%O#param~"I!A~#*" First~"["detail~"H+B~"H#Second~"I-~$>#boolean can
S~#8!True~#Z!hey~#O!be~#R"ed~%a,canItems~"Y!(~#^!,~#="~%A'(|   ~#{".name ==~"D"~"."and~"A(bt~"@'bt~"?+durability == nil~"@)B~"@.|  ~%y&Get~)H!~){%orders nee
de~(q!~":%as many~(K#as~'g%~*C%|---o~)["~,^&~*K#desti~)U".|---This uses a "natural"~"F(~++"priority. That is, it trie~)p!mimic|---Minecraft's shift-click be
havior ~#V)GUIs~#H!~'e#~#w#Group~+a$g~"-!~$e(from~"U'~#n(~"Z"D~"2'~"_.to~(y(~#N$Info~)##I~#b%~)!" a~)1$~,]"cac~%j"~"d#filter~(g&F~"0+that accepts~&,!result~
-9!~#-$.getItemD~#4!()~*7(~.r)[]~$.%~"0!s Lis~"l!~('+~*A,get~"i)s (~%u",~%H(,~$v*,~$A#)|  ~"p"~)&#= {}|~"5%~-f. =~"i*:Get~"9!~"C!(~#4'~"{&should~#g$~"b0~"]!
WithMatching~,W!~$,%~#n&~5.!.reverse(~"y*) -- ~";# list s~'D#~/y$~"P,pop~&a"head~%q!he queue||  --~6k" of~*h-s~'G#lready have~,,#we~0J'with~"j"Keyed b~,R" ~
.>!+ NBT for fast lookup~&#2FullByItem =~8D%.new()||  while #~%n+> 0 do~.b!~'-$igin~3o!=~$}9|~"U-~#=#~&a-~)i'~"~&)~"_!-- Skip if~.""is e~(.!(could~%:"been~"
7!ied since w~&e"ed i~"j#if~#H(~!7e~1#"then~">!~#,!~#?&.remainder~2b!Size is only defined if we~/?!~0~*this~&b#before but ~#q!n't~1H'll~7r"~#C#~%e)~#8%=~#X;
~01!~%V+NumExist~*3$At~%^)~#2#~$u%~"m&> 0~$w(~$y!Build~/0" key~3)"~(l!identity (~(v'hash~%w"~$8&itemKey~$0%Item~5j".. '/' ..~.'$~";"bt or ''~#n%~#L!get~4R&~
*p"wher~'7!~*^&mor~*v$into~%f&~*D5 =~*X4:Get~8*!Key,~0)&(~$E&~89%~.FD~"Z' ~0W)~"9)~#-&item~#1(~#5'~9s.,~%g')~3{%.maxCount >~"0"coun~$z&    e~9;#~"!"~#2&end~
&,*start calculating how~8~"~/T#~'e!~&:#~?U%~&*2Des~%-!~&)!~?f-~?eD~"}%if~"z.~,\.~#I&d~"E#~%F!L~7'!~.U3~"=!~#R%~"}$~&?(~"r"n~+K-Des~"v1~+u/~#!.~#"-~%V$~#o$~
$&/-~#G3~"m(-- Respec~>."item's max~*s#size to~26"~%b%~+s'~(=%and~#W+>~"H1~&(+ ~$.-~"U/~"P'~@$!~#O)~#7,~.p+~$J#can I~0n-the~>$$~$T!?~"W)~/q/<=~#2+then -- if
 yes,~2<(e whol~C{#~%&!move o~#^* ~5`#insert(~;)", {from=~1J&, to=~'b,,~>A"~"G$~#h$}~-<,~$-/+~)04<~(70~$J'~B|+~6T"~0p"ill hol~.#"s, put it back~N#$~:]"~#`*~
$f+~Ih0~,b&~+D0~.o.  else~#t#no~&?+~&j*and add~A/#~5|#~'g$~J5$~>L+~&jm~#U)~&h-~#")~#L*, {~%U-~QM$~#?'.~"4$~3?*   ~&i!~"J(slot~"F.~8|.~(b,-~$()~"a+~$7+~&V*~"
.(~",&~"*$~"("~,l#~4t#~D^#~"5!~"3#{| ~D_/=~"4.,|}~#0$~!09    |local Runtime = require('sigils.slot~">#')|---Get the amount of items from~"9!origin~"6! stack
 that can be moved to the|---destinatio~"S(.|---@param~"p#S~"j"able ItemDetail of~#62~"`'dest~"^:~#F2~"c+ItemLimit~"g' l~"1!~"g>return number N~"')~%H%~%--.
 0 if~"x)full or un~"}!able.|~&l"func~"D!getA~&E!~$Z!able(~%J',~$u&~"+"~$=%)|  ~"k"isCompatible~$L!= (|   ~"[&.name ==~&F(~"4"and~"K,bt~"J-bt and  -- NBT mu
st match for~%?"ing~"i+durability == nil|  )||  if~#u.then~"`!~&$#math.min(~"p&maxC~)S!-~#''count,~#p)~"3#~%3-else~#%(0|  end|end||---Periodically yiel~*)!a
void "Too long without~"A"ing" errors when|---processing inventories~"X! a very large~(K$of slots (e.g. vaults)~'q$~#)!~$[!er = 0~"7(E~"m!= 5~"6$~(@%maybeY~
$'!()| ~"f,~"/)+ 1~&<"~"6)>~"F#~#&"~&F%~#Q-    os.queueEvent("~.C"_spread_~"R!")~"I$pull~"H;~&<(~.w$transfer orders need~.Q"~"_"~/04~&)#y throughout|---~,t-
~"H$~/$!|---This emulates~"s!~#+"ing behavio~&c!Minecraft. For instance,~%W!ou drag|---a~0Y#~-U%in your curs~"Y!to several~'Z#on a chest,~#C"~"a!is~1&!ivide
d evenly,~+p!each por~$6"s ad~%)#~$R,~#!!~$N!The remainde~,<!y~#[!~%H'slot~$y%~2#) Group O~"-"g~"-!to~&R&from~13+~#C$~"Z"D~"2'~"_.to~"]'~&H%Info~1p$~'&%d~2_
"an~'Q"~2'#cac~48"~"d#filter~*T&F~"0+~1n!accept~';"resul~5Y"~'i%ge~-j!~3s"(~6*!~2n$T~#|#Order[]~$.%~"0!s Lis~3]"~)X*~2N/~"i)s ~2N#~/+"~%6#,~$v*,~$A#,~&u#ing
Budge~2d'~*h#= {}~"4%destAllS~(Z!=~#"(~8T!s|~"J%~2,!ing~'7"~"Q$~#F):Get~"9!WithM~"P#Items~$%%~#g"~2C!for _~1U%lot in ipairs(~#//) do~-X!~/3&(~"h!~$C&~9$&~#[
/~&\'~#5&~.L"if~"])and~3/. > 0~/^&~5-!S~./"the capped~+q", no~.j"~"e"al~"8": a~9,&four~"j&over~"3! empty~,q#should place one~)h"per~"@!~#)"~"U!in #1.~"o#~$q
"to~(/$ =~5o&~5I/~'x+ or~$`.~%m#~#m!Find al~(&"~-d)~:^&~*r" this~#v!~#\)availableDes~'x"~(~$  ~'_%~7G!~']#~?F#.iter~7u!~)>$~'\%~'`2~&N$kip~0J&disconnected p
eripheral~6B$unloaded chunks~'i"~'m#~(>*slotC~"j$~9P"lot)~'m(~$X&~?K&~)':~"g%~"b1~?J&~"f3~"=!~"e'~"f'~>m#~#G#~;}!~#m,~%4!E~(l%~&r"lways~&y$~4:"(~1D"its~)]"~
#o( ~17".insert(~'6.~'%&~"W(~<+%~$Y*~@M% =~@?Y~$k)~"u&~,F+~$&Y~9a"~".2~",&~:#!~$F(numA~#$$~*<$#~#6.~"T#if~"Q/~$*--- Calc~9e! how many~DU$o try~;&!en~8%!~8>!
slot~"`%~-W#~-U#~%{"~-[$floor(~-s'/~#T.~*e)~"g,=~%z.~#,-1~%@)~#Z+~.h%T~/<(~#T&~"P&~-a/~3@#~%g.~-a)~-c4~$5!~#B0<~$:$ break~#y*~,x~~,xD~0|#ctual~%B(~&()~-J4~!
7e~-J3~"o-~3O%~+)+~,5U,~+r,~#r)~">,~&H/~"B)~./9~$16~#7+~#)0~.17~'[+if~#,,~.C1~.A)~<Q", {from=~9p&, to=~'9$,~10"=~"~*}~.a*~*r2~"60-~#i+~/:A~"(&~$Z#~@8#~?f#~"
5!~"3#{|~'a!~?g+~2,!~"4*,|~8,$~"!"|||local Monitor = {}~"3#histories = setmetatable({}, { __mode = 'k' })~"U#priority = { satisfied=2, reserv~","waiting=2, 
empty=1, idle=2, filtered=3, blocked=4, error=5, missing=6, moving=7 }~$+$function now()|return os.epoch and~"-%('utc') or math.floor(os.clock() * 1000)|end
~#!-sameRoute(row, pipe~#0%row~#+!row.from ==~"A!~"-"~":$to~"8%to~#&"~"~%~&5#.begin(factory, id~#,", unit~$n%Endpoint~&+$rows =~&g&[~"a#]|if not~"A"the~#m!s
~'=!;~"O/ =~"@"end~"z&~"5#[id]||if~#F,~$C!~%#0~$\%unit == 'package'~":!~"6%item'~#_"~"4"~"U&end~$&$~#$1or~"L&~!7e=~"_"then|~#y"{ from=~&2%, to~"."to~%X"=~%]
"total=0, last=0,|recent5=0, ~"+"60=0, devices={}, count=0 }|if ~%G#.pipe~%0!~'4$~%{&~"6"~%W!end~'I"~%k#stats~$\#current~$[%~";!or~")"~#"! ~!7e~"{'|~"\${~&v
"y=~%%%~$N!,~"Y!e='idle'~#n?|row.previous,~#U(~#c*~"y"s~$,!end~#J".dispatchedA~"B$.feedResult =~+w", nil~*l$~"g&~*>.finish(budget)~$x$~"/".outcome~(9!~"3#~$
q"~%y!~"2(~"&!~.p!~$j!~&('~#5.note~#3#~%B#~#:+ or~#H(~#5'~$5#~)C'~#l+or~0)%[~"{!] >~"2&~"M*]~&6"~"b+=~#U"~"7$~$B*~";"~$A'~.z+expir~*p#time)|while~.n"iv~%P"t
ime -~"4%.at >= 5000 do~'g!~*L#~'Y#~".$~"S(mount~"L!~"w!~"I"~";!next~#`!~#<&sixty~#=,~"5!~#>#60~#?-60~#@)60~"W*~#B&~"}"~"L"~"="~#D%~/t&~"F#~+|$.tail = nil~'
t'~'s-moved~'t%~#6"~'uS~"]" == 0~"?)~)"1'~5H#')~1E-~'`)~-&# or~#B*-- distribu~$4!~/"!er~"i#~&,!=~5E"max(~,$#row.a~$4!0)|~(4.~%R'~%C!~16#tail.a~19!~"x!~)`!~#
*"ev~-h"{ at=time~%I$~0N$~"l%~&?)~&g! =~"_#end~'0!~&Y#~"5!~(c0 or~"='~'^-~"?&~"q(~(3#~"I#~"2(+~#m#~*>7~"C/~)B.~"E)~3e!~%o"last~%y%~#A#otal~"Q%~%2$~&'"|~'q2~
:z"'~9{#~)N.~'B#~;%&{~'j!={~53%~5+1}}~-t3~5B"~'`!id~9G$d=row.~5]#~8N!~'u#d~8*%~#J!<131072~'l"d={sent=0,received~"+!fused=0}~%5!~"s',~"f%=d~",&+1~&v"~$@"~,:5
~#$!pt~%=$sourceId,destId,~,K$~+8%=~,N#~3W-~"1,~+R$~*L'~-%$~#'$~"0$~#."~-/-~#7#invalid = type(~#T#~!7e='number' or~'Y#<0~",&%1~!7e=0|if~"_%~5;.uncertain=tru
e~-c'dst=~&v'~#a"~,Y%ds~;V"~.|+~#*)dst.unknow~"}";~"M(~"=(nil~/[&==~/Y#dst.~':$~",'+1~"h)~;.#rc,~#q)~%d$),~Bq"if src~"y"src.sent,src.at=~"0$+~+"#~-i"~#5"~(f
",dst.at~#I#~"4"~"N%~9d3ne~2Y&~(4#itemId,neede~*M%~(;7~("/~'p3if ~"v"~%D$~09$need~BT&~"/"[~"e"]=~4`%lseif~(F"~#_#=~(F&and~"}#>0~"-'%1==~"0"~%}&~)}$~'x$~>$&~
#;!~,{!~#T"or {~,8"~#U*{~CZ#Item=~%6)=~"'"~.1"~<L4~-'#~F#%pipeId,offse~,5%~@3!assert~"I$~@##~"O"]~&C(~Ee/and~E|/~"]$~DO2~DN"~&0$~&"%~+=#ata=~Hj(~$+#~%,#~C!'
~"F)~C'$~"@"~%h"~.?&~C-&=~Bd!~"5'~&+%nil~"^#out={~$&"~"N!~%;%=~"'"~7_!,~2U$online~19#~1B#ject~1B"ows={}~#z%een,~&~#,time={},~%}$~"8#~$M"~+}#~"W"~:0!s=requir
e('sigils.slotRuntime').~"E"~3f,add(group)|for _,slot in~"t#~"<"~"j!s) do~0^$d=slot.periphI~IA&een~Ef!~FQ"~".#~/+!~4c%data~4\!~"1"age=~4_"d.a~,K"~;=%0~$h!-d
.at~J*!-1~#+$~$p#~#.% out.~%p#~"+&+1~=f%ge>~+T#age<~@="~"Y%~&B#~"+&~"Y&~#]$~0M#>~"V)~&o#~"-(~"Z#out~90"~"=!~"*!+~$!!~"/%>~#i!~'z"and #~"f!ows<16~7?$~4t!~)c%
ne~,M#~)B"~-""id]~#/!~KB!~"d%+1]={id=id~(k$~%;+,ageMs=age,|~8F!d~1t!~)H"~8P%d~1_%~"9$~3D#~$s$~"7"|~3~$d~4*$~)R$~.R!nee~%L"need~)T$Item~.e(~"A&~.s,~"$$add~.:
%~)$!~.;"~OA!]);~)X!~"@0to]~)j"id in pairs(data~)^!~)G1~)1$~:x'nil~".&~(t"~-U,~3!'~"1'~*1!~E_(~(E#~&T%~2Z$textutil~"c#~"?%~"8%.~XR!_json_arra~AD!~"G$~B:"~Wt
#u~604~(f!s(~?C#~1Y' =~Dz$~5t#~DV(~.#!~Wd(~A9(~?m#~"-(60~#A3snapsho~3,%~W7(~[.!ul~A`#~WE1~/T#~"$!~/Y(~3r!, ~'?" =~R/*,~"/%~"@"~"T#l~E6"{}~'e#~S#"~'k&~"\!~/L
'~Us$ =~#*#~(i'~#=$~(\%~XV2~WA;(~[,%(not~"K!from.fluid) ~!7e= ~8B!~XQ%~"8!')~5O&~L5'live~VF&~#Q#~Xw&~YV*~#>)~#5&~"/!~#(# or~Yd#~%z$lates~"o,~6-*~Uk&~"M#and~
"+#~W@"~VM$~"8&~60*~Rh!~"_%|if~"s%~$W!~"?$~W)(~?a(~Rd#~"T$and~",$~S"#~$9!dle'~=7#~"w"~L`-~2K$~'(!enabled == fals~Z>#~V6%dis~"@!'~=^$~&o$~>l$to~"R+~/j#~"Q%~"
9#=~I]%~%d%~KJ%~P1%~WO/~6.#~YC#AgeMs, ~Y>&~.p$~[E!~#p&~.~%~"8"~#V$~@:%~%~(|~"}5~PB(0~,<#-~%z%~Zy(),~"7%~#^'else~"~* = -~Id"~/9"sult~)f#{~\{#~"&!~_U/~)&(~Mb"
~40"~#")=~$05=~"+&,|~(J$S~#4!~(d"and~(n"~(9&nil~"L&F~"k&~"Q&(~"R"~Ht%~Zp%~$k'=='~5l#'~cS"~"/%~#&%held~#}*~9T"~"2(~:?$~%n$hel~KQ"~#g!ace~"bM~"U!~"c%starRank~
"fL~"X$~"i%~d%!~&V(la~,}"0, ~9T"~"=(~=Y.~[7(~=^%~dt&~"](~*r$~"}"~R"%~"C.6~Mn!0 ~94"~hb1~3#!~Xf"card deleted routes in the~2-! pass~5d%~)y#nd|~"3$~5D#| ~"!%~
!09~!09||||local R=require('sigils.slotRuntime')~"F#Cache~"J-Peripheral~"@!~"N%Pool~"M-concurrencyPool~"M%M~"J-pipeMonitor~"F%Rules~#m.tock~";!~#>&ack~"r.ac
kageTransport~"N%min,max,ceil,floor=math.~"8"th.max~")"~"B!~"*!~"G!~"`#function run(f,ids,state,~$O"t,owners,budget,target,valid,execute)|table.sort(ids~#]$
all,parts={},{}~#3,stop(reason)|for _,v in ipairs(~"Z!) do M.note(v.b,~"O# end|end~"s#enabled=#ids>=2~"m!i,id~"n'id~"l!~"Q#p=f~&L!s[id]|all[id]=p|if p.~"n$=
false then~#$%~"3"~#<&b=~$|"~%@!,p)|b.stats=M.begi~%X",p,'item')|~$9![i]={p=p,b=b,item=p~'R"Item,r=p.recipeRatio,order~%I!free=0}~$]!if not~#Z$~#g"retur~%^#
'waiting'~%2"~"O#~(U!~"~#s(all)~"Z/error~"X#~$J"lead=~#}"1].p~"6#dst=~'Y"(lead,f.groups,f.missing)~#:%.any(dst~+m!s~#80~"S#~#:)names,~"S!,gen,sizes,lis~(?$~
"#%~(,#s in R.iter~#0(~'B%id=s.p~,h!I~$y%~"E![id]~#X"~#7![#~"'!+1]=id;~"B%={}~#a!~)~"insert(~">%,~.2")~)('topology=lead.to..'/'..~"`"concat(~$J"','~*6"i~*62
~)H$,b=v.p,v.b|if ~+o"[ids[i]] or~'1'~+v!ateRoute(p~&H%) or|Pack.isApplicable(~"?$[p.from],dst,b~'k<if b~'9$Endpoint~'(=~&U)blocks~#A-~&d'if~&L#~&d&~&T#~#Y5
~#($k in ~%P"b.e~#b#~-l"gen[k]=~28!.getGeneration(k~"e"b.container,b.cappedFeed,b.g~"M%s=true,~"%!gen|b.~05#=~"(#|~'N%~")$~'O#~&]"..':'..~$Z"~"-#v.ite~"-&r~
,f$~17!.~"g$~!7e~"q%~$q"~">"next~1`"~"I%=1,~"J%~))&interval~))"~".$Ticks or 0~#3&~"<$~!7e=~"*$~#3(due~#2#~"r%nil,~"K%~#~)unknown~"`!~249v.~0F#.feedResult='~
"_#'~"u!~'G0~+M'now=os.clock(~.B!~#r% and now<~"2&~0=<~"J%=now+~/K!~%:/)/20~4k,live~#B"not ~'_#(~+**~39&~,v!d,g~)F&gen~*6$~0U%~.f!or~:%"~)K+id)~!7e=g~#!3~%>
'true~"0!~;:$tasks,failed~3Q!alse~$2,bad(k) ~9u-afety').fault(k,'read');~"o#tru~5](~9#&e~"p!~%$$~%2"~#~)~"U&d~+~#wrap(k)~#y$fixed=~-7"k]~'%!k:match('^basin_
%d+$~;#%n~,g&InventorySize(k,not~"o"~#S%n~0O$d~")$~#e(~$q";~#l-ok,a=pcall(Pool.run,d.list~"y%ok~"q$~1E!(a~"s5for~/Y!,x~'^&a~*T!~/r#>~#g!x.count>2147483647~"
q3~)]"izes[k]~5s"[k]=n,a~020~(j$~'g![#~"'!+1]=~&j$()~&l$~,]$~"D"==16~#C"parallel.waitForAll(unpack(~"J!));~"R"~6$#~"g)>0~"eD~:7(~(3/~3i0if ~)-"~:UA~)B%posit
ive(n)~*|%ype(n)=='number'~-x">0~"("<=~&>'~"2!%1==0~.e'~"}%query(k,method,n~)D$~*-,~$N#~)%1~(|0x~(|,~&i'if~"_0d[~#F"](~A." en~*H"ok~$(!~"S/x~6D)~1y3~<?/~7f%
v~5.#~7h(~$'"k,n~<O'~;\#~$j!>~)Z$~&nAx=~*"$[n]||if x~$2!x.name==~6C"~2a#t x.nb~9~"~%x$v.stack~"4"~&D$~&^$'getItemDetail',n~%7!~'h!d)~!7e='~=.!' or d~#2!~!7e
~#2$~"2"bt~&w$~(P%d.maxCount~-71~$K.~#b#=~"Y&~(S'key=~/w&create:item_vault~0%#~0@"~#M!il|v.~D&"[#~"*$+1]={from=s,limit=~.5#,~"f!=key,ingredient~$G#,~#Y"~#a#
}|v.~Ds!~"'"+~"a#~#m!~Gf*repair,fresh~Ht*irst~9k"rotate~G;$and 1 or~:a'~(`!off=0,~B9"-1~Bu'=(~"l!+off-1)%~B[$~%:$=~Br"i]~5N$={id=k,next=i~"O%,have={},sets=0
,room={},empty={}~%1"s={}~$&$~4!!~&8'~41)t.~"?"~"&!~Kc$~LA!~6e!~E9%n~+6'~5+$~8<$~*L'or~C.!d[n~*X<~"G$~6|!~*f1if (not~$$"~'q!<=9~(""~*}"~*j+a[~+0"]=(~"+%~;!"
~'B%~'6#oom=t.room~"H({};~"5*=room;~"2!#room+1]=n|else~+w#~#\"~#M%~$V"t.~&3![#~")#~"V!~.j%~-"!~"X"~,O'hole~(C"~%u!n=1,min(9~IY"~%q$~%+3~#>&~7`%~&+)~"}!~:j%~
"C#hol~>f#~#r7~$N&~%m"~$N$~#"*~%;+~6('~1A$j~1A3t.have[j]=a[~,3"~&Y"|t.~)l!max(~"+"~T<!(~"P%/v.r)~AD(list=~,1!~#39~0E#eficit~#!!0,~##"*v.r-~#"%~0L!~"G#~8($~#
%!~-="~$E!M.need~SQ!k,~.5#~"S#~#\#ist[#list+1]=~.-"~6P,clearNeeds(t~Tb=~#1$t.id~#4$0~Ti,~8L&ublish~"}%~(V#igh=0~%+8~"C"max(high~&!1~=g%~"c4~#o3~%w"high~%u+~
$)5offer(t,isR~&"!~$+$~'i!~"5$~)&!~&o" or ~Yj!hug~*|"~8+4v.cap=min(v.p.perC~L9$Limit,v.b.remaining~"w),~3/"~:m%~#I%~I|"~)G!in(~)E!~[5!(~#.!~%A'~$M/~1T!(~73"
not t.~1f"~+8$~,q%~7n"~%\!~7q$~#s!~7p$x~!7e=~=E#~7J(x~7A't.id~7D%0~T-"~#0&=x~GH)~"9&~#x0makePlan(wan~(O%plans,~%B%~3)'~+i:rem~&8#cap~'v#want~'v!(~'7+~(&#~1~
")~#=(,exist~#;#~.T#~-s#;~#]![j]=pla~Mo$~4^(~"[$~2O"~4d$rem==0 or~B()break~=)'take~$$!rem~1\!~92#~6Y"(n))-~1W"t.id][n]~3v"~<O"ake~D(%lan[#plan~:Q!slot=n,amo
unt=take};rem=rem-tak~L$&if ~77#~%)!~$/%and rem~#!$~At'~&K%[j]=rem~L[)cursor=~9M$~'=%assign(~<7!~.j"~&~>~#+(~&R'~&.!s[j]|while~#h#~)J$~%r#~"i%n=~#6![~#["];~
KM%~N{2~$$#~"'"~;X%~&M)~&I-~&3`~&/+~&".~Pb*~+>'~$Y&~+='base={};~%o"p~%o(lan~0j"bas~5k!#p~#D$~&M#~7<#~F&*~"X!~Ig+or~#w%~'o,~47%ree=~=E1~#(%~&S%c=~%Y$;~Jm2~#@
#c~%!$free[#~Aa!1]={n=n,c=c~L]*~#C!=~)T.~i#'free~I@&a,b)~"I$a.c>b.c or a.c==b.c~&G!a.n<b.~"i!~'H!~#K!1].c==~#V&].c~#8-~&88~Ve!=#p,~&A#+1,~Bi! p[i]=ni~Z=!~-P
'used,step~dS!~X&-solve(j,r~E$"rt)|~"M"~"&!+1~Yb"eps>2048~(X3~/!&~=_$j==#~,!!~"R)~=^%~Aw$~#?"+1~1o&[j+1],1~;q(prev~YB"=~#d!,~%>!~?.(~%T!i~?*%used[i~VO"x.c~!
7e=prev~#]"prev=x.c~l8%~-<$;~,7/~i<"j]~,>#x.c)|~"|#~?m!;p[#p~,1&x.~,3*~%A!~%e&~,:!,i+1~*b*~$x%~"z$nil~"y!~"*!~&'A~,_+~BK"~)h(<=32~&C%~#U"~%y(~%w!~,;3else~+y
%~/~!~-G$i=~"|!,~(l$~0="#~"'!~Vf!~&="~*0"~0.$1;~-W&~2&"~#:4~9x)~"8!=~7{%sets~9{%~"T"~1w+~:&'lo,hi=0~JC!~2L#lo<hi~2L7~>o!(lo+hi)/2~-~!~#>%n~#t#lo=n else hi=n
-1~#x%~<8!lo~3%$~.Y(~$++lo~<F&~0+)~Us,~B))~;O$~+Q)sets<~N)!~$w&~#5"~Ag*~"]$~(b%~6,>b,n=v.b~9$#cap~%P!~;*?~Lr"~-*#~"l"moved=0;b.~QD!Feed=t.id~RO,depo~RJ%~3"&
~W!$egment~/y,[j~N-%~#*!>=~3S#~;?&~\0/~%b;~OO#~,K"min(n-~"}!~#G$.~";");b.deviceLeft,b.~tY"Slot=~"B"~"Q%~XA!~Zd$=~zO#(~T\$,~Dy"~[e%elta~Hx#~"h"-~#+();~%X"~"&
!+~"M!~I+"lta~5%$~Ti)-~";!;~K.&~"*%~"^";~T4&=t~"'!~q@&uncerta~71$~k_)~/j"~)6>~cy*~)rJ~$](~$A$~'%&~##'~Ez>~%6!~Ez+end|~*^7~^+'~(f(~Lh"~eQ$~$C!~I$#true~t~;~tM
'~"t(~Nc!~"s0~$s!~"tF~KQ4finish(v.b~$b&~"o#{run=run}| ~"!~~!09||||local R=require('sigils.slotRuntime')~"F#Policy~"K.tock~"<"~"K'ol~"I-concurrencyPool~"M%S=
{}~"+#draining,revision,unresolved~"C#state,reason,path,epoch,start,active,owner,locks,ledger~"r!ew,cache|-- A read failure never owns a write receipt. Keep
 one probe per bound group.~#[#~"=!s,releaseReady,round~#=#Id={},false,0,0~"V#commitP~"\!~#Y!n offer is valid only until the next fault, sync, ~#!" or~"m#~#
S$ticket,webBusy,wakeAudit,sequence=nil~#S#~#Y#~"Z#function in~#F!ate()~"p#=nil;~"b%~")$+1 end|~"Y%S.resync()| ~"f)|  if~#u$and~"+#.web then~'*%view=~"=#old
,nil~#%!en~'T$~#/%expireR~"L!~#$:and os.clock()>~#"$~"a"s~#C"~#}&~#24~&I!~#+$~)A$ or ~%q#~"h"return~"d!~"I!~$=!=='~#6"'~"E!|  ~#p;~"/#data~"w)'confirm'~###e
lse~#''audit' or (~#:%unning'~"w!next(~*P!))~#L)~+B&~#1*~#x$~#0"~$5)~#.'~+i"~$I!ad~#,'~*L"~#-#~"t'try~"s&~#-+| ~&(4rese~*c#~(L-;~)u%=~)b!| ~+kK~"4$+1~#=0not
e(message)|  pcall(~"?$() ~"P"log~/Y-logging').LOGGER;log:info~"p%~"2!flush~(h")~#D0stop(why)~/d*~*a#'halt',why,nil;~%Y#~$@!~%T!~%P-ad(p~1'$f=assert(fs.open
(p,'r'));~"?"ok,s=~$U#.readAll);f.close();~"]#ok)~#:$s~$%!~#7,checked(s)~";$n=0|for i=1,#s do n=(n*131+s:byte(i))%2147483647~$/!~#&$..string.format(':%08x',
n~%E"-- L1 stores sorted, length-prefixed names, not installation-specific bit positions~0]$~(b!Name~'6-atlas').allows~0R-mage(tag)| ~'{#keys={}|  for~#Q! i
n pairs(~4E") do ~%i#~#;%(name));keys[#keys+1]=~"_!~+("table.sort(keys~#3&items={'L1',tag~#<$_,~#>$i~#?"~"V! do~"Q"[#~"'!+1]=#name..':'..~#3'~&>#~'.$~#B"con
cat(~"\!)~)d1decode(~#c'body=s:sub(1,-10)| ~$c$~"}$body)==s~-~!body:match('^L1[OCU]'),'~-3#~"v#transport marker'~#3&pos,ids=4,~&0!while pos<=#body do~.^!~)@
#,nextPos=~#:!sub(pos,pos+3)~#I%([1-9]%d*):()~#-!  n=tonumber(n~*d%n~0'"<=256~02%Pos~$#&~%i!~)E"~"i#pos=pos+~"K#-1~#a(ame~#\.n-1~"["~#8#~&k!==~#?"~(@+~#H"ot
 ids[name]~#N&devic~'o!~%K' ~"J&=true;~#b%~1g#~'f%~#Z%3,3),id~-<"~8G'verifyLocalM~##!(s)~"]$~.8"~'y",s~6k"~//-me~%f!id~(<!~+$.id~)b"~+,"~#w'~3T4persist~,("|
|~5N*and tag=='O~7@"~".!'U~4^"~08$~06$~2k%~<:$mp=path..'.tmp'~0i#s=~-<'~&X$s<=6553~'m#ot fs.exists(tmp)~1f5tmp,'w~1h&good~1h%~?g!,s~1h'~#2$goo~$B"~2g!tmp)==
s)|if~#:'path~7A#fs.delete~"5#~&~!s.move~#D!~"6!~*"$~3\"ath~"t"~4r!if~$9!ok~"p"print('[SIGILS] Cannot ~'h"~,>-;~5@!ped. Check free space.'~3t&top('~)E$~3*(t
rue~'E0arm()|~9!*~:M'~68! or~=>&~:3(~6A&~'z&~9F#~$Q#~(F$'O'~:n*~"[&~3?,PeripheralCache').~@})~EO"~E[%~8/&~EU"~85#~@"&,{},~=S%,nil,{},nil~$}<resources(f,id~(
h$p=f.pipes[id];~$I$~@.-~"M"a,b=f.~F.!s[p.from],~"1'to]~%.$a or~")!~C)#~"l-row=~Gg![p~"U!ro~@l#ow.a==a~JC!~2k"row.b==b~"3#~"p(row.ids~"x'id~6a!~5C"g~5@'{a,b
}) do~"<#s in R.b~%m!(g~"}"~5a"ds[s.p~&_!Id~."+~#v$={a~#g$,b~#^$~3s!ids}~)N$~0*$~;E,ollect(f~&/$extra~(V#~;L!d,p~/Z&~&K#~$!!if p.enabled~!7e~"R"~Bq"for k~"T
&~'9+ or {~$c"~,F%~:T8(k)~,U%~0s#k]~&#"~"/%~2x"~#}"~%*)~"$$~'?$xtra~>3"~2w(beforeRe~="!()|path~<.-util~#X!bsolutePathTo('~-e%-v1'~/\%~0`*~1E(),'pend~,e!~8`.
~$M#~0#1~)H& -- missing is already~O-!-~1)!~'2$tag,bits=~:w#~09&~#-!~3_"C~I!#~%U"={};~5/%bits~$8%~.*(,'u~'D! to revoke old clea~7G'~&'$~%r'~"e#enceFailed~/p
'~L|$op('~"H'~0k#~"i+boot(f,recovered~0g,~S48~)<"~.k!~)x"~'<X~0')~Si=~0[!~Jk$,'un~%9!'~Hr#{}~"##~0J"~,X"=setmeta~@/!({},{__mode='k'}~,,$ok,~"j!~8:.~(~>~"d$s
=~(d,~7.%~"/"or nil~(H+~&g!~(."~([,s)~4C(~(Z"U'~0a!~&_$ or tag~!7e~(s%~;x&~(i!~'E"lse ~My#'~*)#~:u"~.x'~"v)~;M&~"w$~)S/~71*~"N$~:s$~"m%~8p8T~,7+~NK$. Preser
ve files;~D}" disk~8b:if~*v#~,h(~8X!~"?$~QH+|~$}$unknown'|~:P,Un~Rt#ed~.,"fer. ~#}&isolated.')~$r$~*G"~%%"~"~"~$s#ing'~"E.~+j'~)o!(~A5%~"/!~X/,enter(f,~Q6!~
%a%~,x'~8N'~$Z$~V70or~"U"~!7e~Ti'or ~+W" or~#@"~!7e=~#*!~:u3~(#!~Ra&~'I!~\0((f~;Q5ound=~"&!+1|~#7"~3a!~M<$=~`9".~.:$~5e%~#7"~"5"==v~$X2~"A%v~,W&~4g"~,W"~*+#
,~*+"~)*(~#M#~#l!~(V*rost~(V(~"p!~*"%~>+.~"j0~%A)v~!7e~$I5~"b@~=`,~'n'leave(ok~'i7~#F#~$_#and~'X%~@y"~31'schedul~$`%~1?!={};~#b(~#E,clear()~ZC%~"q"~"[$~6Q!~
3w,ind~:7!s,interval~)mC~)V0~?9!~)Z%~A7&-~Ah!+1e-9<(~#*$ or 0)/20~)<3~2##cope~>o&entry~>s'~JP#~?<%=type(~"F!)=='~3d!~/|"~"4!~'4!I~1b!~"0!~B+1~Tl'~BZ,~$~#key
s~$F7p.~$H$Tick~"J!~$M8~>W+~TL$|if ~6Y![k]~%c$~>(&o~h/!~>4'~"w-~%@!~>D$~:*&~#/*~"E!~Ay!~"n$=~"3!~){<~?e!ed(a,b~'z@~,H%~bA/~'{#~e7!~#F!a]~!7e=nil~"2)==~"*"b]
~,q%~%""a~"1,b]~#n,~iQ!(a~^C!~#p,~)C*~FX2~(o"~#L$~"`%~%-!~,R-~In(~D_#irst=not~do(~*r(~,p"and (why=~5>&~#`$~4V"~1t%~4c!why~#3!~mv!later uncertain~ml#o~6[! s~
VX"as~mf!manently supersedes a~nY$ul~lG%eligible=~#U"~el&~g/2ot b~(H5~i$"~)Z%an~Z4!~"-!~!7e~([#~$?!~#6%~)S&~27$~":#~h-$~L"$~4u![~"c!~*7"~X|"~"7(={~4{',due~M
g'+0.5,delay=0.5}~Wi%~*U5~#y$~*U'e~gE(~#6$nil~"gA~*Q%~$7!~MG#~)V$~HF*if ~'h+~&!$~WK+~35.~?N)rue|~5^%U~E:#if~)5"~9Z!~#(*~%\#~'`"~h,#=~=}'~;~$: '..why..' at '
..a..(~&a%and '. Automatic~>7"s ~LD#.~){!'.~\5!~=E"~i:%~j:*~FB/snapshot()|~q?+~6R9~`<$ids=0,~3E#~&X'~o*%~n/&~pV,~p4&~p?(old~"V%~D7"~1V" or~''"~*E!n=n+1;~^c!
]=k~$8!~eJ'ids);~i8"n,13,-1~Q>$i~(K!~S2(eport=~-/"~W\(~+u)~p-;~(:0~%7#~"~!'auto_~"\"~]c'ut={~#1"~I$(=~"U",count=n,~aE"~R`!,inflight=Pool.getStats().~1""~|4$
act=~u$$if act~,p+~x0"~_@#~x<"~K"4randomS~l0!(16)..to~l>"(~xb$~;W"  out.control,out.~"z#act,~"+"~Q|(ou~"/"~Tg+quiet~2?%p~$M,~>-$~3Z'and p~$e#==0~"0#queued==
0~S#"~*!'isD~C_#~D\&~Cq%==~6@&~"T'~"@!~N_'~,~"~of$200~(L!f~$"$~721;os.sleep(0.05~%:"~"p%~@N.~>w.~as"~=t7~#@$or~5T(~:24~(e!~/C"~#;$~/5%C~/5#~rU-scan~1*",expe
cte~]I%C~(/-~_<-~t&$ut,gens=~P:!~Yg#~5!0~dk#en=C.getGener~r2!(id);gen~>L!=gen~"K#d~eY$~[x"eral.wrap(id~e\%row~]!!~.z#eed=~$/$~?f"~"-#[id~9^"e~"9#need.tan~F`
$~#,"~@P!~"8"s)=='~%1$~F_&~"a*slot~-F%(d.getPackag~;B!~"0!Addres~F<%~#*)list~#))~P9"~"="size~#F/~e1,dd(field,v)~$r![#row~rn!~"7!~vr-%q',~,i%v~Q'#add('g',gen
~<A%~u`%tems(t,n,fluid~TZ%~#i!~$#!~C^")~'F",v~'G&t~^D(~"P!i)=='~q)"~$Q"i%1~,\$i>~"(#<~oy#~"R!v~tn!)=='~#v"~"W"~"6"~!7e=''~#r$x=~#a!~">#amoun~7/!v.~0x!~#H)x~
#H,x~#H&x~#H#(v.nbt=~3D!or~#N%b~$V!~#M#))~%@!(~#<&'~5D"'i')..i~vs#x~"(#~&2/~$B#,~"z!~"b"+'..~"/"or '-~\`'~$'#~($"~(M"~)8!~(X%~(h4~Qc!~"V"~;J$~}8!~(Q"~}}&n~$
`#n~$s&~Yk!~*%!~.P#~*(&or n>=~"0%));~(3!s',n);~(""~#7"(),n~*q%~#v$~#K!~"F$~"3!(),~~G&,tru~3n#~"U!~$2&~$'(a=~":(~$-&~&V!a~&R(~#^"a',a~"u*~%9$~aE"~"u!h~"u"~":
#~1D"h~Fq"~"F!~"j!p',~f,3p~"X"~#V#').~\Z!h~$5"))|~$X"(h~"I$ or h)~%/$~$f&)~[n"~#0!empty'~$x'~'Y'~0J/==gen);~;7'rows);out~0`!~}X)rows,';~(T#~1^5~.s$~"d#~'g!~
1S%~1q0~\w)~2f$~3k"-- Retry~FV!~l8!a separate parallel task. There are no~GY$r replay calls here~G8$~kq&urrentGroup(f,~4k"p)~;)"~DH)~!7e=p~Y}4~ZJ(~?X#~*7#~[
O"~6V2~E6"~5,2~|I!~H/$id~H#%or (f.~i($and ~".%[id]~7c4~|{+~rx4stillSame~$n&,proof~$t#~Ho#of~$C$~%D3 or~"H".reg~!7e=~$w"~Sh"~"7"~S^!~!7e~Sg$~"8&~sA"~!7e~s\%~
":&dist~!7e=~"("ribution~"?'re~Z8=~$y/~9sE~&T@~)j/~!7e=~$;#en~*=!or ~9T(is~d'!n~8(&~"=0~*U"~'"J~P!!~Q7! inventory must~'-" expose eve~+0!ferenced slot. Neve
r accept a~0{"/~4A"substit~&'!~*|-~;8$For~'W$)~%l%~"=$={}~%T#~v|#~t|$~'<"~%X%~82"~3$!~w'3~"G!~#!$id=~$!!~w5$~"=#if~T<"~&'!~P,%~"W&m~=>%~&I${};~"3(=m~"R+rang
e=~#I#.run~yg"~"1([i]~"U%if g.~%B"~&k!m~4I!~OD#~PF"~"!$m~"c!=math.max(~"0" or 1~$l!~"/'~#G!~It"ange[3~#}!1)~"n%~'a"~"*(~'y/~$L$~ye1heck~/p2~,m8~+<:ref={~+f!
~,o$,~'@"~,e%,dist~,[,,re~g46,reg~-x%}~$A!f.data,re~+L!=~Dd/~)0(~$:'~/Z0re~i-5~$;$prior=p.~S4!~2z$ior~T"#~0P0ior~"v"~&D!~[i#am~il#~*0%~6*1~ii!~$H"~2["~"o!~"
0%~f=#am~g^$break~eR%~*F$am~^[#~b3&~"h"at<=3~*\(ref.at~XR';p~9[!y=ref;~$[#=nil;~l[(~}h"~.Q(~(r.~"x.~"l"~"x"~YV%;p.due=~"P"+0.5~"w)~KF+retryReads(~4;$~6{J~Re
)~Ui,~&T$du~g.!~&O"~'!#~&T&~"^$~2]&~1{!~%<"~@L&~hf&p.~\B!~!7e~\I"~S~"~$|&>=~$e!~#O"due[#due+1]={~#<#~jZ!~\a)i,row~hc'du~40)~$vC~$b.~):%~#;"=row[1],row[2~/O"
~;),==p~(9(~pe%readable~ph$~.(%,~.()~%F'ok~c"'~"\!~1p*~(v(~)0$~","~`!+~(G#~(O%~0n"in(4,~"3#*2~#>$~0;*~#N!i%8==~jL#~R`&~Uw$~\C/watch~(z"while~_,+~&?#~"k%~YT-
0.25~kf!.5~#Y"~]++   ~*)/~#K$-- C~v6! only before a fresh ~qU% pass, after al~R2!standing~z$%s settle.|~w+(=~$P$~+D%~T^(~084~-C)~Ue"~2h&sumed=0~+3F~+/$~(W0~
:Y!~(T#~1-%~(S&,~"\#~(['~tq#~;4"~0",~"N"~0$!2~(n*~1R6~>:=.~k['id~T|!~BZ"~_v%~)u%~fa,;~%5$~"(#+1~)J$~8l(~*NE0.5~8G7~3_!~#1"~*4$~'&/~ml)~'\%~Z1(~a<6~`l!~$Y&--
 ~@%!rve~"M!~fd! pipe timer~;q"~8<( cursors. ~%b! g~AR%s were~#`'d per ~al".| ~y(%~h,.[SIGILS] Re~.c!ed '..~$o#..'~nJ"~9s!(s). S~+*"ing from~+@$tock.'~g}<~B
1.~<3,recoverOnce(~~w&~+E0'busy~dg"~3j$~0m"ollect,~:.$~|Z"roster'~ar%~=P&~<C+~"/"~<K$~g#%~<<.~<:"~L+3()~v2,~iI#~mA3not~4,&~"1$~41"|~cF!~>4!~I&%~AW!~#t"~I!&~
j(#=~#l4~]8%xt(~j7"~<>#~-f%~*y"~-f#can,~"G#~%g$o~^F#~&*$unavail~|o"end|~cX'5~"V%~$w%~"]*reconfigure~iX)readOK,secon~/7%~#O/~"H"~#S;~.q",value~F|'irs~\p"if ~
#+"~>I"~"H"~"s+s~]V"~3Z%~(^'~$?E~)VEarm~"@$~*z"~+s&~r*&~1F"~`m#~=]-~*q!(f~))$~7u"1|~6j'~({J~eB%~6Q!=~+t2~"<!~Si(~qI&~"i%~;h,~n[%try~j0%~9U"4~Bp#wakeAudi~]e"
~"i)~B^%~j<(2~j<#~"X%~6I#~:`+8~#)#2~^u&-- Keyboar~$g"website us~'[!~CZ"pair of physi~);$s. No~8V% is~WH#ed~NA-~'c!cile(f,key,linked~3,#~?"(~&O$~;;"or ~u),~&
a.~9?/,'NotI~x##~(O"~#,!key=='x~}}+~up.~7n%~s5$view~Ib#.old,nil;~59(~E]+~#3+~dQ#~*9(~"0$~$m"~$&"~o|%;~o,*~"o&~;x9,'B~+#%~4r$~/3"~#H$~"7%v~$0#~"v"~{j"~$X%~CP
'~%z'~&0"~p,/~7n'~&2D~#&&~'".~4P2~36%~4W(,'SafetyCheckFail~#$(v={old~w~%~Ng7~;j!~"I"~#Q*~{%+,~;l$~P,Oweb=~'5"~d4!,~BP"s~<:(90}~##!~P6$~P?%~=4#~(w)~)C$,v|~=L
"~(X"~!7e='c~}\&~!7e~)j&~&T#v~")%~NU!~&W3~B!!~*f%~=/*~5Y%data~4)#~C/%~A."~@P,v.~d0-~qT!~`R8~Fd$~;*%~Rs!~"j#~Ru+~#"$~Ei#~My,~$f&~"+"~!7e=v~$\0Stal~Fi#~*s+~.|
&ject(why)~&5*v~-)9~#""why~,;&~/K(~y!+(~-'#~-6*()~"="v.web~ND-v.~(;#~E6#~py!~a>:~"C!~bT.v~bP1v~bL3~-H%~$N#~%'#~%Q)~J($~MJ(~&&(~"T$Un~MY$~7H#~.R0~)D"=data~"0
!~85#~,t!~3}&~AQ!, ~(I$~Bl"~=\"~Wo"~,L". C ~9\!rms~4$%i~CX!; X cancels.~$&!~A}*~Qu(k,~jw!~)x$data~W}$~Wi!k]~!7e=~p6#~%,-ockChanged~$X"~"w(~"u&~"s(~##"[k]~uE
"~"wI~qW#rmed=~;_!~DX%~"4!~u*"~;](~EO"~u}"Marker failure. Stopped~%$"~'$#~"g"~+-0~1D4~XA7key~87"~###webBus~Md"~f^1~P},~.a%wh~<O"~9-'~#w'~Mn#why~!7e=~4/*~>c(
N~<}!~$u!: '..~|\%why~.d%~pn$k~a|(ields={typ~^"",reqId~"+"a~$Q!~","ticket~"C$~#p#~"H"}~T>)eb(f,q~;3'~$^-~(,+q~()$not~#R#[k~^l#~&P*I~.v"A~#.!~&L!~('*~#s$q.~"
)",offer~Mf$q.type~!7e=~'9#~"f$~|W$q.~$^!)~!7e~~(&or #~"7#<1~".(>96~VI"~/y"~%"" or q.~","~!7e=~"4&~\L$on~".$~00$~"d$(a~!7e=~"B#~0S$(a=='~,W"~7V"~$?#='~-)#'~
9{2~2f/if~"n#~"Y#~"o!q~D3!~&m"~!7e~&n!~1_"a~!7e~"I9nil~#91~&B.~#;"a~?9!try~)="~;M"~6y*~;^0~#$!~C,&~jk,~ma"~WG1~`V0~"0"~1I& ~c+.~42&~e<)~7N+~0Y)-- Finis~wV!~
I>$~Zm$ing cycle~[/$starting either~2M&~R[!.| ~-W$~gY$~7F,u~9l$~%\%~'."~XZ'~G3$40~$m#~7!'~G,?0~G,#~_6+~7v(~)m4~)_$~(~C~6Y'~/Q&({~(d#='c',~*+"='x'~>*&'})[a]~
-p(~,q'good,~0J#~=,"run~`\!~%^#~]f$~'k#goo~Dz%resync~:b,~2W6~]%"~"]!~VN!'Web s~"N!~0z!a~0n-,why~0r!~"2#S~rE' ~!09    |{|  "server": "ws://127.0.0.1:3286",| 
 "nativeSlotRanges": true~"<!starFair": fals~"5"depotPace~"6)basinBatch~"7)logLevel": 1~"1!minCycleInterval": 0.025|}| ~"!g~!0d||local Items = require('sigi
ls.itemRuleValidation')~"S#Codec = {}~"1#GROUP_LIMIT, FACTORY~"/$MAX_SLOT = 65536, 131072, 2147483647|~"h#function array(value)|assert(type~"3# == 'table' a
nd not (textutils~"3!~"I! == ~"7%.json_null), 'expected~#-"~$?%n = #~"\!~"1#count = 0|for k in pairs~#L$do~#b)k~#^"number~#_"k >= 1~"+#<= n~"+#% 1 == 0, 'in
vali~#N# key')|~#;$~"("+ 1|end~#.$~"=#= n, 'sparse~$-%return n~"P!~%_,object~%`X|~"J"~%a3 or~&#0empty_~"F!~#i!)~&+)~#W"')~%i5 ~%i/string'~%D'~"g"~%E" end~$e
1cop~(E#, skip~'C$out~)`"~#F!, v~#I0if k ~!7e=~"Y! then out[k] = v end~#8!~&(#out~#C2heckId(id~&(*id~$<)~&&!id ~!7e= '~$I(peripheral id')~#%6N~(o!(n~#(*n~).
.n~).&n <=~,%&~"2"~)5/slot ~"c#~#D7Slot(slot)|~(c#~"-"~$f$slot.~$4"Id)|if~"y!.~"~!~!7e= nil~%j"~$3(~"B%~',6encode~"J!s, remaining~,V(~-u"~"B!~%%%~$`!~/#'~$u
&~"c%, 'too many~#m!s'~#x!n~%&!~#n"~'G#~.E+~*97 or {}, 0~$4!~#e"runs~(y&_,~%w"in i~(}"~#{" do~%Q"~%n'~"`"extended = false~)b"ey~)a&~%H"do|if~"9!~!7e= '~&2$~
.n#~"6#slot'~$@"~"w'true; break~&0%~#>"id,~'e# =~&x"~"x$~$+"~&e!~"L#prev =~$S![#runs]|if~#)&then|~"=& + 1] = { raw~/s!p~&l") }|elseif~.g!~#@#~"^5id~"P&~#D!a
nd~")![1] == id~"2&3]~",)+~*<"~#$(~";$~"6$~"z!~#:3~$~$~%(%}~%?!~-K'runs,~1Y$~.s.untRuns(~"G"~)i-limit = math.min(~)H'~)h'~*#%~*7"runs) <=~"_"~)r(runs~5@%tot
al~5/%_, run~)"'~"f"~54+ru~.(#~34"~-Y'run~*m"run.raw~,e(~+d%ext~"c&raw~.h#~"7#,~"4"~">!nil, 'ambiguous~'l!~#%"~*R&~#,#)~&J"~$9"size~-&%ru~0)&~"9"= 1 or~"F#=
 3~$%* length~#'$Id(run[1]~/%"~"T$~$7"~.|(run[2]);~/3)run[3]~#B%~"D"~.6!~"9!, 'reversed range')|~&:$~"("+ ~"d# -~"T!2]~19"end~"J-1~&N%~"1!~'F0~/:$~)+'~"M!~0
o2xpan~$c!s~'y$~"`!~.})~'z3~'N'~%0!~"Y![#~"`"~*m#~,_!~&h)~,`#~%-#~"Y5{~5V#Id~-~"[1]~,q#~#X!i~"6#2]~#a![3] do~#}"~"i>~15#= i }~/_%~%5'~"`!~%5"~%/%~@V!.~4&"Sl
ot~1j$~"T${~2<$~4I*~,1(~-K#~"t,de~"t&token~6=%~".#~+'(~"3"~+)"uns~+*'~":!,~"7#~+-'~7e(s ~"F!~>|$~.J!~"2!.~.P"~.#)~$=#~'l#~"G&~8D7Factory(f~"("~$-%~"0%if ~",
#.distributions~8B)~"U*~"I*~8I"~)&#~5?#~)&#{ 'machines', 'group~"*!pip~"3"miss~>R#avail~@I"}~=W!~#7*[key]~>c7heckEntity(id,~@T"~$R%~Aa*~=@$~E"&.id~42", '~#2
# id mismatch'~"[%~"N"nicknam~.L!ni~Af!~BW&~">%~@w4~"@$~Ab#_, field~%>*x', 'y~$o#~;`'~#%![~"Q!]~;`&~#J&~>r5~4L!abs(n) <~"."huge)~#['coordinate~.d#~%o5Refere
nces(f, fromJSON~B_%wner~.h'id, ~'R#~;(&f.~'e$~;o&~&h'~"=#)|~31"~"/#.~(/"~%?%~"/!I~%A(~"I+~5k'f~"4#[~"U#~9<"not~#r#~"8%~)%& or multiply~"F!d~#4"')|~"T+~<[#~
%<%~$[$~"@!~$Y(~#Z'~$W,~";!~(V%~###i~#R!un~#@*if~"+".autoFull~!7e=~7[%~*##~"@*~%8"~0s",~2{!~#S"~"F+~#Y%Id(~"M");~EG*;~(`$<=~B@-ot~#X#fluid,'bad ~"{$~(>'~"b#
~"K'~*x,~";'~)W"boolean~*v(~"Y"flag~E}$~(j#StockRules,~);"~A#!~Qp,s~"F%'),~)7(pip~)4)~.c!~&X1pipe~*#$from, to = ~(T%pipe.from],~"5+to~,0%from~D{"o~"'!~"1!~$
z&tr~N@#(to~"6+~J8(ipe endpoin~8u!~"}#~#/!mod~.a(~"4)'natural'~":.spread~"9/container~K\)ipe mode~#?+filter~'*,~";'~0!4~"q!~"C"~"s+enable~'~-~"<(~(!5~%/#~"a
"~((#~F'#,~0[!~"f!priority~'-".~<c!~#E%~0h-p~0h.p~M?%~"/#>= -100~"/$<= 1000~&k)~#6#~$Q&~1tA~NK&~Nw&~"+$~Nw'~#,(~$3!~$\%ok, reason =~*k'.~"L!ateRout~%c"~)S&,
~9v"~+/#~2@(~>"#ok~JU#rror('I~&&(' .. id .. ':~"."~#B"~7F&~$e#~#P'recipe~+a&~9e"~9_6~BZ%~,j+~"Q(~,q#~$N%~:z%~$C*)~-t"~N5$e~N4({ f.~9e%, f.~2x$~6~"~-i$flag~N
''e~N&!~W1$~9;)~'1!flag~)P6~Tw&~)N"~@J)~JX.firs~H%"~K)'[2]~(B!~C.$an~Fl!.raw~S2#or 0~O#'~"o%byF~"q!a, b)~R!$~#&"a) <~"+#b~#X"~8F0O~4[!hip~2%"~E)%index~E))~5
a+~5_'~EJ1~2t"~GY!~"F"~Q!$~DQ&or~$J%~D%$~3o0or~%<' >~WX"tem~WU( ~?3$~N'&s~Dc!ndex[id~Q[!not~"8"~*=!~"B#{};~"F& =~"7"~%4!ist[#~"/!~En#ru~OW"~(l'~"?!~$x%~"h!~
H%$~"["> 1~*2"~M|!.sort(list,~&c$~#s%a~#Q!-1~%U2lis~U;"~4,$~$v(last, 'overlapping~%""~9b"hip')|~#"#~H6#~%Z)~$9%~)E6~<[#Map~<f$s,~GR"~R#'resul~_$'~>@1~>>)~"X
"m~Jv$~>=%m~/4#~"9+~>G%if~#?%~*]!#~"Q&~0l$~Z5D~&F"~#3'~"K6~Jq#sult~'w#m~UF)~":!~Ac1pip~%B!~0*!~%?B~:H*~:F&if~5,"~js$s~WU#ipe~%4$~:Y"~"F+=~k_".~"B%~"<&~#S(~Y
*$~6@!erC~8i$L~W)!~1q#~92$rotate~"6,skipOfflin~";'~#Q"~2x"I~0_!~"i)~"8!Ratio~2w)~$;/~&,-pip~BH"~&//~&1-~3S(Map(~KL*~&77~Dx!~&4"~4j*~`?!~)['~g6"~#s!d)|out.me
mb~Fh*, m~,O'd~"B$~Kx"~"R&[i~SB%m~1`"if d~&`!Ord~\y#~"Q!~"3&~#=$~"3&~"Z"~%9)~h+$~%8/~RN1~OO-~Oe2~$e%~]5'~#S$~"E#~Nn&)~qk+~%1!~+W%~&"'~G=,~P0#~3b'~FJ(~<C%~3b
(~Rk&un~m/%~";#i~6J!time~GX%~'P#~"@!,~_T"~Gl&~SG!~Rf!~b&#~"G!=~"=,~Sa"=~`3'~"o"~`4'else~#($~"N"~V!#~"l'~"P'~&o#~%^&~",&-~#g#~fJ#~"f!d~&"$~"n!,~es"~['"~"?!~%
!%~#E#~&('~'p#~"I#~'b!~N^,ou~k>$~8M&~"a&~*("~*X*=~+N-~"D-~*_#~2a#~c.!~3X%~":(,~FY"~"N!~/s!~,z#~"H$~0b#~"E"~Yk%formatVersi~@y!2,~Vq$~*B"~Yj3~>g,doc~U-%~",!~(
\#doc.~#%+~#&!'unsupported~#3%~"I"~a[$~"{'.~*}+~':(~*_*~<*2~"c'~*RC~`(#~*Q/~":"in V2~*K%~(l9~)v!~+J(~h3)~(30~#q'~&X$~(A+~$5/~^;7~&M)~&h7~1I.~#K(~.[%~)UA~#d(
~)]E~"U(~)e&~pM!~)f2~"Q(~)n#~"N'~04?~'d3~$n"~%D"~-I-~&n"')|~"@#~'w$~`N$~BD)~-W.~"V#~3M(~yg%~"0#~&L!| ~"!g~!09    |-- Runtime switch is deliberately separate
 from the mandatory disk/wire codec.|-- Never rely on __len, __pairs or version-specific i~";"metamethods on CC.|local Codec=require('sigils.slot~":!')~"H#R
={}|function R.compact(factory)|  for _,g in ~#7!~"<$.groups) do|    if not g~#(!s.runs then~"2$=~#<!.encodeSlots(~":#) end| ~"&#return ~#(#|end~#c(expand(s
taged~#a1~";"~#`/~#\<de~#\B~##"~#[!-- R~"5!s fresh values:~'=!order lists may retain them past~"E!next yield.~$K(iter(~#E"|~%a%~$#,~#R#~'V"~"N#~#m#~'("idx,r
unNo,number=0,1,nil~%l'~#5#()~%,!~"W"r=~#,&[~"`!];~#F$r~#=)~#/"  idx=idx+1~%r$r.raw~"K#unNo=~"&!+1;~#w%dx,~"E"~"d$~#>"s={periphId=r[1],slot=~$#" or r[2]}~#(
%[3] and ~)i"<~"0!~#7!~$T#~"8"~#Y#else~#P+~"G#nil~#I%~#b's~'D#~'4#Per-device loops need one representative per segment,~%;!per physi~$F!lot~'6)block~&h$~'8X
=0~'#5i=i+1;~')/i];~'$9~#8$~&U#or ~&H0~&>$~%4$~$B'any~$?&~*r$lots~&a!~";"~$J"or~"9")[1]~!7e=nil~&!$A conserv~%e#roof: mixed~+7#and holes fall back to~+3!pre
cise path~%})whole~#B",size~&#'~#x(~$z)false~%{)counts={}~"^"~&]+~%I!~.Z"r i~&e*~"F!~.X%~*f'or~&8"[3]~*"$~!7e=(~#+"[r[1]~"7!0)+1~#^5   ~#\#~"Q"=r[3]~*5"~/*"
lse~#^'s~#^,~#Y'~$K"n~#C%s.~'J$~#I%~$%&~+B"~!7e=~/@!~#\<~"j'=~%0"~0i(for id,n~1w&~"W") do~#-!ize(id)~#/5~1S*true~(<!~"0#R~#N#~"!N~!09||~"!'local Utils = req
uire('sigils.utils')~"G$StartupGuard = {}||~"3(.HALT_PREFIX = '[SIGILS] Refusing to start'|~"Z+NONASCII_FACTORY_MESSAGE =~#7)~#$(|.. ': factory-v2.json cont
ains non-~"t! text, which this CC:T version cannot '~"p!serialise safely (unicode_strings needs 1.106.0 or newer)'~%*$BANNER = {|~$e&=~"!M',~"_'~$HC.~"U)T~$
N-would corrupt it on save~"W)~$UD~#/*Nothing was written: the file is unchanged~"X*Restore an ~$,!-only backup, or upgrade~$-!weak~"a,~%`Q}|~(l,LOG_EVENT =
 'legacy_~$m$~&&#_refused'~"Z.REASON = 'non_ascii~"V%unsupport~"Z1FIELDS~'x!reason~*!,~#!&,|~&B,= 'unavailable~$<$~(s"injectedLogger = nil||function~#&*set~
"G#(l~"(!)|~"_-~"9"|end~#$$~"l%resolve~"c$)|if~#A,~!7e~#B! then return~"B,end~"x#ok, Logging = pcall(~.P#, ~.Q$l~"A"'~#/!ok and type(~"Z#) == 't~$|!~"=-.LOG
GER~"D)then|~#]#~"G*~$X!~":#nil~$g"|~%R4log~/H!al ()~"W$~$)"~"Q%()~$O#~%["~0t!~%I'~%H"~#s!~&7# ~!7e~#k*~%J$end~"K+.erro~"Q#~#2$~"T.~"L":~"L!(~*82,~(s.~):")|
end~"%!~(X%DETERMINISTIC~/T"F~*." recovery failed',|'Insufficient free space for verified~/L$~-b!~.X!Invalid V2~"<$:',|'~/t,is mis~3N!after~#C%',~4/5~*h#~&y
3isDeterministic (err~&h$message = to~+g"(err or '')|for _, marker in ipairs(~%5)) do|if ~"_".find(~"w#~"[$, 1, true)~&q)true~&v!~).'false~)0%~,d5aveOrHalt 
(save~&U#,~%`$~$C$ok, err~+X%~"L2~+S"~*p!if~"P!~!7e=~#_"~#p!~(Q/~83(~7/"V2~3k!~3!!not confirmed', 0)~$J!~$F"~$@!~&%8~#R!not~%W2~:8!~8y&SERIALIZE_ERROR~%o+|~
#}"err, 0~*""~,_3(~'7%line~'5'~7w"~'.!print(line~"k"~$|/~:U4~#A%~'1$~"V(| ~"!G~!09 ~!09~!09 |-- Read-only item and fluid snapshots. No pipe state,~"I!-detai
l cache or persistent samples.|local Runtime = require('sigils.slot~">#')~"N#C~"q!~"L.Peripheral~"B!~"P%Pool~"O/concurrencyPool~"O%Stock = {}~"1#AUTO_CAPACI
TY, MAX_SLOTS = 4096, 65536~"M#MAX_COUNT = 9007199254740991|~"D#function result(~%;!)|  return {~"1! =~%T(s~#T!, other = 0}|end~"r-positive(n~"p'type(n) == 
'number'~&n!n > 0~"*#% 1 == 0~"v"-- Never queue monitor reads ahead of logistics. Race the p~&-%, NOT|--~&(!.run: abandoning~"L$mit holder would~"4!anently 
leak a~"G#~'v$~%C'ad(round, f~$S!~"A"stats =~#9"getStats()|  if~"=".active >~%h"s.limit or~"/#~$Y!d~%#!then~%M$nil end~#+%~#L%call~##!~":$remai~$K!= ~#d!.de
adline - os.clock~"R#if~"O'<=~#65~"J!not (parallel~&b!~"-$.waitForAny~"8!os.startTimer)~"t)fn()~"u%~#s"tim~(B!~"V)(~#Z%~$@(value~"0'ok, winn~"`!p~$o!~#V/,~%
4%()~"c" =~#K%~"=(~"z!  repeat~#%#_, id~#`"pullEvent('~#v!') until~"A!=~$,"~"c!end~%f%os.cancel~$;!~$p"~"4*(~"Y!~$z&if ok~%N!~$?$= 1~%K)~$("~"P"~'_(ok,~$D%~
$r"~*/$,~'r!~(t#~"~#~'V& <~'t,~#02~,i0~/!"t~*=$id, entry~#.#~"x"missing[id]~"{)'~"9#'~$+#if~"]".genera~##!~!7e=~0q".getG~"7%(id~(E*'unavailable~"o$~";#~"s"f
ailure~-z%Always probe physical capacity, even for a one-slot group. The normal|-- size~3K#can predate an in-place vault re~"K!by up to 30 second~3n%~0G&rob
e~%Z&~-w&~$0!~,N'vices[id]~%D'~$|)~"2"~%e%~"X"left~,d"or~'R(>~-I-~-&2~"f'~"R$~"-!- 1~)!!~#f"{~&n'~&m5, ~&A# =~&l*}~#*%~$J' =~"~"~$t%dev~"|%wrap(~%3"~.g#dev~
$&!~+*$~2a&~.x"~"/%.isPresent~3u"ot~"=1~(b%~-@#~(F) =~)^&~,{$|  elseif~5."dev.size~55"~'8$~57"~"A%list~"A+~#1#~#]$~$S"isPackageEndpoi~#`!, dev~#e'-- A p~"G"
r's work inventory does~"r!rep~$c#its virtual~"Y$ slot.~0s'~)U!=~5+)~$>%~%q%~7w$~$T"~%;-size~-A#~$V!~",$~%S&~"B"~$v$, nil~%](~,V-~.W1fetch~.U1--~<a#~#4#s to
o: an~:6"~,_! must~%'#~++"is ~({"~","~)/"~*$$~'T(~)Y(~)<%lis~*b!~%?'~$f&~)F#~'R!~'N"~!7e= 't~/+"~,G*d| ~.S!slot~<7" in pairs~"[#do~%2!~#b"rows~+{%~"-!+~+{!~
-('~"6!> 2 *~><'or~*:"~&s%lot)~9Y!lot >~&r'~'%#  or~$%"item~$%)~"9(.name~">"str~*`%~"`#~"B%~*4!~"Z!#~"4&> 512~#\-~"@!coun~%L!~"k*~"7! >~@:'~%S.~"&$try.~?l!~
({.~(q&~3$$Retain just three~6y#s~2}#on a manu~<*!fresh of a large~+Y&~>6.ank(~#y!s~2:&out, kind~&s!~A{"'ok'), 0~"E%top = out~$*"~'q#name, ~$l"~'r%~#"#~'t$~
"z$~"("~'j$for i = 1, 3~"J$~#.$pr~0x!top[i]~":#~0t#~";!or~#5#>~"0!~&0#or ~#=" ==~"8(~/6!ame <~"6"~'m"~-M'  ~(6!.insert(top, i, {~'t"~$H)=~"("}~'V&top[4] =~-
[%    break~.M%~;o"~'Y(out.~E9$~${"- #top~.0&out~8\&~Ig#~-O"name~-A$s ra~"g!than tank indices. A single~-l$may|-- expose both~Ji,~(#$ies, so their~,:"~94"s 
are separate~D_1Tank~8j*~,}%~#'!~64"~*W(~"=-~8^5~8>P~:,#~8@*=~8><=~8<3~#h'= e~87]~8(L e~-L$=~?Z,~45&~Ax+rows,~>U%~4""Advanced ~NT&s Create~'U"Tank: one atom
ic~'%!, including empty~(]!s.~3?'dev.getInfo)==~95+id:match('^~#'%_'~+\'~#s"info~4N*~"v(~%K$~22"~#*#~4N'~-D&~1`&nfo.~$e$~%O#~"/$=~"=)~%R%~"a!~";!amount==~(j
$ows={}~,O$~;s"~#,*~"R")~;l&~"6!~$V!)==~3y$~$v"~":%~!7e='minecraft:~%c!~$3) ~#;#~.K!~#v"~"W!,~#a#~#;'}~#_%~.0/~(~#~6[!~=P)~&r!~&[*~$T&~&3+~"L"~"r&~"e!rows)~
!7e~&3)~(~%~"K#-- CC~'~"() is sparse:~(9(~E.!be absent.~R/#inf~JQ"~/&#'s~"o"tot~FA' from~"F!entries that happen to con~5}!liqui~;N!~(^"~44",~"n!={},0~4a#k,v
~4Y&~$E!~4-$~3o$~'C$k~9j!~$m!v~$j'or (v~&@#~!7e=~TX#~"X(~"=$)~I@*~%8$~#+!~"D$>~(o"~).&~#1"~4S"~!7e~(E&or ~"5"==~:3#~"/">512~#(3 ~%P"=~"&!+~#3$~#,'otal>~:63~
"f'~%O"[~#2"]=~7s#~"0$ or 0)~#!*~)+/~&w%~)/)getFluidC~,<$~):-~"p!~,L%~-U.~"_*~#8(~&7%~-;&a~4w!~".">~$|"~"4)<=~$r+e~-[%=~-d+e.~"_!,e~9="s,~1c&~"9"~"7#~8L"~1d
%~Cu1luidGroup~$?#~7|!~<]&members~"r$~#!#~Np$known={},{},0,0,tr~UX!for _,~A6!in~_n$.blocks(~O1"slo~<d'~1E#d=~GG!~45"I~)=%~/M"d~(~(~7X)~>7#~6((~Te)~RW:~"_$~5
$$~"[)not~$g$~"Y%~>0)e~'a!~9Q'~6p"~"_'~O1*~#o:~[c%~&v#~Tt*id,~J##~"}!~BN$~#!/~";#~"y(~$*'=~EH$~+u(~(@#~+tB~$*<if~)L'~5E+~")$+~"B'else ~(9"fals~,u(~Bs%n~05&~
*($) do~-8$~-6*~-4(~E}$~-11next(~%"#~0.*~$H8~Cl!d,e~#U&~"c%~)`)~&p<~&nI~[o)ut=~Fa+out~7,"=true;out~&z"~'*"~$V"~%i!~..:out~.05~CK,~-b+~j\"~-c(~Cb"~?3'~Cr"~+Q
@~,l$~-E)~N\3~&S8if~[;#~D5"~c!)~/V,~#q#~%p)~/[$~3'&~im"0~8<"Preflight~82$ire merge~FE$before~LF!~?a!ven~T|!smal~#!%.~(A$,~OI"~03J =~U\"~05,i~NA#~P]%~0F$~Oh(
~Ns!~cV!~7F"~Q#-~#7!~JN)~%}8~+;'~0y~~]2#~_;/~0}(~_!-~1#I =~cy9~1+Q~(8'~"+%+~Tf.~@x%~%I!~Qz"~,1( >~r3*~%a2~"X!~$D)~%[(~s!!~/w,~/:"~/8<~c!8~%KL~%IK~'%(~S`"~"W
"~[t3~"X%~#Qq~-E(~1."~%\$~,G3iter~,E9, n~,H,~"f"~"P!~&+,, seen~&10,~'5(~-,5~,f)n~Cz!n~[c)~*mG~$&#tem~f&$~&G"[n~#B&~SE$not~#|![n~,P)~"3$= ~>'#~r>'~@R!=~W?#s[
~\>%~7V# +~[x'~9y+~\)5~-$<~#..=~"r"~*gS~(p9~&k-~(|U~"C$~82(~6~!~6x%~}v!.~6~"(factory~5*#Ids,~^&#~Bl&~":!~)j%~6i$~"Y#~a>1~"<#.~"Z"~"C(~%b#~"I$~#7$~7M5~#>#~TK
*und = {~"l!~ZN$~6f"~V^"~"-#~3?# = ~#R$~"2$or~"A!~dW#0~$W$ =~")%~(q",~&g"~X]"~";*~)X!64 or 16, ~of%~wo!~p'$+ (~"V/3~"U!),|  }~8Z"Share~V-!~"h$,~Tz! budge~W}
"row ceiling. Con~(1#~"H!er~Oa#~hw&a~hj!e per-~%8"~]3#~\S!. Drain~9S$shared,~9o#~"k"or~^D(s; those still tak~#!"original seri~m$!th~PK&work, claimed, schedu
le~&f!},~"$#~"N%~Ik(sh~~V&#~nI!~z1&work[1]~"A#~VB#~"E">~"D$~|v-ll(~b;"unpack(work)~,c&~#l)~#a%~2%+~?l+~pG!~?d%~{R6~@<'~,]#~"W)~%f"~6]#~{i#~"a"or~;^5~.1'~f""
~89-1 or 8~=i/~+F$~f9$~K|'~=D!~YE)d~+k!~"-"~1V!~&k$~<.,~"9*~1b/~#9!~qI!ice~+f'~$c&~q\&~:S6~@x"~#P$~BB(~Rd%~6)(~]H1~OC$~A1H~V3*~@6!~WG)~"7%~7#%~VQ*~"e'    (~
$k#a~+j%~!7e~P@*~Ib#~"<"=nil;~hv"~4$'~/X&~P{/~AL(~"*(~d-&ic~(M!~*##[~"2"~Ad#~+S#~"X5~"E!~*5&~)['~+b"~#E%~"~+~Iq!~"=%~,<!~,,!+1]=~+/$()~"z-~$Y)~,`$==4~#o4~MN
0~-j&~3<)~5A"~"3#~5?!~&R+~"!7~!09   ~!09|-- Runtime only: never attach a latch or clock to a serializable pipe.|local Policy = {}~"2#states = setmetatable({
}, {__mode='k'})|-- A commit may change graph membership while a b~#Y!is yielding on I/O~#L$revision~#=?function~$"#.~"[$(pipes) return~"r&[~"8!] or 0 end~#
4#keys = {'from','to','stockItem','refillBelow~".%To~"+!serve','intervalTicks'~%J$~#c%same(a,b)|  for _,k in ipairs(keys) do if a[k] ~!7e= b[k] then~$*$fals
e end~#|! ~"7$true|end|~$r-configured(p)~"Q&(p.~$4'~$p!) ~!7e= 0 or~"=&To~":*|   ~">"~$V!~"W.~$e)~"?'~#^"-- Controller~'x#s clone all~(w!s, even~%&!a nickna
m~#,!layout edit.~$K/mmit(old, new~$N"~';$old] =~'j-old) + 1~&6#id,p in ~&6"~"=!do~$V!~&o"q = new[id]~"6!if~*N#[p] and q~"&!p.enabled ~!7e=~&W#~"=!~"72~']!p
,q)~'0!~"x! ~"w$q] =~#%&~"<!~'?"end~'72reset~*(!)~"Y%ipe] = nil~"X!~"S,star~"S",time)|~$S$~+L!~"d'|~$V!not ~'#!~")!ame(s,~#2"~$$%~*v!filling=~$N!}~"8!~*"7s[
k] =~'J![k]~$J#~$l%~$'$s~$_#~&#".du~%I"~/V!+ 1e-9 <~"8#~*c(~$^$ ~"<#=~"R$~$Z!~)A1/ 20~*\&s~)L%A~"m!budget means unlimited. Zero is an explicit stop,~12#~"K&
~&.-decide(p, ~%?#, source, destination~&E&amount = (p.~"u!~#{">0~(o#~"4%nil~"U%gap~%B"~,T->0~&g&gap = ~"B'-~#E(~&r"~#f" = gap~#6#(~"5$or~"P( <~"k%~."!)~*k$
not~"h%~&V(0,~'}!,'satisfied'~'Z%~$Z%math.min(~"2#or gap,ga~/=!~'n%~.b,~$K(~19#ree =~%r# -~#n!~"Q!~#i$free<=~"X"~#e'~&M#~2;$~#fCfree,fre~+8!~1^)~"D"~"x%nil,
gap~(d!~"B#~'s"~-7#~"!!~!09    |||local Runtime = require('sigils.slot~">#')~"N#Items~"L/itemRuleValidation~"S%Rules = {}~"1#MAX = 2147483647~"7#counter~"K!
 'refillBelow',~"/$To~","serve', 'intervalTicks', 'limit~"E"cipeRatio' }||~$S$function v~#l"e(fields, partial, fromJSON)|if typ~"C$) ~!7e= 'table' then retu
rn false, 'pipe must be a ~"J#end~#@%cap, rotate = ~"w".perContainerLimit,~":$~"J"|if cap ~!7e= nil and not~&3".~$+!Count(cap)~#Z!|~#Z,~##,~#g&n integer~$Z!
 0 to~&B''|end|if~#u$~#D'~$|!~"7"~$|"boolean~$~2~"`#~%"&~"N%~###~$U#mode == 'c~#r$~"p"~$g$== 0 or (not~&Y$~#Q!~"=#nil~$g2~"p% ~#%!~)M#s ~%!.~$l!1~$l3~#i#~)|
$s~&<,(~#V(~"M-==~#R"~#eAdoes~"t!support ~"h%~#P"elseif~"B!~#7$or~%N)~#^#~%F(~#q'~"/#0~)X2~'|5omitted or 0 outside ~#}*~&}%~'@#~'[?~"v'~"B!~"z<~$K#skipOffli
n~#(2~"@(~'=%~"s0~"w6~*#,~"C.~*//~'%,~"q(~*4.~#@!~-6"item~-/&stockItem|if~";"~#P'~"0$''~-(0Id(item~(V2~"x%~#O%empty or a lowercase registry ID (max 256 byte
s)~#v"for _, key in ipairs(~1e$) do~$:#valu~/J&[key]|if~"7#~/0<~"F!~$,1key .. '~/(J~'56and (~'+$~3G#~)v!)>~.-"~";%~3}%~"?6To~"<$~&,3~#;'conflicts with ~#='~
"l"~'l)d, ratio~'q&~4o"Id~2w&~5"&~(&!d~%k((~)U!id~)E"string' or #id > 4~$0!id:find('[^A-Za-z0-9_-]')~$12~#D$~(<.1-40 ASCII letters, digits, _ or -~0X%(~$;"~
%<! > 0~#p"id~2P!~#d!~26-not id~#W9~$j!~,q&~#l$~#8&id~+!"~%+!'')~#+!~#M,~0@$~#D)~0k1)~2;(~"8$~4S-~%F4~.]4~#p$~-6"~$t:~,k%~0p-~#(-~,}%~0U,filter~(#(~"9-'~7T3
~#'-~'V"~"Y"~#*,~5B&~*q)~+M'~&'!~+O8~"A2~+Q$~&f&~#j4~+O+~#T%,~+Z4if~+S$~9;4not~"C"~(9(~)\!~"+"> (cap or MAX) or|~./%~?:!~*4+~"U$~"C()~*%?~+_$positiv~/;"fit~
:E/and ~@W"~/~%~.'"rows~."&~%#%~7H"w~:P:~"\"~:D*~"v"ok, err =~2/(ate(rows~A?+not ok~(X0err~(;$~4q! or~,5!~)+"~'~9~:I!~(!6~"?.~(~(~;(%~&%,~)\&canno~&%!combin
ed~(J"~+C%,~(?#~#W!~"-$~#B"~E%$~&2+b~"J"target~2=(~"g'~$2+~%E$~&=$~%J!~"h),~8~$~"6!~$D!~#%%~"-"~%_&~%r$~"K"==~GR!or~#T%= 1~%:!~"@"~;#!~":"and|~"6#~%_$~":#~!
7e= 0~0-"~()!~"D">= 1~"4!~"/"<~"M#~*!5~'&&~(a!~%P$~*."oth be zer~%b!satisfy 1 <=~&*( <~"Y%~0h0~8&"~%*&~.-&~%2'~.B/~/"+~<"<is~02$d f~..%~'^-~"`#true~"0!|~JD%
~(i!~*~&pipe)~*e$~"6),~+g$~<[!~"_2Patch(edits~"e.~"7!,~#F!~"e"~#H-~.B"s~#1!s~Mb$group~Mc#for pid, p in ~=s"~"M"~=p&id = p~:2%~9|*or~";%~/K"~E7(~.!,~%!,~-r;~
M""' .. to~:u"(pid)~>I!:~"9"~.8$~'z$~8U*~#I(g =~$_#[id~?v!not g~#;"g = {first=p,~PB"=~+K#s={}};~"[' = g~#6!~"x"a = g.~"\!~,`%.t~)x!a.t~$u!~"0$(a.priori~<,"~
/!"(p~"5,or|(a.~Q5)~"O)~":0~"~"~My&~(G#~"Q"~"7-~#$"~?y(==~(4#~"R"~";1~4p6~&4"id~&B#inconsistent to, ~$E$,~B|!~#~%~Qe%or ~#4'~,r%g~4q!s[p~Fn&]~:A7~#H+duplica
te~22&~"B"~"o'~0L$g.~'>! == 8~#$Fat most 8 ~*d!~1<"~#w0,~##&~%R!~"0&+ 1~3F%~-j-~V8-wiredPackager(id~,G$na~Y+!id:~Hf!():gsub('^create[:_]', ''~"8$_%d+$~"2"~#
8$~"c"= 'p~#!#~7(!name:m~.=!'^re[_-]?~"A$$~7Q"nil~#p$~.}3OrdinaryRou~/U%~+!", checkDevice~"-#ed)~WU&~A@%=~%i!~T`1~Q'!~"g&~#V$~K+1{ 'from', 'to' }~/A'~#T!~-:
%~"v!~,h#pipe~KC!~-L&~"L!or~")".fluid~P92tock setting~3<% o~$v#~4d"~#)"~(*"~Z3$ched =~$v$~$H&ed[~"O!~#M%~"K#or (~%4&~S~"~"9!~E@*~=8)slots~$V$~_$!~-d!{ run~"
8&ranges }~#3$~_H#.any(~"T!~E/2~$^3non-~D1"~$_3seen~3~&_,~#h! in~#:%blocks~#=$~4**slot.periph~4-"~Kz4~JB(~P.1~"j!slot~0W!~".%~Cr"~8N5~$T/umbere~SM#~#w!~/9%~
YG!een~37!~JN$~,W-~%d@do~Z6)~+t# endpoints~5S#id~/J$~*`(~'\'~$e!~6v$~"D'(id,~+_&~7!%~"O!~Bv8end|~$F%~/U"~S"(~)l$~"b!~)m* =~,q'and~,f)or~"k!~#%%~<%H~.=D~EH(~
9v&reason =~<^1~E{E~"f#~$j#~/3&~O@+and~"="~_x)~Sf%~";!~4N&~Fa#~@I'~"A!~F`.~)Q!~Bp!~"A#~@>(~"=$~"^#~8w0~*3%~$:$~&4%~"0#~2>\~&g!~"l(| ~"!$~!09  |||local Runti
me = require('sigils.slot~">#')~"N#Cach~"L0Peripheral~"B!~"P%Pool~"O/concurrencyPool~"O'licy~#N0tock~">"~"M%Monitor~"N/pipe~">#~"N%Snapshot = {}~$a$function
 count(group, lists, sizes, itemId~"g$n = 0|assert(~%$#.any~"\"~%:!s))|for _,slot in~%j$.iter~"I) do~"x#id,i = slot.p~%S!Id~"`!~"J!~#3$i and i>=1~")"<=~#g![
id]~"1"%1==0~#n$item =~$3"[id][i]|if~"7"~"N!tem.name==~$I" then n=n+~";!~$y! end|end|return n~"-!|~%@%~%^$.prepare(p, ~$G!s, info, budget, simpleFilter~#e$s
rc,dst =~"T#[p.from],~"/%to]~"L#pair = {~"T#}~"c$izes~&~#~%~!id in~"N!s(~#>".endpoin~%x#if not~#Z#:active()~$a"~$J#end~#!#dev =~*(".wrap(id)~&7$dev~%O!type(
dev.list)=='~%$$'~"?*size~"?)~$k$ok,n = pcall(Pool.run,~"S%~#t$ok or~"o"n)~!7e='number' or n<=0~"(!%1~!7e=0~$0!|~*u-afety').fault(id,'read');error('invalid~
%Y!')~'3!~(L%=~'C"~%BI~*y#generations =~'_!:FetchInvLists(pair~*d"id,gen~&h-~"b'~&j!~&(#~)h%~%m!~"E'~#s!=gen~"9!~&e"getG~"B%(id)~"A!~#9#,~*E!~#9%~"y%~'z$i>~
+;&or~*j"~*O!>2147483647~%{[list~%{#~"$$~%sIsource =~/&#src,~&("~/""p~0@"Item~(b$de~+L!~"P"dst~"P<state =~#R#.p~1-!~"<#reason|~";#remaining,~"T!.filling,~"F
",~&~$ap =~24#.decide(p~"R+~$:",dest~*7!~"b"~$g"~2##.note~'t#~#$#);~%&(if (p.refillTo or 0)>~*^!~"7!serve~"6%~"z!~#c#~0=#~$o'~"p$~"A#container~'F"~"6#~%M"~"
-#~.W$~%b'|elseif (not p.mod~#A!~"*"=='natural')~)L!~03( and|~30$whole(ds~2c"s,~-l$(id)~$c$~)D&end~(&"~#h)~#[$~#U!|~+m"ulfill~+g!~'\#~+Q(~0_A ~+s#n~5&!fo.un
available~87"~+0#~3?+true~"0(~3?$| ~"!g~!09 ~!09~!09~!09|-- Initialize random seed once at module load time|-- Calling math.~"U"~"T!every~"F! would reset th
e seque~"s!nd produc~"k!identical results if called within~"_"ame millisecond|~#=+(os.epoch('utc') + os.clock() * 1000)||local Nickname = require('sigils.n~
";#')||---Generate a~%"%tring of some length|---@param~"1# number L~"."of~"X#~"I!return~"j$res R~"|(~#g#function~#;#S~"N"(~#"")|~!09~"F"res = ""|~!09for i =
 1,~#F$do|~!09~!09~"A"res ..~###.char(~%G'(65, 90))|~!09end|~!09~#c#res|end~$m!Convert a relative to absolute pa~$i)~"D$Path~$L$R~"X$~"L%~$l*~"l$~"T!A~"y)~$
u+~"J(To (~#0()|  ~"x#'/'~$X!hell.dir() ..~"6$~"T(~$I%Reverse a list in-pla~)5!~$=$tbl table List to r~"T"~&]-~"7"(tbl)|  ~&E!=1,~*b"floor(#tbl / 2) do|    
~"c"tmp = tbl[i]~"7!~"+"~"4#~"U!- i + 1~"?&~"6) = tmp|  end~$?'move lead~%s!nd trai~,:!ASCII whitespace from a ~*<$.|---Only~+\"ix bytes~".!RFC fixes (~"\!,
 TAB, LF, VT, FF, CR) are trimmed;|---U+00A0 / U+3000 / other Unicode ~"l!s~"W!significant~#y!must surviv~#\"~&C#value any~(H.~!7cnil~#A$~"H", or nil whe~-w
"input is not a~+]3trim~-S%(~"j!~(]'~":$.trim~">$~&)$Shallow copy a~(1"~(E1T~"&!to~"J!~$0(~"?"t2 ~"k)of~"l#~#m+s~"E"Copy ~(r"~-H#t2 = {}|  if~#9!==~$n!then~
$.$t2~()!~)F"k,v in pairs~"j!~)>$t2[k] = v~(X#~$m%t2~$["~#U+concatArrays (...)|~*%$a~"5"= {...} -- in~0]"versions of CC, arg is overwritten b~)'"program's a
rgs~"{%t~$S"~+W$~/|"#~#3#~$.#~#I) =~#Q#~+S$~%0!(type(~"9!) == "~%|!")~%>!~"G#  ~#'"j~#'(~#&&~"!$t[#t+~+z!~"A![j~#)$  ~%O$~"*!lse~"9'~"V+~"E$~"O!~%t!~&'&~(a%
Deep~'q"/ freeze~(g$ by ser~7b!~-'$de~"2'|---WARNING: This is expensiv~70"doe~*_"yield. Use~(c)where possibl~+~)~)|/d~#m$~*#.frozen ~$1&~*$4~$G"~"s"~0v$~"j$
extutils.un~$J$e(~"6&~"4'bl)~,+&Check if~%>%is empt~#i"~,06heck~$.(boolean isEmpty True~+S!~"R!has no keys~.+-ableI~"V"~30(_~+f2~#1#fa~()"~+i*rue~$=%G~<,#~9
W#of~#@! in~$N%(works~#/!non-~)["~";!s too)~.v<unt~$f(~#+#~"8! N~#8)~$X1Count~$V$~"A"~"\"= 0~$h:~"G$~"("+ 1~$m,~#^"~'-%ache~?%!ult~(H!he u~3k"_~2H"s probe (
nil unt~0+" first~?'!).~$(#~"X#~<B"sSupported ~0`!~+f"o~5a!is build s~"D"~"q!`~#9+` op~$v!of~,"%eJSON?|---Added in CC:Tweaked 1.106.0. Older~#%"s silently i
gnore an~"y#s~&_#and|---escape~B'#UTF-8~7U! as \u00XX (which corrupts~'d!~8L"text), so~%2"|---with a known character~-R!cache~$X!answer instead~&(!rusting~"
?!~2@#~-T"~*}+~%A#ed~5#-~"9"s~8[#~&6# ()~4z"~&M4~!7e~50.~"K4~(<"~'86~+S$-- Decimal ~%c"~+#"the~%f'~4a!~!e4~!b8~!bb (E4 B8 BB~%O"~'p!file stays~"o"~%t!-safe 
no matter ~&>"editor or ~;7!page touches it.~*x%~)["= '\228\184\187'~"?%ok, encod~$.!pcall~0&0JSON, {~;k#=~"v#}, {~*n-=~.4! }~&(#ok~>Y"ype(~#+#~5z!'~"P"'~">
!~DP#find~"E$, '\\u4E3B', 1,~"u!~6I'~&66~/T!~,y+~"N3~@N'as~B)!turned~5W(eJson~=q&run~Jc!cannot store~*I+|---~$W!he~%6#contains~:6!.~Kd!ers~$|"h~';!rtup guar
d match on~'\"text~.($NON~#(!_SERIALIZE_ERROR = '~#E*~#a$be~$,&d safely'~.R+~F{#~#f# a~,z"outside 7-bit~(t"~.@!~A?)~JX.~,"$foun~+|-hasNonAsciiByt~@q/~'Q(~Ay
#'[\128-\255]')~,*#~&`%Walk a~Bo%d~5$%h~Hz"~2"$~1["~%*&~#+"~By$~.(!Key~D(#canned too: on~'<$s~O<!out~*!-a~"y'key is|---~02#ed exactly like~"M)~$G#~'Q$ROM~-N
%both~#Y!`visited` keeps cyclic~6c$~GG!looping fo~IW!~En6~"4"~$|!~Er&~"N(~#-"~"}"~"<%~FF.~L\0find~''$~'##,~"I!,~"w$~7E&~">!Type =~-."~'R%if~"=(~-;'~,l%if~(3
,~"^#~1h)~'F"r '<root>'~A(%~9N$il~-9%~#6)~!7e= '~$c!~#5"~"P'~"N#~%*$=~"*%or~FJ%~"3#[~"p!]~"b:~"E$~.i%~Fg!ey, entry~:>&~$C#~:@#if~%9"ke~D?"~0C)~$~,~"E!~DX'~#
N#(~%%,~Pi".~Pi!ke~Cq"~%8$~'2#oun~4o!~'1'(~#k!,~"o:to~#c"~#N!~'V)~$0!~"x"~%/(~"2"~E1&~&\)~Ks%~//$~,q%to ~4("kee~*>!~/k+intact~1f"~8W%~*[!W~1yG,~#2%~0+#~F7"~
,h$refused befor~:B"default~1%&r runs~7]!noth~0w!an be~;Z$~#Y#~P&8~0b$o~Cy)~+t#~<y"~7>$JSON~#}#~99#error~$m"ok is~9m#~;H,~5%)~+t)~;c2(~(V'~+X$~8Z:~-;#~8N:~'
M"~9Z#ffender~(t,~#_(~"D%~#O,~$J!,~5j6.. ' (~2i"at ~)K!~"m%.. ')'~(~,~$D@~I,#~"R#{| ~]Y*=~"/),|~!09~["+=~[3+,|~!09~Y\#~]_!~"*!,| ~Tq*=~"/),| ~L^)=~".(,| ~R+
*=~"/),| ~K{)=~".(~#:!~J"' =~"/)~"?%~Gg!~"=$~"-!~#U!~Au2=~"93~"S!~)")=~"0*~#m!~3g(~'o*,| ~;28~";4,|}~Qu%~!09~!09~!09 |local Utils = require('sigils.utils')|
~"F"LOGGER~"G/logging').~"C"||---CC: Tweaked WebSocket handle (https://t~"B".cc/module/http.html#ty:Webs~"Y!)|---@class ~"5%||-- This is a table with messag
e type names as keys and not an array|-- so it's easy to check if a string is in the list of~#%)s~%(#MESSAGE_TYPES = {|  BatchRequest = true,|  Confirmation
Response~"?'SessionCreat~"8/Join~"6'FactoryGe~#$(Monitor~"5*SafetyActio~"a2~#N/PipeAdd~"2+Edi~"y(PipeDel~"2'Distribution~"_*~":(~"g+~";(~"o*Machin~#K+~"5#~"
e+~"6#~"`*Group~"^*~"3!~"\+~"4!~"Z*Periph~$f+~"4!~"H*-- M7.2: m~#B"-level merge~)0"single mut~'B!, never a~'o).~$&&M~"[!~#$"|}~)}!Reconne~&i"backoff paramet
er~(u$INITIAL_RECONNECT_DELAY = 1  ~#l!second~)G%AX~"L/30 ~"!"~"P-~"L&BACKOFF_FACTOR = 1.5 -- exponential~#i%multiplier~-8"lose~+&!editor s~)k"~,_!~$7! wsCo
ntext~,Q#~-_&c~"8"~#R#fun~$v"close~*U# (~"_%)|  if~,l!~"4%.ws then return end||  ~"q"req~,4# ~-["= '~+f$lose',~";!reqId =~0=".randomS~-H!(20),|  }||~"G!.v =
 2~#"%encodeOk,~"*#~"e&serializeJson(req~#~#~"R$~.y!type(~"Z#) == '~.`"'~$6!~#]!pcall(~$}$()~$]).send~"a&end)| ~$f!~$j!---~.j$a~&>$ from~&V/ server once, or
 r~)0$ if|---there's a~":'toke~'2J---@~&Q#~"C!~!7cnil r~.e$~0J1as a Lu~2Y#~#^!nil on failure~(),r~$X"~'2#Once~(/+~'f%|~&<"~%Y&~$?%Toke~2i!~&."~(4(~(6-Rejoin
~(7#~(9@    cc~,w%~#."=~#I5~"S$~&R#~"}!~"L&~"6%, stockPolicy = 1, d~1%'~"8(itemRules~"/&~1P(~"6!~#7!}|  else~"-!~#6/~$K24)~%;>~59"~%;K~$f~~$f2~-i"~,s]~"U"se
ndOk = fa~%`"~-,O~"d%~-5S~0C%~"i#~)w'~+n!nil~$\&~#y"ok, r~%6!~#6-~"U#~#=)receive(8~#:%~#4#ok~-t"s ==~,=!~#>?pars~%m!~")!d~#F7text~?i!.un~&,&SON(res~#M,~"w# 
or~%z"~"~") ~!7e= '~.%!' or~#6#.v ~!7e= 2~"L+.ok~"O"boolean~&K'~@`":warn('Igno~>Y!malformed~0t%~/W$: expected an object~@""a ~"~# ok field'~+3$~%7+~$>!~#\%~
(9!~#k$~*J(~!7e= 1~$>'~*T/~"B+~*^&~"9/~*h)~!7e= 1)~$i3M8.3 relay~C}$d: missing~,.(~,*0~,&(or~,$.capability~%"6~"3#~#}"~5H%C~4P%~5<7and~39$~5q&, retry~CZ!f n
eeded|---Uses~;+1to avoid hamme~'Z!the~#&#~5m7Shar~Fg)~5t(~"S"maxAttempts number Max a~"4$to ~6}$and ge~$,'~6](~.""~!7c~(]$~4*-A~7h,~6X!~/$!~6Z7~"R#And~9>#~
<o.,~$'(~0)&~$%%= 1~7$'~"q#D~(9!=~@D4||  print("T~&P"~$k'to~'62...")|~Bh"~'f$~&"&~+c!retries~#R%ws, err = ~Jf!w~JI$~$B&.wsUrl, nil, 10)|  while~?E# do~)C!if
~$U&>~&|)~+$%~+&%error(~"4#  'Failed~$F!~I<"~='%or~$N#... pipes will~(2!inue to run but you cannot~"T! them.\n' ..~#-&Reason: ' .. to~'~"(err~+M"  ~"($~(A#~
4m$~1t%~&?$'~&?-. ~$W#',~$o%, '/'~'j-  os.sleep(~'Z*~,t$~'n+math.min~"N+ *~EL5,~F80~'e! ~'=R ~)](~"+%+~)h!~.["~Dz)= ws~(u#~B'$~&|$~(s1~6f"~?x.~?w0~"i#~(L%~#
R&~))%~6k'or~)7!res.ok~);'~"f,~)B5~#c$as~OJ"ype~6Y"=~63&~:K%res.~Qu#~:O*~1$"~"=% or~)"&~8|#d empty or~63'~Cb%after~%($~3X!~$%".'~+.~~+.P~%7"~+'+-- C~1;!up~3
!!~(h% we opened~"J#~=S/.~Kl!(~:Z%~B8*~(a!~5Y"~,35~,22~${)~,9(~'m+~,@~~,@N~*hB~D"%~*d'~"2,~,?&~;}"~)]%~5n,~=k"~)f$~@,"~"E-~*,!~>*.~)+"~F0$~)k&di~[D"contain 
a valid~6y,~:p#~'f"~'[$~"4"~'S(=~'Q$~'O+~$A#~'L")~"*%'~5Q#ion~6")~;0!successful!~#@!~"S#Press E agai~"V"nd~:a#~+h#~"M'**~".* Insert code',~H:2'into web~#R$~
#\#~+{"~#!0~$Q#~&60~=g%Queue an OS event~,z!a given~^h$. The~"?#name~-,"always be~_@#|---format `cc~#X!-{~"b$type}`~/O!hav~Vj"~/T$body as its data.|---|---T
he purpose of t~aT#to notify~"f!f~^?"~'t!roller of use~/'"s~"n!~>1$~`|$~>b!Any~"2%~Sk%~;2*~>&(~=}$intentionalDis~({$Whether~$=)caus~EH"~"T' d~"U%~>2#Wire~eH
/wire~en%Fr~cs!~"F.f~"9!~"H%~>~%queueEventFromM~#T"(~#\#, w~>o'de~Kf!,~1@#=~*~"Wire.~-^#,~4F$~I=&~"U#~HO4n~,#"V2~.C$: '..~;Q%~#,")~+|"-- A~4e(u~_I!st be rej
~Hs!,~M7"ilently dropped~J1!~1L!d as~"m$uncondi~%u#~5M"~ET!~)O!~$}! has copied~(c!~60"~'a!s~4D"~/K$~$^$==~7E-~)j$~Ro!)==~7E(~5*%~"F%type=='~e?#~0$!~";/Edit~
"<0~b-(~"@0~cy%~"=5~#73~gG('~J]'~Pf*ply=~S.0~'o#~1S"({~"t!'~[+0~V$%~4&!pondingTo=~#P(,~%O!~"3%~".!,ok=~1L!,diff={},~2r!='UnknownError'~).$=~(M,}~(O#~&x!o~S=
"~2n#~+$"~Sx!,~$E!~"e$~#;#~T6#,~$[/~8}!~8P)~3:/~(/.~Qi(~Q8E~G8&~"g#~Q9( JSON~Q=#~N#*~4f+~&t"~"b#T~ZM"~&#(~#p.Typ~#t#~WZ-~#uO~PU&~N!"ype~#r9i~pH%T~)5(Detach~
#M'~/h,s~"G!').resync~7>!~&F6~q9)[~#3']~#$&os.~0G&('~4]$~?L!~"R',~"-$~#42lse~$7*~:_!IdleTimeout~fM(~7/"~3>&ed d~A;"idling~Iz,~&q$~#D$~:d#~9F*~?R&a new~5]%ed
i~C?*~$%)~m{!~a4'~'E)Un~w$"d~v#*in~B&&.lua~#q3~(M!~&H5~9N$Safely~l7"~C#+and c~C>$~Sg.~T<E~mD-eanup~"H%~@U*~(]@~gO)~mg#~kQ?~Dq-~Do1~%#)tar~Fb!~$:'runner~:E!T
he~"/#~4s!three states:|--- * WAIT-FOR-USER: Wai~=7"the~;5"to p~(.!`E`~?P"~5t$START-~D'#~"w"~"u#~":):~F'$~Ts+~Z/5~#}!~2l$~"!&Will~#@#~"z#ED on~AM$ or~$1*~Wk
$~"o"*~"U&~$J'~(v#s~=4"WS~[S(dispatch~8B"s~$z%~>?&~#k/~#g'~#O-~=-&~YS"~#]#~)<[do~"C&~PW1t~}b"'~#R)'~E<&~-71~-39~Q/"true~Py(~#*"~#+-~8](~ot5~L[(~j<#vent, cha
r = os.pull~1!$har~.^#~#=!~"E"= '~5}(~JS!~$`$~(})~PZ$~7-%~1:"~$%&~"N*~Ry0~$!+~^)4~^((5~#s'~rX4~#v)~)>%~#r$~%F9~"1*~$F$~1T$~2O&~#H$~"0$~"/%  ~'S(try~'Z@~J]#~
Rt)  'or~-J#Q to stop all~Ss#and quit~Tj%~S.&~'lC~Rd7~%F'~)~+~'>;~%t&~':.~,-&~mC!~Sc&~'[%x =~G+#~nb$r(~Qm#~*_$~#-1an~P!"~#$)~+&#~Dp#Liste~WE"~.f*~In#~"K$~#L
"l~"N!For~Gz# =~-@%~'E'~q#+, isBinary~q-Lrx.t~9m"()~W/)~)w#~q@)==~\Q#~#0%~*))~7r!x=~%M.~"A(~eL&ion lost~aW%~Z,!~(!$~"U)~**,~"4&'Los~0V!~Rm0~3v)~4I$~Xn#~#+%~
;!$~"!$~8I8~"I)~-aW3~#5*~-g;~-QR~%.+~S_%ed~Uf'ly~Uh"~"!&~.*)~&&6~&(N~#*+~4A0~.lI~"q.~.3C~"M,~.9-~"!"~.?:~"!$~-p+~A+#~%U'~N@'~.m%r~u_"nil~-V%~+$6-- Keep expl
icit null members/~wi!s i~R-#instead of~Q>"~s5#m~1{(~{7-~B[$~-Q$rx.rea~So!s,~.6&byte~`z#~"!&~{Y=~"V!, {~#0!_null=true~|O#_~R6!_array~"8!}~(z+~.I*~y~&O~y|"~N
-$~.Q!~Mp!~#S#~%~*~"X-~M+*~ha'~+K/if~W4>~(8&~Q^)~"!&~D7:~(fP~(h>~(j,~,Q1~X@4stream~H%3~Qq%~'Q%~27<~F"M~$'2~".(~r|% ~60-the E ke~-e!~9l!~-Y#~654Sto~W%!ingKey
~6<:~?SE~()#~?W5~$z!~4^5~%E+'E~0R*~%7!d. ~Ms4~00,~<v+~"s!~<zL ~<~) ~)e!ose~4e-~5wF~"H(~1]G~*R@~*N:~(55~`x$~"^(~&^+parallel.waitForAny(~<K,,~(H4~$X&~#E&~Yy*~
Mu%~/%#{| ~HP)=~".(,|}~"q$~!09 ~!09  ~-;-~"!~~"!-~!09~!09|local Codec = require('sigils.slot~"<!')|~"J"Items~"J/itemRuleValidation~"S%Wire = {}||-- ~"A#e th
e represent~"R! at ingress, then run~"H!existing allowlist and|-- whole-transac~"e!ownership checks on physical slots, never synthetic pins.|fun~"c"Wire.req
uest(m)|  assert(type(m)=='table' and m.v==2~"+!~"@".type)=='string','V2 only')| ~"O!nil|  ~%%"left=131072~"4%~#L%convert(q)|  ~#I*q~#I+q~#9!~!7e='BatchR~$"
"','nested batch~#C!  -- Check JSON shape before os.queueEvent can copy []~#&!null into {}.~"k!~#r#ields =~#G#=='PipeAdd~#]$pipe or~"@*Edit~"A$edits~"r!if~%
M"~"t"~$I+~"5"~(Z%s~!7e=nil~#]"ot (~#!3~"V,==false)~(Q!~#7!~$-$ok,err=~)t!.v~)9#~#M#~"`&, true~%R"~#s!not ok~)B"error('~$V!'..to~'P"(~$i"Id or~#S%d)..': '..
err, 0) end~"w#~#w-~#W"copy~#S/~$5"~"[!~"c$~$6"g~&>(Group~&?'group~&@)~"B!~&A5not g~+m#eturn~#/%~)((g~&]+g~-^!s=~&T%g.autoFull~"4!,'in~%r! V2 ~#U!~)6#if g.r
ang~'3$~&X-~"y"~.[!.decodeSlots({runs=~"]$}~&S$~+>!left-#~"Z!;~#z$left>=0,'~,j#~"y! limit~#N# ~#M%=nil;~$9%~"&!~%~'~"&"if ~,{"=~+b+~$'&~-i)~.&$~)~'~#9"for _
,q in pairs~"K( do~-7'~#B$lse~"6%m~"6$~&V#m|end~1%!jsondiffpatch needs~.[!~0k!new value~#A!a replacement. Deletions~1!$~">'s carry zero~#u!lace of their unu
sed~.##-image (no undo).~2o#~/V%~'T!Delta(d)~%Z"d[3]==0~(1!d[2~",!~(z({0,0,0}~&-&d[1]~%y&~*B#=d[#d];~."%g)~!7e~)>%or~)s"~'("~"})d~+,+v={~'[#~(l"en~(l&~"`#).
runs}~&r%k,x~&r&g~&i!if k~!7e='~"O!~'h" v[k]=x en~#4&if #d==1~$R*v~$N$~'+%{0,v}~(r(d~$-'~#~'a=~"9#~"4!d~)h${0,~$0.a[#a]~$.#;~"q$~4G#~(J)d~(J!-- The frozen d
elta no longer~'j!ies~3\#entinels. Both~3f$and after|-- ~'p!s~3l!include r~/M"~"/"~8"! ~0j!removed by a~(*" cascade~(H-pipe~(G'for i,~"e!in i~&H"d) do~3u)pi
~7B"~/6'pipe~1&&~33/ut={~'K"~'M$v~'M&~"q! do out[k]=v~2@'out~2=2~#5*~3n*d[i]=out~.I-~$F"rows~$F(~#|'or {}~$V-row~6K(~(j!~"V'[i]~#\(row~#R$~#?'~.+!~;N,sponse
~;O"m.v=2~01$factor~.@!n~"/&~+5)F~"4"(~">%)~"V%~0z'dif~.0!~&8"~0D"~(z"~$e&~"F"~$Z%~%-#d,d~&K&~"S!~5O"~%+'~)f"~"7#[id]=~.f)~71(~#;"~"q,pip~%{(~(})~"^%~,r(~#m
"~/W$textutil~1#!~".&.empty_json_arra~%M%~"\!~"G7~'u(~2l)~"-#Wire~$5#    ~!09 |-- Run /check-sigils before starting the controller.|local path='/~"T"-config
-v2.json'|if not fs.exists(path) then~"Z$.~"["~"b#~"i*.dist~"k" end~#5#f=fs.open~"n!,'r');~#+$~"{#rintError('Missing ~"r# Copy~$0!CC directory~$=!ents.');re
turn false~#9'raw=f.readAll();f.close()~"@#valid,cfg=pcall(textutils.unserializeJSON,raw)~%!$~"V! or type(cfg)~!7e='table'~"6(.server)~!7e='string~">!not ~"
=&:match('^ws://[%d%.]+:3286/?$'~%|"| ~%#)Check ~&f2 and port 3286~$},|end~$($http~#o%http.websocket)~!7e='function'~&E.Enable HTTP~#1!~"X%s in~&N!~$?"~&f$~
&F0~"p!('Tes~)5!'..~%6'~&D#ok,ws~&@#~#c*,~"M&,nil,10~&C%ok~%j$ws~%C1an~&)!onnect. Start~#w!~'{#elay. ~%j"~#8!rules order, I~$W"port~%c1~"e$ad,data~$"#~%S$()
 ws.send('ping~"b&ws.receive(10) end)|~"\"ws~)A"~$F%rea~(h!data~!7e='pong~&M/No pong from~&8#~&18PONG - WebS~%h!~#(!y.~-x!~-q#~$\!ress E.')|~"j#true| ~"!~~"
!*~!09 ~!09|{|  "server": "ws://127.0.0.1:3286",|  "nativeSlotRanges": true~"<!starFair": fals~"5"depotPace~"6)basinBatch~"7)logLevel": 1~"1!minCycleInterva
l": 0.025|}| ~"!g~!0d|-- Run from the CC root with: sigils|local was = shell.dir()|~","setDir('')~"I#ok, result = pcall(~"J"run, '/.~"w"/~"'".lua'~"l+was)|i
f not ok then error(~"x",0) end|return~#/#| ~"!L~!09~!09|SIGILS Local   /   Windows 1.0~!0d|~"@#by Frederick Chan   https://fredchan.org/~"P"/~!0d|~"r"distr
ibution adapted from the project V2 controller.~!0d|Changes include device discovery, first-run configuration, re~"C" and l~#F!session settings.~!0d|Keep th
is file with~#S!client~#x).~!0d| ~"!'~!0d|
END-SIGILS-LOCAL-1.2.1
]=====]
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
           	  		
