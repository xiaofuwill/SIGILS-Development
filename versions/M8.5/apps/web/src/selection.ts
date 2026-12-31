import type { Node, XYPosition } from 'reactflow';
import type { BatchRequest } from '../../../packages/protocol/src/index';
import { rectangle, overlaps, type Card } from './groupPlacement';
import { LIMIT } from './board';

export function toggleId(ids:string[],id:string) {
  return ids.includes(id) ? ids.filter(item=>item!==id) : [...ids,id];
}
export function machinesInBox(nodes:Node[],box:Card,previous:string[]) {
  const hits=nodes.filter(n=>n.type==='machine' && overlaps(box,rectangle(n))).map(n=>n.id);
  return [...new Set([...previous,...hits])];
}
export function layoutBatch(nodes:Node[],positions:Map<string,XYPosition>):BatchRequest|null {
  const byId=new Map(nodes.filter(n=>n.type==='machine').map(n=>[n.id,n]));
  const requests:BatchRequest['requests']=[];
  for(const [machineId,{x,y}] of positions) {
    const machine=byId.get(machineId);
    if(!machine) throw new Error('机器已变更，请重新选择。');
    const box=rectangle(machine);
    if(![x,y,box.width,box.height].every(Number.isFinite) || x < -LIMIT || y < -LIMIT ||
       x+box.width>LIMIT+1e-6 || y+box.height>LIMIT+1e-6) throw new Error('所选布局超出画板，请调整位置或间距。');
    if(x!==box.x || y!==box.y) requests.push({type:'MachineEdit',reqId:crypto.randomUUID(),machineId,edits:{x,y}});
  }
  return requests.length ? {type:'BatchRequest',reqId:crypto.randomUUID(),requests} : null;
}
