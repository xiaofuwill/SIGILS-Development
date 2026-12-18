import os
from pathlib import Path
from lupa.lua54 import LuaRuntime

ROOT = Path(__file__).resolve().parent
TESTS = [
    "batchValidation.test.lua",
    "controllerBatch.test.lua",
    "filterCompatibility.test.lua",
    "packageTransport.test.lua",
    "factoryDelta.test.lua",
    "factoryRecovery.test.lua",
    "logging.test.lua",
    "utf8Serialization.test.lua",
    "legacySaveGuard.test.lua",
    "machineMerge.test.lua",
    "trimNickname.test.lua",
]

TESTS.extend(sorted(p.name for p in (ROOT/'tests').glob('*.test.lua') if p.name not in TESTS))
os.chdir(ROOT)
failures = 0
for name in TESTS:
    print("=== %s ===" % name)
    lua = LuaRuntime(unpack_returned_tuples=True)
    lua.execute("package.path = './SIGILS-v4.3-source/?.lua;./SIGILS-v4.3-source/?/init.lua;' .. package.path")
    try:
        result = lua.eval("loadfile")("tests/" + name)()
        print("OK" if result is None else result)
    except Exception as error:  # noqa: BLE001
        failures += 1
        print("FAILED: %s" % error)

print("lua_test_files=%d failures=%d" % (len(TESTS), failures))
raise SystemExit(1 if failures else 0)
