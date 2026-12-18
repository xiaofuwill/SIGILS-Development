"""No network, editor, disk saves or second scheduler. Exercise the real Lua runner."""
import json
import os
from contextlib import redirect_stdout
from io import StringIO
from controller import load, serve

IRON, COAL = 'minecraft:iron_ingot', 'minecraft:coal'
CAPS = dict(stockPolicy=1, distributionPolicy=1, itemRules=1, itemDistribution=1)


def pair(inv):
    return tuple(inv['items'][k] for k in (IRON, COAL))


def check(preset):
    lua, handle = load(preset)
    tick = lua.globals().labTick

    def cmd(action='status', ok=True, **fields):
        result = json.loads(lua.globals().labCommand(lua.table_from(dict(action=action, **fields))))
        assert result['ok'] == ok, result
        return result

    def query(kind='MonitorGet', **fields):
        req = dict(type=kind, v=2, reqId='r3', **fields)
        if kind == 'MonitorGet':
            req['groupIds'] = []
        data = json.loads(handle(lua.table_from(req, recursive=True)))
        assert data['ok'], data
        return data

    first = cmd()
    assert first['preset'] == preset and first['round'] == 0 and not first['running']
    assert first['source']['capacity'] == 63000*64
    assert sorted(first['targets']) == list('ABCDEFGH')
    factory = query('FactoryGet', **CAPS)['factory']
    assert factory['groups']['create:item_vault_82:g1']['ranges'][0][-1] == 63000
    pipes = factory['pipes']
    assert len(pipes) == 8 and all(not pipes['lab:'+k]['enabled'] for k in 'EFGH')
    assert all([r['itemId'] for r in p['itemRules']] == [IRON, COAL] for p in pipes.values())
    tick(50)
    tick(100)
    assert cmd() == first

    def step(n, source, *targets):
        result = cmd('step')
        assert result['round'] == n and not result['running']
        actual = [pair(result['source'])] + [pair(result['targets'][k]) for k in 'ABCD'[:len(targets)]]
        assert actual == [source, *targets], (preset, n, actual)
        tick(1000+n)
        assert cmd() == result
        return result

    if preset == 'r3line':
        assert not factory['distributions'] and [k for k,p in pipes.items() if p['enabled']] == ['lab:A']
        assert pair(first['source']) == (200,80) and pair(first['targets']['A']) == (12,4)
        for i, target in enumerate([(12,20),(36,28),(60,32),(64,32)],1):
            step(i,(212-target[0],84-target[1]),target)
            detail = query(itemPipeId='lab:A')['itemDetails']
            assert detail['sampledAtMs'] == 100*i
            assert [r['total'] for r in detail['rows']] == [target[0]-12,target[1]-4]
            if i == 1:
                assert detail['rows'][0]['reason'] == 'condition'
                assert detail['rows'][0]['checks'][0]['value'] == 4
        custom = 'test:item_1/red'
        cmd('add',target='source',itemId=custom,amount=129)
        cmd('consume',target='source',itemId=custom,amount=65)
        assert cmd()['source']['items'][custom] == 64
        cmd('clear',target='source',itemId=custom)
        before = cmd()
        cmd('consume',target='source',itemId=custom,amount=1,ok=False)
        cmd('add',target='F',itemId=IRON,amount=65,ok=False)
        cmd('consume',target='source',itemId=IRON,amount=-1,ok=False)
        cmd('add',target='source',itemId='BAD:id',amount=1,ok=False)
        assert cmd() == before
        cmd('add',target='F',itemId=IRON,amount=1)
        cmd('add',target='F',itemId=COAL,amount=1,ok=False)
        assert pair(cmd()['targets']['F']) == (1,0)
        cmd('clear',target='A',itemId=IRON)
        detached = cmd('online',target='A',enabled=False)
        assert detached['update']['type'] == 'CcUpdatedFactory'
        assert not detached['targets']['A']['online'] and pair(detached['targets']['A']) == (0,32)
        step(5,(148,52),(0,32))
        assert query('FactoryGet', **CAPS)['factory']['missing']['minecraft:barrel_1']
        cmd('online',target='A',enabled=True)
        step(6,(128,52),(20,32))
        assert query(itemPipeId='lab:A')['itemDetails']['rows'][0]['total'] == 72
        cmd('run')
        cmd('step',ok=False)
        tick(2000)
        tick(4000)
        assert cmd()['round'] == 8 and cmd()['running']
        stopped = cmd('pause')
        tick(6000)
        assert not stopped['running'] and cmd() == stopped
        cmd('clear',target='A',ok=False)
        cmd('add',amount=2,ok=False)
    elif preset == 'r3equal':
        step(1,(1,2),*((33,1),)*3)
        cmd('add',target='source',itemId=IRON,amount=2)
        cmd('add',target='source',itemId=COAL,amount=1)
        step(2,(0,0),*((34,2),)*3)
    elif preset == 'r3weighted':
        step(1,(0,0),(100,10),(200,20),(300,30))
    elif preset == 'r3roundRobin':
        step(1,(8,8),(0,4),(4,0),(0,0))
        step(2,(4,4),(0,4),(4,4),(4,0))
    elif preset == 'r3balance':
        step(1,(0,0),(24,48),(48,24))
    elif preset == 'r3overflow':
        step(1,(0,0),(0,11),(20,0))
        cmd('add',target='source',itemId=IRON,amount=2)
        step(2,(0,0),(2,11),(20,0))
    elif preset == 'r3limit':
        step(1,(0,30),(12,0),(3,9),(0,6))
        step(2,(0,0),(12,12),(3,21),(0,12))
    elif preset == 'r3fault':
        step(1,(5,15),(6,0),(4,0),(0,0))
        report = query(itemDistributionId='dist:demo')
        assert report['distributions']['dist:demo']['total'] == 6
        assert [r['total'] for r in report['distributionDetails']['rows']] == [6,0]
        cmd('step')
        assert query()['distributions']['dist:demo']['total'] == 16
    print('PASS', preset)


def stream():
    out = StringIO()
    with redirect_stdout(out):
        serve(True, [b'!{"action":"status"}', b'\n', b'!{"action":"step"}',
                     b'!{"action":"reset","preset":"default"}', b'!{"action":"status"}',
                     b'!{"action":"reset","preset":"r3equal","confirm":true}',
                     b'!{"action":"run"}', b'\n', b'!{"action":"pause"}', b'\n',
                     b'!{"action":"status"}'], trial=True)
    first,one,denied,again,fresh,live,paused,final = [json.loads(s) for s in out.getvalue().splitlines() if s.startswith('{')]
    assert first['preset']=='r3line' and not first['running'] and first['round']==0
    assert one['round']==1 and not denied['ok'] and one==again
    assert fresh['preset']=='r3equal' and fresh['round']==0 and not fresh['running']
    assert live['running'] and not paused['running'] and paused['round']==1 and final==paused
    print('PASS isolated trial startup, reset confirmation, simulation without editor')


if __name__ == '__main__':
    stream()
    for native in ('0','1'):
        os.environ['SIGILS_NATIVE'] = native
        print('SIGILS_NATIVE',native)
        for name in ('r3line','r3equal','r3weighted','r3roundRobin','r3balance','r3overflow','r3limit','r3fault'):
            check(name)
