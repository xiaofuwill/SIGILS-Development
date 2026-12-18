import os
from lupa import LuaRuntime

ROOT = r"d:\CC代码\Taer\temp_20261111_01\sigils-v4.3-source"
TESTS = [
    "batchValidation.test.lua",
    "controllerBatch.test.lua",
    "filterCompatibility.test.lua",
    "packageTransport.test.lua",
]

os.chdir(ROOT)
failures = 0
for name in TESTS:
    print("=== %s ===" % name)
    lua = LuaRuntime(unpack_returned_tuples=True)
    lua.execute("package.path = './SIGILS-v4.3-source/?.lua;./SIGILS-v4.3-source/?/init.lua;' .. package.path")
    try:
        result = lua.eval("loadfile")("tests/" + name)()
        print("OK" if result is None else result)
    except Exception as error:  # noqa: BLE001 - report raw Lua failure
        failures += 1
        print("FAILED: %s" % error)

print("lua_test_files=%d failures=%d" % (len(TESTS), failures))
raise SystemExit(1 if failures else 0)
