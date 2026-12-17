import type { CoordinateExtent, Node, XYPosition } from 'reactflow';
import { FIRST_GROUP_Y, FRAME_BOTTOM, FRAME_X, rectangle, type Card } from './groupPlacement';

export const BOARD_MIN = 8192;
export const BOARD_MAX = 16384;
export const BOARD_STEP = 2048;
export const WARNING = 128;
export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 2.5;
export const GRID = 20;
export const LIMIT = BOARD_MAX / 2;
export type Board = { size:number; extent:CoordinateExtent; legacy:boolean };

export function boardFor(nodes: Node[], minimum = BOARD_MIN): Board {
  let minX = 0, minY = 0, maxX = 0, maxY = 0;
  for (const n of nodes) {
    if (n.parentId) continue;
    const r = rectangle(n);
    minX = Math.min(minX,r.x); minY = Math.min(minY,r.y);
    maxX = Math.max(maxX,r.x+r.width); maxY = Math.max(maxY,r.y+r.height);
  }
  const reach = Math.max(-minX,-minY,maxX,maxY);
  const size = Math.min(BOARD_MAX,Math.max(BOARD_MIN,minimum,Math.ceil(2*reach/BOARD_STEP)*BOARD_STEP));
  const r = size/2;
  // Legacy overflow is viewable, never a reason to rewrite saved coordinates.
  const extent:CoordinateExtent = [[Math.min(-r,minX),Math.min(-r,minY)],[Math.max(r,maxX),Math.max(r,maxY)]];
  return {size,extent,legacy:reach>LIMIT};
}

export function nearEdge(box: Card, size:number) {
  const threshold=size/2-WARNING;
  return box.x<=-threshold || box.y<=-threshold || box.x+box.width>=threshold || box.y+box.height>=threshold;
}

export function boundedPosition(p:XYPosition, width:number,height:number) {
  return { x:Math.max(-LIMIT,Math.min(p.x,LIMIT-width)), y:Math.max(-LIMIT,Math.min(p.y,LIMIT-height)) };
}

// A compact card can sit flush against the lower/right edge. On opening,
// fit the larger frame inward in the projection only. Never move an old
// out-of-bounds anchor or change coordinates on the Factory itself.
export function fitOpenedMachine(n: Node): Node {
  const box=rectangle(n);
  if (box.x < -LIMIT || box.y < -LIMIT || box.x+276>LIMIT || box.y+86>LIMIT ||
      box.width>BOARD_MAX || box.height>BOARD_MAX) return n;
  const position=boundedPosition(box,box.width,box.height);
  if (position.x===box.x && position.y===box.y) return n;
  return {...n,position};
}

// React Flow subtracts the size for top-level extents but not for a child
// extent. Reserve space for its entire card plus the machine frame.
export function limitDrags(nodes:Node[]): Node[] {
  const byId = new Map(nodes.map(n=>[n.id,n]));
  return nodes.map(n=>{
    const r=rectangle(n), parent=n.parentId ? byId.get(n.parentId) : undefined;
    const extent:CoordinateExtent=parent ? [[FRAME_X,FIRST_GROUP_Y],
      [LIMIT-parent.position.x-r.width-FRAME_X,LIMIT-parent.position.y-r.height-FRAME_BOTTOM]] :
      [[-LIMIT,-LIMIT],[LIMIT,LIMIT]];
    if (r.width>BOARD_MAX || r.height>BOARD_MAX || extent[1][0]<extent[0][0] || extent[1][1]<extent[0][1]) return {...n,draggable:false};
    return {...n,extent};
  });
}

export function constrainedCenter(value:number,lower:number,upper:number,pixels:number,zoom:number) {
  const half=pixels/(2*zoom);
  return half*2>=upper-lower ? (upper+lower)/2 : Math.min(upper-half,Math.max(lower+half,value));
}
