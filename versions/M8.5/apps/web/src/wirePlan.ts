import {crosses,finish,pipeRoute,segments,type Box,type PipeRequest,type Route,type Segment} from './pipeRoute';
import {simplify,reconnect,type SavedLine} from './wireGeometry';
import type {XYPosition as Point} from 'reactflow';

export const wireDefaults={bundle:true,avoid:true,bridges:true,rounded:true,arrows:true,gap:14,labels:'自动',view:'编辑',direction:'双向'};
export type Options=typeof wireDefaults;
export type Trunk={key:string;ids:string[];pin:Point;dot:Point;badge:Point};
export type Wire=Route & {trunks:Trunk[];leaderPoint?:Point;leaderGap?:number;badgeOnly?:boolean;bundled?:boolean;signature:string;obstructed:boolean};
export type Plan=Map<string,Wire>;
const overlap=(a:Box,b:Box)=>a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom;
const rect=(p:Point,w:number,h:number):Box=>({left:p.x-w/2,right:p.x+w/2,top:p.y-h/2,bottom:p.y+h/2});
const pair=(a:string,b:string)=>JSON.stringify([a,b]);
const length=({a,b}:Segment)=>Math.hypot(b.x-a.x,b.y-a.y);
const distance=(a:Point,b:Point)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
// Keep the rounded elbow below the actual parent, even for unequal columns.
// An upper container with another card directly under it must turn locally.
export function bottomExit(start:Point,source:string,entry:Point,boxes:Box[]){
  const bottom=boxes.find(b=>b.frame?.group===source)?.frame?.bottom;
  if(bottom===undefined||!Number.isFinite(bottom)||bottom<=start.y)return start;
  const exit={x:start.x,y:bottom+16};
  // A straight drop needs no elbow. Overlapping margins must not reverse it.
  if(start.x===entry.x&&start.y<entry.y&&exit.y>=entry.y)return start;
  return boxes.some(b=>crosses(start,exit,b))?start:exit;
}
// Route to a point above the machine, then descend on the actual pin axis.
// A lower row behind another container still needs its own local approach.
export function topEntry(end:Point,boxes:Box[]){
  const title=boxes.find(b=>b.header&&end.x>=b.left&&end.x<=b.right&&end.y>=b.bottom&&end.y-b.bottom<65);
  return title?{x:end.x,y:title.top-16}:end;
}
function alignEntry(points:Point[],entry:Point,end:Point,boxes:Box[]){
  if(entry.y===end.y)return points;
  // Preserve the stored control points. Adjust only the displayed final elbow.
  let i=points.length-2;
  while(i>=0&&points[i]!.x===end.x)i--;
  if(i<0||points[i]!.y<=entry.y)return points;
  if(i>1&&points[i-1]!.x===points[i]!.x){
    return simplify([...points.slice(0,i),{x:points[i]!.x,y:entry.y},entry,end]);
  }
  const a=points[0]!;
  if(entry.y>a.y+14)return simplify([a,{x:a.x,y:entry.y},entry,end]);
  return simplify([...pipeRoute(a,entry,boxes,[],undefined,14).points,end]);
}
// Move only the displayed first bend of an old manual path. Its stored points,
// lock and all subsequent lanes stay intact when the two stems have room.
export function alignExit(points:Point[],exit:Point,entry:Point,boxes:Box[]){
  const start=points[0]!;
  if(exit.y===start.y)return points;
  const i=points.findIndex(p=>p.x!==start.x);
  if(i<0||points[i]!.y>=exit.y)return points;
  let j=i;
  while(j<points.length&&points[j]!.y===points[i]!.y)j++;
  if(j>=points.length-1&&exit.y>=entry.y){
    return simplify([start,...pipeRoute(exit,entry,boxes,[],undefined,14).points,points.at(-1)!]);
  }
  return simplify([start,exit,{x:points[j-1]!.x,y:exit.y},...points.slice(j)]);
}
function blocked(s:Segment,boxes:Box[],end:Point){
  return boxes.some(b=>crosses(s.a,s.b,b)&&!(b.header&&s.a.x===end.x&&s.b.x===end.x&&end.y>=b.bottom&&end.y-b.bottom<65));
}
// Search only when every simple route runs through a card. Use the sides of
// nearby obstacles as grid coordinates and bound the search on huge maps.
export function detour(start:Point,end:Point,boxes:Box[],gap:number,used:Segment[]){
  const area={left:Math.min(start.x,end.x)-380,right:Math.max(start.x,end.x)+380,top:Math.min(start.y,end.y)-240,bottom:Math.max(start.y,end.y)+240};
  const local=boxes.filter(b=>overlap(area,b));
  const first={x:start.x,y:start.y+10},last={x:end.x,y:end.y-10};
  const xs=new Set([first.x,last.x]),ys=new Set([first.y,last.y]);
  for(const b of local){xs.add(b.left-gap);xs.add(b.right+gap);ys.add(b.top-gap);ys.add(b.bottom+gap);}
  if(xs.size*ys.size>14000)return;
  const sorted=(s:Set<number>)=>[...s].sort((a,b)=>a-b);
  const x=sorted(xs),y=sorted(ys);
  type Cell={i:number;j:number;axis:number;score:number;rank:number;point:Point;prev?:Cell};
  const queue:Cell[]=[{i:x.indexOf(first.x),j:y.indexOf(first.y),axis:1,score:0,rank:0,point:first}];
  const scores=new Map<number,number>();
  for(let count=0;queue.length&&count<6000;count++){
    const cur=queue.pop()!;
    if(!distance(cur.point,last)){
      const points=[end];for(let c:Cell|undefined=cur;c;c=c.prev)points.push(c.point);
      points.push(start);return simplify(points.reverse());
    }
    for(const [dx,dy] of [[0,1],[0,-1],[1,0],[-1,0]] as const){
      const i=cur.i+dx,j=cur.j+dy,axis=dx?0:1;
      if(x[i]===undefined||y[j]===undefined||(!cur.prev&&dy===-1))continue;
      const point={x:x[i]!,y:y[j]!},s={a:cur.point,b:point};
      const key=(i*y.length+j)*2+axis;
      let score=cur.score+distance(cur.point,point)+(axis===cur.axis?0:32);
      if((scores.get(key)??Infinity)<=score||blocked(s,local,end))continue;
      const bounds=rect({x:(s.a.x+s.b.x)/2,y:(s.a.y+s.b.y)/2},Math.abs(s.a.x-s.b.x)+gap,Math.abs(s.a.y-s.b.y)+gap);
      if(used.some(u=>crosses(u.a,u.b,bounds)))score+=24;
      if((scores.get(key)??Infinity)<=score)continue;
      scores.set(key,score);
      const rank=score+distance(point,last);
      let lo=0,hi=queue.length;
      while(lo<hi){const mid=(lo+hi)>>1;if(queue[mid]!.rank>rank)lo=mid+1;else hi=mid;}
      queue.splice(lo,0,{i,j,axis,score,rank,point,prev:cur});
    }
  }
}

