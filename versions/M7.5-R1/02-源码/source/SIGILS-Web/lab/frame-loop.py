"""Accept TS frames in Lua; echo using Lua framing, not a Python encoder."""
from pathlib import Path
import os,json,sys
from lupa.lua54 import LuaRuntime,lua_type
os.chdir(Path(__file__).resolve().parents[2]/'CC-v4.3/SIGILS-v4.3-source/SIGILS-v4.3-source')
lua=LuaRuntime(unpack_returned_tuples=True)
F=lua.execute("os.epoch=function() return 1700000000 end;return (require('sigils.frames'))")
rx=F.receiver()
def parse(s):return lua.table_from(json.loads(s),recursive=True)
def encode(m):return True,json.dumps(dict(m.items()),separators=(',',':'))
for line in sys.stdin.buffer:
 m=rx.read(line.decode().rstrip(),parse)
 if m:
  assert m['type']=='BatchRequest' and m['v']==2
  text=json.dumps(dict(m.items()),ensure_ascii=False,separators=(',',':'))
  F.send(text,m['reqId'],lambda s: print(s),encode)
