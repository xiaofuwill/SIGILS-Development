import type { Factory } from '../../../packages/factory-model/src/index';
import { shortTag, type Membership } from './distributionCanvas';
import type { DistributionSample, StockSample } from './monitor';
import { stateLabels } from './DistributionMonitor';
import { createContext, useContext, useId, useMemo, useLayoutEffect, useRef, type ReactNode } from 'react';
import type { PipeData } from './factoryToFlow';
import { pipeStates, usePipeMotion } from './PipeStats';
import { internalsSymbol, useStore, type EdgeProps, type Node } from 'reactflow';
import { pipeObstacles, pipeRoute, planPipes, type Box, type PipeRequest, type Route } from './pipeRoute';

const Routing = createContext<{boxes:Box[]; routes:Map<string,Route>}>({boxes:[],routes:new Map()});

function pin(node:Node|undefined, side:'source'|'target') {
  const handle=node?.[internalsSymbol]?.handleBounds?.[side]?.[0];
  if (!node?.positionAbsolute || !handle) return;
  return { x:node.positionAbsolute.x+handle.x+handle.width/2,
    y:node.positionAbsolute.y+handle.y+(side==='source' ? handle.height : 0) };
}

export function PipeRouting({children,preview=false}:{children:ReactNode;preview?:boolean}) {
  // React Flow also replaces nodeInternals on non-geometric changes. Cache
  // the last committed plan, not transient drag frames or monitor samples.
  const settled = useRef<{key:string;boxes:Box[];routes:Map<string,Route>}>();
  const nodes=useStore(s=>s.nodeInternals);
  const edges=useStore(s=>s.edges);
  const value=useMemo(()=>{
    const boxes=pipeObstacles([...nodes.values()]);
    const requests:PipeRequest[]=[];
    for (const e of edges) {
      const start=pin(nodes.get(e.source),'source'), end=pin(nodes.get(e.target),'target');
      if (start && end) requests.push({id:e.id,source:e.source,target:e.target,start,end,label:String(e.label??''),
        size:e.data?.size,compactSize:e.data?.compactSize});
    }
    if (preview) {
      const routes = new Map<string,Route>();
      for (const {id,start,end} of requests) {
        const old = settled.current?.routes.get(id);
        const a = old?.points[0], b = old?.points.at(-1);
        // Unmoved pipes keep their lanes. Moving pins follow the pointer;
        // postpone global crossing and label collision searches until release.
        routes.set(id,old && a?.x===start.x && a.y===start.y && b?.x===end.x && b.y===end.y
          ? old : pipeRoute(start,end,[]));
      }
      return {key:'',boxes,routes};
    }
    const key = JSON.stringify([boxes,requests]);
    if (settled.current?.key === key) return settled.current;
    return {key,boxes,routes:planPipes(requests,boxes)};
  },[nodes,edges,preview]);
  useLayoutEffect(()=>{ if (!preview) settled.current=value; },[value,preview]);
  return <Routing.Provider value={value}>{children}</Routing.Provider>;
}

export const DistributionTags=createContext<{
  factory:Factory; members:Map<string,Membership>;samples:Record<string,DistributionSample>;
  stocks:Record<string,StockSample>;open:(id:string)=>void;
}|null>(null);

