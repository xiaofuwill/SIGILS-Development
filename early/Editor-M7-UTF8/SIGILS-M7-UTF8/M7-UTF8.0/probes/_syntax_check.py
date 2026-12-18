import sys
import lupa

path = r"E:\deepseek工作区\1号工作区\SIGILS-M7\M7-UTF8.0\probes\probe-utf8.lua"
src = open(path, encoding="utf-8").read()
L = lupa.LuaRuntime()
loader = L.eval("function(s) return load(s) end")
fn = loader(src)
if fn is None:
    print("compile: FAIL")
    sys.exit(1)
print("compile: OK (lua %s)" % L.eval("_VERSION"))
