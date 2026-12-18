import { useState } from 'react';
import { addProblem, memberLabel, type ItemEdits, type ItemProjection } from './distributionItems';
import './distributionMatrix.css';

type Props = {
  plan: ItemProjection; order: string[]; edits: ItemEdits; canWrite: boolean;
  onChange: (order: string[], edits: ItemEdits) => void;
};

export function DistributionMatrix({plan, order, edits, canWrite, onChange}: Props) {
  const [input,setInput] = useState('');
  const [expanded,setExpanded] = useState<Set<string>>(() => new Set());
  const problem = addProblem(input, order);
  function move(index:number, delta:number) {
    const copy = order.slice();
    copy.splice(index+delta, 0, ...copy.splice(index,1));
    onChange(copy,edits);
  }
  function include(id:string) {
    if (addProblem(id,order)) return;
    onChange([...order,id],{...edits,excluded:edits.excluded.filter(x=>x!==id)});
    setExpanded(new Set([...expanded,id]));
    if (input===id) setInput('');
  }
  function remove(id:string) {
    onChange(order.filter(x=>x!==id),{...edits,excluded:[...edits.excluded,id]});
  }
  return <section className="de-matrix" aria-label="物品 × 成员" data-testid="dist-matrix">
    <div className="de-line"><strong>物品 × 成员 · {order.length} / 16</strong><span>按组序执行</span></div>
    <div className="de-tip">展开注册 ID 编辑各管。缺项默认补为禁用、无条件；条件请在管道配置编辑。组序不改变各管原有行序。</div>
    {plan.items.map(({id,index,cells,missing,values,reserve,unresolved}) => {
      const open=expanded.has(id), included=index>=0;
      function setReserve(value:string) { onChange(order,{...edits,reserves:{...edits.reserves,[id]:value}}); }
      return <article className="de-item" data-item-id={id} key={id} data-state={included?'included':unresolved?'extra':'removed'}>
        <div className="de-row">
          <button type="button" className="de-expand" aria-expanded={open} aria-label={'展开成员 '+id}
            onClick={()=>{const copy=new Set(expanded);if(open)copy.delete(id);else copy.add(id);setExpanded(copy);}}>
            {included ? '#' + (index+1) : unresolved ? '待处理' : '待移除'} <code>{id}</code> · {open?'收起':'展开'}</button>
          {included ? <>
            <button type="button" className="secondary-button" aria-label={'上移物品 '+id} disabled={!canWrite||index===0} onClick={()=>move(index,-1)}>↑</button>
            <button type="button" className="secondary-button" aria-label={'下移物品 '+id} disabled={!canWrite||index===order.length-1} onClick={()=>move(index,1)}>↓</button>
          </> : <button type="button" className="secondary-button" disabled={!canWrite||order.length>=16} onClick={()=>include(id)}>{unresolved?'加入组序':'恢复'}</button>}
          {(included||unresolved) && <button type="button" className="secondary-button" aria-label={'全组移除 '+id}
            disabled={!canWrite} onClick={()=>remove(id)}>移除</button>}
        </div>
        {included && <div className="de-line de-reserve">
          <label>统一保留 <input className="filter-input" inputMode="numeric" aria-label={'统一保留 '+id}
            value={reserve} placeholder="请指定" disabled={!canWrite} onChange={e=>setReserve(e.target.value)}/></label>
          <span>启用 {cells.filter(c=>c.value.enabled).length} / {cells.length}</span>
          {!!missing && <span className="de-warn">{missing===cells.length?'全组新增':'缺项 '+missing+' 管'}</span>}
        </div>}
        {included && (!/^[0-9]+$/.test(reserve) || Number(reserve)>2147483647) && <div className="de-warn">请指定统一保留量：0 到 2147483647 的整数。</div>}
        {included && values.length>1 && <div className="de-warn">原保留冲突 · 选用或输入新值：{values.map(n=><button key={n} type="button"
          className="secondary-button" disabled={!canWrite} onClick={()=>setReserve(String(n))}>{n}</button>)}</div>}
        {!included && <div className="de-warn">{cells.length-missing} 条管道含此项。{unresolved?'请明确处理。':'保存时删除这些行及条件。'}</div>}
        {open && <div className="de-cells">{cells.map(({pipeId,pipe,before,value},i) => {
          const update=(patch:Partial<typeof value>)=>onChange(order,{...edits,cells:{...edits.cells,
            [id]:{...edits.cells[id],[pipeId]:{...value,...patch}}}});
          const label=pipeId+' '+id;
          return <div className="de-cell" data-pipe-id={pipeId} key={pipeId}>
            <div className="de-line"><b>#{i+1} {memberLabel(pipe,pipeId)} → {pipe?.to}{pipe?.enabled===false?' · 单管禁用':''}</b>
              {included && <label><input type="checkbox" aria-label={'启用 '+label} checked={value.enabled} disabled={!canWrite}
                onChange={e=>update({enabled:e.target.checked})}/> 启用</label>}</div>
            <div className="de-meta">{before ? '原值：'+(before.enabled?'启用':'禁用')+' · 保留 '+before.reserve+' · 补货 '+before.refillBelow+' / '+before.refillTo+' · 上限 '+before.limit+' · 条件 '+before.conditions.length+' 条' : '原缺项'}</div>
            {included && <div className="de-inputs">{([['refillBelow','低于'],['refillTo','补至'],['limit','单项上限']] as const).map(([field,title])=>
              <label key={field}>{title}<input className="filter-input" aria-label={title+' '+label} inputMode="numeric"
                value={value[field]} disabled={!canWrite} onChange={e=>update({[field]:e.target.value})}/></label>)}</div>}
          </div>;
        })}</div>}
      </article>;
    })}
    <div className="de-add"><input className="filter-input" aria-label="新增物品 ID" placeholder="minecraft:iron_ingot" spellCheck={false}
      value={input} disabled={!canWrite||order.length>=16} onChange={e=>setInput(e.target.value)}/>
      <button type="button" className="secondary-button" disabled={!canWrite||!!problem} onClick={()=>include(input)}>添加物品</button></div>
    {input && problem && <div className="de-warn" role="alert">{problem}</div>}
    <div className="muted">补货两值均为 0 表示关闭，否则须 0 &lt; 启动值 &lt; 目标值。单项上限 0 不限。库存均衡要求每条启用行开启补货。</div>
  </section>;
}
