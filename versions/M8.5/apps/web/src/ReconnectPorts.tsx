import {useEdgePan} from './edgePan';
import {useEffect,useMemo,useRef,useState,type PointerEvent} from 'react';
import {internalsSymbol,useStore,useStoreApi,type Node} from 'reactflow';
import type {Factory,Pipe} from '../../../packages/factory-model/src/index';
import {reconnectProblem,type Ends} from './pipeReconnect';
import './reconnect.css';

type Side='source'|'target';
type Point={x:number;y:number};
type Port=Point & {id:string;side:Side};
type Drag={pointer:number;side:Side;start:Point};
type Hover=Point & {port?:Port;error?:string};
const sides=['source','target'] as const;
const names={source:'出口',target:'入口'};

// Match the actual React Flow handle centres, but keep drag targets in screen pixels.
export function ReconnectPorts({factory,pipe,change,namesById}:{factory:Factory;pipe:Pipe;change:(v:Ends)=>void;namesById:Map<string,string>}){
  const nodes=useStore(s=>s.nodeInternals);
  const z=useStore(s=>s.transform)[2];
  const root=useRef<HTMLDivElement>(null);
  const drag=useRef<Drag>();
  const [hover,show]=useState<Hover>();
  const [active,activate]=useState<Side>();
  const api=useStoreApi(),pan=useEdgePan();
  const issues=useMemo(()=>{
    const values=new Map<string,string|undefined>();
    if(active)for(const id of Object.keys(factory.groups)){
      const key=active==='source'?'from':'to';
      values.set(id,id===pipe[key]?'原端口 · 松开取消':reconnectProblem(factory,{...pipe,[key]:id}));
    }
    return values;
  },[factory,pipe.id,pipe.from,pipe.to,active]);
  function cancel(){drag.current=undefined;pan.stop();activate(undefined);show(undefined);}
  useEffect(()=>{
    function key(e:KeyboardEvent){if(drag.current&&e.key==='Escape'){e.stopPropagation();e.preventDefault();cancel();}}
    window.addEventListener('keydown',key,true);window.addEventListener('blur',cancel);
    return ()=>{window.removeEventListener('keydown',key,true);window.removeEventListener('blur',cancel);};
  },[]);
  function port(node:Node|undefined,side:Side):Port|undefined{
    const [x,y,scale]=api.getState().transform;
    const h=node?.[internalsSymbol]?.handleBounds?.[side]?.[0],p=node?.positionAbsolute;
    if(!node||node.type!=='group'||node.hidden||!h||!p)return;
    return {id:node.id,side,x:x+(p.x+h.x+h.width/2)*scale,y:y+(p.y+h.y+h.height/2)*scale};
  }
  const source=port(nodes.get(pipe.from),'source'),target=port(nodes.get(pipe.to),'target');
  if(!source||!target)return null;
  const ends={source,target};
  const side=active;
  const fixed=side==='source'?target:source;
  function point(e:PointerEvent){const r=root.current!.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};}
  function candidate(e:PointerEvent,d:Drag):Hover{
    const p=point(e);
    if(document.elementFromPoint(e.clientX,e.clientY)?.closest('.react-flow__panel,.float-footer'))return {...p,error:'请移到画布内的端口'};
    let best:Port|undefined,dist=e.pointerType==='touch'?27:Math.max(16,9*z);
    for(const n of nodes.values())for(const s of sides){
      const v=port(n,s);if(!v)continue;
      const delta=Math.hypot(p.x-v.x,p.y-v.y);
      if(delta<dist){best=v;dist=delta;}
    }
    if(!best)return p;
    const hit={x:best.x,y:best.y,port:best};
    if(best.side!==d.side)return {...hit,error:'请拖到容器'+(d.side==='source'?'底部出口 ▼':'顶部入口 □')};
    if(best.id===ends[d.side].id)return {...hit,error:'原端口 · 松开取消'};
    const error=issues.has(best.id)?issues.get(best.id):reconnectProblem(factory,{...pipe,[d.side==='source'?'from':'to']:best.id});
    return error?{...hit,error}:hit;
  }
  function move(e:PointerEvent,release=false){
    const d=drag.current;if(!d||e.pointerId!==d.pointer)return;
    const p=point(e);
    if(Math.hypot(p.x-d.start.x,p.y-d.start.y)<4){pan.stop();if(release)cancel();else show(undefined);return;}
    const hit=candidate(e,d);
    if(!release){
      show(hit);
      pan.track({x:e.clientX,y:e.clientY},()=>{if(drag.current===d)show(candidate(e,d));});
      return;
    }
    cancel();
    if(hit.port&&!hit.error)change({id:pipe.id,from:d.side==='source'?hit.port.id:pipe.from,to:d.side==='target'?hit.port.id:pipe.to});
  }
  return <div ref={root} className="reconnect-layer" data-drag={active}>
    {active&&<svg width="100%" height="100%" className="port-map" aria-hidden="true">
      {[...nodes.values()].map(node=>{
        const p=port(node,active);if(!p||p.x<0||p.y<0||p.x>api.getState().width||p.y>api.getState().height||p.id===ends[active].id)return null;
        return <g key={p.id} data-candidate={p.id} data-compatible={!issues.get(p.id)} transform={'translate('+p.x+','+p.y+')'}>
          <circle r={9}/>{active==='source'?<path d="M-5,-3 H5 L0,4 Z"/>:<rect x={-3.5} y={-3.5} width={7} height={7}/>}
        </g>;
      })}
    </svg>}
    {sides.map(s=><button type="button" key={s} data-port={ends[s].id} className={'pipe-end nodrag nopan '+s}
      style={{left:ends[s].x,top:ends[s].y}} title={'拖动更换'+names[s]+' · '+(namesById.get(ends[s].id)??ends[s].id)}
      aria-label={'拖动更换管道'+names[s]} onPointerDown={e=>{
        if(e.button!==0||!e.isPrimary||drag.current)return;
        e.preventDefault();e.stopPropagation();e.currentTarget.setPointerCapture(e.pointerId);
        drag.current={side:s,pointer:e.pointerId,start:point(e)};activate(s);
      }} onPointerMove={e=>move(e)} onPointerUp={e=>move(e,true)} onPointerCancel={cancel} onLostPointerCapture={cancel}
      onClick={e=>e.stopPropagation()}/>)}
    {hover&&side&&<div className="port-preview" data-state={hover.error?'invalid':hover.port?'valid':'free'}>
      <svg width="100%" height="100%"><path d={'M'+fixed.x+','+fixed.y+' V'+(fixed.y+hover.y)/2+' H'+hover.x+' V'+hover.y}/>
        <circle cx={hover.x} cy={hover.y} r={12}/></svg>
      <div className="port-hint" role="status">{hover.error||(hover.port?'松开改接'+names[side]+' · '+(namesById.get(hover.port.id)??hover.port.id):
        '拖到其他容器的'+(side==='source'?'底部出口 ▼':'顶部入口 □')+' · 松开空白处取消')}</div>
    </div>}
  </div>;
}