// Use a single clear horizontal run between two vertical stems. Try the
// existing junctions first, then the gaps beside obstacles or occupied runs.
function singleRow(r:PipeRequest,a:Point,b:Point,out:boolean,into:boolean,boxes:Box[],used:Segment[],gap:number){
  const low=a.y+(out?0:14),high=b.y-(into?0:14);
  if(high<low)return;
  const rows=new Set<number>();
  if(out)rows.add(low);
  if(into)rows.add(high);
  rows.add((low+high)/2);
  const left=Math.min(a.x,b.x),right=Math.max(a.x,b.x);
  for(const box of boxes){
    if(box.right<=left||box.left>=right||box.bottom<low||box.top>high)continue;
    rows.add(box.top-gap);rows.add(box.bottom+gap);
  }
  for(const {a:p,b:q} of used){
    if(p.y!==q.y||p.y<low-gap||p.y>high+gap)continue;
    rows.add(p.y-gap);rows.add(p.y+gap);
  }
  rows.add(low);rows.add(high);
  for(const y of rows){
    if(y<low||y>high)continue;
    const points=simplify([a,{x:a.x,y},{x:b.x,y},b]);
    if(segments(points).some(s=>boxes.some(box=>crosses(s.a,s.b,box))))continue;
    // Do not straighten a run by covering another pipe's vertical leg.
    // Stems already shared at the same physical port may stay together.
    if(used.some(({a:p,b:q})=>p.x===q.x && (
      (Math.abs(p.x-a.x)<gap && Math.max(p.y,q.y)>a.y && Math.min(p.y,q.y)<y &&
        !(p.x===r.start.x&&p.y===r.start.y)) ||
      (Math.abs(p.x-b.x)<gap && Math.max(p.y,q.y)>y && Math.min(p.y,q.y)<b.y &&
        !(q.x===r.end.x&&q.y===r.end.y&&(into||q.y-Math.max(p.y,y)<=2*gap))))))continue;
    // Branches may meet on their own trunk, not on an unrelated parallel run.
    if(used.some(({a:p,b:q})=>p.y===q.y && Math.abs(p.y-y)<gap &&
      Math.max(p.x,q.x)>left && Math.min(p.x,q.x)<right &&
      !(p.y===y && ((out&&y===a.y&&p.x===a.x)||(into&&y===b.y&&q.x===b.x)))))continue;
    return points;
  }
}

