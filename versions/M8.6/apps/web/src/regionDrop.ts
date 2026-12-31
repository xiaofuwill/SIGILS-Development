import type { Node, XYPosition } from 'reactflow';
import { GRID, LIMIT } from './board';
import { overlaps, rectangle, type Card } from './groupPlacement';
import type { Region, RegionNodeData } from './regions';

function contains(r:Card,p:XYPosition) {
  return p.x>=r.x && p.y>=r.y && p.x<=r.x+r.width && p.y<=r.y+r.height;
}

// Expanded React Flow proxies measure only the title. Use the actual outline
// for a drop, but never the invisible footprint of a folded workshop.
export function incomingRegion(nodes:readonly Node[], source:string, point:XYPosition):Region | undefined {
  const hits=nodes.filter(n=>n.type==='region' && !n.data.members.includes(source) &&
    contains(n.data.folded ? rectangle(n) : n.data.bounds,point));
  if(!hits.length)return;
  const direct=new Set(nodes.filter(n=>n.type==='machine' && n.id!==source && contains(rectangle(n),point)).map(n=>n.id));
  const score=(n:Node<RegionNodeData>)=>n.data.folded ? 0 : n.data.members.some(id=>direct.has(id)) ? 1 : 2;
  return hits.sort((a,b)=>score(a)-score(b) || a.data.bounds.width*a.data.bounds.height-b.data.bounds.width*b.data.bounds.height)[0]?.data;
}

export function sameRegion(areas:readonly Region[], a:string,b:string) {
  return areas.find(r=>r.members.includes(a))===areas.find(r=>r.members.includes(b));
}

// Look for an existing hole first, then grow as little as possible. Include
// hidden machines in collision checks, so unfolding cannot reveal a pileup.
export function joinPosition(source:Card,id:string,area:Region,nodes:readonly Node[],snap:boolean):XYPosition|undefined {
  const fixed=nodes.filter(n=>n.type==='machine' && n.id!==id);
  const members=fixed.filter(n=>area.members.includes(n.id)).map(rectangle);
  if(!members.length)return;
  const occupied=fixed.map(rectangle);
  const left=Math.min(...members.map(r=>r.x)),top=Math.min(...members.map(r=>r.y));
  const right=Math.max(...members.map(r=>r.x+r.width)),bottom=Math.max(...members.map(r=>r.y+r.height));
  const {width,height}=source, gap=40;
  const down=(v:number)=>snap?Math.floor(v/GRID)*GRID:v;
  const up=(v:number)=>snap?Math.ceil(v/GRID)*GRID:v;
  const near=(v:number)=>snap?Math.round(v/GRID)*GRID:v;
  let best:XYPosition|undefined, cost=Infinity;
  function consider(x:number,y:number){
    if(x < -LIMIT || y < -LIMIT || x+width>LIMIT || y+height>LIMIT)return;
    const grow=Math.max(0,left-x)+Math.max(0,x+width-right)+Math.max(0,top-y)+Math.max(0,y+height-bottom);
    const distance=Math.hypot(x-source.x,y-source.y);
    const rank=(grow>0?1000000:0)+grow+distance;
    if(rank>=cost || occupied.some(r=>overlaps({x,y,width,height},r,gap,gap)))return;
    cost=rank;best={x,y};
  }
  consider(near(source.x),near(source.y));
  for(const r of occupied){
    for(const x of [up(r.x+r.width+gap),down(r.x-width-gap)]){
      consider(x,near(r.y));consider(x,near(source.y));consider(x,near(top));
    }
    for(const y of [up(r.y+r.height+gap),down(r.y-height-gap)]){
      consider(near(r.x),y);consider(near(source.x),y);consider(near(left),y);
    }
  }
  return best;
}
