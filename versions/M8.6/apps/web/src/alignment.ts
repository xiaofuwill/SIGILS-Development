import type {Node,Edge,XYPosition as Point} from 'reactflow';
import {GRID,boundedPosition} from './board';
import {rectangle,type Card} from './groupPlacement';

type Axis='x'|'y';
type Kind='edge'|'center'|'port'|'gap'|'lane'|'straight';
export type Guide={a:Point;b:Point;kind:Kind;distance?:number};
export type Landing={original:Card;box:Card;guides:Guide[];free:boolean};
type Frame=Card & {id:string};
type Pin={id:string;owner:string;x:number;top:number;bottom:number;fluid:boolean};
export type Scene={original:Card;others:Frame[];moving:Pin[];fixed:Pin[];links:Set<string>};
const link=(a:string,b:string)=>JSON.stringify([a,b]);
const size={x:'width',y:'height'} as const;
const other={x:'y',y:'x'} as const;
const along=(axis:Axis,n:number,t:number)=>axis==='x'?{x:n,y:t}:{x:t,y:n};
const end=(r:Card,k:Axis)=>r[k]+r[size[k]];
const mid=(r:Card,k:Axis)=>r[k]+r[size[k]]/2;
const overlaps=(a:Card,b:Card)=>a.x<end(b,'x')&&b.x<end(a,'x')&&a.y<end(b,'y')&&b.y<end(a,'y');

// Freeze references at drag start. Neither the drag preview nor a monitor tick
// should turn a moving child into a target for its own machine.
export function machineScene(nodes:Node[],edges:Edge[],ids:string[]):Scene|undefined{
  const selected=new Set(ids);
  const frames=nodes.filter(n=>n.type==='machine'&&!n.hidden).map(n=>({...rectangle(n),id:n.id}));
  const movingFrames=frames.filter(n=>selected.has(n.id));
  if(!movingFrames.length)return;
  const x=Math.min(...movingFrames.map(n=>n.x)),y=Math.min(...movingFrames.map(n=>n.y));
  const original={x,y,width:Math.max(...movingFrames.map(n=>end(n,'x')))-x,height:Math.max(...movingFrames.map(n=>end(n,'y')))-y};
  const owners=new Map(frames.map(n=>[n.id,n]));
  const moving:Pin[]=[],fixed:Pin[]=[];
  for(const n of nodes){
    if(n.type!=='group'||n.hidden||!n.parentId)continue;
    const parent=owners.get(n.parentId);if(!parent)continue;
    const r=rectangle(n),top=parent.y+r.y;
    (selected.has(parent.id)?moving:fixed).push({id:n.id,owner:parent.id,x:parent.x+mid(r,'x'),top,bottom:top+r.height,fluid:!!n.data?.fluid});
  }
  const links=new Set(edges.map(e=>link(e.source,e.target)));
  return {original,others:frames.filter(n=>!selected.has(n.id)),moving,fixed,links};
}

function gaps(box:Card,others:Frame[],axis:Axis,near:number,add:(v:number,priority:number,lines:Guide[])=>void){
  const cross=other[axis],length=box[size[axis]];
  const row=others.filter(r=>Math.abs(mid(r,cross)-mid(box,cross))<=Math.max(near,Math.min(r[size[cross]],box[size[cross]])*.4))
    .sort((a,b)=>a[axis]-b[axis]);
  const split=row.findIndex(r=>mid(r,axis)>mid(box,axis));
  const i=split<0?row.length:split;
  const l=row[i-1],r=row[i],before=row[i-2],after=row[i+1];
  const mark=(from:number,to:number):Guide=>({a:along(axis,from,mid(box,cross)),b:along(axis,to,mid(box,cross)),kind:'gap',distance:to-from});
  if(l&&r){
    const spacing=(r[axis]-end(l,axis)-length)/2;
    if(spacing>0){const pos=end(l,axis)+spacing;add(pos,1,[mark(end(l,axis),pos),mark(pos+length,r[axis])]);}
  }
  if(l&&before){
    const spacing=l[axis]-end(before,axis),pos=end(l,axis)+spacing;
    if(spacing>0&&(!r||pos+length<=r[axis]))add(pos,1,[mark(end(before,axis),l[axis]),mark(end(l,axis),pos)]);
  }
  if(r&&after){
    const spacing=after[axis]-end(r,axis),pos=r[axis]-spacing-length;
    if(spacing>0&&(!l||pos>=end(l,axis)))add(pos,1,[mark(pos+length,r[axis]),mark(end(r,axis),after[axis])]);
  }
}

export function machineLanding(scene:Scene,delta:Point,zoom:number,free=false):Landing{
  const {original,others,moving,fixed,links}=scene;
  const raw={...original,x:original.x+delta.x,y:original.y+delta.y};
  const near=Math.min(24,7/zoom),bounded=(p:Point)=>({...raw,...boundedPosition(p,raw.width,raw.height)});
  if(free)return {original,box:bounded(raw),guides:[],free};
  const pos={x:Math.round(raw.x/GRID)*GRID,y:Math.round(raw.y/GRID)*GRID};
  const guides:Guide[]=[];
  for(const axis of ['x','y'] as const){
    const cross=other[axis];let best=Infinity,chosen:Guide[]=[];
    function add(value:number,priority:number,lines:Guide[]){
      const diff=Math.abs(value-raw[axis]);if(diff>near)return;
      const span=Math.max(...lines.map(l=>Math.hypot(l.a.x-l.b.x,l.a.y-l.b.y)));
      const score=priority*near+diff+Math.min(.4,span*zoom/4000);
      if(score>=best)return;
      best=score;pos[axis]=value;chosen=lines;
    }
    for(const ref of others){
      if(Math.abs(mid(raw,cross)-mid(ref,cross))*zoom>1200)continue;
      for(const t of [0,.5,1]){
        const at=ref[axis]+ref[size[axis]]*t,value=at-raw[size[axis]]*t;
        if(Math.abs(value-raw[axis])>near)continue;
        const a=along(axis,at,Math.min(ref[cross],raw[cross])-10),b=along(axis,at,Math.max(end(ref,cross),end(raw,cross))+10);
        add(value,3,[{a,b,kind:t===.5?'center':'edge'}]);
      }
    }
    gaps(raw,others,axis,near,add);
    if(axis==='x')for(const pin of moving)for(const ref of fixed){
      if(pin.fluid!==ref.fluid||Math.abs(pin.x+delta.x-ref.x)>near)continue;
      const down=pin.bottom+delta.y<ref.top;
      if(!down && pin.top+delta.y<=ref.bottom)continue;
      const y=down?pin.bottom+delta.y:pin.top+delta.y,otherY=down?ref.top:ref.bottom;
      const connected=down?links.has(link(pin.id,ref.id)):links.has(link(ref.id,pin.id));
      if(!connected&&Math.abs(y-otherY)*zoom>500)continue;
      add(original.x+ref.x-pin.x,connected?0:2,[{a:{x:ref.x,y},b:{x:ref.x,y:otherY},kind:'port'}]);
    }
    guides.push(...chosen);
  }
  const box=bounded(pos);
  // Snapping must never create a collision or change the merge hit target.
  if(others.some(ref=>overlaps(box,ref)&&!overlaps(raw,ref)))return {original,box:bounded(raw),guides:[],free};
  if(box.x!==pos.x||box.y!==pos.y)guides.length=0;
  for(const g of guides)if(g.kind==='port')g.a.y+=box.y-raw.y;
  return {original,box,guides,free};
}
