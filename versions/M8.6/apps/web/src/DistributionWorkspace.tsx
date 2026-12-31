import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Distribution, Factory } from '../../../packages/factory-model/src/index';
import type { useSigilsConnection } from './websocket/useSigilsConnection';
import type { DistributionSample, StockSample } from './monitor';
import { DistributionEditor } from './DistributionEditor';
import { DistributionMonitor, modeLabels } from './DistributionMonitor';
import { distributionChecks, distributionFailure } from './distributionEdit';
import { itemBatch, type TableChange } from './distributionItems';
import { configKey, enabledBatch, membershipIndex, newDistribution } from './distributionCanvas';
import { ConfirmDialog } from './components/ConfirmDialog';
import './distributionWorkspace.css';

type Session={id:string;initial:Distribution;creating:boolean;savedReq?:string;endpoints:string};
function memberEndpoints(factory:Factory,group:Distribution){
  return JSON.stringify(group.members.map(({pipeId})=>{
    const p=factory.pipes[pipeId];return p?[p.from,p.to]:null;
  }));
}
type Connection=ReturnType<typeof useSigilsConnection>;
export function useDistributionWorkspace(factory:Factory, connection:Connection, canWrite:boolean, scope:string){
  const [session,setSession]=useState<Session>();
  const [monitor,setMonitor]=useState(false);
  const [list,setList]=useState(false);
  const [notice,setNotice]=useState('');
  const [dirty,setDirty]=useState(false);
  const [intent,setIntent]=useState<{accept:()=>void}>();
  const [pending,setPending]=useState<{req:string;id?:string;remove?:boolean;memberIds:string[]}>();
  const [problem,setProblem]=useState('');
  const members=useMemo(()=>membershipIndex(factory),[factory]);
  const current=session && factory.distributions?.[session.id];
  const conflict=session && ((session.creating ? !!current : configKey(current)!==configKey(session.initial)) ||
    session.endpoints!==memberEndpoints(factory,session.initial));
  const reset=useCallback(()=>{
    setSession(undefined);setDirty(false);setProblem('');setMonitor(false);setIntent(undefined);
  },[]);
  useEffect(()=>{reset();setPending(undefined);setList(false);setNotice('');},[scope,reset]);
  useEffect(()=>{
    if(!notice)return;
    const handle=window.setTimeout(()=>setNotice(''),5200);
    return ()=>window.clearTimeout(handle);
  },[notice]);
  const reply=pending && connection.requestResults[pending.req];
  useEffect(()=>{
    if(!pending||!reply||!scope)return;
    setPending(undefined);
    if(!reply.ok){
      const msg=reply.timedOut||reply.aborted?'提交结果未知，请重新同步并核对后再操作。':reply.message||'控制器拒绝了本次操作。';
      const failure=distributionFailure(msg,factory,pending.memberIds);
      if(pending.id)setProblem(failure);else setNotice(failure);
      return;
    }
    if(!pending.id){setNotice('管道独立启停已保存，分配组开关未改变。');return;}
    if(pending.remove){reset();setNotice('分配组已解散，原管道按独立开关运行。');return;}
    const saved=factory.distributions?.[pending.id];
    if(!saved){setProblem('未收到对应配置，请重新同步。');return;}
    setSession({id:pending.id,initial:saved,creating:false,savedReq:pending.req,endpoints:memberEndpoints(factory,saved)});setDirty(false);setProblem('');
    setNotice('已保存「'+saved.name+'」');
  },[pending,reply,factory,reset,scope]);
  // Hold an unsaved draft across page tabs, monitoring, redraws and reconnects.
  const liveScope=useRef(scope);liveScope.current=scope;
  function leave(next:()=>void){
    if(!session){next();return;}
    if(pending)return;
    const accept=()=>{if(scope===liveScope.current){reset();next();}};
    if(dirty||session.creating)setIntent({accept});else accept();
  }
  function open(id:string,initial:Distribution,creating=false,stats=false){
    setSession({id,initial,creating,endpoints:memberEndpoints(factory,initial)});setDirty(creating);setProblem('');setMonitor(stats);setList(false);
  }
  function submit(next:Distribution|null,changes:TableChange[]=[]){
    if(!session||!canWrite||pending||conflict)return;
    const {id,creating}=session;
    if(creating&&!next){reset();return;}
    const memberIds=(next??session.initial).members.map(member=>member.pipeId);
    try{
      const req=connection.sendRequest(next?.itemOrder ? itemBatch(id,creating,next,changes)
        : next ? {type:creating?'DistributionAdd':'DistributionEdit',distributionId:id,distribution:next}
        : {type:'DistributionDel',distributionId:id});
      setPending({req,id,remove:!next,memberIds});setProblem('');setNotice('');
    }catch(e){setProblem(e instanceof Error?distributionFailure(e.message,factory,memberIds):'请求未发送。');}
  }
  function batch(ids:string[],enabled:boolean){
    if(!canWrite||pending)return;
    try{setPending({req:connection.sendRequest(enabledBatch(factory,ids,enabled)),memberIds:ids});setNotice('');}
    catch(e){setNotice(e instanceof Error?distributionFailure(e.message,factory,ids):'未能批量启停。');}
  }
  const groupPipeIds=useMemo(()=>new Set(session?.initial.members.map(m=>m.pipeId)),[session]);
  const endpoints=useMemo(()=>{
    const result=new Set<string>();
    for(const id of groupPipeIds){const p=factory.pipes[id];if(p){result.add(p.from);result.add(p.to);}}
    return result;
  },[factory,groupPipeIds]);
  const stockIds=useMemo(()=>[...groupPipeIds].flatMap(id=>{
    const p=factory.pipes[id];return p?.refillTo?[p.to]:[];
  }),[factory,groupPipeIds]);
  return {factory,session,current,monitor,setMonitor,list,setList,notice,dirty,setDirty,intent,setIntent,problem,
    members,groupPipeIds,endpoints,stockIds,conflict,pending,leave,open,reset,submit,batch,canWrite:canWrite&&!pending&&!conflict};
}
type Workspace=ReturnType<typeof useDistributionWorkspace>;
export function LeaveDistribution({ws}:{ws:Workspace}){
  return ws.intent?<ConfirmDialog title="放弃分配组草稿？" summary="尚未保存的修改将丢失，控制器上的配置不会改变。" details={[]}
    confirmLabel="放弃并离开" disabledReason={null} submitting={false} error="" onAccept={ws.intent.accept} onCancel={()=>ws.setIntent(undefined)}/>:null;
}
export function PipeActions({ws,ids,allowChange,start,select,omit}:{ws:Workspace;ids:string[];allowChange:boolean;
  start:(d:Distribution)=>void;select:(id:string)=>void;omit:(id:string)=>void}){
  const {factory,members}=ws;
  const draft=useMemo(()=>newDistribution(factory,ids),[factory,ids]);
  const previewId=useMemo(()=> 'dist:'+crypto.randomUUID(),[ids]);
  const checks=useMemo(()=>distributionChecks(factory,previewId),[factory,previewId]);
  const issues=useMemo(()=>ids.length>1?checks.issues(draft):[],[ids,draft,checks]);
  const blocked=issues.length>0 && checks.issues(draft,undefined,true).length>0;
  const first=members.get(ids[0]!);
  const common=first && ids.every(id=>members.get(id)?.id===first.id)?first:undefined;
  if(!ids.length||(!common&&ids.length===1))return null;
  return <section className="float-card dist-actions">
    {common && <button className="link-row" onClick={()=>select(common.id)}>所属分配组 · {common.group.name} ↗<br/>{modeLabels[common.group.mode]} · {common.group.enabled?'已启用':'组已暂停'}</button>}
    {ids.length>1 && <>
      {!common && <button className="wide-button" id="dist-create" disabled={!ws.canWrite||blocked||!allowChange} onClick={()=>start(draft)}>{draft.itemOrder?'创建分配组 · 预览差异':'＋ 创建分配组'} · {ids.length} 条</button>}
      {!common && issues.length>0 && <div className="dist-issues" role="alert">{!blocked && <strong>可在组内统一保留或补齐缺项。预览不会写入。</strong>}{issues.map((msg,i)=><div key={i}>{msg}</div>)}
        {ids.map((id,index)=>{
          const name=checks.pipe(id)?.nickname?.trim();
          return <button key={id} className="secondary-button" onClick={()=>omit(id)}>移出选择 · #{index+1}{name && ' ' + name}</button>;
        })}
      </div>}
      <div className="dist-batch">{[true,false].map(enabled=><button key={String(enabled)} className="secondary-button"
        disabled={!ws.canWrite||!allowChange} onClick={()=>ws.batch(ids,enabled)}>批量{enabled?'启用':'禁用'}</button>)}</div>
      <div className="muted">{allowChange?'批量启停只改变单管开关，不改变整组状态。':'请先保存或取消粘贴草稿。'}</div>
    </>}
  </section>;
}
export function DistributionInspector({ws,samples,stocks,...monitorProps}:{
  ws:Workspace;samples:Record<string,DistributionSample>;stocks:Record<string,StockSample>;
  detail?:import('../../../packages/protocol/src/index').DistributionDetails;
  onItem?:(id?:string)=>void;selectedItem?:string;stale?:boolean;
}){
  const {factory,session,current,monitor,setMonitor,canWrite}=ws;
  if(!session)return null;
  const {id,initial,creating}=session;
  const sample=samples[id];
  return <section className="float-card dist-inspector" aria-label="分配组检查器">
    <div className="dist-sticky"><div className="dist-head"><strong>{creating?'新建分配组':initial.name}</strong>
      <span>{creating?'未提交':current?.enabled?'已启用':'已暂停'}</span>
      <button className="secondary-button" aria-label="关闭分配组" onClick={()=>ws.leave(()=>{})}>×</button></div>
    <div className="dist-tabs">
      <button aria-pressed={!monitor} onClick={()=>setMonitor(false)}>配置{ws.dirty?' *':''}</button>
      <button aria-pressed={monitor} disabled={creating||!current} onClick={()=>setMonitor(true)}>运行监控</button>
    </div></div>
    {ws.problem && <div className="error" role="alert">{ws.problem}</div>}
    {ws.conflict && <div className="error">分配组配置或成员端点已变化。请核对后关闭草稿并重新打开。</div>}
    <div hidden={monitor}>
      <DistributionEditor key={id+':'+creating+':'+configKey(initial)+':'+(session.savedReq??'')} factory={factory} id={id} initial={initial}
        canWrite={canWrite} stocks={stocks} onSubmit={ws.submit} onClose={()=>{if(!ws.pending)ws.reset();}} onDirtyChange={ws.setDirty}/>
    </div>
    {monitor && current && <>
      {ws.dirty && <p className="notice">监控显示已保存的配置，未使用草稿。</p>}
      <DistributionMonitor factory={factory} id={id} {...(sample ? {sample} : {})} stocks={stocks} {...monitorProps}/>
      <button className="wide-button secondary-button" disabled={!canWrite||ws.dirty} onClick={()=>ws.submit({...current,enabled:!current.enabled})}>{current.enabled?'暂停整组':'恢复整组'}</button>
    </>}
  </section>;
}
