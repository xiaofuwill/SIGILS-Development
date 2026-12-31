// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, within } from '@testing-library/react';
import { EMPTY_FACTORY, type Factory, type ItemRule } from '../../../packages/factory-model/src/index';
import { compactRequest } from '../../../packages/protocol/src/compact';
import { DistributionInspector, PipeActions, useDistributionWorkspace } from './DistributionWorkspace';
import { newDistribution } from './distributionCanvas';
import { addProblem, emptyItems, itemBatch, projectItems } from './distributionItems';
import { distributionChecks } from './distributionEdit';

beforeEach(()=>vi.stubGlobal('React', React));
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const a='minecraft:iron_ingot', b='minecraft:coal', c='mod:part/c';
function row(itemId:string,reserve=0):ItemRule {
  return {itemId,reserve,enabled:true,limit:4,refillBelow:1,refillTo:5,match:'any',
    conditions:[{side:'source',itemId:'mod:input',op:'ge',value:8}]};
}
function fixture(existing=false):Factory {
  const f=structuredClone(EMPTY_FACTORY);
  for (const id of ['source','A','B','C']) f.groups[id]={id,slots:[{periphId:id,slot:1}]};
  f.pipes.p={id:'p',from:'source',to:'A',itemRules:[row(a,128),row(b)]};
  f.pipes.q={id:'q',from:'source',to:'B',enabled:false,itemRules:existing?[row(b),row(a,128)]:[row(c),row(a,64)]};
  if (existing) f.distributions={g:newDistribution(f,['p','q'])};
  return f;
}
const ids=['p','q'];
const sendRequest=vi.fn((_batch:ReturnType<typeof itemBatch>)=> 'req');
const onItem=vi.fn();
function Harness({factory,reply,selection=ids,omit=()=>{}}:{factory:Factory;reply?:{ok:boolean;message?:string};selection?:string[];omit?:(id:string)=>void}) {
  const connection={sendRequest,requestResults:{req:reply}} as unknown as Parameters<typeof useDistributionWorkspace>[1];
  const ws=useDistributionWorkspace(factory,connection,true,'scope');
  return ws.session ? <DistributionInspector ws={ws} samples={{}} stocks={{}} onItem={onItem} stale={true}/>
    : <PipeActions ws={ws} ids={selection} allowChange start={d=>ws.open('g',d,true)}
      select={id=>ws.open(id,factory.distributions![id]!)} omit={omit}/>;
}
const change=(node:HTMLElement,value:string)=>fireEvent.change(node,{target:{value}});
const disabled=(node:HTMLElement)=>(node as HTMLButtonElement).disabled;

