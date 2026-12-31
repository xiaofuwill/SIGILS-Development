import {useMemo,useState} from 'react';

export function PeripheralBrowser({ids,released,canWrite,add}:{ids:string[];released:string[];canWrite:boolean;add:(id:string)=>void}){
  const [query,setQuery]=useState('');
  const [folded,setFolded]=useState(new Set<string>());
  const q=query.trim().toLowerCase();
  const groups=useMemo(()=>{
    const rows=new Map<string,string[]>();
    for(const id of ids){
      if(!id.toLowerCase().includes(q))continue;
      const type=id.replace(/_\d+$/,'');
      const list=rows.get(type)??[];list.push(id);rows.set(type,list);
    }
    return [...rows].sort(([a],[b])=>a.localeCompare(b));
  },[q,ids]);
  return <details className="float-card peripherals" open>
    <summary>可用外设 <span>{ids.length}</span></summary>
    <input className="filter-input" type="search" aria-label="搜索可用外设" placeholder="按类型或编号搜索" value={query} onChange={e=>setQuery(e.target.value)}/>
    <div className="peripheral-list nowheel">
      {!groups.length&&<p className="muted">没有匹配的外设</p>}
      {groups.map(([type,list])=>{
        const open=!folded.has(type)||!!q;
        return <div key={type}><button type="button" className="periph-type" aria-expanded={open} disabled={!!q} onClick={()=>{
          const next=new Set(folded);if(open)next.add(type);else next.delete(type);setFolded(next);
        }}><span>{open?'▾':'▸'} {type}</span><b>{list.length}</b></button>
        {open&&list.map(id=><div key={id} className="peripheral-row">
          <code title={id}>{id}</code>{released.includes(id)&&<span className="muted">已释放</span>}
          <button onClick={()=>add(id)} disabled={!canWrite}>添加</button></div>)}
        </div>;
      })}
    </div>
  </details>;
}
