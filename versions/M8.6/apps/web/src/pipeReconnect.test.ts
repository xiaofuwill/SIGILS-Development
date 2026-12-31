import {describe,expect,it} from 'vitest';
import {FakeCc} from '../../../tests/support/fake-cc';
import {compactRequest} from '../../../packages/protocol/src/compact';
import {encodeFactory,decodeFactory} from '../../../packages/factory-model/src/slotCodec';
import {editPreview,example,wireExample} from './simulation';
import {reconnectBatch} from './pipeReconnect';

function commit(cc:FakeCc,request:ReturnType<typeof reconnectBatch>){
  const {v,...batch}=compactRequest({...request});expect(v).toBe(2);
  editPreview(cc,{...batch,type:'BatchRequest'});
  expect(decodeFactory(encodeFactory(cc.factory))).toEqual(cc.factory);
}

describe('单管道换口',()=>{
  it('共用出口与入口只改选中的一条，保留规则、开关和编号',()=>{
    const f=wireExample(),p=f.pipes.link4!;
    p.enabled=false;p.intervalTicks=20;p.itemRules=[{itemId:'minecraft:iron_ingot',match:'all',enabled:true,limit:12,refillBelow:0,refillTo:0,reserve:0,conditions:[]}];
    const before=structuredClone(f),cc=new FakeCc({factory:f});
    const ends={id:p.id,from:'bin1',to:'bin5'};
    const req=reconnectBatch(f,ends);expect(f).toEqual(before);
    expect(req.requests.map(q=>q.type)).toEqual(['PipeDel','PipeAdd']);
    commit(cc,req);expect(cc.factory.pipes).toEqual({...f.pipes,link4:{...p,...ends}});
  });
  it('移动液体管道的出口并同时保存运输设置',()=>{
    const f=example(),cc=new FakeCc({factory:f}),p=f.pipes.c!;
    commit(cc,reconnectBatch(f,{id:'c',from:'回流水',to:p.to},{limit:400,nickname:'新回路'}));
    expect(cc.factory.pipes.c).toEqual({...p,from:'回流水',limit:400,nickname:'新回路'});
  });
  it.each([2,3])('%i 条成员改接后还原分配顺序和权重',n=>{
    const f=example(),a=f.pipes.a!;
    if(n===3){
      f.pipes.third={...a,id:'third',to:'离线储桶'};
      f.distributions!.feed!.members.push({pipeId:'third',weight:3});
    }
    const req=reconnectBatch(f,{id:'a',from:a.from,to:'待复检'});
    expect(req.requests.at(-1)?.type).toBe(n===2?'DistributionAdd':'DistributionEdit');
    const cc=new FakeCc({factory:f});commit(cc,req);
    expect(cc.factory.distributions).toEqual(f.distributions);
    expect(cc.factory.pipes).toEqual({...f.pipes,a:{...a,to:'待复检'}});
  });
  it('拒绝无效容器、自连、流体混接和分配冲突',()=>{
    const f=example(),p=f.pipes.a!;
    const move=(from:string,to:string)=>()=>reconnectBatch(f,{id:'a',from,to});
    expect(move(p.from,p.to)).toThrow(/没有变化/);
    expect(move('unknown',p.to)).toThrow(/不存在/);
    expect(move(p.from,p.from)).toThrow(/同一容器/);
    expect(move(p.from,'进水罐')).toThrow(/液体/);
    expect(move('待复检',p.to)).toThrow(/同组来源/);
    expect(move(p.from,'备用输入')).toThrow(/重复/);
  });
  it('批量回执拒绝时原管道和分配组均不变',()=>{
    const f=example(),cc=new FakeCc({factory:f});
    const req=reconnectBatch(f,{id:'a',from:'铁锭供料',to:'待复检'});
    const add=req.requests[1]!;if(add.type==='PipeAdd')add.pipe.to='不存在';
    expect(()=>commit(cc,req)).toThrow(/not found|不存在/);expect(cc.factory).toEqual(f);
  });
});
