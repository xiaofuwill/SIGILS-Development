import { distributionRequestError } from './index';
import {encodeSlots, record, type Budget, FACTORY_LIMIT} from '../../factory-model/src/slotCodec';
import type {Slot} from '../../factory-model/src/index';

type Obj = Record<string,unknown>;
function compactChild(request: unknown, budget: Budget, child = false): Obj {
  if (!record(request)) throw new Error('无效编辑请求');
  const error = distributionRequestError(request, child);
  if (error) throw new Error(error);
  const field = request.type==='GroupEdit'?'edits':request.type==='GroupAdd'?'group':undefined;
  if (!field) return request;
  const g=request[field];
  if (!record(g) || 'ranges' in g) throw new Error('无效容器编辑');
  const {slots,autoFull: _controllerOnly,...data}=g;
  if (slots!==undefined) {
    if (!Array.isArray(slots) || (budget.left-=slots.length)<0) throw new Error('请求超过槽位上限');
    data.ranges=encodeSlots(slots as Slot[]).runs;
  }
  return {...request,[field]:data};
}
export function compactRequest(request: Obj): Obj {
  const budget={left:FACTORY_LIMIT};
  if(request.type==='BatchRequest' && Array.isArray(request.requests))
    return {...request,v:2,requests:request.requests.map(q=>compactChild(q,budget,true))};
  return {...compactChild(request,budget),v:2};
}
