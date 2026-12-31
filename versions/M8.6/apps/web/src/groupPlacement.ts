import type { Node, XYPosition } from 'reactflow';

export const FIRST_GROUP_Y = 68;
export const GROUP_GAP = 44;
export const SIDE_GAP = 24;
export const FRAME_X = 16;
export const FRAME_BOTTOM = 24;
export type Card = XYPosition & {width:number; height:number};

export function rectangle(n: Node): Card {
  return {...n.position, width:Number(n.style?.width ?? n.width),height:Number(n.style?.height ?? n.height)};
}

export function overlaps(a: Card,b: Card, horizontal=0, vertical=0) {
  return a.x < b.x+b.width+horizontal && b.x < a.x+a.width+horizontal &&
    a.y < b.y+b.height+vertical && b.y < a.y+a.height+vertical;
}

// Coordinates are relative to the owning machine. Use drop intent only as a
// preference: the entire card and its input/output clearance must fit.
export function placeGroup(preferred: Card, occupied: Card[], frame?: Card, neighbours: Card[] = []): XYPosition {
  const {width,height} = preferred;
  const x = Math.max(FRAME_X, Math.round(preferred.x));
  const y = Math.max(FIRST_GROUP_Y, Math.round(preferred.y));
  let bestRank = Infinity, bestDistance = Infinity;
  let result = {x,y};
  function consider(cx:number,cy:number) {
    if (cx < FRAME_X || cy < FIRST_GROUP_Y) return;
    const card = {x:cx,y:cy,width,height};
    const distance = Math.hypot(cx-x,cy-y);
    if (occupied.some(b=>overlaps(card,b,SIDE_GAP,GROUP_GAP))) return;
    // Rank free space before expansion, and expansion before touching a neighbour.
    let rank = 0;
    if (frame) {
      const expanded = {...frame, width:Math.max(frame.width,cx+width+FRAME_X),
        height:Math.max(frame.height,cy+height+FRAME_BOTTOM)};
      if (expanded.width>frame.width || expanded.height>frame.height) {
        rank = neighbours.some(b=>!overlaps(frame,b) && overlaps(expanded,b)) ? 2 : 1;
      }
    }
    if (rank < bestRank || (rank === bestRank && distance < bestDistance)) {
      bestRank=rank; bestDistance=distance; result={x:cx,y:cy};
    }
  }
  consider(x,y);
  if (bestRank === 0) return result;
  consider(FRAME_X,FIRST_GROUP_Y);
  for (const b of occupied) {
    const right = b.x+b.width+SIDE_GAP, bottom = b.y+b.height+GROUP_GAP;
    consider(right,b.y); consider(b.x,bottom);
    consider(b.x-width-SIDE_GAP,b.y); consider(b.x,b.y-height-GROUP_GAP);
    consider(right,FIRST_GROUP_Y); consider(FRAME_X,bottom);
  }
  return result;
}

// React Flow's fixed parent extent used to clamp a drag to the previous frame.
// Project the full bounds while moving; only the group's own position is saved.
export function expandFrames(nodes: Node[]): Node[] {
  const bounds = new Map<string,{width:number;height:number}>();
  for (const n of nodes) {
    if (!n.parentId) continue;
    const card=rectangle(n), prev=bounds.get(n.parentId);
    bounds.set(n.parentId, {width:Math.max(prev?.width??0,card.x+card.width+FRAME_X),
      height:Math.max(prev?.height??0,card.y+card.height+FRAME_BOTTOM)});
  }
  return nodes.map(n=>{
    const size=bounds.get(n.id);
    if (!size) return n;
    const current=rectangle(n);
    if (current.width>=size.width && current.height>=size.height) return n;
    return {...n,style:{...n.style,width:Math.max(current.width,size.width),height:Math.max(current.height,size.height)}};
  });
}
