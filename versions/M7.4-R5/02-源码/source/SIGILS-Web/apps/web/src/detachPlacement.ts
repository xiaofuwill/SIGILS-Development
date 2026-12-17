import type { Node, XYPosition } from 'reactflow';
import type { BatchRequest } from '../../../packages/protocol/src/index';
import { EMPTY_FACTORY, type Group } from '../../../packages/factory-model/src/index';
import { factoryToFlow } from './factoryToFlow';
import { boundedPosition, LIMIT } from './board';
import { rectangle, overlaps } from './groupPlacement';

// Measure the entire new machine, including saved offsets and the automatic
// folding rule. Only adjust its new coordinates, never a neighbouring frame.
export function placeDetached(batch: BatchRequest, point: XYPosition, nodes: Node[]) {
  const first = batch.requests[0];
  if (first?.type !== 'MachineAdd') throw new Error('未找到拆出的机器。');
  const machine = first.machine;
  const groups: Record<string,Group> = {};
  for (const req of batch.requests) if (req.type === 'GroupAdd') groups[req.group.id] = req.group;
  const projected = factoryToFlow({ ...EMPTY_FACTORY, groups,
    machines: { [machine.id]: { ...machine, groups:Object.keys(groups) } } });
  const {width,height} = rectangle(projected.nodes[0]!);
  const anchors = nodes.filter(n => !n.parentId).map(rectangle);
  const wanted = {x:Math.round(point.x-width/2), y:Math.round(point.y-height/2)};
  const options = [wanted, ...anchors.flatMap(b => [
    {x:b.x-width-20, y:wanted.y}, {x:b.x+b.width+20,y:wanted.y},
    {x:wanted.x,y:b.y-height-20}, {x:wanted.x,y:b.y+b.height+20},
  ])];
  const dist = (p:XYPosition) => Math.hypot(p.x-wanted.x,p.y-wanted.y);
  const position = options.map(p=>boundedPosition(p,width,height)).sort((a,b)=>dist(a)-dist(b))
    .find(p=>p.x>=-LIMIT && p.y>=-LIMIT && !anchors.some(b=>overlaps({...p,width,height},b,12,12)));
  if (!position) throw new Error('该处空间不足，请拖到更开阔的画布空白处。');
  Object.assign(machine,position);
  return machine.id;
}
