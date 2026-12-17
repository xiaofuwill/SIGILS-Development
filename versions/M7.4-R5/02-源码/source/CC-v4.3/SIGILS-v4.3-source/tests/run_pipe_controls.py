"""Run offline from any cwd: python tests/run_pipe_controls.py [other.test.lua ...]."""
import os
from pathlib import Path
import sys

from lupa.lua54 import LuaRuntime

os.chdir(Path(__file__).resolve().parent.parent)
for name in ('pipeControls.test.lua', 'pipeExecution.test.lua', *sys.argv[1:]):
    print(name, flush=True)
    lua = LuaRuntime(unpack_returned_tuples=True)
    lua.execute("package.path = './SIGILS-v4.3-source/?.lua;' .. package.path")
    lua.execute('assert(loadfile(...))()', 'tests/' + name)
