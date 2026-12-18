"""M8.3: real JSON and temporary files, isolated Lua VMs, no network or game.

Emulate CC's array/null markers by identity, never by guessing a field name.
The socket double feeds text frames to the production receiver and controller.
"""
from copy import deepcopy
import json
import os
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory

from lupa.lua54 import LuaRuntime, lua_type

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)


def start(folder):
    vm = LuaRuntime(unpack_returned_tuples=True)
    g = vm.globals()
    empty, null = vm.table(), vm.table()
    same = vm.eval('rawequal')

    def plain(value):
        if lua_type(value) != 'table':
            return value
        if same(value, empty):
            return []
        if same(value, null):
            return None
        if len(value):
            assert len(value) == len(list(value.keys()))
            return [plain(value[i]) for i in range(1, len(value) + 1)]
        return {k: plain(v) for k, v in value.items()}

    def decode(text, options=None):
        def convert(v):
            if isinstance(v, dict):
                return vm.table_from({k: convert(x) for k, x in v.items()})
            if isinstance(v, list):
                if not v and options and options.parse_empty_array:
                    return empty
                return vm.table_from([convert(x) for x in v])
            if v is None and options and options.parse_null:
                return null
            return v
        return convert(json.loads(text))

    def path(raw):
        name = raw.removeprefix('/isolated/')
        assert name.startswith('factory-v2.json') and Path(name).name == name
        return folder / name

    def open_file(raw, mode):
        f = path(raw).open(mode, encoding='utf8', newline='')
        return vm.table(close=f.close, readAll=f.read, write=f.write)

    g.fs = vm.table(exists=lambda p: path(p).exists(), isDir=lambda p: path(p).is_dir(),
                    open=open_file, delete=lambda p: path(p).unlink(),
                    copy=lambda a, b: shutil.copyfile(path(a), path(b)),
                    move=lambda a, b: path(a).rename(path(b)))
    g.textutils = vm.table(empty_json_array=empty, json_null=null, unserializeJSON=decode,
                           serializeJSON=lambda value, *args: json.dumps(plain(value), allow_nan=False))
    vm.execute("""
        unpack = table.unpack
        package.path='./SIGILS-v4.3-source/?.lua;'..package.path
        local function noop() end
        package.loaded['sigils.logging']={LOGGER={warn=noop,error=noop,flush=noop}}
        os.epoch=function() return 123456 end
        os.pullEvent=coroutine.yield
        shell={dir=function() return 'isolated' end}
        F=require('sigils.factory')
        local function copy(value)
          if type(value)~='table' then return value end
          local result={}
          for k,v in pairs(value) do result[k]=copy(v) end
          return result
        end
        require('sigils.utils').freezeTable=copy
        function connect(f)
          local buffer,reply='{"v":2,"ok":true,"stockPolicy":1,"distributionPolicy":1,"itemRules":1,"itemDistribution":1,"ccReconnectToken":"t"}'
          local ws={send=function(s) reply=s end,receive=function() return buffer end,close=noop}
          http={websocket=function() return ws end} -- no real connection
          parallel={waitForAny=function(rx) coroutine.yield();rx() end}
          local context={nativeSlotRanges=true}
          local socket=coroutine.wrap(function() require('sigils.websocket').doWebSocket(context) end)
          socket();socket('char','e')
          assert(context.ws==ws)
          require('sigils.slotRuntime').compact(f)
          local controller=coroutine.wrap(function() require('sigils.controller').listenForCcpipesEvents(context,f) end)
          controller()
          os.queueEvent=function(event,request) controller(event,copy(request)) end
          return function(text)
            buffer,reply=text,nil
            socket()
            assert(reply,'no acknowledgement')
            return reply
          end
        end
    """)
    return vm


def ask(send, kind, success=True, **fields):
    response = json.loads(send(json.dumps(dict(v=2, reqId='r', type=kind, **fields))))
    assert response['reqId'] == 'r' and response['respondingTo'] == kind and response['ok'] == success, response
    return response


iron = dict(itemId='minecraft:iron_ingot', enabled=True, refillBelow=16, refillTo=64,
            reserve=128, limit=24, match='all',
            conditions=[dict(side='target', itemId='minecraft:coal', op='ge', value=8)])
coal = dict(itemId='minecraft:coal', enabled=True, refillBelow=8, refillTo=32,
            reserve=32, limit=16, match='any', conditions=[])
