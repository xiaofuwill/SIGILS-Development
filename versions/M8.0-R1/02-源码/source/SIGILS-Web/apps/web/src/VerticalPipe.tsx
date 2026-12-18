import { createContext, useContext, useId, useMemo, type ReactNode } from 'react';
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

export function PipeRouting({children}:{children:ReactNode}) {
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
    return {boxes,routes:planPipes(requests,boxes)};
  },[nodes,edges]);
  return <Routing.Provider value={value}>{children}</Routing.Provider>;
}

function PipeTag({route, detail, state}: {route:Route; detail:PipeData; state:keyof typeof pipeStates}) {
  const { compact, label } = route;
  const { width, height } = compact ? detail.compactSize : detail.size;
  const x = width/2-10;
  const top = -height/2;
  return <g className="react-flow__edge-textwrapper pipe-tag" transform={`translate(${label.x},${label.y})`}>
    <title>{detail.full} · {pipeStates[state]}</title>
    <rect className="react-flow__edge-textbg" x={-width/2} y={-height/2} width={width} height={height} rx={3}/>
    {!compact && <path className="pipe-divider" d={`M ${-x} ${top+26} H ${x}`}/>}
    <text className="react-flow__edge-text" textAnchor="middle" y={compact ? 4 : top+17}>
      <tspan>{detail.heading}</tspan><tspan className="pipe-condition" xmlSpace="preserve">{' (' + detail.condition + ')'}</tspan>
      {compact && <tspan className="pipe-compact" xmlSpace="preserve">{'  ' + detail.compactText + '  '}</tspan>}
      <tspan className="pipe-status" data-state={state} {...(compact ? {} : {x:0, y:top+42})}>{pipeStates[state]}</tspan>
      {!compact && <>
        <tspan className="pipe-key" x={-x} y={top+42} textAnchor="start">优先级</tspan>
        <tspan className="pipe-priority" x={x} y={top+42} textAnchor="end">{detail.priority}</tspan>
        {detail.limit && <>
          <tspan className="pipe-key" x={-x} y={top+59} textAnchor="start">上限</tspan>
          <tspan className="pipe-limit" x={x} y={top+59} textAnchor="end">{detail.limit}</tspan>
        </>}
      </>}
    </text>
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
    {data && <PipeTag route={route} detail={data} state={state} />}
  </>;
}
export const edgeTypes = { verticalPipe: VerticalPipe };
