"""Local bound checks: a 63k source and a full 64 by 16 group, no sockets."""
import json
import os
import statistics
import time
from controller import load


def check(targets, size):
    ids = ['sample:id_%02d' % i for i in range(16)]
    src = 'minecraft:chest_0'
    stacks = [dict(itemId=item, count=64 * 6) for item in ids]
    lua, handle = load(dict(targets=targets, sourceSlots=size, stock=[dict(id=src, stacks=stacks)]), group_check=True)
    def query(kind, **fields):
        msg = dict(v=2, type=kind, reqId='scale', **fields)
        response = json.loads(handle(lua.table_from(msg, recursive=True)))
        assert response.get('ok'), str(response)[:900]
        return response
    rules = [dict(itemId=item, enabled=True, refillBelow=0, refillTo=0, reserve=1, limit=1,
                  match='all', conditions=[dict(side='source', itemId=i, op='gt', value=0) for i in ids[:4]]) for item in ids]
    members = []
    for i in range(1, targets+1):
        pid = 'p%d' % i
        pipe = {'id':pid, 'from':src+':g1', 'to':'minecraft:barrel_%d:g1'%i, 'mode':'natural',
                'enabled':True, 'itemRules':rules if i%2 else rules[::-1]}
        query('PipeAdd', pipe=pipe)
        members.append(dict(pipeId=pid, weight=i))
    group = dict(name='capacity', mode='equal', enabled=True, intervalTicks=0, limit=0,
                 members=members, itemOrder=ids)
    query('DistributionAdd', distributionId='g', distribution=group)
    env = lua.globals()
    def status():
        return json.loads(env.labCommand(lua.table_from({'action':'status'})))
    def monitor(**args):
        return query('MonitorGet', groupIds=[], manual=False, **args)
    samples = []
    for cycle in range(1, 5):
        start = time.perf_counter()
        env.labTick(cycle)
        samples.append(round((time.perf_counter()-start)*1000, 2))
        before = status()
        assert before['lists']=={src:1, **{'minecraft:barrel_%d'%i:1 for i in range(1,targets+1)}}, before['lists']
        n = min(128, targets*16)
        assert len(before['calls'])==n and all(c['moved']==1 for c in before['calls']), str(before)[:500]
        assert before['calls'][0]['itemId']==ids[cycle-1]
        summary = monitor()
        assert 'distributionDetails' not in summary and summary['distributions']['g']['total']==n*cycle
        rows = monitor(itemDistributionId='g')['distributionDetails']['rows']
        assert [x['itemId'] for x in rows]==ids and not any('members' in x for x in rows)
        assert sum(x['total'] for x in rows)==n*cycle
        selected = monitor(itemDistributionId='g',distributionItemId=ids[cycle-1])['distributionDetails']['rows']
        assert len(selected)==1 and len(selected[0]['members'])==targets
        assert all(len(x['checks'])==4 for x in selected[0]['members'])
        assert sum(x['total'] for x in selected[0]['members'])==selected[0]['total']
        assert before==status(), 'monitor must not read inventory or push'
    print(json.dumps(dict(native=os.getenv('SIGILS_NATIVE')=='1', slots=size, members=targets,
          items=16, calls_per_round=n, confirmed=n*cycle, ms=samples, median_ms=statistics.median(samples))))
    env.parse_frame = None


check(8, 63000)
check(64, 256)
