import {createContext,useContext,useEffect,useLayoutEffect,useMemo,useState,useRef,type PointerEvent as PE,type MouseEvent as ME} from 'react';
import type {XYPosition as Point} from 'reactflow';
import {useStoreApi} from 'reactflow';
import {segments} from './pipeRoute';
import {GuideLines} from './DragGuides';
import {snapWire,type WireDrag} from './wireSnap';
import {useEdgePan} from './edgePan';
import {insertPoint,removeCorner,type SavedLine} from './wireGeometry';
import {wireDefaults,type Options,type Plan,type Trunk,type Wire} from './wirePlan';
import './wiring.css';

const settingsKey='sigils.wire.options.v1';
const choices={view:['编辑','运行','故障','追踪','拓扑'],direction:['双向','上游','下游'],labels:['自动','完整','精简','极简'],gap:[12,14,16]};
export function readOptions(raw:string|null){
  const value={...wireDefaults};
  try{
    const data=JSON.parse(raw||'{}');
    for(const k of Object.keys(value) as (keyof Options)[]){
      if(k==='view'||k==='direction')continue;
      const list=choices[k as keyof typeof choices] as unknown[]|undefined;
      if(list?list.includes(data[k]):typeof data[k]==='boolean')Object.assign(value,{[k]:data[k]});
    }
  }catch{/* Invalid preferences are ignored. */}
  return value;
}
export function readLines(raw:string|null){
  const result=new Map<string,SavedLine>();
  try{
    for(const [id,line] of JSON.parse(raw||'[]')){
      if(typeof id!=='string'||typeof line?.source!=='string'||typeof line.target!=='string'||typeof line.locked!=='boolean')continue;
      if(Array.isArray(line.points)&&line.points.length>=2&&line.points.length<=512&&line.points.every((p:Point,i:number)=>
        Number.isFinite(p?.x)&&Number.isFinite(p?.y)&&(!i||p.x===line.points[i-1].x||p.y===line.points[i-1].y)))result.set(id,line);
    }
  }catch{/* A broken record cannot block the canvas. */}
  return result;
}
function load(key:string){try{return localStorage.getItem(key);}catch{return null;}}
export function useWiring(scope:string,ids:string[],choose:(ids:string[])=>void){
  const key='sigils.wire.paths.v1.'+scope;
  const [options,set]=useState(()=>readOptions(load(settingsKey)));
  const [record,setRecord]=useState(()=>({key,lines:readLines(load(key))}));
  const [popup,open]=useState<Trunk>();
  const [temporary,warn]=useState(false);
  const [refresh,invalidate]=useState({ids:[] as string[],all:false});
  useLayoutEffect(()=>{setRecord({key,lines:readLines(load(key))});open(undefined);invalidate({ids:[],all:true});},[key]);
  const lines=record.key===key?record.lines:new Map<string,SavedLine>();
  function store(k:string,v:unknown){try{localStorage.setItem(k,JSON.stringify(v));}catch{warn(true);}}
  function patch(v:Partial<Options>){const next={...options,...v};set(next);store(settingsKey,next);open(undefined);}
  function save(next:Map<string,SavedLine>){setRecord({key,lines:next});if(scope)store(key,[...next]);}
  function update(id:string,line?:SavedLine){
    const next=new Map(lines);if(line)next.set(id,line);else next.delete(id);
    save(next);invalidate({ids:[id],all:false});
  }
  function arrange(all:boolean){
    const next=new Map(lines);
    for(const [id,v] of next)if(!v.locked&&(all||ids.includes(id)))next.delete(id);
    save(next);invalidate({ids,all});open(undefined);
  }
  return useMemo(()=>({options,patch,lines,update,ids,choose,refresh,arrange,temporary,open,popup,reconnecting:undefined as string|undefined}),
    [options,lines,ids,choose,refresh,temporary,popup,scope]);
}
export const Wiring=createContext<ReturnType<typeof useWiring>>(null!);
export const Routes=createContext<Plan>(new Map());
export function WireMenu(){
  const {options:o,patch,arrange,ids,temporary}=useContext(Wiring);
  const select=(key:keyof typeof choices,title:string)=><label>{title}<select aria-label={title} value={o[key]} onChange={e=>patch({[key]:key==='gap'?Number(e.target.value):e.target.value})}>
    {choices[key].map(v=><option key={v} value={v}>{v}{key==='gap'?' px':''}</option>)}
  </select></label>;
  return <section className="wire-menu"><h2>管道布线</h2>
    {select('view','查看模式')}{o.view==='追踪'&&select('direction','追踪方向')}
    {o.view==='追踪'&&<small>选择机器或管道可持续追踪</small>}
    {select('labels','标签模式')}{select('gap','管道间距')}
    <div className="wire-switches">{Object.entries({bundle:'合并主干',avoid:'自动避让',bridges:'跨线桥',rounded:'圆角拐弯',arrows:'方向箭头'}).map(([k,name])=><label key={k}>
      <input type="checkbox" checked={!!o[k as keyof Options]} onChange={e=>patch({[k]:e.target.checked})}/>{name}</label>)}</div>
    <div className="wire-actions"><button disabled={!ids.length} onClick={()=>arrange(false)}>整理所选</button><button onClick={()=>arrange(true)}>整理全部</button></div>
    <small>按住 Alt 在空白处拖框追加管道，Ctrl 点选可增减。</small>
    <small>{temporary?'无法存储，本次有效':'整理会重算未锁定的路径'}</small>
  </section>;
}
export function PathTools({id,source,target}:{id:string;source:string;target:string}){
  const {lines,update,temporary}=useContext(Wiring);
  const route=useContext(Routes).get(id),v=lines.get(id);
  if(!route)return null;
  const current=v?.source===source&&v.target===target?v:undefined;
  return <details className="path-tools float-card"><summary>管道路径 · {current?.locked?'已锁定':current?'手动':'自动'}{route.obstructed?' · 有遮挡':''}</summary>
    <p>拖动线段或方块对齐，按住 Alt 自由移动。双击线段加点，右键方块移除。{temporary?'存储不可用，仅本次有效。':'路径仅保存在此浏览器。'}</p>
    <div className="wire-actions"><button id="wire-lock" onClick={()=>update(id,{source,target,points:route.points,locked:!current?.locked})}>{current?.locked?'解锁路径':'锁定路径'}</button>
    <button id="wire-reset" onClick={()=>update(id)}>恢复自动布线</button></div>
  </details>;
}
export function Members({names}:{names:Map<string,string>}){
  const {popup,open,choose}=useContext(Wiring);
  const plan=useContext(Routes);
  const current=popup&&[...plan.values()].flatMap(r=>r.trunks).find(t=>t.key===popup.key);
  useEffect(()=>{
    if(!popup)return;
    function close(e:KeyboardEvent){if(e.key==='Escape')open(undefined);}
    window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close);
  },[popup]);
  if(!current)return null;
  return <aside className="wire-list float-card nowheel nopan nodrag" aria-label="主干成员">
    <header>主干 · {current.ids.length} 条管道<button aria-label="关闭主干成员" onClick={()=>open(undefined)}>×</button></header>
    {current.ids.map(id=><button className="wire-member" key={id} onClick={()=>{choose([id]);open(undefined);}}>{names.get(id)??id}</button>)}
  </aside>;
}
export function TrunkBadge({t}:{t:Trunk}){
  const {open}=useContext(Wiring);
  const {dot,pin,badge}=t;
  return <g className="trunk nopan nodrag" role="button" tabIndex={0} aria-label={'展开主干 · '+t.ids.length+' 条管道'}
    onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();open(t);}}}
    onClick={e=>{e.stopPropagation();open(t);}}>
    <path d={'M'+pin.x+','+(dot.y>pin.y?pin.y:Math.min(pin.y,dot.y+48))+' L'+dot.x+','+dot.y} stroke="currentColor" strokeWidth="4"/>
    {badge.x!==pin.x&&<line x1={pin.x} y1={badge.y} x2={badge.x} y2={badge.y} stroke="currentColor" strokeWidth={1.5}/>}
    <circle cx={dot.x} cy={dot.y} r={4.5} fill="currentColor"/>
    <g transform={'translate('+badge.x+','+badge.y+')'}><rect x="-18" y="-10" width="36" height="20" rx="5"/>
    <text y="4" textAnchor="middle">×{t.ids.length}</text></g>
  </g>;
}
export function WireEditor({id,source,target,wire,entry}:{id:string;source:string;target:string;wire:Wire;entry:number}){
  const {lines,update,options}=useContext(Wiring);
  const routes=useContext(Routes),api=useStoreApi(),pan=useEdgePan();
  const drag=useRef<WireDrag & {pointer:number;start:Point;next?:Point[]}>();
  const [ghost,show]=useState<ReturnType<typeof snapWire>>();
  const {points}=wire;
  function commit(next?:Point[]){update(id,next?{source,target,points:next,locked:lines.get(id)?.locked??false}:undefined);}
  function cancel(){drag.current=undefined;pan.stop();show(undefined);}
  useEffect(()=>{
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&drag.current){e.stopPropagation();cancel();}};
    window.addEventListener('keydown',escape,true);window.addEventListener('blur',cancel);
    return ()=>{window.removeEventListener('keydown',escape,true);window.removeEventListener('blur',cancel);};
  },[]);
  function local(e:ME<SVGGraphicsElement>){
    const {transform:[tx,ty,z],domNode}=api.getState(),r=domNode!.getBoundingClientRect();
    return {x:Math.round((e.clientX-r.x-tx)/z),y:Math.round((e.clientY-r.y-ty)/z)};
  }
  function begin(e:PE<SVGGraphicsElement>,index:number,segment:boolean){
    if(e.button!==0||!e.isPrimary||drag.current)return;
    e.stopPropagation();e.currentTarget.setPointerCapture(e.pointerId);
    const neighbors=[...routes].flatMap(([key,v])=>key===id||v.bundled?[]:segments(v.points));
    drag.current={index,segment,start:local(e),pointer:e.pointerId,points,entry,neighbors,gap:options.gap};
  }
  function move(e:PE<SVGGraphicsElement>,release=false){
    const d=drag.current;if(!d||e.pointerId!==d.pointer)return;
    function refresh(){
      if(!d||drag.current!==d)return;
      const p=local(e),zoom=api.getState().transform[2];
      if(Math.hypot(p.x-d.start.x,p.y-d.start.y)*zoom<3){delete d.next;show(undefined);return;}
      const result=snapWire(d,p,zoom,e.altKey);d.next=result.points;show(result);
    }
    refresh();
    if(release){cancel();if(d.next)commit(d.next);}
    else pan.track({x:e.clientX,y:e.clientY},refresh);
  }
  return <g className="wire-editor nodrag nopan" onPointerMove={e=>move(e)} onPointerCancel={cancel}
    onLostPointerCapture={cancel} onPointerUp={e=>move(e,true)}
    onDoubleClick={e=>{e.stopPropagation();commit(insertPoint(points,local(e)));}}>
  {points.slice(1).map((b,i)=>{const a=points[i]!;return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="wire-segment" style={{cursor:a.x===b.x?'ew-resize':'ns-resize'}} onPointerDown={e=>begin(e,i,true)}/>;})}
  {points.slice(1,-1).map((p,i)=><rect className="wire-point" key={i} x={p.x-5} y={p.y-5} width={10} height={10} onPointerDown={e=>begin(e,i+1,false)} onContextMenu={e=>{e.preventDefault();e.stopPropagation();commit(removeCorner(points,i+1));}}/>)}
  {ghost&&<><GuideLines lines={ghost.guides} zoom={api.getState().transform[2]}/><polyline className="wire-ghost" points={ghost.points.map(p=>p.x+','+p.y).join(' ')}/></>}
  </g>;
}
