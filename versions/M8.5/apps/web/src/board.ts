import type { CoordinateExtent, Node, XYPosition } from 'reactflow';
import { FIRST_GROUP_Y, FRAME_BOTTOM, FRAME_X, rectangle, type Card } from './groupPlacement';

// Bounds describe the workspace, not the allowed coordinates of a node.
// A separate precision guard keeps CSS transforms and grid snapping reliable.
export const LIMIT = 2 ** 20;
const BOARD_MAX = 2 * LIMIT;
const STEP = 2048;
const GUTTER = 1024;
export const MIN_ZOOM = 0.0001;
export const MAX_ZOOM = 2.5;
export const GRID = 20;
export type Board = { extent:CoordinateExtent; width:number; height:number };
export const INITIAL_BOARD:Board = {extent:[[-4096,-4096],[4096,4096]],width:8192,height:8192};

// Grow only the sides approached by a card or camera. Retain identity between
// steps: pointer motion inside a tile must not update the whole React Flow tree.
export function growBoard(board:Board, box:Card):Board {
  const [[l,t],[r,b]]=board.extent;
  const {x,y,width,height}=box;
  if (![x,y,width,height].every(Number.isFinite)) return board;
  const down=(v:number)=>Math.max(-LIMIT,Math.floor((v-GUTTER)/STEP)*STEP);
  const up=(v:number)=>Math.min(LIMIT,Math.ceil((v+GUTTER)/STEP)*STEP);
  const L=Math.min(l,x,down(x)), T=Math.min(t,y,down(y));
  const R=Math.max(r,x+width,up(x+width)), B=Math.max(b,y+height,up(y+height));
  if (L===l && T===t && R===r && B===b) return board;
  return {extent:[[L,T],[R,B]],width:R-L,height:B-T};
}

export function boardFor(nodes:Node[], previous=INITIAL_BOARD):Board {
  let board=previous;
  for(const n of nodes) if(!n.parentId) board=growBoard(board,rectangle(n));
  return board;
}

export function workspaceZoom(board:Board) {
  return Math.max(MIN_ZOOM,Math.min(0.05,240/Math.max(board.width,board.height)));
}

// Use the actual free viewport, not a fixed percentage of a large graph.
export function fittedView(nodes:Node[],width:number,height:number,panels:boolean) {
  let l=Infinity,t=Infinity,r=-Infinity,b=-Infinity;
  for(const n of nodes){
    if(n.parentId || n.hidden)continue;
    const a=rectangle(n);
    if(![a.x,a.y,a.width,a.height].every(Number.isFinite)) continue;
    l=Math.min(l,a.x); t=Math.min(t,a.y); r=Math.max(r,a.x+a.width); b=Math.max(b,a.y+a.height);
  }
  if(!Number.isFinite(l)||width<1||height<1)return;
  const rail=panels&&width>=930 ? Math.min(290,Math.max(240,width*.2))+30 : 0;
  const zoom=Math.max(MIN_ZOOM,Math.min(1.15,Math.max(1,width-2*rail-64)/Math.max(1,r-l),Math.max(1,height-180)/Math.max(1,b-t)));
  return {x:(l+r)/2,y:(t+b)/2,zoom};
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