describe('组内逐项协调',()=>{
  beforeEach(()=>{sendRequest.mockClear();onItem.mockClear();});
  it('框选冲突按原因合并，只显示选择序号和昵称，移出时仍使用原始管道 ID',()=>{
    const f=fixture(),omit=vi.fn();
    const selection=Array.from({length:6},(_,i)=>'90f78eae-feb9-434d-acf7-fadf8906afc'+i);
    const [src,other,target]=['create:creative_crate_0:g1','minecraft:barrel_177:g1','create:creative_crate_39:g1'] as const;
    for(const id of [src,other,target])f.groups[id]={id,slots:[{periphId:id,slot:1}]};
    selection.forEach((id,i)=>{f.pipes[id]={id,from:i?other:src,to:target,...(i===2?{nickname:'返料'}:{})};});
    const ui=render(<Harness factory={f} selection={selection} omit={omit}/>);
    const alert=ui.getByRole('alert');
    expect(alert.textContent).not.toMatch(/90f78eae|create:|minecraft:|:g1/);
    expect(within(alert).getAllByText(/来源不一致/)).toHaveLength(1);
    expect(within(alert).getAllByText(/目标与 #1 重复/)).toHaveLength(1);
    expect(alert.textContent).toContain('#2、#3、#4、#5、#6');
    expect(disabled(ui.container.querySelector('#dist-create')!)).toBe(true);
    fireEvent.click(within(alert).getByText('移出选择 · #3 返料'));
    expect(omit).toHaveBeenCalledWith(selection[2]);expect(sendRequest).not.toHaveBeenCalled();
  });
  it('可协调的保留量差异也用序号引用首条管道',()=>{
    const f=fixture(),ref='1819712d-bd71-4614-99e3-9aa387c4d5ba';
    f.pipes[ref]={...f.pipes.p!,id:ref};delete f.pipes.p;
    const ui=render(<Harness factory={f} selection={[ref,'q']}/>);
    const text=ui.getByRole('alert').textContent;
    expect(text).not.toContain(ref);expect(text).toContain('#1 为 128');
    expect(disabled(ui.container.querySelector('#dist-create')!)).toBe(false);
  });
  it('控制器拒绝保存时按提交顺序显示序号，保留原因、组名和物品注册名',()=>{
    const f=fixture(true);
    const selection=['1819712d-bd71-4614-99e3-9aa387c4d5ba','90f78eae-feb9-434d-acf7-fadf8906afca'];
    const source='create:creative_crate_39:g1',groupId='dist:6ae69f98-b00c-473e-8f8a-427ba944c98a';
    f.groups[source]={...f.groups.source!,id:source,nickname:'原料槽'};
    const originals=[f.pipes.p!,f.pipes.q!];
    f.pipes=Object.fromEntries(selection.map((id,i)=>[id,{...originals[i]!,id,from:source}]));
    f.distributions={[groupId]:{...newDistribution(f,selection),name:'主供料'}};
    const ui=render(<Harness factory={f} selection={selection}/>);
    fireEvent.click(ui.getByText(/所属分配组/));fireEvent.click(ui.getByLabelText('上移 '+selection[1]));
    fireEvent.click(ui.getByText('预览统一设置'));fireEvent.click(ui.getByText('确认并一次提交'));
    const reply={ok:false,message:groupId+'，'+selection[1]+' 来源 '+source+' 不支持 minecraft:iron_ingot'};
    ui.rerender(<Harness factory={f} selection={selection} reply={reply}/>);
    expect(ui.getByRole('alert').textContent).toBe('主供料，#1 来源 原料槽 不支持 minecraft:iron_ingot');
    expect(reply.message).toContain(groupId);
    expect(sendRequest).toHaveBeenCalledTimes(1);
    expect(disabled(ui.getByText('预览统一设置'))).toBe(false);
  });
  it('只放行可协调差异，来源、优先级、归属和混用依然阻止进入',()=>{
    const f=fixture();
    const ui=render(<Harness factory={f}/>);
    const blocked=()=>disabled(ui.container.querySelector('#dist-create')! as HTMLElement);
    expect(blocked()).toBe(false);
    for(const patch of [{from:'C'},{priority:4},{to:'A'},{itemRules:undefined}]) {
      const bad=structuredClone(f);Object.assign(bad.pipes.q!,patch);
      ui.rerender(<Harness factory={bad}/>);expect(blocked()).toBe(true);
    }
    const bad=structuredClone(f);
    bad.pipes.r={...bad.pipes.p!,id:'r',to:'C'};
    bad.distributions={other:newDistribution(bad,['p','r'])};
    ui.rerender(<Harness factory={bad}/>);expect(blocked()).toBe(true);
  });
  it('缺项、冲突及额外物品须预览，取消不写入，整表批次被拒绝后仍保留草稿',()=>{
    const f=fixture(), before=structuredClone(f);
    const ui=render(<Harness factory={f}/>);
    fireEvent.click(ui.container.querySelector('#dist-create')!);
    const preview=()=>ui.getByText('预览统一设置');
    expect(disabled(preview())).toBe(true);
    change(ui.getByLabelText('统一保留 '+a),'96');
    expect(disabled(preview())).toBe(true);
    fireEvent.click(ui.getByText('加入组序'));
    fireEvent.click(ui.getByLabelText('展开成员 '+b));
    fireEvent.click(ui.getByLabelText('启用 q '+b));
    fireEvent.click(ui.getByText('库存均衡'));
    expect(disabled(preview())).toBe(true);
    change(ui.getByLabelText('低于 q '+b),'2');change(ui.getByLabelText('补至 q '+b),'8');
    const limit=ui.getByLabelText('单项上限 q '+b);
    for(const bad of ['','-1','1e3','2147483648']) {change(limit,bad);expect(disabled(preview())).toBe(true);}
    change(limit,'12');fireEvent.click(ui.getByLabelText('上移物品 '+b));
    fireEvent.click(ui.getByLabelText('上移 q'));
    fireEvent.click(preview());
    const dialog=within(ui.getByRole('dialog'));
    expect(dialog.getByText(/保留 64.*⇒.*保留 96/)).toBeTruthy();
    expect(dialog.getByText(/保留 128.*⇒.*保留 96/)).toBeTruthy();
    expect(dialog.getByText(/无此项 ⇒ 启用.*补至 8/)).toBeTruthy();
    fireEvent.click(dialog.getByText('取消'));expect(sendRequest).not.toHaveBeenCalled();
    fireEvent.click(preview());fireEvent.click(ui.getByText('确认并一次提交'));
    expect(sendRequest).toHaveBeenCalledTimes(1);
    const [request]=sendRequest.mock.calls[0]!;
    expect(compactRequest({...request})).toMatchObject({type:'BatchRequest',requests:[
      {type:'PipeEdit',pipeId:'q',edits:{itemRules:[row(c),row(a,96),{itemId:b,enabled:true,refillBelow:2,refillTo:8,limit:12,conditions:[]}]}},
      {type:'PipeEdit',pipeId:'p',edits:{itemRules:[row(a,96),row(b),{itemId:c,enabled:false}]}},
      {type:'DistributionAdd',distributionId:'g',distribution:{itemOrder:[b,a,c],mode:'balance'}}]});
    expect(f).toEqual(before);expect(disabled(preview())).toBe(true);
    expect(disabled(ui.getByText('重置'))).toBe(true);expect(disabled(limit)).toBe(true);
    ui.rerender(<Harness factory={f} reply={{ok:false,message:'保存失败'}}/>);
    expect(ui.getByText('保存失败')).toBeTruthy();expect((limit as HTMLInputElement).value).toBe('12');
    expect(disabled(preview())).toBe(false);expect(sendRequest).toHaveBeenCalledTimes(1);
  });
  it('只改一张表，监控切换保留草稿，回执成功后同步草稿，解散列出真实成员',()=>{
    const f=fixture(true);
    const ui=render(<Harness factory={f}/>);
    fireEvent.click(ui.getByText(/所属分配组/));fireEvent.click(ui.getByLabelText('展开成员 '+a));
    change(ui.getByLabelText('单项上限 p '+a),'13');
    fireEvent.click(ui.getByText('运行监控'));
    fireEvent.click(ui.container.querySelector('.dm-detail [data-item-id="'+a+'"]')!);
    expect(onItem).toHaveBeenCalledWith(a);
    fireEvent.click(ui.getByText('配置 *'));fireEvent.click(ui.getByText('预览统一设置'));
    fireEvent.click(ui.getByText('确认并一次提交'));
    expect(sendRequest).toHaveBeenCalledWith(expect.objectContaining({requests:[
      expect.objectContaining({type:'PipeEdit',pipeId:'p',edits:{itemRules:[{...row(a,128),limit:13},row(b)]}}),
      expect.objectContaining({type:'DistributionEdit',distribution:f.distributions!.g})]}));
    const updated=structuredClone(f);updated.pipes.p!.itemRules![0]!.limit=13;
    ui.rerender(<Harness factory={updated} reply={{ok:true}}/>);
    expect(ui.getByText('已确认')).toBeTruthy();
    fireEvent.click(ui.getByLabelText('移出 p'));fireEvent.click(ui.getByText('解散'));
    const dialog=within(ui.getByRole('dialog'));
    expect(dialog.getByText(/p → A：恢复独立执行/)).toBeTruthy();
    expect(dialog.getByText(/q → B：保持禁用/)).toBeTruthy();
  });
  it('增删按全部成员生效，撤销保留本地行和条件，拒绝陈旧整表覆盖',()=>{
    const f=fixture(true);const ui=render(<Harness factory={f}/>);
    fireEvent.click(ui.getByText(/所属分配组/));fireEvent.click(ui.getByLabelText('全组移除 '+a));
    change(ui.getByLabelText('新增物品 ID'),c);fireEvent.click(ui.getByText('添加物品'));
    fireEvent.click(ui.getByText('预览统一设置'));
    const dialog=within(ui.getByRole('dialog'));
    expect(dialog.getAllByText(/条件 1 条 ⇒ 无此项/)).toHaveLength(2);
    expect(dialog.getAllByText(/无此项 ⇒ 禁用/)).toHaveLength(2);
    fireEvent.click(dialog.getByText('取消'));fireEvent.click(ui.getByText('重置'));fireEvent.click(ui.getByText('确认重置'));
    expect(ui.queryByLabelText('统一保留 '+c)).toBeNull();
    change(ui.getByLabelText('统一保留 '+a),'1');
    const updated=structuredClone(f);updated.pipes.q!.itemRules![0]!.limit=15;
    ui.rerender(<Harness factory={updated}/>);
    expect(disabled(ui.getByText('预览统一设置'))).toBe(true);
    expect(sendRequest).not.toHaveBeenCalled();
  });
  it('16 × 64 不按组序重排本地行，校验 ID 和行数边界',()=>{
    const f=fixture(true);const order=Array.from({length:16},(_,i)=>'mod:id'+i);
    const names=Array.from({length:64},(_,i)=>'x'+i);
    for(const id of names){f.pipes[id]={id,from:'source',to:id,itemRules:order.map(x=>row(x))};f.groups[id]={id,slots:[{periphId:id,slot:1}]};}
    const group=newDistribution(f,names);group.itemOrder!.reverse();
    const plan=projectItems(f,group,emptyItems);
    expect(plan.changes).toHaveLength(0);expect(plan.items[0]!.cells).toHaveLength(64);
    expect(distributionChecks(f,'x').issues(group,plan.tables)).toEqual([]);
    for(const id of ['','MC:BAD',a,'m:'+'x'.repeat(255)])expect(addProblem(id,[a])).not.toBe('');
    expect(addProblem(a,order)).toContain('16');
  });
});
