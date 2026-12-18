"""Single-step driver for group-check.mjs; stdin only, never a network endpoint."""
import json
import sys
from controller import load


def main():
    lua = None
    print('ready', flush=True)
    for line in sys.stdin.buffer:
        command = json.loads(line)
        if 'setup' in command:
            if lua is not None:
                lua.globals().parse_frame = None
            lua, handle = load(command['setup'], group_check=True)
            clock = 0
            print('{"ok":true}', flush=True)
            continue
        env = lua.globals()
        if 'request' in command:
            response = handle(lua.table_from(command['request'], recursive=True))
        else:
            if 'step' in command:
                clock += command['step']
                env.labTick(clock)
                command = {'action': 'status'}
            response = env.labCommand(lua.table_from(command, recursive=True))
        print(response, flush=True)


if __name__ == '__main__':
    main()
