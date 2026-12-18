"""Run selected distribution tests independently, each in a fresh Lua VM."""
import os
from pathlib import Path
import sys
from lupa.lua54 import LuaRuntime
os.chdir(Path(__file__).resolve().parents[1])
for test in sys.argv[1:] or ['Policy','Integration']:
    vm=LuaRuntime(unpack_returned_tuples=True)
    vm.execute("package.path = './SIGILS-v4.3-source/?.lua;' .. package.path")
    vm.execute('assert(loadfile(...))()', 'tests/distribution'+test+'.test.lua')
