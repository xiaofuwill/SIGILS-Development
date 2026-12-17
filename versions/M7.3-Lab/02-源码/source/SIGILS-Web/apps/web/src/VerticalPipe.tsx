import { createContext, useContext, useId, useMemo, type ReactNode } from 'react';
import { EdgeText, internalsSymbol, useStore, type EdgeProps, type Node } from 'reactflow';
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
      if (start && end) requests.push({id:e.id,source:e.source,target:e.target,start,end,label:String(e.label??'')});
    }
    return {boxes,routes:planPipes(requests,boxes)};
  },[nodes,edges]);
  return <Routing.Provider value={value}>{children}</Routing.Provider>;
}

function VerticalPipe({id, sourceX, sourceY, targetX, targetY, markerEnd, style, label,
  labelBgPadding, labelBgBorderRadius, interactionWidth}: EdgeProps) {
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
      <path d={route.path} fill="none" stroke="transparent" strokeWidth={interactionWidth} className="react-flow__edge-interaction" />
    </g>
    <EdgeText x={route.label.x} y={route.label.y} label={label}
      labelBgPadding={labelBgPadding} labelBgBorderRadius={labelBgBorderRadius} />
  </>;
}
export const edgeTypes = { verticalPipe: VerticalPipe };
