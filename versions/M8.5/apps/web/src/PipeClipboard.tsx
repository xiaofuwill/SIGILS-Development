import { useLayoutEffect, useState } from 'react';
import type {Factory} from '../../../packages/factory-model/src/index';
import type {BatchRequest} from '../../../packages/protocol/src/index';
import { buildPipePasteBatch, copyPipeConfig, pastePipeDraft, type PipeConfig, type PastedPipeDraft, type UnitSamples } from './pipeClipboard.js';
import { pipeModeNames } from './pipeSettings';
import './pipeClipboard.css';

type Result = {ok:boolean; message?:string; timedOut?:boolean; aborted?:boolean};
export type PipeClipboardOptions = {
  factory: Factory;
  selectedIds: readonly string[];
  canWrite: boolean;
  samples?: UnitSamples;
  scope: string;
  enabled?: boolean;
  editingRules?: boolean;
  sendRequest: (request:BatchRequest)=>string;
  onPaste: (draft:PastedPipeDraft)=>void;
  requestResults?: Readonly<Record<string,Result>>;
};
type PendingDraft = {key:string;config:PipeConfig;factory:Factory;changed:number};
const label = {item:'物品',fluid:'液体',package:'包裹'};
const reason = (e:unknown)=>e instanceof Error?e.message:'配置操作失败';

export function usePipeClipboard({factory, selectedIds, canWrite, samples={}, scope, enabled, editingRules, sendRequest, onPaste, requestResults}: PipeClipboardOptions) {
  const [copied,setCopied] = useState<{scope:string;config:PipeConfig}>();
  const [draft,setDraft] = useState<PendingDraft>();
  const [notice,setNotice] = useState('');
  const [submitted,setSubmitted] = useState('');
  const ids=[...new Set(selectedIds)];
  const key=JSON.stringify([scope,ids]);
  const single=ids.length===1;
  const config=copied?.scope===scope?copied.config:undefined;
  const staged=draft?.key===key && draft.factory===factory?draft:undefined;
  const result=submitted?requestResults?.[submitted]:undefined;
  function resetDraft(){setDraft(undefined);setNotice('');setSubmitted('');}
  useLayoutEffect(()=>{setCopied(undefined);},[scope]);
  useLayoutEffect(resetDraft,[key]);
  function copy(){
    if(!single || !scope || !canWrite)return false;
    try {
      const snapshot=copyPipeConfig(factory,ids[0]!,samples);
      setCopied({scope,config:snapshot});setSubmitted('');setNotice('已复制已保存配置');return true;
    } catch(e){setCopied(undefined);setNotice(reason(e));return false;}
  }
  function paste(){
    if(!canWrite || !scope || !config || !ids.length)return false;
    setSubmitted('');
    try {
      let changed=1;
      if(single){
        if(editingRules && !config.itemRules)throw new Error('请先转为单物品，避免覆盖多物品规则。');
        const next=pastePipeDraft(factory,ids[0]!,config,samples);
        if(enabled!==undefined)next.transport.enabled=enabled;
        onPaste(next);
      }else changed=buildPipePasteBatch(factory,ids,config,samples,()=> 'preview').requests.length;
      setDraft({key,config,factory,changed});setNotice('');return true;
    } catch(e){setDraft(undefined);setNotice(reason(e));return false;}
  }
  function save(){
    if(!canWrite || !scope || !staged || single || !ids.length)return false;
    try {
      const req=buildPipePasteBatch(factory,ids,staged.config,samples);
      const requestId=sendRequest(req);
      setDraft(undefined);setSubmitted(requestId);setNotice('批量配置已提交');return true;
    } catch(e){setNotice(reason(e));return false;}
  }
  const feedback=result?(result.ok?'批量配置已保存':result.timedOut || result.aborted?'结果未知，请重新同步':result.message || '批量保存失败'):notice;
  return {copy,paste,save,resetDraft,editingRules,canWrite:!!scope&&canWrite,count:ids.length,config,
    changed:staged?.changed??0,mode:single?staged?.config.mode:undefined,
    feedback:feedback || (draft && !staged?'工厂已变化，请重新粘贴':'')};
}
export type PipeClipboardApi=ReturnType<typeof usePipeClipboard>;
export function PipeClipboard({clipboard:c}:{clipboard:PipeClipboardApi}) {
  if(!c.count)return null;
  const data=c.config;
  const multi=c.count>1;
  return <section className="pipe-clipboard" aria-label="管道配置剪贴板">
    {multi && <strong>已选 {c.count} 条管道</strong>}
    <div className="clip-buttons">
      {!multi && <button id="pipe-copy" type="button" aria-keyshortcuts="Control+C" disabled={!c.canWrite} onClick={c.copy}>复制配置</button>}
      <button id="pipe-paste" type="button" aria-keyshortcuts="Control+V" disabled={!c.canWrite||!data} onClick={c.paste}>{multi?'批量粘贴草稿':'粘贴配置'}</button>
    </div>
    {data && <div className="clip-summary">
      <div>剪贴板 · {data.itemRules?'多物品 · '+data.itemRules.length+' 项':label[data.kind]} / {pipeModeNames[data.mode]} · 优先级 {data.priority}</div>
      {data.mode === 'container' && <div>每容器 {data.perContainerLimit} 件/轮 · {data.rotate ? '轮换起点' : '固定起点'}</div>}
      {data.skipOffline && <div>跳过已知离线目标{data.reserve || data.refillTo ? '（库存策略生效时禁用）' : ''}</div>}
      {data.recipeId && <div>配方组 {data.recipeId} · 每份 {data.recipeRatio} 件</div>}
      <div>上限 {data.limit||'不限'} · 间隔 {data.intervalTicks?data.intervalTicks+' 刻':'默认'}</div>
      {data.itemRules ? <div title={data.itemRules.map(r=>r.itemId).join('、')}>{data.itemRules.map(r=>r.itemId).join('、')}</div> : !c.editingRules && <>
      <div title={data.filter}>过滤：{data.filter||'无过滤'}</div>
      {data.stockItem && <div title={data.stockItem}>{data.stockItem}</div>}
      <div>补货 {data.refillTo?data.refillBelow+' → '+data.refillTo:'关'} · 保留 {data.reserve||'关'}</div></>}
    </div>}
    {c.changed>0 && <div className="clip-note">{multi?'草稿 · 将修改 '+c.changed+' 条':'已粘贴到草稿 · 待保存'}</div>}
    {multi && c.changed>0 && <div className="clip-buttons">
      <button id="pipe-batch-save" type="button" disabled={!c.canWrite} onClick={c.save}>保存批量配置</button>
      <button type="button" onClick={c.resetDraft}>取消草稿</button>
    </div>}
    {c.feedback && <div role="status">{c.feedback}</div>}
  </section>;
}
