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
    # (not factory.groups), slots, ranges, diff, conditions and checks can be empty arrays.
    fields = dict(value.items())
    if not fields:
        return [] if key in ('diff', 'slots', 'ranges', 'machineGroups', 'conditions', 'checks') else {}
    if all(isinstance(k, int) for k in fields):
        return [from_lua(fields.get(i)) for i in range(1, max(fields) + 1)]
    return {k: from_lua(v, 'machineGroups' if k == 'groups' and 'id' in fields else k)
            for k, v in fields.items()}


def encode(value):
    return json.dumps(from_lua(value), allow_nan=False, separators=(',', ':'))


# Lua's Windows loader uses narrow paths; keep non-ASCII directory names in Python.
os.chdir(CC)


def load(preset=None, *, group_check=False):
    lua = LuaRuntime(unpack_returned_tuples=True)
    env = lua.globals()
    env.package.path = './?.lua'
    env.package.cpath = ''
    env.native_test = os.environ.get('SIGILS_NATIVE') == '1'
    env.workshop_demo = os.environ.get('SIGILS_WORKSHOP_DEMO') == '1'
    env.large_test = os.environ.get('SIGILS_LARGE_TEST') == '1'
    env.encode = encode
    env.parse_frame = lambda s: lua.table_from(json.loads(s), recursive=True)
    if preset:
        env.distribution_preset = lua.table_from(preset, recursive=True) if group_check else preset
        fixture = 'group-fixture.lua' if group_check else 'scenarios.lua'
        if not group_check and preset.startswith('r3'):
            fixture = 'r3-scenarios.lua'
        env.build_scene = lua.execute((HERE / fixture).read_text(encoding='utf-8'))
    handle = lua.execute((HERE / 'host.lua').read_text(encoding='utf-8'))
    return lua, handle


def serve(demo, incoming, *, trial=False):
    lua, handle = load(('r3line' if trial else 'default') if demo else None)
    print('ready', flush=True)
    for line in incoming:
        if line == b'\n':
            lua.globals().labTick(time.monotonic())
            print('tock', flush=True)
            continue
        # A dedicated prefix outside JSON: never reachable by an editor payload.
        if demo and line.startswith(b'!'):
            request = json.loads(line[1:])
            try:
                if request['action'] == 'reset':
                    if request.get('confirm') is not True:
                        print('{"ok":false}', flush=True)
                        continue
                    # New VM clears scheduler/counter/cache state. Publish only on success.
                    fresh, new_handle = load(request['preset'])
                    status = fresh.globals().labCommand(fresh.table_from({'action': 'status'}))
                    # Break the Python callback -> Lua runtime reference cycle.
                    lua.globals().parse_frame = None
                    lua, handle = fresh, new_handle
                else:
                    status = lua.globals().labCommand(lua.table_from(request))
                print(status, flush=True)
            except Exception as error:
                print(error, file=sys.stderr)
                print('{"ok":false}', flush=True)
            continue
        request = json.loads(line)
        print(handle(lua.table_from(request, recursive=True)), flush=True)


if __name__ == '__main__':
    trial = sys.argv[1:] == ['--trial']
    serve(trial or sys.argv[1:] == ['--distribution'], sys.stdin.buffer, trial=trial)
