import { useEffect, useMemo, useRef, useState } from 'react';
import type { Factory } from '../../../packages/factory-model/src/index';
import { searchIndex, type Hit } from './navigation';

export function ObjectSearch({factory, locate, locked, areas, selection}: {
  selection?: { ids: string[]; toggle: (id: string) => void };
  areas: Hit[]; factory: Factory; locate: (hit: Hit) => void; locked: boolean }) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const rows = useMemo(() => [...areas, ...searchIndex(factory)], [factory,areas]);
  const q = text.trim().toLowerCase();
  const hits = useMemo(() => rows.filter(h => [h.label,h.detail,h.kind,h.id].some(s => s.toLowerCase().includes(q)))
    .sort((a,b) => Number(b.label.toLowerCase() === q || b.id.toLowerCase() === q) - Number(a.label.toLowerCase() === q || a.id.toLowerCase() === q)), [rows,q]);
  const active = Math.min(index, Math.max(0, hits.length - 1));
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
        setIndex(next); e.currentTarget.closest('.finder')?.querySelectorAll('button[data-hit]')[next]?.scrollIntoView({block:'nearest'});
      }
    }}/><kbd>/</kbd></div>
    {open && !locked && <div className="find-hits"><small>{hits.length ? hits.length + ' 项 · 回车定位' : '未找到匹配对象'}</small>{hits.map((h,i) => {
      const multi = h.kind === '管道' && selection && selection.ids.length > 0;
      const picked = selection?.ids.includes(h.id);
      return <div key={h.kind+h.id+':'+i}>
        <button data-hit className={i===active?'current':''} onClick={() => choose(h)}><span>{h.kind}</span> {h.label}<small>{h.detail}</small></button>
        {multi && selection && <button type="button" aria-pressed={picked} onClick={()=>{
          selection.toggle(h.id); setOpen(false); input.current?.blur();
        }}>{picked?'移出多选':'加入多选'} · {h.id}</button>}
      </div>;
    })}</div>}
  </div>;
}
