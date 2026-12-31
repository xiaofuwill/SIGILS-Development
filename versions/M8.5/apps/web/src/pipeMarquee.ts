import type {Edge} from 'reactflow';
import type {Card} from './groupPlacement';
import {segments,type Box,type Segment} from './pipeRoute';
import type {Plan} from './wirePlan';
import type {PipeData} from './factoryToFlow';

export type PipeHit=(box:Card,previous:string[])=>string[];
export function intersectsRun({a,b}:Segment,box:Card){
  return Math.max(a.x,b.x)>=box.x&&Math.min(a.x,b.x)<=box.x+box.width&&
    Math.max(a.y,b.y)>=box.y&&Math.min(a.y,b.y)<=box.y+box.height;
}

// The flow plan is orthogonal. Test its individual legs, not the bounding
// rectangle of the entire pipe. A shared leg belongs to each of its members.
export function makePipeHit(plan:Plan,edges:Edge<PipeData>[],headers:Box[],labels:boolean,large:boolean,trunks:boolean):PipeHit{
  const names=new Map(edges.map(e=>[e.id,e.data]));
  const masks=headers.filter(b=>b.header);
  const entries=Array.from(plan,([id,line])=>{
    const data=names.get(id);
    const size=labels&&!line.bundled&&!line.badgeOnly&&data?(line.compact?data.compactSize:large?data.largeSize:data.size):undefined;
    const legs=segments(line.points);
    return {id,line,legs,size};
  });
  return (box,previous)=>{
    const hits=new Set(previous);
    function covers(x:number,y:number,w:number,h:number){
      return x+w/2>=box.x&&x-w/2<=box.x+box.width&&y+h/2>=box.y&&y-h/2<=box.y+box.height;
    }
    for(const {id,line,legs,size} of entries){
      if(!names.has(id))continue;
      if(trunks)for(const t of line.trunks)if(covers(t.badge.x,t.badge.y,36,20))for(const member of t.ids)if(names.has(member))hits.add(member);
      if(hits.has(id))continue;
      if(size&&covers(line.label.x,line.label.y,size.width,size.height)){hits.add(id);continue;}
      for(const leg of legs){
        if(!intersectsRun(leg,box))continue;
        const {a,b}=leg;
        const l=Math.max(box.x,Math.min(a.x,b.x)),r=Math.min(box.x+box.width,Math.max(a.x,b.x));
        const t=Math.max(box.y,Math.min(a.y,b.y)),bottom=Math.min(box.y+box.height,Math.max(a.y,b.y));
        if(masks.some(m=>l>=m.left&&r<=m.right&&t>=m.top&&bottom<=m.bottom))continue;
        hits.add(id);break;
      }
    }
    return [...hits];
  };
}