rows = [iron, coal, dict(coal, itemId='m:x', enabled=False)]
caps = dict(stockPolicy=1, distributionPolicy=1, itemRules=1, itemDistribution=1)
with TemporaryDirectory(prefix='m83-items-', dir=ROOT / 'tests') as tmp:
    root = Path(tmp)
    live = root / 'factory-v2.json'
    first = start(root)
    send = first.execute("""
        local f={groups={},machines={},pipes={},distributions={},missing={},available={}}
        for _,id in ipairs({'s','a','b'}) do
          f.groups[id]={id=id,slots={{periphId=id,slot=1}}}
          f.machines[id]={id=id,groups={id}}
        end
        f.pipes.b={id='b',from='s',to='b'}
        return connect(f)
    """)
    pipe = {'id': 'a', 'from': 's', 'to': 'a', 'limit': 32, 'intervalTicks': 20, 'itemRules': rows}
    add = ask(send, 'PipeAdd', pipe=pipe)
    assert add['diff'][0]['pipes']['a'] == [pipe]
    before = live.read_bytes()
    assert json.loads(before)['factory']['pipes']['a'] == pipe
    malformed = [False, None, [], {}, [iron, iron], [dict(coal, conditions={})],
                 [dict(coal, conditions=None)], [dict(coal, conditions=[None])],
                 [dict(coal, extra=None)], [dict(iron, conditions=[dict(iron['conditions'][0], op='bad')])]]
    for bad in malformed:
        ask(send, 'PipeAdd', False, pipe=dict(pipe, id='other', itemRules=bad))
        if bad is not False:
            ask(send, 'PipeEdit', False, pipeId='a', edits=dict(itemRules=bad))
        assert live.read_bytes() == before
    ask(send, 'MachineEdit', machineId='a', edits=dict(x=123))
    assert json.loads(live.read_bytes())['factory']['pipes']['a'] == pipe
    # Even structurally valid JSON must not silently omit an entire policy or condition.
    before = live.read_bytes()
    first.execute("""
        local serialize=textutils.serializeJSON
        for _,fault in ipairs({'omit','empty','value'}) do
          textutils.serializeJSON=function(doc,...)
            if doc.factory then
              local p=doc.factory.pipes.a
              if fault=='omit' then p.itemRules=nil
              elseif fault=='empty' then p.itemRules[1].conditions=textutils.empty_json_array
              else p.itemRules[1].conditions[1].value=0 end
            end
            return serialize(doc,...)
          end
          assert(not pcall(F.saveFactory,F.loadFactory()))
        end
        textutils.serializeJSON=serialize
    """)
    assert live.read_bytes() == before
    second = start(root)
    send = second.execute('return connect(F.loadFactory())')
    assert ask(send, 'FactoryGet', **caps)['factory']['pipes']['a'] == pipe
    rev = rows[::-1]
    edit = ask(send, 'PipeEdit', pipeId='a', edits=dict(itemRules=rev))
    assert edit['diff'][0]['pipes']['a']['itemRules'] == [rows, rev]
    assert json.loads(live.read_bytes())['factory']['pipes']['a']['itemRules'] == rev
    original = json.loads(live.read_bytes())
    for bad in malformed:
        doc = deepcopy(original)
        doc['factory']['pipes']['a']['itemRules'] = bad
        live.write_text(json.dumps(doc), encoding='utf8')
        assert second.execute('return not F.isFactoryHealthy() and not pcall(F.loadFactory)')
    doc = deepcopy(original)
    doc['factory']['distributions']['d'] = dict(name='d', enabled=False, mode='equal', intervalTicks=0,
        limit=0, members=[dict(pipeId=x, weight=1) for x in ('a', 'b')])
    live.write_text(json.dumps(doc), encoding='utf8')
    assert second.execute('return not F.isFactoryHealthy() and not pcall(F.loadFactory)')
    third = start(root)
    send = third.execute('assert(F.recoverFactory().recovered); return connect(F.loadFactory())')
    assert ask(send, 'FactoryGet', **caps)['factory']['pipes']['a'] == pipe
    clear = ask(send, 'PipeEdit', pipeId='a', edits=dict(itemRules=False, stockItem='m:a', reserve=1))
    assert clear['diff'][0]['pipes']['a']['itemRules'] == [rows, 0, 0]
    assert 'itemRules' not in json.loads(live.read_bytes())['factory']['pipes']['a']
    assert 'itemRules' not in ask(send, 'FactoryGet', **caps)['factory']['pipes']['a']
    # A storage failure must not publish the staged conversion or alter the live file.
    before = live.read_bytes()
    third.execute("local open=fs.open; fs.open=function(p,m) if m=='w' then error('disk full') end; return open(p,m) end")
    fail = ask(send, 'PipeEdit', False, pipeId='a', edits=dict(itemRules=rows, stockItem='', reserve=0))
    assert 'save failed' in fail['message'] and live.read_bytes() == before
    assert start(root).execute('local p=F.loadFactory().pipes.a; return p.itemRules==nil and p.reserve==1')
    print('PASS: real JSON frames, [] vs {} vs null, V2 disk, fresh VMs, invalid groups, recovery, clear and failed write')