function PipeTag({id,route, detail, state}: {id:string;route:Route; detail:PipeData; state:keyof typeof pipeStates}) {
  const view=useContext(DistributionTags);
  const link=view?.members.get(id);
  const pipe=view?.factory.pipes[id];
  const group=link?.group;
  const sample=link&&view?.samples[link.id];
  const row=link&&sample?.members[link.index];
  const badge=link&&pipe&&shortTag(link,pipe,view?.stocks[pipe.to]);
  const status=detail.missing?'缺失':detail.disabled?'禁用':group&&!group.enabled?'组暂停':
    row?stateLabels[row.state]:group?'无样本':pipeStates[state];
  const { compact, label } = route;
  const { width, height } = compact ? detail.compactSize : detail.size;
  const x = width/2-10;
  const top = -height/2;
  return <g className="react-flow__edge-textwrapper pipe-tag" transform={`translate(${label.x},${label.y})`}>
    <title>{detail.full} · {status}</title>
    <rect className="react-flow__edge-textbg" x={-width/2} y={-height/2} width={width} height={height} rx={3}/>
    {!compact && <path className="pipe-divider" d={`M ${-x} ${top+26} H ${x}`}/>}
    <text className="react-flow__edge-text" textAnchor="middle" y={compact ? top+16 : top+17}>
      <tspan>{detail.heading}</tspan><tspan className="pipe-condition" xmlSpace="preserve">{' (' + detail.condition + ')'}</tspan>
      {compact && <tspan className="pipe-compact" xmlSpace="preserve">{'  ' + detail.compactText + '  '}</tspan>}
      <tspan className="pipe-status" data-state={state} {...(compact ? {} : {x:0, y:top+42})}>{status}</tspan>
      {!compact && <>
        <tspan className="pipe-key" x={-x} y={top+42} textAnchor="start">优先级</tspan>
        <tspan className="pipe-priority" x={x} y={top+42} textAnchor="end">{detail.priority}</tspan>
        {detail.limit && <>
          <tspan className="pipe-key" x={-x} y={top+59} textAnchor="start">上限</tspan>
          <tspan className="pipe-limit" x={x} y={top+59} textAnchor="end">{detail.limit}</tspan>
        </>}
      </>}
    </text>
    {view && link && group && badge && <g role="button" tabIndex={0} aria-label={'打开分配组 '+group.name+' · '+badge}
      className="dist-badge" data-state={detail.disabled?'disabled':!group.enabled?'paused':row?.state}
      onClick={event=>{if(event.ctrlKey)return;event.stopPropagation();view.open(link.id);}}
      onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();view.open(link.id);}}}>
      <title>{group.name} · 成员 {link.index+1}/{group.members.length} · {status}
        {group.mode==='weighted'?' · 设定 '+(100*group.members[link.index]!.weight/link.sum).toFixed(2)+'%':''}
        {' · 近 60 秒实收占比 '+(sample?.recent60&&row?(100*row.recent60/sample.recent60).toFixed(2)+'%':'无样本')}</title>
      <rect x={-width/2+2} y={height/2-21} width={width-4} height={19} rx={2}/>
      <text textAnchor="middle" y={height/2-7}>{badge} ↗</text>
    </g>}
  </g>;
}

function VerticalPipe({id, sourceX, sourceY, targetX, targetY, markerEnd, style, data,
  interactionWidth}: EdgeProps<PipeData>) {
  const { state, pulse } = usePipeMotion(id, data);
  const {boxes,routes} = useContext(Routing);
  const route = routes.get(id) ?? pipeRoute({x:sourceX, y:sourceY}, {x:targetX, y:targetY}, boxes);
  // Keep the straight geometry and midpoint, but pass behind machine titles.
  // Clip both the stroke and its hit area, but position the label on the whole path.
  const clipId = 'pipe-' + useId().replace(/:/g, '');
  const bands = useMemo(() => {
    if (route.points.length !== 2) return [];
    const left = Math.min(sourceX,targetX) - 24;
    const width = Math.abs(sourceX-targetX) + 48;
    const headers = boxes.filter(b => b.header && b.top > sourceY && b.bottom < targetY &&
      b.right >= Math.min(sourceX,targetX) && b.left <= Math.max(sourceX,targetX)).sort((a,b) => a.top-b.top);
    if (!headers.length) return [];
    let y = sourceY-24;
    const spans = [];
    for (const h of headers) {
      if (h.top > y) spans.push({x:left,y,width,height:h.top-y});
      y = Math.max(y,h.bottom);
    }
    spans.push({x:left,y,width,height:targetY+24-y});
    return spans;
  }, [route,boxes,sourceX,sourceY,targetX,targetY]);
  return <>
    {bands.length > 0 && <defs><clipPath id={clipId}>{bands.map((r,i) => <rect key={i} {...r} />)}</clipPath></defs>}
    <g clipPath={bands.length ? 'url(#'+clipId+')' : undefined}>
      <path id={id} d={route.path} markerEnd={markerEnd} style={style} className="react-flow__edge-path" />
      {pulse !== null && <path key={pulse} className="pipe-flow" d={route.path} aria-hidden="true" />}
      <path d={route.path} fill="none" stroke="transparent" strokeWidth={interactionWidth} className="react-flow__edge-interaction" />
    </g>
    {data && <PipeTag id={id} route={route} detail={data} state={state} />}
  </>;
}
export const edgeTypes = { verticalPipe: VerticalPipe };
