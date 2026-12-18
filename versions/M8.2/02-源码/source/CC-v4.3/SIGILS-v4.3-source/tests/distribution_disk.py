"""Real temporary files + production save/load/recover, no game or lab services."""
import json
import os
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
from lupa.lua54 import LuaRuntime, lua_type

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)

def plain(value):
    if lua_type(value) != 'table':
        return value
    if len(value):
        return [plain(value[i]) for i in range(1, len(value)+1)]
    return {k: plain(v) for k, v in value.items()}

def start(folder):
    lua = LuaRuntime(unpack_returned_tuples=True)
    def path(raw):
        name = raw.removeprefix('/isolated/')
        assert name.startswith('factory-v2.json') and Path(name).name == name
        return folder/name
    def open_file(raw, mode):
        f = path(raw).open(mode, encoding='utf8', newline='')
        return lua.table(close=f.close, readAll=f.read, write=f.write)
    lua.globals().fs = lua.table(exists=lambda p: path(p).exists(), isDir=lambda p: path(p).is_dir(),
        open=open_file, delete=lambda p: path(p).unlink(), copy=lambda a,b: shutil.copyfile(path(a), path(b)),
        move=lambda a,b: path(a).rename(path(b)))
    lua.globals().decode = lambda text: lua.table_from(json.loads(text),recursive=True)
    lua.globals().encode = lambda value: json.dumps(plain(value), ensure_ascii=False, allow_nan=False)
    lua.execute("""
        package.path='./SIGILS-v4.3-source/?.lua;'..package.path
        package.loaded['sigils.logging']={LOGGER={warn=function() end,error=function() end}}
        os.epoch=function() return 123456 end
        shell={dir=function() return 'isolated' end}
        textutils={unserializeJSON=function(s) return decode(s) end}
        require('sigils.utils').serializeJson=function(v) return true,encode(v) end
        F=require('sigils.factory')
    """)
    return lua

with TemporaryDirectory(prefix='m82-', dir=Path(__file__).parent) as tmp:
    root = Path(tmp)
    vm = start(root)
    vm.execute("""
        local f={groups={},machines={},pipes={},distributions={},missing={},available={}}
        for _,id in ipairs({'s','a','b'}) do
          f.groups[id]={id=id,slots={{periphId=id,slot=1}}}
          f.machines[id]={id=id,groups={id}}
          if id~='s' then f.pipes[id]={id=id,from='s',to=id} end
        end
        f.distributions.d={name='矿石',mode='weighted',enabled=true,limit=30,intervalTicks=5,
          members={{pipeId='a',weight=1},{pipeId='b',weight=2}}}
        local runtime=require('sigils.distribution').snapshot(f)
        assert(runtime.d.total==0)
        F.saveFactory(f)
        f.distributions.d.enabled=false
        F.saveFactory(f)
    """)
    live = root/'factory-v2.json'
    data = json.loads(live.read_text('utf8'))['factory']['distributions']['d']
    assert set(data) == {'name','mode','enabled','limit','intervalTicks','members'} and data['name']=='矿石'
    start(root).execute("""
        local f=F.loadFactory()
        assert(not f.distributions.d.enabled and f.distributions.d.members[2].weight==2)
        assert(require('sigils.distribution').snapshot(f).d.total==0)
    """)
    live.write_text('corrupted', encoding='utf8')
    start(root).execute("""
        local r=F.recoverFactory()
        assert(r.recovered,r.reason)
        local d=F.loadFactory().distributions.d
        assert(d.enabled and d.name=='矿石' and d.members[2].weight==2)
    """)
    assert json.loads(live.read_text('utf8'))['factory']['distributions']['d']==dict(data,enabled=True)
    print('PASS: actual temporary JSON, fresh Lua VMs, pause persisted, runtime excluded, damaged primary recovered from backup')
