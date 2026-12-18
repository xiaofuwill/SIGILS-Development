"""Private JSON-lines bridge between the local relay and the real v4.3 controller."""
import json
import os
import sys
import time
from pathlib import Path

from lupa.lua54 import LuaRuntime, lua_type

HERE = Path(__file__).resolve().parent
CC = HERE.parents[1] / 'CC-v4.3' / 'SIGILS-v4.3-source' / 'SIGILS-v4.3-source'


def from_lua(value, key=None):
    if lua_type(value) != 'table':
        return value
    # Lua uses {} for both empty arrays and empty maps. Only machine.groups
    # (not factory.groups), slots and diff are arrays when empty.
    fields = dict(value.items())
    if not fields:
        return [] if key in ('diff', 'slots', 'ranges', 'machineGroups') else {}
    if all(isinstance(k, int) for k in fields):
        return [from_lua(fields.get(i)) for i in range(1, max(fields) + 1)]
    return {k: from_lua(v, 'machineGroups' if k == 'groups' and 'id' in fields else k)
            for k, v in fields.items()}


def encode(value):
    return json.dumps(from_lua(value), allow_nan=False, separators=(',', ':'))


lua = LuaRuntime(unpack_returned_tuples=True)
# Lua's Windows loader uses narrow paths; keep non-ASCII directory names in Python.
os.chdir(CC)
lua.globals().package.path = './?.lua'
lua.globals().package.cpath = ''
lua.globals().native_test = os.environ.get('SIGILS_NATIVE') == '1'
lua.globals().workshop_demo = os.environ.get('SIGILS_WORKSHOP_DEMO') == '1'
lua.globals().large_test = os.environ.get('SIGILS_LARGE_TEST') == '1'
lua.globals().encode = encode
lua.globals().parse_frame = lambda s: lua.table_from(json.loads(s), recursive=True)
handle = lua.execute((HERE / 'host.lua').read_text(encoding='utf-8'))
print('ready', flush=True)
for line in sys.stdin.buffer:
    if line == b'\n':
        lua.globals().labTick(time.monotonic())
        continue
    request = json.loads(line)
    print(handle(lua.table_from(request, recursive=True)), flush=True)
