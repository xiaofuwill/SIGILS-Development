"""Round-trip JSON through the independent Lua codec without launching a game."""
import json,sys,os
from pathlib import Path
from lupa.lua54 import LuaRuntime,lua_type
os.chdir(Path(__file__).resolve().parents[2]/'CC-v4.3/SIGILS-v4.3-source/SIGILS-v4.3-source')
L=LuaRuntime();codec=L.execute("return (require('sigils.slotCodec'))")
def out(v):
 if lua_type(v)!='table':return v
 if len(v):return [out(v[k]) for k in range(1,len(v)+1)]
 return {k:out(x) for k,x in v.items()}
for line in sys.stdin.buffer:
 f,doc=json.loads(line);runtime=L.table_from(f,recursive=True);packed=L.table_from(doc,recursive=True)
 assert out(codec.decodeFactory(packed))==f
 result=out(codec.encodeFactory(runtime));assert result==doc
 print(json.dumps(result,separators=(',',':')))
