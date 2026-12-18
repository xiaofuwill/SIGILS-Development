"""Check both captured JSON files and print only the key acceptance evidence."""
import json
from pathlib import Path
home=Path(__file__).resolve().parent
evidence=json.loads((home/'evidence.json').read_text('utf8'))
samples=json.loads((home/'wire-samples.json').read_text('utf8'))
assert len(evidence)==12 and all(r['exitCode']==0 for r in evidence)
for record in evidence:
    for line in record['stdout'].splitlines():
        if any(x in line for x in ('baseline:', 'original:', 'vault=', 'PASS', 'Distribution ', 'Test Files', ' Tests ', 'test_files=')):
            print(line[:320])
for sample in samples:
    if 'sample' in sample: print(sample['sample'])
    elif not sample['reply']['ok']: print(sample['request']['type'],sample['reply']['message'])
