import { useState } from 'react';
import type { ItemRule } from '../../../packages/factory-model/src/index';
import { ConfirmDialog } from './components/ConfirmDialog';
import type { PolicyDraft } from './pipeSettings';
import { convertMode } from './ruleConversion';
import './ruleMode.css';

type Props={rules?:ItemRule[]; policy:PolicyDraft; dormantId?:string; grouped:boolean; disabled:boolean;
  apply:(draft:ReturnType<typeof convertMode>)=>void};

export function RuleMode({rules,policy,dormantId,grouped,disabled,apply}:Props){
  const [open,setOpen]=useState(false);
  const [error,setError]=useState('');
  const action=rules?'转为单物品':'转为多物品';
  function accept(){
    try {
      apply(convertMode(rules,policy,dormantId));
      setOpen(false);
    } catch(e){setError(e instanceof Error?e.message:'请先检查单物品设置。');}
  }
  return <section className="rule-mode">
    <header><strong>{rules?'多物品 · '+rules.length+' / 16':'单物品 / 普通过滤'}</strong>
      {!grouped&&<button type="button" className="secondary-button" id="rule-switch" disabled={disabled}
        onClick={()=>{setError('');setOpen(true);}}>{action}</button>}
    </header>
    {grouped&&<div className="muted">组内不能单独切换模式。请先在分配组移出该管道。</div>}
    {open&&!grouped&&<ConfirmDialog title={action+'？'} confirmLabel="确认" details={[]}
      summary={rules?'将清空物品规则和过滤，并先禁用管道，避免全部放行。':'将清空过滤，改为只运输规则中列出的物品。'}
      submitting={false} disabledReason={disabled?'当前不可编辑':null} error={error}
      onCancel={()=>setOpen(false)} onAccept={accept}/>}
  </section>;
}
