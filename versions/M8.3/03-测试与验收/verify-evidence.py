"""Read-only audit of the saved round-one acceptance, not a replacement for running it."""
from pathlib import Path
import hashlib, json, re

here = Path(__file__).resolve().parent
root = here.parent
def load(path):
    return json.loads((here / path).read_text('utf8'))

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def verify():
    evidence = load('r1-evidence.json')
    assert len(evidence) == 18 and all(x['exitCode'] == 0 for x in evidence)
    outputs = {x['command']: x['stdout'] for x in evidence}
    lua = outputs['python -B -X utf8 _run_lua_tests.py']
    for i, row in enumerate(['12/20 receipts 0/16', '36/28 receipts 24/24', '60/32 receipts 48/28', '64/32 receipts 52/28'], 1):
        assert f'A01 round {i} target {row}' in lua
    assert 'lua_test_files=31 failures=0' in lua and 'Stock scheduler tests passed: 24' in lua
    assert re.search(r'Tests +513 passed', outputs['npm test'])
    assert 'PASS: real JSON frames' in outputs['python -B -X utf8 tests/item_disk.py']
    for native in (False, True):
        rows = [x for x in load('r1-wire-samples.json') if x['native'] == native]
        assert rows[0]['close'] == 4009 and rows[-1]['status']=='PASS'
        assert rows[-1]['multi']=={'iron':9,'coal':4} and rows[-1]['legacyIron']==12
        assert any(x.get('reply',{}).get('itemDetails',{}).get('rows',[{}])[0].get('reason')=='condition' for x in rows)
    bench = [s for s in lua.splitlines() if 'mode=items' in s]
    assert len(bench)==6 and all('src_list=5 src_detail=0' in s and 'moved=640' in s for s in bench)
    path = sorted((here/'r2-legacy').glob('*/results.json'))[-1]
    report = json.loads(path.read_text('utf8'))
    assert len(report['results'])==11 and all(r['pass'] and r['released'] for r in report['results'])
    assert path.stat().st_mtime >= (here/'r1-evidence.json').stat().st_mtime, 'rerun browser checks after this build'
    dist = root/'02-源码'/'source'/'SIGILS-Web'/'apps'/'web'/'dist'
    assert report['dist'] and all(sha(dist/name.lstrip('/'))==value for name,value in report['dist'].items())
    assert len((here/'baseline.sha256').read_text('utf8').splitlines())==290
    for row in (here/'baseline.sha256').read_text('utf8').splitlines():
        expected, name = row.split('  ',1)
        assert sha(root.parent/'sigils-M8.2'/'02-源码'/name)==expected, name
    print('Verified evidence, 290 original hashes, final browser run:',path.parent.name)
    for line in bench: print(line)
    print('releaseMs:', re.findall(r'releaseMs: (\d+)',path.read_text('utf8')))

if __name__=='__main__': verify()
