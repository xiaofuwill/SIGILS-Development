import {describe,expect,it} from 'vitest';
import {FakeCc} from '../../../tests/support/fake-cc';
import {compactRequest} from '../../../packages/protocol/src/compact';
import {encodeFactory,decodeFactory} from '../../../packages/factory-model/src/slotCodec';
import {factoryToFlow} from './factoryToFlow';
import {buildGroupMerge} from './groupActions';
import {reconcileMachineMerge} from './mergeReconcile';
import {editPreview,example,mergeExample,mergeMachines} from './simulation';

describe('整合预览 · 拖动合并',()=>{
  it('液体槽在前也按物品左、液体右布局，不写入工厂',()=>{
    const factory=mergeExample();factory.machines.basin_17!.groups.reverse();
    const before=structuredClone(factory),view=factoryToFlow(factory);
    const item=view.nodes.find(n=>n.id==='basin_17_items')!,fluid=view.nodes.find(n=>n.id==='basin_17_fluid')!;
    expect(fluid.position.x).toBeGreaterThan(item.position.x+Number(item.style!.width));
    expect(fluid.position.y).toBe(item.position.y);expect(factory).toEqual(before);
  });
  it('同类容器垂直排布，保留已摆好的位置',()=>{
    const factory=mergeExample();
    factory.groups.added={id:'added',slots:[{periphId:'chest_13',slot:1}]};
    factory.machines.basin_17!.groups.push('added');
    Object.assign(factory.groups.basin_17_fluid!,{x:380,y:240});
    const nodes=factoryToFlow(factory).nodes;
    const pos=(id:string)=>nodes.find(n=>n.id===id)!.position;
    expect(pos('added').x).toBe(pos('basin_17_items').x);
    expect(pos('added').y).toBeGreaterThan(pos('basin_17_items').y);
    expect(pos('basin_17_fluid')).toEqual({x:380,y:240});
  });
  it('整机合并折叠同名同类容器并保留自动扩容归属',()=>{
    const before=mergeExample(),cc=new FakeCc({factory:before});
    const request={type:'MachineMerge',sourceMachineId:'basin_18',targetMachineId:'basin_17'};
    editPreview(cc,request);
    const factory=decodeFactory(encodeFactory(cc.factory));
    expect(reconcileMachineMerge(before,request,factory).outcome).toBe('success');
    expect(factory.groups.basin_17_items!.autoFull).toEqual({basin_17:18,basin_18:18});
    expect(factory.groups.basin_17_items!.slots).toHaveLength(36);
    expect(factory.groups.basin_17_fluid!.slots).toHaveLength(2);
    expect(before.groups.basin_17_items!.slots).toHaveLength(18);
  });
  it('接有管道的源容器保留原 ID 和连接',()=>{
    const f=mergeExample();f.pipes.p={id:'p',from:'basin_18_items',to:'main',enabled:true};
    const result=mergeMachines(f,'basin_18','basin_17');
    expect(result.machines.basin_17!.groups).toContain('basin_18_items');
    expect(result.pipes).toEqual(f.pipes);expect(result.groups.basin_18_fluid).toBeUndefined();
    expect(()=>encodeFactory(result)).not.toThrow();
  });
  it('同机容器合并按原顺序追加，禁止跨类型合并',()=>{
    const cc=new FakeCc({factory:mergeExample()});
    const request=buildGroupMerge(cc.factory,'spare','main',()=> 'test');
    const {v,...wire}=compactRequest({...request});expect(v).toBe(2);
    editPreview(cc,{...wire,type:'BatchRequest'});
    expect(cc.factory.groups.main!.slots.map(s=>s.slot)).toEqual(Array.from({length:18},(_,i)=>i+1));
    expect(cc.factory.groups.spare).toBeUndefined();
    expect(()=>buildGroupMerge(cc.factory,'basin_17_items','basin_17_fluid')).toThrow(/不能合并/);
  });
  it('删除成员后不足两条时解散分配组',()=>{
    const cc=new FakeCc({factory:example()});editPreview(cc,{type:'PipeDel',pipeId:'b'});
    expect(cc.factory.pipes.b).toBeUndefined();expect(cc.factory.pipes.a).toBeDefined();
    expect(cc.factory.distributions).toEqual({});expect(()=>encodeFactory(cc.factory)).not.toThrow();
  });
});