function groups(rows:PipeRequest[],key:(r:PipeRequest)=>string){
  const map=new Map<string,PipeRequest[]>();
  for(const r of rows){const k=key(r);if(!map.has(k))map.set(k,[]);map.get(k)!.push(r);}
  return map;
}
function trunk(rows:PipeRequest[],out:boolean,boxes:Box[],exit:Point):Trunk{
  const r=rows[0]!,pin=out?r.start:r.end,sign=out?1:-1;
  const title=!out?boxes.find(b=>b.header&&pin.x>=b.left&&pin.x<=b.right&&pin.y>=b.bottom&&pin.y-b.bottom<65):undefined;
  const access=title?pin.y-title.top:out?Math.max(0,exit.y-pin.y-16):0;
  let room=out?58:access+58;
  for(const box of boxes){
    if(box===title||pin.x<box.left-5||pin.x>box.right+5)continue;
    const gap=out?box.top-pin.y:pin.y-box.bottom;
    if(gap>0)room=Math.min(room,Math.max(8,gap-7));
  }
  if(title||access)room=Math.max(room,access+16);
  const dot={x:pin.x,y:pin.y+sign*room};
  const badge={x:pin.x,y:pin.y+sign*(access+room)/2};
  if(room-access<32){badge.x+=out?24:-24;badge.y=dot.y;}
  return {key:pair(out?'out':'in',out?r.source:r.target),pin,dot,badge,ids:rows.map(v=>v.id)};
}
export function planWires(requests:PipeRequest[],boxes:Box[],options:Options,saved:Map<string,SavedLine>,previous?:Plan,expanded=''){
  const rows=requests.slice().sort((a,b)=>Number(a.start.y>=a.end.y)-Number(b.start.y>=b.end.y)||distance(a.start,a.end)-distance(b.start,b.end)||a.id.localeCompare(b.id));
  const entries=new Map(rows.map(r=>[r.id,topEntry(r.end,boxes)]));
  const exits=new Map(rows.map(r=>[r.id,bottomExit(r.start,r.source,entries.get(r.id)!,boxes)]));
  const manual=new Map<string,Point[]>();
  for(const r of rows){
    const v=saved.get(r.id);
    if(v&&v.source===r.source&&v.target===r.target){
      const entry=entries.get(r.id)!;
      const path=alignEntry(reconnect(v.points,r.start,r.end),entry,r.end,boxes);
      manual.set(r.id,alignExit(path,exits.get(r.id)!,entry,boxes));
    }
  }
  const auto=rows.filter(r=>!manual.has(r.id));
  const pairs=groups(auto,r=>pair(r.source,r.target));
  // Give the higher source its own approach lane when two incoming lines
  // would otherwise share a long horizontal run on the same side.
  for(const incoming of groups(auto,r=>r.target).values()){
    if(incoming.length!==2)continue;
    const [upper,lower]=incoming.sort((a,b)=>a.start.y-b.start.y);
    if(!upper||!lower||upper.source===lower.source||(upper.start.x-upper.end.x)*(lower.start.x-lower.end.x)<=0)continue;
    const entry=entries.get(upper.id)!;
    if(entry.y===upper.end.y||upper.start.y>entry.y-2*options.gap-28)continue;
    const higher={x:entry.x,y:entry.y-2*options.gap};
    if(!boxes.some(b=>crosses(higher,entry,b)))entries.set(upper.id,higher);
  }
  const bundles=new Map<string,Trunk>();
  if(options.bundle)for(const out of [true,false]){
    for(const members of groups(auto,r=>out?r.source:r.target).values()){
      if(members.length<3)continue;
      const t=trunk(members,out,boxes,exits.get(members[0]!.id)!);bundles.set(t.key,t);
    }
  }
  const paths=new Map<string,Wire>(),used:Segment[]=[],byPair=new Map<string,Segment[]>();
  const plans=rows.map(r=>{
    const key=pair(r.source,r.target),members=pairs.get(key)??[];
    const out=manual.has(r.id)?undefined:bundles.get(pair('out',r.source)),into=manual.has(r.id)?undefined:bundles.get(pair('in',r.target));
    const leader=options.bundle&&members.length>=3&&expanded!=='*'&&expanded!==out?.key&&expanded!==into?.key?members[0]?.id:undefined;
    const signature=JSON.stringify([r.start,r.end,exits.get(r.id),entries.get(r.id),r.source,r.target,options.gap,options.avoid,out?.dot,into?.dot,leader,members.length]);
    const old=previous?.get(r.id);
    const reuse=old?.signature===signature&&!segments(old.points).some(s=>blocked(s,boxes,r.end))?old.points:undefined;
    const fixed=manual.get(r.id)??reuse;
    return {r,key,members,out,into,leader,signature,fixed};
  });
  // Reserve fixed routes first so additions and local edits leave clear runs alone.
  plans.sort((a,b)=>Number(!!b.fixed)-Number(!!a.fixed));
  for(const {r,key,members,out,into,leader,signature,fixed} of plans){
    const {id,start,end,source,target}=r;
    const bundled=!!leader&&leader!==id&&!manual.has(id);
    let points=fixed??(bundled?paths.get(leader!)?.points:undefined);
    if(!points){
      const a=out?.dot??exits.get(id)!,b=into?.dot??entries.get(id)!;
      const reverse=byPair.get(pair(target,source));
      const obstacles=options.avoid?boxes:[];
      const runs=options.avoid?used:[];
      let line=pipeRoute(a,b,obstacles,runs,reverse?new Set(reverse):undefined,options.gap).points;
      // A pair of trunks does not require a jog halfway across the gap.
      if((members.length===1||leader) && a.x!==b.x && !reverse &&
          (out||into||line.length>4)){
        line=singleRow(r,a,b,!!out,!!into,obstacles,runs,options.gap)??line;
      }
      // Keep the centre lane usable even for an even number of parallel pipes.
      if(!leader&&members.length>1&&b.y-a.y>54){
        const index=members.indexOf(r);
        const offset=(index-(a.x===b.x?Math.floor((members.length-1)/2):(members.length-1)/2))*options.gap;
        const y=(a.y+b.y)/2+offset,x=(a.x+b.x)/2+offset;
        const front=out?a.y:a.y+14,back=into?b.y:b.y-14;
        const candidate=Math.abs(a.x-b.x)>60?[a,{x:a.x,y},{x:b.x,y},b]:[a,{x:a.x,y:front},{x,y:front},{x,y:back},{x:b.x,y:back},b];
        if(y>a.y+10&&y<b.y-10&&!segments(candidate).some(s=>blocked(s,obstacles,end)))line=candidate;
      }
      if(segments(line).some(s=>blocked(s,obstacles,end)))line=detour(a,b,obstacles,options.gap,runs)??line;
      points=simplify([start,...line,end]);
    }
    const parts=segments(points);
    const wire:Wire={...finish(points),signature,trunks:[],bundled,obstructed:parts.some(s=>blocked(s,boxes,end))};
    if(!manual.has(id))for(const t of [out,into])if(t?.ids.at(-1)===id)wire.trunks.push(t);
    paths.set(id,wire);
    if(!bundled){used.push(...parts);byPair.set(key,[...byPair.get(key)??[],...parts]);}
  }
  const routesById=new Map(rows.map(r=>[r.id,r]));
  const runs=[...paths].flatMap(([id,p])=>p.bundled?[]:segments(p.points).map(s=>({id,...s})));
  // Reserve connector handles, elbows and bridge crowns before placing names.
  const occupied=rows.flatMap(r=>[rect(r.start,28,26),rect(r.end,28,26)]);
  for(const p of paths.values())if(!p.bundled)for(const bend of p.points.slice(1,-1))occupied.push(rect(bend,18,18));
  const verticals=runs.filter(s=>s.a.x===s.b.x);
  for(const s of runs){
    if(s.a.y!==s.b.y)continue;
    for(const v of verticals){
      const x=v.a.x,y=s.a.y;
      if(s.id!==v.id&&(x-s.a.x)*(x-s.b.x)<0&&(y-v.a.y)*(y-v.b.y)<0)
        occupied.push(rect({x,y:y-2},22,26));
    }
  }
  for(const t of bundles.values()){
    const anchor=t.badge;
    const spots=[anchor,...[28,-28,42,-42].map(dx=>({x:anchor.x+dx,y:anchor.y}))];
    const spot=spots.find(p=>{
      const box=rect(p,44,26);
      return !boxes.some(b=>overlap(b,box))&&!occupied.some(b=>overlap(b,box))&&
        !runs.some(s=>!t.ids.includes(s.id)&&crosses(s.a,s.b,box));
    });
    if(spot)t.badge=spot;
    occupied.push(rect(t.badge,46,30),rect(t.dot,22,22));
  }
  const labelRows:number[]=[];
  for(const r of rows){
    const route=paths.get(r.id)!;
    if(route.bundled||options.labels==='极简'){route.badgeOnly=true;continue;}
    const parts=segments(route.points).sort((a,b)=>length(b)-length(a));
    // Prefer an existing row across neighboring vertical drops. This keeps
    // a horizontal fan readable without moving its pipes or forcing a label.
    function row(s:Segment){
      if(s.a.x!==s.b.x)return;
      const middle=(s.a.y+s.b.y)/2;
      return labelRows.find(y=>Math.abs(y-middle)<=42 && Math.abs(y-s.a.y)>18 && Math.abs(y-s.b.y)>18);
    }
    if(labelRows.length)parts.sort((a,b)=>Number(row(b)!==undefined)-Number(row(a)!==undefined));
    const others=runs.filter(s=>s.id!==r.id);
    let best=Infinity,chosen:Box|undefined;
    for(const mode of (options.labels==='精简'?[1,2]:[0,1,2])){
      const size=mode===2?{width:12,height:12}:mode?r.compactSize:r.size;
      if(!size)continue;
      for(const s of parts){
        const len=length(s);if(len<16)continue;
        const aligned=row(s);
        for(let i=aligned===undefined?0:-1;i<Math.min(43,len/8);i++){
          const t=i===-1?(aligned!-s.a.y)/(s.b.y-s.a.y):.5+(i%2?1:-1)*Math.ceil(i/2)*Math.max(8/len,.022);
          if(t<=0||t>=1)continue;
          const p={x:s.a.x+(s.b.x-s.a.x)*t,y:s.a.y+(s.b.y-s.a.y)*t};
          const box=rect(p,size.width+8,size.height+6);
          if(occupied.some(b=>overlap(b,box))||boxes.some(b=>overlap(b,box)))continue;
          if(others.some(v=>crosses(v.a,v.b,box)))continue;
          const cost=mode*35+i*.3;
          if(cost<best){best=cost;route.label=p;route.compact=mode===1;route.badgeOnly=mode===2;chosen=box;}
          if(best<=(mode*35+5))break;
        }
        if(best<=(mode*35+5))break;
      }
      if(best<(mode+1)*35)break;
    }
    // If boxed in by two parallel lanes, allow a single short discontinuity
    // in the leader. The name and the visible strokes must still be clear.
    if((route.badgeOnly||!chosen)&&r.compactSize){
      const {width,height}=r.compactSize;
      outer:for(const reach of [12,12+options.gap,12+2*options.gap,12+3*options.gap])for(const s of parts){
        const vertical=s.a.x===s.b.x,len=length(s);
        if(len<24)continue;
        // Short links can have only a sliver of free space just above a title.
        // Long returns may run alongside many rows of machines.
        const count=Math.min(96,Math.ceil(len/9));
        for(let k=0;k<count;k++)for(const sign of [-1,1]){
          const t=.5+(k%2?1:-1)*Math.ceil(k/2)/count;
          const point={x:s.a.x+(s.b.x-s.a.x)*t,y:s.a.y+(s.b.y-s.a.y)*t};
          const p={x:point.x+(vertical?sign*(width/2+reach):0),y:point.y+(vertical?0:sign*(height/2+reach))};
          const box=rect(p,width+8,height+6);
          const lead=rect({x:(p.x+point.x)/2,y:(p.y+point.y)/2},Math.abs(p.x-point.x)+4,Math.abs(p.y-point.y)+4);
          const overlapsLabel=(b:Box)=>overlap(b,box)||overlap(b,lead);
          if(occupied.some(overlapsLabel)||boxes.some(overlapsLabel)||others.some(v=>crosses(v.a,v.b,box)))continue;
          // Another member on the same stem touches the leader's origin only.
          // Keep the label clear of both wires, but allow this shared anchor.
          const cuts=others.filter(v=>{
            if(!crosses(v.a,v.b,lead))return false;
            const peer=routesById.get(v.id)!;
            const shared=peer.source===r.source||peer.target===r.target;
            const axis=vertical?'x':'y';
            return !(shared&&v.a[axis]===point[axis]&&v.b[axis]===point[axis]);
          });
          if(cuts.length){
            if(cuts.length!==1||reach===12)continue;
            const cut=cuts[0]!;
            if((cut.a.x===cut.b.x)!==vertical)continue;
            const at=Math.abs(vertical?cut.a.x-point.x:cut.a.y-point.y);
            if(at<8||at>reach-8)continue;
            route.leaderGap=at;
          }
          occupied.push(lead);chosen=box;route.leaderPoint=point;route.label=p;route.compact=true;route.badgeOnly=false;break outer;
        }
      }
    }
    if(chosen){occupied.push(chosen);if(!route.badgeOnly)labelRows.push(route.label.y);}else route.badgeOnly=true;
  }
  return paths;
}
