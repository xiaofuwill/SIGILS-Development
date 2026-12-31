import type { Edge, Node } from 'reactflow';
import { rectangle, type Card } from './groupPlacement';

/** Editor metadata only. A member is a machine, never one of its containers. */
export type Region = { id:string; name:string; color:string; members:string[]; folded:boolean };
export type RegionOptions = {
  selectedId?: string | null;
  dropId?: string | null;
  onToggle?: (id:string) => void;
  issues?: ReadonlySet<string>;
  pipes?: Readonly<Record<string, {state:string}>>;
  draggable?: boolean;
};
export type RegionNodeData = Region & {
  bounds: Card;
  machineCount: number;
  pipeCount: number;
  /** Number of incident pipes with an error, blockage or missing endpoint. */
  errorCount: number;
  onToggle?: (id:string) => void;
};

const PADDING = 16;
const TITLE = 36;
const PROXY = { width: 260, height: 86 };

/** Full frame in absolute flow units, including the title strip. */
export function regionBounds(machines: readonly Node[]): Card | undefined {
  let left=Infinity, top=Infinity, right=-Infinity, bottom=-Infinity;
  for (const machine of machines) {
    if (machine.type !== 'machine') continue;
    const {x,y,width,height}=rectangle(machine);
    if (![x,y,width,height].every(Number.isFinite) || width<=0 || height<=0) continue;
    left=Math.min(left,x); top=Math.min(top,y);
    right=Math.max(right,x+width); bottom=Math.max(bottom,y+height);
  }
  if (left===Infinity) return;
  return { x:left-PADDING, y:top-TITLE-PADDING,
    width:Math.max(PROXY.width,right-left+2*PADDING), height:bottom-top+TITLE+2*PADDING };
}

function regionNode(data:RegionNodeData, options:RegionOptions): Node<RegionNodeData> {
  const {bounds,folded,id}=data;
  // pipeObstacles treats every non-machine as solid. Measure just the title
  // when expanded; the decorative outline extends beyond it, never the hitbox.
  const size = folded ? PROXY : { width:bounds.width, height:TITLE };
  return {
    id, type:'region', data, width:size.width, height:size.height, position:{x:bounds.x,y:bounds.y},
    style:{...size, background:'transparent', border:'none', padding:0, overflow:'visible'},
    className:['workshop-region',options.dropId===id?'region-join-target':'',folded?'is-folded':'is-expanded',options.selectedId===id?'selected':''].join(' ').trim(),
    zIndex:folded ? 5 : 4,
    draggable:options.draggable ?? true, dragHandle:'.region-titlebar',
    selectable:true, deletable:false, connectable:false,
    ariaLabel:'区域 '+data.name+'，'+data.machineCount+' 台机器，'+data.pipeCount+' 条管道，异常 '+data.errorCount,
  };
}

/** Project from unmodified machine/group nodes each frame, including drag
 * previews. No proxy ID is ever substituted on the factory or on saved pipes. */
export function projectRegions(nodes:Node[], edges:Edge[], areas:readonly Region[], options:RegionOptions={}) {
  if (!areas.length) return {nodes,edges};
  const byId=new Map(nodes.map(n=>[n.id,n]));
  const regions=new Map<string,RegionNodeData>();
  const owner=new Map<string,RegionNodeData>();
  for (const area of areas) {
    if (!area.id || regions.has(area.id) || byId.has(area.id)) continue;
    const members:Node[]=[];
    for (const id of new Set(area.members)) {
      const n=byId.get(id);
      if (n?.type==='machine' && !owner.has(id)) members.push(n);
    }
    const bounds=regionBounds(members);
    if (!bounds) continue;
    const data:RegionNodeData={...area, bounds, members:members.map(n=>n.id),
      machineCount:members.length, pipeCount:0, errorCount:0,
      ...(options.onToggle ? {onToggle:options.onToggle} : {})};
    regions.set(area.id,data);
    for (const n of members) owner.set(n.id,data);
  }
  if (!regions.size) return {nodes,edges};
  // Use actual ownership, not a group ID prefix: a merged or detached group
  // can retain the identifier of the original peripheral.
  for (const n of nodes) {
    if (n.type!=='group') continue;
    const parent=n.parentId ?? n.data?.machineId;
    const region=parent && owner.get(parent);
    if (region) owner.set(n.id,region);
  }
  const visible:Edge[]=[];
  for (const edge of edges) {
    const from=owner.get(edge.source), to=owner.get(edge.target);
    const state=options.pipes?.[edge.id]?.state;
    const abnormal=options.issues?.has(edge.id) || edge.data?.missing || state==='missing' || state==='blocked' || state==='error';
    if (from) { from.pipeCount++; if (abnormal) from.errorCount++; }
    if (to && to!==from) { to.pipeCount++; if (abnormal) to.errorCount++; }
    if (from?.folded && from===to) continue;
    if (!from?.folded && !to?.folded) { visible.push(edge); continue; }
    // Keep ID/data, direction, selection and style, including parallel and
    // reverse edges. Each proxy has one inert pin on each side (VerticalPipe).
    const projected={...edge};
    if (from?.folded) {
      projected.source=from.id; delete projected.sourceHandle; delete projected.sourceNode;
    }
    if (to?.folded) {
      projected.target=to.id; delete projected.targetHandle; delete projected.targetNode;
    }
    visible.push(projected);
  }
  const cards:Node[]=Array.from(regions.values(),data=>regionNode(data,options));
  for (const node of nodes) if (!owner.get(node.id)?.folded) cards.push(node);
  return {nodes:cards,edges:visible};
}
