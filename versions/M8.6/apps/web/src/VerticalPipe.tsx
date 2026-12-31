import {makePipeHit,type PipeHit} from './pipeMarquee';
import {dragRoutes} from './dragRoutes';
import {largeCanvas,useLabelVisible,useRouteMotion,type FlowStore} from './canvasPerformance';
import {CanvasMode} from './CanvasDisplay';
import type { Factory } from '../../../packages/factory-model/src/index';
import { COMPACT_GROUP_WIDTH, shortTag, type Membership } from './distributionCanvas';
import type { DistributionSample } from './monitor';
import {monitorRows} from './monitorRows';
import {StockRows} from './StockSummary';
import { stateLabels } from './DistributionMonitor';
import { memo, createContext, useContext, useId, useMemo, useLayoutEffect, useRef, type ReactNode } from 'react';
import type { PipeData } from './factoryToFlow';
import { pipeStates, usePipeMotion } from './PipeStats';
import { internalsSymbol, useStore, useStoreApi, type EdgeProps, type Node } from 'reactflow';
import {pipeObstacles,pipeRoute,segments,visibleRouteRects,type Box,type PipeRequest,type Route,type Segment} from './pipeRoute';
import {Routes,TrunkBadge,WireEditor,Wiring} from './Wiring';
import {planWires,topEntry,wireDefaults,type Plan} from './wirePlan';
import {drawLine} from './wireGeometry';
type Drawing={boxes:Box[];vertical:Segment[];obstacles:Box[];store?:FlowStore;dense?:boolean;light:boolean};
const Routing=createContext<Drawing>({boxes:[],vertical:[],obstacles:[],light:false});

function pin(node:Node|undefined, side:'source'|'target') {
  const handle=node?.[internalsSymbol]?.handleBounds?.[side]?.[0];
  if (!node?.positionAbsolute || !handle) return;
  return { x:node.positionAbsolute.x+handle.x+handle.width/2,
    y:node.positionAbsolute.y+handle.y+(side==='source' ? handle.height : 0) };
}

export function PipeRouting({children,preview=false,hitRef,expanded:zoomed}:{children:ReactNode;preview?:boolean;hitRef?:{current:PipeHit|null};expanded:boolean}) {
  const store=useStoreApi();
  const drawing=useRef<Drawing>();
  const nodes=useStore(s=>s.nodeInternals),edges=useStore(s=>s.edges);
  const {options,lines,refresh,popup}=useContext(Wiring);
  const {display,tier}=useContext(CanvasMode);
  const detail=tier==='full'||tier==='compact';
  const expanded=zoomed?'*':popup?.key;
  const tags=detail&&display.labels;
  const settled=useRef<{key:string;routes:Plan;boxes:Box[];refresh:typeof refresh}>();
  const value=useMemo(()=>{
    const boxes=pipeObstacles([...nodes.values()].filter(n=>n.type!=='region'));
    const old=settled.current;
    if(preview&&old){
      const routes=dragRoutes(edges,old.routes,boxes,lines,(id,side)=>pin(nodes.get(id),side));
      return {key:'',routes,boxes,refresh};
    }
    const requests:PipeRequest[]=[];
    for(const e of edges){
      const start=pin(nodes.get(e.source),'source'),end=pin(nodes.get(e.target),'target');
      if(start&&end)requests.push({id:e.id,source:e.source,target:e.target,start,end,label:String(e.label??''),
        size:options.labels==='完整'?e.data?.largeSize:e.data?.size,compactSize:e.data?.compactSize});
    }
    const key=JSON.stringify([boxes,requests,options.bundle,options.avoid,options.gap,options.labels,expanded]);
    if(old?.key===key&&old.refresh===refresh)return old;
    const last=new Map(old?.routes);
    if(old?.refresh!==refresh){if(refresh.all)last.clear();else for(const id of refresh.ids)last.delete(id);}
    const routes=planWires(requests,boxes,options,lines,last,expanded);
    return {key,routes,boxes,refresh};
  },[nodes,edges,preview,lines,refresh,options,expanded]);
  useLayoutEffect(()=>{if(!preview)settled.current=value;},[value,preview]);
  const trunks=tier!=='map'&&tier!=='blocks';
  useLayoutEffect(()=>{
    if(!hitRef)return;
    // Create the hit index only when the user actually starts a marquee.
    let hit:PipeHit|undefined;
    hitRef.current=(box,previous)=>{
      hit??=makePipeHit(value.routes,edges,value.boxes,tags,options.labels==='完整',trunks);
      return hit(box,previous);
    };
    return ()=>{hitRef.current=null;};
  },[value,edges,tags,options.labels,trunks,hitRef]);
  const clipped=useMemo(()=>{
    // Leave the clipping and bridge inputs stable for unrelated lines while
    // dragging. Rebuild them once from the final obstacles on release.
    if(preview&&drawing.current)return drawing.current;
    const boxes=value.boxes.slice();
    const vertical:Segment[]=[];
    const sizes=new Map(edges.map(e=>[e.id,e.data]));
    for(const [id,line] of value.routes){
      if(detail)for(const {badge:p} of line.trunks)boxes.push({header:true,left:p.x-16,right:p.x+16,top:p.y-8,bottom:p.y+8});
      if(line.bundled)continue;
      if(options.bridges&&detail&&!preview)vertical.push(...segments(line.points).filter(s=>s.a.x===s.b.x));
      const data=sizes.get(id);
      const size=line.compact?data?.compactSize:options.labels==='完整'?data?.largeSize:data?.size;
      if(tags&&size&&!line.badgeOnly){const p=line.label;boxes.push({header:true,left:p.x-size.width/2,right:p.x+size.width/2,top:p.y-size.height/2,bottom:p.y+size.height/2});}
    }
    return {boxes,vertical,obstacles:value.boxes,store,dense:edges.length>=200,light:largeCanvas(value.boxes.length,edges.length)};
  },[value,tags,detail,edges,options,preview,store]);
  useLayoutEffect(()=>{if(!preview)drawing.current=clipped;},[preview,clipped]);
  return <Routes.Provider value={value.routes}><Routing.Provider value={clipped}>{children}</Routing.Provider></Routes.Provider>;
}

