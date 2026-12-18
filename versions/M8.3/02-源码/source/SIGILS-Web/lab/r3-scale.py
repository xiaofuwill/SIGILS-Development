"""Local 63k sparse-source sweep. No port, game, or filesystem controller writes."""
import json, os, statistics, time
from controller import load


def check(n, targets):
    ids = ['sample:id_%02d' % i for i in range(n)]
    src = 'minecraft:chest_0'
    stacks = [dict(itemId=item, count=384) for item in ids]
    lua, handle = load(dict(targets=targets, sourceSlots=63000, stock=[dict(id=src, stacks=stacks)]), group_check=True)
    # Count public detail calls, not the local copies made to materialize list().
    lua.execute('''
      local wrap = peripheral.wrap
      details = 0
      peripheral.wrap = function(id)
        local dev = wrap(id)
        if dev and dev.getItemDetail then
          local read = dev.getItemDetail
          dev.getItemDetail = function(...) details=details+1;return read(...) end
        end
        return dev
      end
    ''')
    def query(kind, **fields):
        msg = dict(v=2, type=kind, reqId='scale', **fields)
        raw = handle(lua.table_from(msg, recursive=True))
        result = json.loads(raw)
        assert result.get('ok'), str(result)[:900]
        return result, len(raw.encode('utf8'))
    rules = [dict(itemId=item, enabled=True, refillBelow=0, refillTo=0, reserve=1, limit=1,
                  match='all', conditions=[dict(side='source', itemId=i, op='gt', value=0) for i in ids[:4]]) for item in ids]
    members = []
    for i in range(1, targets+1):
        pid = 'p%d' % i
        pipe = {'id':pid, 'from':src+':g1', 'to':'minecraft:barrel_%d:g1'%i, 'mode':'natural',
                'enabled':True, 'itemRules':rules if i%2 else rules[::-1]}
        query('PipeAdd', pipe=pipe)
        members.append(dict(pipeId=pid, weight=i))
    if targets>1:
        group = dict(name='capacity', mode='equal', enabled=True, intervalTicks=0, limit=0, members=members, itemOrder=ids)
        query('DistributionAdd', distributionId='g', distribution=group)
    env = lua.globals()
    def status():
        return json.loads(env.labCommand(lua.table_from({'action':'status'})))
    def monitor(**args):
        return query('MonitorGet', groupIds=[], manual=False, **args)
    samples, details = [], []
    for cycle in range(1, 6):
        env.details=0
        start = time.perf_counter()
        env.labTick(cycle)
        samples.append(round((time.perf_counter()-start)*1000, 2))
        details.append(env.details)
        before = status()
        assert before['lists']=={src:1, **{'minecraft:barrel_%d'%i:1 for i in range(1,targets+1)}}, before['lists']
        assert len(before['calls'])==n*targets and all(c['moved']==1 for c in before['calls']), before['calls'][:2]
        summary, base = monitor()
        assert 'distributionDetails' not in summary and 'itemDetails' not in summary
        if targets==1:
            row, expanded = monitor(itemPipeId='p1')
            rows=row['itemDetails']['rows']
            focus=None
        else:
            row, expanded = monitor(itemDistributionId='g')
            rows=row['distributionDetails']['rows']
            sel, focus = monitor(itemDistributionId='g',distributionItemId=ids[0])
            assert len(sel['distributionDetails']['rows'][0]['members'])==targets
        assert [x['itemId'] for x in rows]==ids
        assert sum(x['total'] for x in rows)==n*targets*cycle
        assert before==status() and details[-1]==env.details, 'monitor must not read inventory or push'
    print(json.dumps(dict(native=os.getenv('SIGILS_NATIVE')=='1',slots=63000,members=targets,items=n,
        lists=len(before['lists']),details=details,confirmed=n*targets*cycle,ms=samples,median_ms=statistics.median(samples),
        json_bytes=dict(summary=base,rows=expanded,member_focus=focus))))
    env.parse_frame = None


for count in (1,4,16):
    for members in (1,4,8):
        check(count,members)
