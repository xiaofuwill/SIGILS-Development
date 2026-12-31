import type {XYPosition as Point} from 'reactflow';
import type {Guide} from './alignment';
import type {Segment} from './pipeRoute';
import {moveCorner,moveSegment,simplify} from './wireGeometry';

export type WireDrag={points:Point[];index:number;segment:boolean;neighbors:Segment[];entry:number;gap:number};
export function snapWire(d:WireDrag,cursor:Point,zoom:number,free:boolean){
  const {points,index:i,segment,neighbors,entry,gap}=d;
  const vertical=points[i]!.x===points[i+1]!.x;
  const p={...cursor},guides:Guide[]=[];
  const radius=Math.min(gap*.48,6/zoom);
  if(!free)for(const axis of ['x','y'] as const){
    if(segment&&((axis==='x')!==vertical))continue;
    const other=axis==='x'?'y':'x';
    const coord=(v:number,t:number)=>axis==='x'?{x:v,y:t}:{x:t,y:v};
    let best=Infinity,guide:Guide|undefined;
    function offer(v:number,start:number,stop:number,kind:Guide['kind'],penalty:number){
      const dist=Math.abs(v-cursor[axis]);
      if(dist>radius||dist+penalty>=best)return;
      best=dist+penalty;p[axis]=v;
      guide={a:coord(v,Math.min(start,stop,cursor[other])-10/zoom),b:coord(v,Math.max(start,stop,cursor[other])+10/zoom),kind};
    }
    // Align against the adjacent elbows before trying a different lane.
    // The shared coordinate collapses tiny doglegs without touching either pin.
    for(let j=Math.max(0,i-2);j<=Math.min(points.length-1,i+2);j++){
      if(j===i||segment&&j===i+1)continue;
      const v=points[j]!;
      offer(v[axis],v[other],cursor[other],'straight',0);
    }
    for(const {a,b} of neighbors){
      if(a[axis]!==b[axis])continue;
      const lo=Math.min(a[other],b[other]),hi=Math.max(a[other],b[other]);
      const start=segment?Math.min(points[i]![other],points[i+1]![other]):cursor[other];
      const stop=segment?Math.max(points[i]![other],points[i+1]![other]):cursor[other];
      const distance=Math.max(lo-stop,start-hi,0);
      if(distance*zoom>180)continue;
      if(!segment&&distance>0)offer(a[axis],lo,hi,'center',radius);
      if(distance*zoom<32)for(const sign of [-1,1])offer(a[axis]+gap*sign,lo,hi,'lane',radius*.5);
    }
    if(guide)guides.push(guide);
  }
  const next=segment?moveSegment(points,i,p,entry):moveCorner(points,i,p);
  const clean=simplify(next);
  return {points:clean.length>=2?clean:points,guides};
}