export const DistributionRows=monitorRows<DistributionSample>();
export const DistributionTags=createContext<{
  factory:Factory; members:Map<string,Membership>;open:(id:string)=>void;
}|null>(null);

function PipeTag({id,route, detail, state}: {id:string;route:Route; detail:PipeData; state:keyof typeof pipeStates}) {
  const view=useContext(DistributionTags);
  const link=view?.members.get(id);
  const pipe=view?.factory.pipes[id];
  const group=link?.group;
  const sample=DistributionRows.useRow(link?.id);
  const stock=StockRows.useRow(link?pipe?.to:undefined);
  const row=link&&sample?.members[link.index];
  const badge=link&&pipe&&shortTag(link,pipe,stock);
  const status=detail.missing?'缺失':detail.disabled?'禁用':group&&!group.enabled?'组暂停':
    row?stateLabels[row.state]:group?'无样本':pipeStates[state];
  const { label } = route;
  const options=useContext(Wiring)?.options??wireDefaults;
  const large=options.labels==='完整';
  const {width,height}=route.compact?detail.compactSize:large?detail.largeSize:detail.size;
  const alert=state==='missing'||state==='error';
  const buttonWidth=route.compact?COMPACT_GROUP_WIDTH:width-2;
  const buttonX=width/2-buttonWidth;
  const buttonY=route.compact?2-height/2:height/2-21;
  const groupButton=view && link && group && badge && <g role="button" tabIndex={0} aria-label={'打开分配组 '+group.name+' · '+badge}
    className="dist-badge" data-state={detail.disabled?'disabled':!group.enabled?'paused':row?.state}
    onClick={event=>{if(event.ctrlKey)return;event.stopPropagation();view.open(link.id);}}
    onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();view.open(link.id);}}}>
    <title>{group.name} · 成员 {link.index+1}/{group.members.length} · {status}
      {route.compact?' · '+badge:''}
      {group.mode==='weighted'?' · 设定 '+(100*group.members[link.index]!.weight/link.sum).toFixed(2)+'%':''}
      {' · 近 60 秒实收占比 '+(sample?.recent60&&row?(100*row.recent60/sample.recent60).toFixed(2)+'%':'无样本')}</title>
    <rect x={buttonX} y={buttonY} width={buttonWidth-2} height={route.compact?height-4:19} rx={2}/>
    <text textAnchor="middle" x={buttonX+(buttonWidth-2)/2} y={buttonY+14}>{route.compact?'组':badge} ↗</text>
  </g>;
  if(route.compact){
    return <g className="react-flow__edge-textwrapper pipe-tag compact-tag" transform={'translate('+label.x+','+label.y+')'}>
      <title>{detail.full+' · '+status}</title>
      <rect className="react-flow__edge-textbg" x={-width/2} y={-height/2} width={width} height={height} rx={3}/>
      {alert?<text className="pipe-alert" x={-width/2+6} y={5}>!</text>:<circle cx={-width/2+10} r={3.5} className="status-light" data-state={state}/>} 
      <text className="react-flow__edge-text" x={5-(groupButton?buttonWidth/2:0)} y={4} textAnchor="middle">{detail.heading.replace(/^已禁用 · /,'')}</text>
      {groupButton}
    </g>;
  }
  const y= -height/2+18;
  return <g className="react-flow__edge-textwrapper pipe-tag" transform={`translate(${label.x},${label.y})`}>
    <title>{detail.full+' · '+status}</title>
    <rect className="react-flow__edge-textbg" x={-width/2} y={-height/2} width={width} height={height}/>
    <text className="react-flow__edge-text" textAnchor="middle" y={y}>
      <tspan>{detail.heading.replace(/^已禁用 · /,'')}</tspan><tspan className="pipe-status" data-state={state} xmlSpace="preserve">{(alert?' · ⚠ ':' · ')+status}</tspan>
    </text>
    {large&&<text y={y+18} textAnchor="middle" className="pipe-compact">{detail.compactText.length>24?detail.compactText.slice(0,23)+'…':detail.compactText}</text>}
    {groupButton}
  </g>;
}

