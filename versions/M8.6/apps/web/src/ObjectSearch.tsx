import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Factory } from '../../../packages/factory-model/src/index';
import { searchIndex, type Hit } from './navigation';

const pageSize = 48;
export function ObjectSearch({factory, locate, locked, areas, selection}: {
  selection?: { ids: string[]; toggle: (id: string) => void };
  areas: Hit[]; factory: Factory; locate: (hit: Hit) => void; locked: boolean }) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => !open || locked ? [] : [...areas, ...searchIndex(factory)].map(hit => ({
    hit, fields: [hit.label,hit.id,hit.kind,hit.detail].map(s=>s.toLowerCase()),
  })), [open,locked,factory,areas]);
  const q = text.trim().toLowerCase();
  const hits = useMemo(() => {
    const exact:Hit[]=[], partial:Hit[]=[];
    for(const {hit,fields} of rows){
      if(fields[0]===q || fields[1]===q) exact.push(hit);
      else if(!q || fields.some(s=>s.includes(q))) partial.push(hit);
    }
    return exact.concat(partial);
  }, [rows,q]);
  const active = Math.min(index, Math.max(0, hits.length - 1));
  const start = Math.floor(active/pageSize)*pageSize;
  const end = Math.min(hits.length,start+pageSize);
  useLayoutEffect(()=>{
    if(!list.current)return;
    list.current.scrollTop=0;
  },[open,q,start]);
  useLayoutEffect(()=>{
    const button=list.current?.querySelector<HTMLButtonElement>('button.current');
    if(button && list.current){
      if(button.offsetTop < list.current.scrollTop)list.current.scrollTop=button.offsetTop;
      else if(button.offsetTop+button.offsetHeight > list.current.scrollTop+list.current.clientHeight)
        list.current.scrollTop=button.offsetTop+button.offsetHeight-list.current.clientHeight;
    }
  },[active,open]);
  function page(to:number){input.current?.focus();setIndex(to);}
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || locked || (e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable]')) return;
      e.preventDefault(); input.current?.focus(); input.current?.select(); setOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [locked]);
  function choose(h: Hit) { if (locked) return; locate(h); setOpen(false); input.current?.blur(); }
  return <div className="finder nodrag nowheel nopan" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
    <div className="find-line"><b>⌕</b><input aria-label="搜索工厂对象" ref={input} value={text} disabled={locked} placeholder="搜索机器、容器、管道、区域或分配组" onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onChange={e => { setText(e.target.value); setIndex(0); setOpen(true); }} onKeyDown={e => {
      if (e.nativeEvent.isComposing) return;
      if (e.key === 'Escape') { setOpen(false); input.current?.blur(); }
      if (e.key === 'Enter' && hits[active]) choose(hits[active]);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); setOpen(true);
        const next = (active + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % (hits.length || 1);
        setIndex(next);
      }
    }}/><kbd>/</kbd></div>
    {open && !locked && <div className="find-hits" ref={list}><small aria-live="polite">{hits.length ? hits.length + ' 项 · 回车定位' : '未找到匹配对象'}</small>{hits.slice(start,end).map((h,offset) => {
      const i=start+offset;
      const multi = h.kind === '管道' && selection && selection.ids.length > 0;
      const picked = selection?.ids.includes(h.id);
      return <div key={h.kind+h.id+':'+i}>
        <button data-hit className={i===active?'current':''} onClick={() => choose(h)}><span>{h.kind}</span> {h.label}<small>{h.detail}</small></button>
        {multi && selection && <button type="button" aria-pressed={picked} onClick={()=>{
          selection.toggle(h.id); setOpen(false); input.current?.blur();
        }}>{picked?'移出多选':'加入多选'} · {h.id}</button>}
      </div>;
    })}{hits.length>pageSize && <nav className="find-pages" aria-label="搜索结果翻页">
      <button type="button" disabled={!start} onClick={()=>page(start-pageSize)}>上一页</button>
      <span>{start+1}–{end} / {hits.length}</span>
      <button type="button" disabled={end===hits.length} onClick={()=>page(end)}>下一页</button>
    </nav>}</div>}
  </div>;
}
