import type {Node,Edge} from 'reactflow';
import type {Board} from './board';
import {rectangle,type Card} from './groupPlacement';
import type {RegionNodeData} from './regions';

export type Mark=Card & {id:string;name:string;color:string;area:boolean;folded:boolean;selected:boolean;fault:boolean};
const selected=(n:Node)=>!!n.selected||!!n.className?.split(' ').includes('selected');

// Work from the full graph so a missing peripheral or a blocked internal line
// stays visible on a collapsed region, even when pipe filters are enabled.
export function faultOwners(nodes:Node[],edges:Edge[],issues:ReadonlySet<string>){
  const owners=new Map<string,string>(),faults=new Set<string>();
  for(const n of nodes){
    const id=n.parentId??n.id;
    owners.set(n.id,id);
    if(n.data.missing)faults.add(id);
  }
  for(const e of edges)if(issues.has(e.id)){
    faults.add(owners.get(e.source)??e.source);faults.add(owners.get(e.target)??e.target);
  }
  return faults;
}
export function mapMarks(nodes:Node[],faults:ReadonlySet<string>):Mark[]{
  const areas=new Map<string,RegionNodeData>(),chosen=new Set<string>();
  const marks:Mark[]=[];
  for(const n of nodes){
    if(selected(n))chosen.add(n.parentId??n.id);
    if(n.type!=='region')continue;
    const a:RegionNodeData=n.data;
    for(const id of a.members)areas.set(id,a);
    marks.push({id:n.id,name:a.name+' · '+a.machineCount+' 台',color:a.color,area:true,folded:a.folded,
      selected:selected(n),fault:a.folded&&(a.errorCount>0||a.members.some(id=>faults.has(id))),...(a.folded?rectangle(n):a.bounds)});
  }
  for(const n of nodes){
    if(n.parentId||n.type==='region'||n.hidden)continue;
    const a=areas.get(n.id),d=n.data;
    const name=d.nickname||(d.periphIds?.length===1?d.periphIds[0]:d.label)||n.id;
    marks.push({...rectangle(n),id:n.id,name:name+(a?' · '+a.name:''),color:a?.color??'#8bb9c6',area:false,folded:false,
      selected:chosen.has(n.id),fault:faults.has(n.id)||!!d.missing});
  }
  return marks;
}
export function mapFrame(board:Board,marks:Mark[],whole:boolean){
  const [[l,t],[r,b]]=board.extent;
  let x=l,y=t,w=r-l,h=b-t;
  if(!whole&&marks.length){
    x=Math.min(...marks.map(a=>a.x));y=Math.min(...marks.map(a=>a.y));
    w=Math.max(...marks.map(a=>a.x+a.width))-x;h=Math.max(...marks.map(a=>a.y+a.height))-y;
  }
  const size=Math.max(1,w,h)*(whole||!marks.length?1:1.15);
  return {left:x+(w-size)/2,top:y+(h-size)/2,size};
}
export function markAt(marks:Mark[],p:{x:number;y:number},pad:number){
  let best:Mark|undefined,score=Infinity;
  for(const m of marks){
    const dx=Math.abs(m.x+m.width/2-p.x),dy=Math.abs(m.y+m.height/2-p.y);
    if(dx>m.width/2+pad||dy>m.height/2+pad)continue;
    const rank=(m.area&&!m.folded?1e10:0)+(dx>m.width/2||dy>m.height/2?1e8:0)+Math.hypot(dx,dy);
    if(rank<score){best=m;score=rank;}
  }
  return best;
}