// The plan map changes on every drag frame. Pass only this edge's wire to the SVG subtree.
function VerticalPipe(props:EdgeProps<PipeData>){
  const wire=useContext(Routes).get(props.id);
  return <PipeDrawing {...props} wire={wire}/>;
}
const PipeDrawing=memo(function PipeDrawing({id,source,target,sourceX,sourceY,targetX,targetY,markerEnd,style,data,interactionWidth,wire}:EdgeProps<PipeData>&{wire:ReturnType<Plan['get']>}){
  const {display,tier,focus}=useContext(CanvasMode);
  const {options,ids,reconnecting}=useContext(Wiring)??{options:wireDefaults,ids:[]};
  const selected=ids.length===1&&ids[0]===id;
  const {boxes,vertical,obstacles,store,light,dense}=useContext(Routing);
  const entry=selected?topEntry({x:targetX,y:targetY},obstacles):{y:targetY};
  const route=wire??pipeRoute({x:sourceX,y:sourceY},{x:targetX,y:targetY},boxes);
  const detail=tier==='full'||tier==='compact';
  const movingEnd=wire?.signature==='';
  // Keep the entire path and hit geometry mounted. Cull only far-away SVG text.
  const tagSize=route.compact?data?.compactSize:options.labels==='完整'?data?.largeSize:data?.size;
  const cull=dense&&detail&&display.labels&&!selected&&focus!==id&&!wire?.badgeOnly;
  const showLabel=useLabelVisible(cull?store:undefined,route.label,tagSize);
  const enabled=display.animation&&detail&&!movingEnd&&(!wire?.bundled||selected||focus===id);
  const animate=useRouteMotion(store,route.points,enabled);
  const {state,pulse}=usePipeMotion(id,data,animate);
  const clipId='pipe-'+useId().replace(/:/g,'');
  const bands=useMemo(()=>movingEnd?[]:visibleRouteRects(route.points,boxes),[movingEnd,route,boxes]);
  const draw=useMemo(()=>drawLine(route.points,movingEnd?[]:vertical,options.rounded),[movingEnd,route,vertical,options.rounded]);
  const hidden=wire?.bundled&&!selected&&focus!==id&&!['blocked','missing','error'].includes(state);
  const problem=['error','blocked','missing'].includes(state);
  const color=problem?(state==='blocked'?'var(--signal)':'var(--danger)'):style?.stroke;

  return <g data-route-id={id} data-motion={animate?(light?'light':'full'):'off'} data-state={state} data-obstructed={wire?.obstructed||undefined}>
    {bands.length>0&&<defs><clipPath id={clipId}>{bands.map((r,i)=><rect key={i} {...r}/>)}</clipPath></defs>}
    {!hidden&&<g clipPath={bands.length?'url(#'+clipId+')':undefined}>
      {detail&&<path className="wire-casing" d={draw.path}/>}
      <path id={id} d={draw.path} markerEnd={options.arrows?markerEnd:undefined} style={{...style,strokeWidth:2.5}} className="react-flow__edge-path"/>
      {pulse!==null&&<path key={pulse} className="pipe-flow" d={draw.path} aria-hidden="true"/>}
      {detail&&options.arrows&&draw.arrows.map(({x,y,angle},i)=><path key={i} className="wire-arrow" fill={color} d="M-5,-4 L5,0 L-5,4 L-2,0 Z" transform={'translate('+x+','+y+') rotate('+angle+')'}/>)}
      <path d={draw.path} fill="none" stroke="transparent" strokeWidth={interactionWidth} className="react-flow__edge-interaction"/>
    </g>}
    {!hidden&&display.labels&&detail&&wire?.leaderPoint&&<g className="wire-callout" pointerEvents="none">
      <line className="wire-leader" x1={wire.leaderPoint.x} y1={wire.leaderPoint.y} x2={wire.label.x} y2={wire.label.y} stroke={color}
        strokeDasharray={wire.leaderGap?[wire.leaderGap-4,8,512].join(' '):undefined}/>
      <circle cx={wire.leaderPoint.x} cy={wire.leaderPoint.y} r={3} fill={color} stroke="#111"/>
    </g>}
    {!hidden&&display.labels&&detail&&data&&(!wire?.badgeOnly?showLabel&&<PipeTag id={id} route={route} detail={data} state={state}/>:
      (problem||options.labels!=='极简')&&<g className="wire-status" transform={'translate('+route.label.x+','+route.label.y+')'}><circle r={problem?8:4} fill={color}/>{problem&&<text y="4" textAnchor="middle">!</text>}</g>)}
    {selected&&wire&&detail&&reconnecting!==id&&<WireEditor id={id} source={source} target={target} wire={wire} entry={targetY-entry.y||16}/>}
    {wire&&tier!=='map'&&tier!=='blocks'&&wire.trunks.map(t=><TrunkBadge key={t.key} t={t}/>)}
  </g>;
});
export const edgeTypes = { verticalPipe: VerticalPipe };
