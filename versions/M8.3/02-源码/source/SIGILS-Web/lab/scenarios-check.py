"""Offline integration tests. No sockets, relay, browser or persistent files."""
import json
import os
from contextlib import redirect_stdout
from io import StringIO
from controller import load, serve


def exercise(preset):
    lua, handle = load(preset)
    tick = lua.globals().labTick

    def command(action='status', **fields):
        result = json.loads(lua.globals().labCommand(lua.table_from(dict(action=action, **fields))))
        assert result['ok'], result
        return result

    def query(kind, **fields):
        payload = dict(v=2, reqId='lab', type=kind, **fields)
        if kind == 'FactoryGet': payload.update(stockPolicy=1,distributionPolicy=1,itemRules=1,itemDistribution=1)
        response = json.loads(handle(lua.table_from(payload, recursive=True)))
        assert response['ok'], response
        return response

    def report():
        return query('MonitorGet', groupIds=[])['distributions']['dist:demo']

    def totals():
        return [m['total'] for m in report()['members']]

    factory = query('FactoryGet')['factory']
    assert len(factory['machines']) == 9 and len(factory['pipes']) == 8
    assert factory['groups']['create:item_vault_82:g1']['ranges'][0][-1] == 63000
    first = command()
    targets = first['targets']
    assert len(targets) == 8 and first['source']['capacity'] == 63000*64
    if preset == 'default':
        assert [targets[k]['capacity'] for k in 'ABCDEFGH'] == [512,512,256,256,128,64,4096,8192]
        assert [targets[k]['rate'] for k in 'ABCDEFGH'] == [32,32,16,16,8,4,0,0]
        for i in range(21):
            tick(i/10)
        assert report()['recent5'] > 0 and all(n > 0 for n in totals())
        command('consume', enabled=False)
        command('fill', target='A')
        tick(2.3)
        assert command()['targets']['A']['count'] == 512
        command('rate', target='A', rate=10)
        command('consume', enabled=True)
        tick(2.4)  # no group round due yet
        assert command()['targets']['A']['count'] == 511
        command('supply', rate=0)
        command('clear', target='source')
        tick(2.7)
        assert command()['source']['count'] == 0
        command('supply', rate=10)
        tick(2.8)
        assert command()['source']['count'] == 1
        command('clear', target='A')
        offline = command('online', target='A', enabled=False)
        assert offline['update']['type'] == 'CcUpdatedFactory'
        assert query('FactoryGet')['factory']['missing']['minecraft:barrel_1']
        tick(3.0)
        assert report()['members'][0]['state'] == 'missing', report()
        assert command()['targets']['A']['count'] == 0
        assert command('fill', target='A')['targets']['A']['count'] == 512
        assert command('clear', target='A')['targets']['A']['count'] == 0
        command('online', target='A', enabled=True)
        assert not query('FactoryGet')['factory']['missing']
        command('consume', enabled=False)
        command('add', amount=100)
        tick(3.3)
        assert command()['targets']['A']['count'] > 0
        print('default: live samples, fill/clear, consumption, supply, detach/attach passed')
        return
    assert not first['consuming'] and not first['source']['rate']
    expected = {'roundRobin':[64]*4, 'equal':[33]*3, 'weighted':[100,200,300],
                'balance':[0,16,0], 'overflow':[13,51]}[preset]
    if preset == 'balance':
        assert [targets[k]['count'] for k in 'ABC'] == [64,128,32]
    for i in range(20):
        tick(i/10)
        if preset == 'roundRobin' and i<16:
            assert totals() == [16*((i+4-j)//4) for j in range(4)]
        if preset == 'weighted' and i<10:
            assert totals() == [(i+1)*n for n in (10,20,30)]
        if preset == 'balance' and i == 0:
            assert report()['available'] == 3, report()
    assert totals() == expected, (totals(), expected)
    result = command()
    assert result['source']['count'] + sum(expected) == first['source']['count']
    for k, delta in zip('GH' if preset=='overflow' else 'ABCD', expected):
        assert result['targets'][k]['count'] - targets[k]['count'] == delta
    print(preset, totals(), 'left', result['source']['count'])
    if preset == 'equal':
        command('add', amount=2)
        tick(2)
        assert totals() == [34]*3 and command()['source']['count'] == 0
        print('equal +2', totals(), 'left 0')
    if preset == 'overflow':
        command('clear', target='G')
        for i, amount in enumerate([1,2,100,600,37]):
            before = command()['source']['count']
            assert command('add', amount=amount)['source']['count'] == before+amount
            tick(2+i/10)
        assert totals()[1] == 51 and totals()[0] > 13


def stream_check():
    output = StringIO()
    with redirect_stdout(output):
        serve(True, [b'!{"action":"reset","preset":"equal","confirm":true}\n', b'\n',
                     b'!{"action":"status"}\n', b'!{"action":"add","amount":2}\n', b'\n',
                     b'!{"action":"status"}\n', b'!{"action":"online","target":"A","enabled":false}\n',
                     b'!{"action":"reset","preset":"default","confirm":true}\n',
                     b'{"v":2,"reqId":"test","type":"MonitorGet","groupIds":[]}\n'])
    ready, *responses = output.getvalue().splitlines()
    assert ready == 'ready'
    assert [i for i, line in enumerate(responses) if line == 'tock'] == [1, 4]
    initial, one, three, zero, detached, fresh, monitor = map(json.loads, (line for line in responses if line != 'tock'))
    assert [v['source']['count'] for v in (initial, one, three, zero)] == [100,1,3,0]
    assert [zero['targets'][k]['count'] for k in 'ABC'] == [34,34,34]
    assert detached['update']['type'] == 'CcUpdatedFactory'
    assert fresh['targets']['A']['online'] and monitor['distributions']['dist:demo']['total'] == 0
    print('private JSON-lines, VM resets, inventory, event, fresh counters passed')


def legacy_check():
    # Host-only smoke for existing fixtures, no real ports or external services.
    for workshop, large, expected in [('0','0',7), ('1','0',7), ('0','1',50)]:
        os.environ.update(SIGILS_WORKSHOP_DEMO=workshop, SIGILS_LARGE_TEST=large)
        lua, handle = load()
        factory = json.loads(handle(lua.table_from(dict(type='FactoryGet',v=2,reqId='legacy',stockPolicy=1,distributionPolicy=1,itemRules=1,itemDistribution=1))))['factory']
        assert len(factory['machines']) == expected and not factory['distributions']
        assert ('lab:spare' in factory['pipes']) == (workshop == '1')
    print('legacy 7, workshop spare, large 50 passed')


legacy_check()
stream_check()
for native in ['0','1']:
    os.environ['SIGILS_NATIVE'] = native
    print('SIGILS_NATIVE', native)
    for name in ['roundRobin','equal','weighted','balance','overflow','default']:
        exercise(name)