# Grouped policy: production JSON ingress, staged final validation, disk
# read-back and a fresh runtime. Local ordering is intentionally different.
with TemporaryDirectory(prefix='m83-dist-', dir=ROOT / 'tests') as tmp:
    root = Path(tmp)
    live = root / 'factory-v2.json'
    vm = start(root)
    send = vm.execute("""
        current={groups={},machines={},pipes={},distributions={},missing={},available={}}
        for _,id in ipairs({'s','a','b','c','d'}) do
          current.groups[id]={id=id,slots={{periphId=id,slot=1}}}
          current.machines[id]={id=id,groups={id}}
          if id~='s' then current.pipes[id]={id=id,from='s',to=id} end
        end
        return connect(current)
    """)
    names = ('a', 'b', 'c', 'd')
    order = [row['itemId'] for row in rows]
    group = dict(name='raw', enabled=True, mode='balance', intervalTicks=10, limit=30,
                 members=[dict(pipeId=x, weight=i+1) for i, x in enumerate(names)], itemOrder=order)
    local = {x: rows if x in ('a', 'c') else rows[::-1] for x in names}
    def patch(x, rules):
        return dict(type='PipeEdit', pipeId=x, edits=dict(itemRules=rules))

    snapshot = ask(send, 'FactoryGet', **caps)
    assert all(snapshot[k] == v for k, v in caps.items())
    create = [dict(type='DistributionAdd', distributionId='g', distribution=group)]
    create += [patch(x, local[x]) for x in names]
    result = ask(send, 'BatchRequest', requests=create)
    assert result['diff'][0]['distributions']['g'] == [group]
    for i, x in enumerate(names, start=1):
        assert result['diff'][i]['pipes'][x]['itemRules'] == [local[x]]
    before = live.read_bytes()
    original = json.loads(before)
    assert original['factory']['distributions'] == {'g': group}
    assert ask(send, 'FactoryGet', **caps)['factory'] == original['factory']
    for bad in [None, False, {}, [], [None], [order[0]]*3, order[:2], order+['m:z'], ['m:Z']]:
        fail = ask(send, 'DistributionEdit', False, distributionId='g', distribution=dict(group, itemOrder=bad))
        assert fail['diff'] == [] and live.read_bytes() == before
    change = dict(group, itemOrder=order[::-1], mode='weighted')
    edit = dict(type='DistributionEdit', distributionId='g', distribution=change)
    updates = [patch(x, [dict(row, reserve=11) if row['itemId']==iron['itemId'] else row
                         for row in local[x]]) for x in names]
    fail = ask(send, 'BatchRequest', False, requests=[edit, *updates[:-1]])
    assert 'reserve' in fail['message'] and fail['diff'] == [] and live.read_bytes() == before
    assert ask(send, 'FactoryGet', **caps)['factory'] == original['factory']
    # A syntactically valid but wrong group must not replace the live file,
    # even when the serializer modifies its input before encoding.
    vm.execute("""
        local serialize=textutils.serializeJSON
        for _,fault in ipairs({'drop','order','weight'}) do
          textutils.serializeJSON=function(doc,...)
            if doc.factory then
              local d=doc.factory.distributions.g
              if fault=='drop' then doc.factory.distributions.g=nil
              elseif fault=='order' then d.itemOrder[1],d.itemOrder[2]=d.itemOrder[2],d.itemOrder[1]
              else d.members[1].weight=99 end
            end
            return serialize(doc,...)
          end
          assert(not pcall(F.saveFactory,F.loadFactory()))
        end
        textutils.serializeJSON=serialize
    """)
    assert live.read_bytes() == before
    ok = ask(send, 'BatchRequest', requests=[edit, *updates])
    assert ok['diff'][0]['distributions']['g'] == [0, change]
    saved = json.loads(live.read_bytes())
    assert saved['factory']['distributions'] == {'g': change}
    assert saved['factory'] == ask(send, 'FactoryGet', **caps)['factory']
    fresh = start(root)
    send = fresh.execute('current=F.loadFactory(); return connect(current)')
    assert ask(send, 'FactoryGet', **caps)['factory'] == saved['factory']
    fresh.execute("""
        local D=require('sigils.distribution')
        local detail=D.details(current,'g','minecraft:coal')
        assert(#detail.rows==1 and #detail.rows[1].members==4 and detail.rows[1].total==0)
        assert(D.snapshot(current).g.total==0)
    """)
    # One source deletion shrinks the same group more than once in a single
    # delta list. CC's freezeTable cannot serialize shared table identities.
    fresh.execute("""
        local staged=F.loadFactory()
        local seen={}
        local function check(t)
          if type(t)~='table' then return end
          assert(not seen[t],'duplicate table in cascade')
          seen[t]=true
          for _,v in pairs(t) do check(v) end
        end
        local diff=F.groupDel(staged,'s')
        check(diff)
        assert(not next(staged.pipes) and not next(staged.distributions))
    """)
    # Corrupt each representation independently, then recover the previous
    # group and all four sets of rules from the last known good backup.
    for fault in ('omit', 'null', 'duplicate', 'reserve', 'mix', 'uncovered'):
        damaged = deepcopy(saved)
        config = damaged['factory']['distributions']['g']
        pipe = damaged['factory']['pipes']['b']
        if fault == 'omit': del config['itemOrder']
        elif fault == 'null': config['itemOrder'] = None
        elif fault == 'duplicate': config['itemOrder'][1] = config['itemOrder'][0]
        elif fault == 'reserve': pipe['itemRules'][0]['reserve'] = 0
        elif fault == 'mix': del pipe['itemRules']
        else: config['itemOrder'].pop()
        live.write_text(json.dumps(damaged), encoding='utf8')
        assert fresh.execute('return not F.isFactoryHealthy() and not pcall(F.loadFactory)')
    recovered = start(root)
    send = recovered.execute('assert(F.recoverFactory().recovered); current=F.loadFactory(); return connect(current)')
    assert ask(send, 'FactoryGet', **caps)['factory'] == original['factory']
    # A split and a machine merge preserve all grouped routes and policies.
    ask(send, 'BatchRequest', requests=[
        dict(type='GroupAdd', machineId='s', group=dict(id='extra', ranges=[['s',1,1]])),
        dict(type='GroupEdit', groupId='s', edits=dict(ranges=[['s',2,3]])),
    ])
    ask(send, 'MachineMerge', sourceMachineId='b', targetMachineId='c')
    merged = ask(send, 'FactoryGet', **caps)['factory']
    assert merged['distributions'] == {'g': group} and merged['pipes'] == original['factory']['pipes']
    assert 'b' not in merged['machines'] and 'b' in merged['machines']['c']['groups']
    # 4 -> 3 -> 2 -> dissolution. Every replacement keeps its own order;
    # deleting a member must not clear other members' itemRules.
    result = ask(send, 'BatchRequest', requests=[dict(type='PipeDel', pipeId=x) for x in ('a','b')])
    for i, delta in enumerate(result['diff']):
        assert delta['distributions']['g'] == [0, dict(group, members=group['members'][i+1:])]
        assert delta['pipes'][names[i]][0]['itemRules'] == local[names[i]]
    assert len(result['diff']) == 2 and 'dissolvedDistributionIds' not in result
    remaining = live.read_bytes()
    recovered.execute("local open=fs.open; fs.open=function(p,m) if m=='w' then error('disk full') end; return open(p,m) end")
    fail = ask(send, 'PipeDel', False, pipeId='c')
    assert 'save failed' in fail['message'] and 'dissolvedDistributionIds' not in fail
    assert live.read_bytes() == remaining and recovered.execute('return current.pipes.c~=nil and #current.distributions.g.members==2')
    restarted = start(root)
    send = restarted.execute('return connect(F.loadFactory())')
    assert ask(send, 'FactoryGet', **caps)['factory'] == json.loads(remaining)['factory']
    result = ask(send, 'PipeDel', pipeId='c')
    assert result['dissolvedDistributionIds'] == ['g'] and result['diff'][0]['distributions']['g'] == [0,0,0]
    final = json.loads(live.read_bytes())['factory']
    assert final['distributions'] == {} and final['pipes']['d']['itemRules'] == local['d']
    assert ask(send, 'FactoryGet', **caps)['factory'] == final
    print('PASS: group order, atomic reserve updates, ordered diffs, JSON loss guard, recovery, failed save and dissolution')
