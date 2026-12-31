import type {XYPosition} from 'reactflow';
import {finish,pipeRoute,type Box} from './pipeRoute';
import {reconnect,simplify,type SavedLine} from './wireGeometry';
import {alignExit,bottomExit,topEntry,type Plan} from './wirePlan';

type Link={id:string;source:string;target:string};
// During movement only the endpoints can change. Keep the last settled plan
// intact, including its labels, bridges and manual paths, for the drop pass.
export function dragRoutes(edges:Link[],base:Plan,boxes:Box[],lines:Map<string,SavedLine>,
  pin:(id:string,side:'source'|'target')=>XYPosition|undefined){
  const result:Plan=new Map();
  for(const {id,source,target} of edges){
    const start=pin(source,'source'),end=pin(target,'target');
    if(!start||!end)continue;
    const old=base.get(id),a=old?.points[0],b=old?.points.at(-1);
    if(old&&a?.x===start.x&&a.y===start.y&&b?.x===end.x&&b.y===end.y){result.set(id,old);continue;}
    const saved=lines.get(id),entry=topEntry(end,boxes),exit=bottomExit(start,source,entry,boxes);
    const points=saved?.source===source&&saved.target===target?
      alignExit(reconnect(saved.points,start,end),exit,entry,boxes):
      simplify([start,...pipeRoute(exit,entry,[],[],undefined,14).points,end]);
    result.set(id,{...finish(points),signature:'',trunks:[],obstructed:false,badgeOnly:true});
  }
  return result;
}
