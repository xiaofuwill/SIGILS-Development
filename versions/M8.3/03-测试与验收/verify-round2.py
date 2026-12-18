"""Verify saved evidence without starting any service or connecting to a site."""
import hashlib, json, sys
from pathlib import Path
here=Path(__file__).resolve().parent
read=lambda p: json.loads(p.read_text(encoding='utf8'))
commands=read(here/'r2-evidence.json')
assert len(commands)==22 and all(c['exitCode']==0 for c in commands)
assert any('lua_test_files=32 failures=0' in c['stdout'] and 'Item distribution scheduler tests passed: 28' in c['stdout'] for c in commands)
assert any('530 passed' in c['stdout'] and '47 passed' in c['stdout'] for c in commands)
records=read(here/'r2-group-samples.json')
for native in (False,True):
    rows=[r for r in records if r['native']==native]
    assert rows[-1]['status']=='PASS'
    samples={r['test']:r for r in rows}
    assert samples['A05 equal']['left']==[1,2]
    assert samples['A05 weighted 1:2:3']['received']==[[100,10],[200,20],[300,30]]
    assert samples['A06 balance']['received']==[[16,0],[0,16]]
    assert samples['A06 overflow']['received']==[[0,11],[20,0]]
    assert samples['A06 roundRobin']['received']==[[0,4],[4,0],[0,0]]
    assert samples['A07 shared group and pipe quotas']['total']==30
    assert samples['A07 unknown ACK']['confirmed']==6
    assert all(r['request']['reqId']==r['reply']['reqId'] for r in rows if r['test']=='wire')
scale=read(here/'r2-scale.json')
assert len(scale)==4 and all(s['confirmed']==512 and s['calls_per_round']==128 for s in scale)
report=read(Path(sys.argv[1]) if len(sys.argv)>1 else here/'r2-legacy/2026-12-18T15-45-24.627Z/results.json')
assert len(report['results'])==11 and [r['name'] for r in report['results']]==report['cases']
assert all(r['pass'] and r['released'] for r in report['results'])
root=here.parent/'02-源码/source/SIGILS-Web/apps/web/dist'
for key,digest in report['dist'].items():
    path=(root/key.lstrip('/')).resolve()
    assert path.is_relative_to(root) and hashlib.sha256(path.read_bytes()).hexdigest()==digest
print('PASS: 22 commands,',len(records),'group records, 4 scale sets, 11 browser cases and build hashes')
