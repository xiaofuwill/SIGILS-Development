import type {Factory} from '../../../packages/factory-model/src/index';
import {pipeStates,units,pipeDiagnosis} from './PipeStats';
import type {PipeSample} from './monitor';
import {pipeLabel} from './pipeLabel';

export function RouteHint({id,factory,samples,names}:{id:string;factory:Factory;samples:Record<string,PipeSample>;names:Map<string,string>}){
  const pipe=factory.pipes[id];
  if(!pipe)return null;
  const sample=samples[id];
  const unit=units[sample?.unit??(factory.groups[pipe.from]?.fluid?'fluid':'item')];
  const diagnosis=sample&&pipeDiagnosis(sample);
  return <aside className="route-hint" role="tooltip">
    <strong>{names.get(pipe.from)??pipe.from} → {names.get(pipe.to)??pipe.to}</strong>
    <div>{pipeLabel(pipe,unit).full}{pipe.limit?'':' · 上限 不限'}</div>
    {pipe.itemRules&&<div>{pipe.itemRules.map(r=>r.itemId).join('、')}</div>}
    <div>{sample?pipeStates[sample.state]:'无数据'} · 最近实收 {sample&&sample.ageMs>=0?sample.last+' '+unit:'暂无'}{sample?' · 近 60 秒 '+sample.recent60+' '+unit:''}{diagnosis?' · '+diagnosis:''}</div>
  </aside>;
}
