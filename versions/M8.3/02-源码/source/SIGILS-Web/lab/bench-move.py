from controller import load
from time import perf_counter
import json,statistics
lua,handle=load('default')
tick=lua.globals().labTick
for kind,key,id in [('tick','',''),('MachineEdit','machineId','minecraft:barrel_1'),('GroupEdit','groupId','minecraft:barrel_1:g1'),('GroupEdit','groupId','create:item_vault_82:g1')]:
    samples=[]
    for i in range(8):
        t=perf_counter()
        if kind=='tick': tick(i/10)
        else:
            msg={'type':kind,'v':2,'reqId':'move',key:id,'edits':{'x':20+i*20,'y':80}}
            reply=json.loads(handle(lua.table_from(msg,recursive=True)))
            assert reply['ok'],reply
        samples.append(round((perf_counter()-t)*1000,2))
    print(kind,id,samples,statistics.median(samples))
