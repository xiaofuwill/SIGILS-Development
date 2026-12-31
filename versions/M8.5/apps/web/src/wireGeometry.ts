import {segments, type Segment} from './pipeRoute';
import type {XYPosition as Point} from 'reactflow';

const equal=(a:Point,b:Point)=>a.x===b.x && a.y===b.y;
export function simplify(points:Point[]){
  const result:Point[]=[];
  for(const p of points){
    const b=result.at(-1), a=result.at(-2);
    if(b&&equal(b,p)) continue;
    if(a&&b && ((a.x===b.x&&b.x===p.x)||(a.y===b.y&&b.y===p.y)) &&
       (b.x-a.x)*(p.x-b.x)+(b.y-a.y)*(p.y-b.y)>=0)result.pop();
    result.push(p);
  }
  return result;
}
export type SavedLine={source:string;target:string;points:Point[];locked:boolean};
export function reconnect(points:Point[],start:Point,end:Point){
  const a=points[0]!, b=points.at(-1)!;
  if(equal(a,start)&&equal(b,end))return points;
  const dx=start.x-a.x, dy=start.y-a.y;
  if(dx===end.x-b.x && dy===end.y-b.y)return points.map(p=>({x:p.x+dx,y:p.y+dy}));
  const inner=points.slice(1,-1);
  const out={x:start.x,y:start.y+14}, into={x:end.x,y:end.y-14};
  if(!inner.length)return simplify([start,out,{x:end.x,y:out.y},into,end]);
  return simplify([start,out,{x:inner[0]!.x,y:out.y},...inner,{x:inner.at(-1)!.x,y:into.y},into,end]);
}
// Keep the first and last port fixed even when the whole straight run moves.
export function moveSegment(points:Point[],i:number,p:Point,entry=16):Point[]{
  const clean=simplify(points);
  if(clean.length!==points.length){
    const a=points[i]!,b=points[i+1]!;
    const index=segments(clean).findIndex(s=>[a,b].every(v=>v.x>=Math.min(s.a.x,s.b.x)&&v.x<=Math.max(s.a.x,s.b.x)&&v.y>=Math.min(s.a.y,s.b.y)&&v.y<=Math.max(s.a.y,s.b.y)));
    if(index>=0)return moveSegment(clean,index,p,entry);
  }
  const a=points[i]!, b=points[i+1]!;
  const vertical=a.x===b.x;
  const lead=Math.min(16,Math.abs(a.y-b.y)/4);
  const moved=(v:Point)=>vertical?{...v,x:p.x}:{...v,y:p.y};
  const left=i?[moved(a)]:[a,{x:a.x,y:a.y+lead},{x:p.x,y:a.y+lead}];
  const back=entry>lead&&b.y-entry>a.y+lead+12?entry:lead;
  const right=i+2<points.length?[moved(b)]:[{x:p.x,y:b.y-back},{x:b.x,y:b.y-back},b];
  return simplify([...points.slice(0,i),...left,...right,...points.slice(i+2)]);
}
export function moveCorner(points:Point[],i:number,p:Point){
  const a=points[i-1]!,v=points[i]!,b=points[i+1]!;
  const join=(n:Point)=>n.x===v.x?{x:p.x,y:n.y}:{x:n.x,y:p.y};
  const left=i===1?[a,{x:a.x,y:p.y}]:[join(a)];
  const right=i===points.length-2?[{x:b.x,y:p.y},b]:[join(b)];
  if(a.x===b.x&&b.x===v.x || a.y===b.y&&b.y===v.y){
    const vertical=a.x===b.x;
    const one=vertical?{x:a.x,y:(a.y+p.y)/2}:{x:(a.x+p.x)/2,y:a.y};
    const two=vertical?{x:b.x,y:(b.y+p.y)/2}:{x:(b.x+p.x)/2,y:b.y};
    return [...points.slice(0,i),one,join(one),p,join(two),two,...points.slice(i+1)];
  }
  return simplify([...points.slice(0,i-1),...left,p,...right,...points.slice(i+2)]);
}
export function removeCorner(points:Point[],i:number){
  const prev=points[i-1]!,nextPoint=points[i+1]!;
  if(prev.x===nextPoint.x||prev.y===nextPoint.y)return [...points.slice(0,i),...points.slice(i+1)];
  if(points.length<=4)return undefined;
  const j=Math.min(i,points.length-4),a=points[j-1]!,b=points[j+2]!;
  const turn=a.x===points[j]!.x?{x:a.x,y:b.y}:{x:b.x,y:a.y};
  const next=simplify([...points.slice(0,j),turn,...points.slice(j+2)]);
  return next[1]?.x===a.x && j===1 && next[1].y<=a.y?undefined:next;
}
export function insertPoint(points:Point[],p:Point){
  let best=Infinity, index=0, point=p;
  segments(points).forEach(({a,b},i)=>{
    const clamp=(v:number,l:number,r:number)=>Math.min(Math.max(l,r),Math.max(Math.min(l,r),v));
    const x=clamp(p.x,a.x,b.x),y=clamp(p.y,a.y,b.y),d=Math.hypot(x-p.x,y-p.y);
    if(d<best){best=d;index=i;point={x,y};}
  });
  if([points[index]!,points[index+1]!].some(v=>Math.hypot(v.x-point.x,v.y-point.y)<5))return points;
  return [...points.slice(0,index+1),point,...points.slice(index+1)];
}
const span=({a,b}:Segment)=>Math.hypot(b.x-a.x,b.y-a.y);
function along(s:Segment,d:number){const t=d/span(s);return {x:s.a.x+(s.b.x-s.a.x)*t,y:s.a.y+(s.b.y-s.a.y)*t};}
const xy=({x,y}:Point)=>x+','+y;
// Horizontal wires always bridge vertical wires, independent of paint order.
export function drawLine(points:Point[],vertical:Segment[],round:boolean){
  const parts=segments(points),arrows:{x:number;y:number;angle:number}[]=[];
  let path='M'+xy(points[0]!);
  parts.forEach((s,i)=>{
    const len=span(s),{a,b}=s;
    const turns=(v:Segment)=>round && (a.x===b.x)!==(v.a.x===v.b.x)?Math.min(7,len/2,span(v)/2):0;
    const head=i?turns(parts[i-1]!):0, tail=parts[i+1]?turns(parts[i+1]!):0;
    const cuts:number[]=[];
    if(a.y===b.y)for(const line of vertical){
      const d=(line.a.x-a.x)*Math.sign(b.x-a.x);
      if(d>head+6 && d<len-tail-6 && (a.y-line.a.y)*(a.y-line.b.y)<0 && Math.min(Math.abs(a.y-line.a.y),Math.abs(a.y-line.b.y))>7)cuts.push(d);
    }
    let last=-Infinity;
    for(const d of cuts.sort((x,y)=>x-y)){
      if(d-last<11)continue;
      last=d;
      path+=' L'+xy(along(s,d-5))+' Q'+xy({...along(s,d),y:a.y-11})+' '+xy(along(s,d+5));
    }
    const n=Math.floor(len/155);
    for(let k=1;k<=n;k++){
      const d=len*k/(n+1);
      if(cuts.every(c=>Math.abs(d-c)>16))arrows.push({...along(s,d),angle:Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI});
    }
    path+=' L'+xy(along(s,len-tail));
    if(tail)path+=' Q'+xy(b)+' '+xy(along(parts[i+1]!,tail));
  });
  return {path,arrows};
}
