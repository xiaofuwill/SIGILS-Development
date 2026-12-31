import {WireMenu,Wiring} from './Wiring';
import {wireDefaults} from './wirePlan';
import {createContext, useContext, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {Edge, Node} from 'reactflow';
import type {PipeData} from './factoryToFlow';
import type {PipeSample} from './monitor';

export const defaults = {
  machines:true, groups:true, ids:true, labels:true, animation:true, disabled:true,
  regions:true, problems:false, semantic:true, highlight:true, pixel:true,
};
export type Display = typeof defaults;
const names:Record<keyof Display,string> = {
  machines:'机器名称', groups:'容器名称', ids:'外设 ID', labels:'管道标签', animation:'运输动画',
  disabled:'禁用管道', regions:'区域名称', problems:'仅异常管道', semantic:'随缩放简化', highlight:'关联高亮', pixel:'像素字体',
};
const storageKey='sigils.canvas.display.v1';
export function readDisplay(raw:string|null) {
  const value={...defaults};
  try {
    const data:unknown=JSON.parse(raw||'{}');
    if(data && typeof data==='object') for(const key of Object.keys(defaults) as (keyof Display)[]) {
      const field=(data as Record<string,unknown>)[key];
      if(typeof field==='boolean') value[key]=field;
    }
  } catch { /* Keep defaults when the local record is damaged. */ }
  return value;
}
export function useDisplay(){
  const [display,set]=useState(()=>{try{return readDisplay(localStorage.getItem(storageKey));}catch{return defaults;}});
  const [temporary,setTemporary]=useState(false);
  function change(next:Display){
    set(next);
    try{localStorage.setItem(storageKey,JSON.stringify(next));setTemporary(false);}catch{setTemporary(true);}
  }
  return {display,change,temporary};
}
export function zoomTier(z:number){return z<.1?'map':z<.2?'blocks':z<.4?'summary':z<1?'compact':'full';}
export const CanvasMode=createContext({display:defaults,tier:zoomTier(1),focus:''});
export function DisplayMenu({display,change,temporary}:ReturnType<typeof useDisplay>){
  const ref=useRef<HTMLDetailsElement>(null);
  const {options,patch}=useContext(Wiring);
  useEffect(()=>{
    function outside(e:PointerEvent){if(ref.current&&!ref.current.contains(e.target as Element))ref.current.open=false;}
    function escape(e:KeyboardEvent){if(e.key==='Escape' && ref.current?.open){e.preventDefault();ref.current.open=false;ref.current.querySelector('summary')?.focus();}}
    window.addEventListener('pointerdown',outside,true);window.addEventListener('keydown',escape,true);
    return ()=>{window.removeEventListener('pointerdown',outside,true);window.removeEventListener('keydown',escape,true);};
  },[]);
  return <details className="view-options nowheel nodrag nopan" ref={ref}>
    <summary title="画布显示设置">显示{display.problems?' · 异常':options.view==='编辑'?'':' · '+options.view} ▾</summary>
    <div className="view-pop float-card">
      <h2>画布显示</h2>
      {(Object.keys(names) as (keyof Display)[]).map(key=><label key={key}>
        <input type="checkbox" checked={display[key]} onChange={e=>change({...display,[key]:e.target.checked})}/>{names[key]}
      </label>)}
      <div className="muted">{temporary?'本次有效，浏览器存储不可用':'仅保存在此浏览器'}</div>
      <button className="wide-button secondary-button" onClick={()=>{change({...defaults});patch(wireDefaults);}}>恢复默认显示</button>
      <WireMenu/>
    </div>
  </details>;
}

export function isProblem(sample?:PipeSample,missing=false){
  return missing||sample?.state==='error'||sample?.state==='blocked'||sample?.state==='missing'||sample?.feedResult==='unknown';
}
// A neighbouring machine is highlighted as a whole, but its other lines are not followed.
export function traceLinks(nodes:Node[],edges:Edge[],focus:string){
  const owner=new Map(nodes.map(n=>[n.id,n.parentId??n.id]));
  const touched=new Set<string>();const lines=new Set<string>();
  if(owner.has(focus))touched.add(owner.get(focus)!);
  for(const e of edges){
    const from=owner.get(e.source)??e.source, to=owner.get(e.target)??e.target;
    if(e.id===focus || from===focus || to===focus || e.source===focus || e.target===focus){
      lines.add(e.id);touched.add(from);touched.add(to);
    }
  }
  return {lines,nodes:new Set(nodes.filter(n=>touched.has(n.parentId??n.id)).map(n=>n.id))};
}
export function traceChain(nodes:Node[],edges:Edge[],focus:string,direction:string){
  const owner=new Map(nodes.map(n=>[n.id,n.parentId??n.id]));
  const parent=(id:string)=>owner.get(id)??id;
  const seed=edges.find(e=>e.id===focus);
  const lines=new Set<string>(),touched=new Set<string>();
  if(seed){lines.add(seed.id);touched.add(parent(seed.source));touched.add(parent(seed.target));}
  for(const upstream of [true,false]){
    if(direction===(upstream?'下游':'上游'))continue;
    const queue=[parent(seed?(upstream?seed.source:seed.target):focus)],seen=new Set<string>();
    const graph=new Map<string,Edge[]>();
    for(const e of edges){const k=parent(upstream?e.target:e.source);if(!graph.has(k))graph.set(k,[]);graph.get(k)!.push(e);}
    while(queue.length){const id=queue.pop()!;if(seen.has(id))continue;seen.add(id);touched.add(id);
      for(const e of graph.get(id)??[]){lines.add(e.id);queue.push(parent(upstream?e.source:e.target));}
    }
  }
  return {lines,nodes:new Set(nodes.filter(n=>touched.has(parent(n.id))).map(n=>n.id))};
}
export function useHighlights(nodes:Node[],edges:Edge<PipeData>[],focus:string,display:Display,issues:ReadonlySet<string>,options=wireDefaults){
  const {view,direction}=options;
  const trace=useMemo(()=>focus&&view==='追踪'?traceChain(nodes,edges,focus,direction):focus&&display.highlight?traceLinks(nodes,edges,focus):null,[nodes,edges,focus,display.highlight,view,direction]);
  const shown=useMemo(()=>{
    return edges.flatMap(e=>{
      const issue=issues.has(e.id);
      if(((display.problems||view==='故障')&&!issue)||((!display.disabled||view==='运行')&&!issue&&e.className?.includes('pipe-disabled')))return [];
      const highlight=trace?.nodes.size?(trace.lines.has(e.id)?' route-lit':' route-muted'):'';
      return !highlight&&!issue?[e]:[{...e,className:(e.className??'')+highlight+(issue?' has-problem':'')}];
    });
  },[trace,edges,display.problems,display.disabled,issues,view]);
  return useMemo(()=>{
    if(view==='故障'&&!trace){
      const owners=new Map(nodes.map(n=>[n.id,n.parentId??n.id]));
      const targets=new Set(shown.flatMap(e=>[owners.get(e.source),owners.get(e.target)]));
      return {lines:shown,nodes:nodes.map(n=>targets.has(n.parentId??n.id)?{...n,className:(n.className??'')+' route-peer'}:n)};
    }
    return {lines:shown,nodes:trace?nodes.map(n=>n.type==='region'?n:{...n,className:(n.className??'')+(trace.nodes.size?(trace.nodes.has(n.id)?' route-peer':' route-muted'):'')}):nodes};
  },[trace,nodes,shown,view]);
}

// Long press is cancelled by movement, a second finger, a drag or unmount.
export function useTracePointer(){
  const [focus,set]=useState('');
  const timer=useRef<number>();
  const point=useRef({x:0,y:0});
  const held=useRef(false);
  const cancel=useCallback(()=>window.clearTimeout(timer.current),[]);
  useEffect(()=>cancel,[cancel]);
  function target(el:EventTarget|null){
    if(!(el instanceof Element))return '';
    return el.closest<HTMLElement>('.react-flow__node-machine,.react-flow__node-group')?.dataset.id ||
      el.closest<SVGElement>('[data-route-id]')?.dataset.routeId||'';
  }
  return {focus,handlers:{
    onPointerOverCapture(e:React.PointerEvent){if(e.pointerType==='mouse'&&!e.buttons)set(target(e.target));},
    onPointerLeave(e:React.PointerEvent){cancel();if(e.pointerType==='mouse')set('');},
    onPointerDownCapture(e:React.PointerEvent){
      cancel();held.current=false;
      if(e.pointerType==='mouse')return;
      set('');const id=target(e.target);
      if(!id||!e.isPrimary||(e.target as Element).closest('button,.react-flow__handle'))return;
      point.current={x:e.clientX,y:e.clientY};
      timer.current=window.setTimeout(()=>{held.current=true;set(id);},450);
    },
    onPointerMoveCapture(e:React.PointerEvent){if(Math.hypot(e.clientX-point.current.x,e.clientY-point.current.y)>9)cancel();},
    onPointerUpCapture:cancel,onPointerCancelCapture(){cancel();set('');},
    onClickCapture(e:React.MouseEvent){if(held.current){held.current=false;e.preventDefault();e.stopPropagation();}},
    onContextMenu(e:React.MouseEvent){if(held.current)e.preventDefault();},
  }};
}
