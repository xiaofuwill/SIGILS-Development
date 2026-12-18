"""Round three only. Run serially in this checkout. No install, browser launch or persistent lab."""
import json, os, socket, subprocess, sys, shutil
from pathlib import Path
here=Path(__file__).resolve().parent
root=here.parent
src=root/'02-源码'/'source'
web=src/'SIGILS-Web'
cc=src/'CC-v4.3'/'SIGILS-v4.3-source'
assert root.name=='sigils-M8.3'
commands=[]
def run(folder,cmd, native=False):
    args=cmd.split()
    args[0]=shutil.which(args[0]) or args[0]
    env=dict(os.environ,SIGILS_TRACE='1' if 'group-check' in cmd else '0',SIGILS_NATIVE=str(int(native)),SIGILS_WORKSHOP_DEMO='0',SIGILS_LARGE_TEST='0')
    proc=subprocess.run(args,cwd=folder,env=env,capture_output=True,encoding='utf8',errors='replace',timeout=150)
    item=dict(directory=folder.relative_to(root).as_posix(),command=cmd,native=native,exitCode=proc.returncode,
              stdout=proc.stdout,stderr=proc.stderr)
    commands.append(item)
    print(proc.returncode,cmd,'native' if native else '',flush=True)
    if proc.returncode:
        print(proc.stdout[-1800:],proc.stderr[-1500:]);raise SystemExit(proc.returncode)
    return proc.stdout

def free(port):
    with socket.socket() as sock:
        if hasattr(socket,'SO_EXCLUSIVEADDRUSE'):sock.setsockopt(socket.SOL_SOCKET,socket.SO_EXCLUSIVEADDRUSE,1)
        sock.bind(('127.0.0.1',port))

run(web,'node node_modules/typescript/bin/tsc --noEmit --allowImportingTsExtensions --strict --skipLibCheck --module ESNext --target ES2022 --moduleResolution Bundler --jsx react-jsx lab/server.ts apps/web/src/LabPanel.tsx')
run(web,'node lab/labApi-check.mjs')
run(web,'node lab/r3-api-check.mjs')
run(web,'python -B -X utf8 lab/r3-check.py')
run(web,'python -B -X utf8 lab/scenarios-check.py')
run(cc,'python -B -X utf8 _run_lua_tests.py')
run(cc,'python -B -X utf8 tests/distribution_disk.py')
run(cc,'python -B -X utf8 tests/item_disk.py')
run(web,'node node_modules/typescript/bin/tsc --noEmit -p apps/web/tsconfig.json')
for cmd in ['npm run build:web','npm run typecheck','npm test','node --import tsx lab/codec-check.mjs']:
    run(web,cmd)
assets=''.join(p.read_text(encoding='utf8') for p in (web/'apps/web/dist/assets').glob('*.js'))
assert 'ws://127.0.0.1:3284' in assets and all('127.0.0.1:'+str(p) not in assets for p in (3281,3282,3283))
free(3381)
run(web,'node --import tsx lab/relay-check.mjs')
samples=[]
group_trace=[]
scale=[]
for native in [False,True]:
    scale.extend(json.loads(s) for s in run(web,'python -B -X utf8 lab/r3-scale.py',native).splitlines() if s.startswith('{'))
    free(3380)
    itemLog=run(web,'node --import tsx lab/item-check.mjs',native)
    sample=[json.loads(line) for line in itemLog.splitlines() if line.startswith('{')]
    assert sample[-1]['status']=='PASS' and sample[-1]['multi']=={'iron':9,'coal':4}
    samples.extend(sample)
    free(3380)
    run(web,'node --import tsx lab/smoke.mjs',native)
    free(3380)
    log=run(web,'node --import tsx lab/distribution-check.mjs',native)
    free(3380)
    free(3381)
    records=[json.loads(s) for s in run(web,'node --import tsx lab/group-check.mjs',native).splitlines() if s.startswith('{')]
    assert records[-1]['status']=='PASS' and any(r.get('test')=='wire' for r in records)
    group_trace.extend(records)
    commands[-1]['stdout']='\n'.join(json.dumps(row,ensure_ascii=False) for row in records if row['test'] not in ('wire','step'))
    free(3381)
    scale.extend(json.loads(s) for s in run(web,'python -B -X utf8 lab/group-scale.py',native).splitlines() if s.startswith('{'))
trace=[json.loads(line) for line in log.splitlines() if line.startswith('{')]
assert any(x.get('sample',{}).get('total')==93 for x in trace)
for name,data in [('r3-evidence.json',commands),('r3-group-samples.json',group_trace),('r3-scale.json',scale)]:
    (here/name).write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print('PASS',len(commands),'commands;',len(group_trace),'group records; editor target 3284')
