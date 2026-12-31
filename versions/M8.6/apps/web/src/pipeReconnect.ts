import {pipeControlError,validateFactoryReferences,type Factory,type Pipe} from '../../../packages/factory-model/src/index';
import type {BatchRequest,PipeEdits} from '../../../packages/protocol/src/index';
import {canConnectGroups} from './factoryActions';

export type Ends=Pick<Pipe,'id'|'from'|'to'>;

export function reconnectProblem(factory:Factory,pipe:Pipe){
  if(!factory.pipes[pipe.id] || !factory.groups[pipe.from] || !factory.groups[pipe.to])return '管道或容器已不存在。';
  if(pipe.from===pipe.to)return '来源和目标不能是同一容器。';
  if(!canConnectGroups(factory,pipe.from,pipe.to))return '物品和液体端口不能互接。';
  const error=pipeControlError(pipe);
  if(error)return error;
  const next={...factory,pipes:{...factory.pipes,[pipe.id]:pipe}};
  return validateFactoryReferences(next).find(i=>i.path.startsWith('pipes.')||i.path.startsWith('distributions.'))?.message;
}

// PipeEdit excludes from/to. Replace the same ID inside one staged transaction.
// PipeDel removes a membership and dissolves a group that would become a singleton.
export function reconnectBatch(factory:Factory,ends:Ends,edits:PipeEdits={}):BatchRequest{
  const old=factory.pipes[ends.id];
  if(!old)throw Error('管道已不存在。');
  if(old.from===ends.from && old.to===ends.to)throw Error('管道端点没有变化。');
  const {itemRules,...fields}=edits;
  const pipe:Pipe={...old,...fields,id:old.id,from:ends.from,to:ends.to};
  if(itemRules===false)delete pipe.itemRules;
  else if(itemRules)pipe.itemRules=itemRules;
  if(edits.nickname==='')delete pipe.nickname;
  const problem=reconnectProblem(factory,pipe);
  if(problem)throw Error(problem);
  const requests:BatchRequest['requests']=[
    {type:'PipeDel',pipeId:pipe.id,reqId:crypto.randomUUID()},
    {type:'PipeAdd',pipe,reqId:crypto.randomUUID()},
  ];
  for(const [distributionId,distribution] of Object.entries(factory.distributions??{})){
    if(!distribution.members.some(m=>m.pipeId===pipe.id))continue;
    requests.push({type:distribution.members.length===2?'DistributionAdd':'DistributionEdit',
      distributionId,distribution,reqId:crypto.randomUUID()});
  }
  return {type:'BatchRequest',requests,reqId:crypto.randomUUID()};
}
