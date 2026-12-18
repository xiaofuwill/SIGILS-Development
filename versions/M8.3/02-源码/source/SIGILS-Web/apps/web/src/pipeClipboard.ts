import { isPackageGroup, pipeControlError, validateFactoryReferences, type ItemRule, type Factory, type Pipe, type PipeMode } from '../../../packages/factory-model/src/index';
import type { BatchRequest, PipeEditRequest } from '../../../packages/protocol/src/index';
import { ruleKey } from './distributionItems';
import { pipeDraft } from './pipeSettings';

export type PipeKind = 'item' | 'fluid' | 'package';
export type UnitSamples = Readonly<Record<string, {unit: PipeKind}>>;
// Clipboard content is data only, never a Pipe or a raw PipeEdit.
export type PipeConfig = Readonly<{
  kind: PipeKind;
  filter: string;
  mode: PipeMode;
  priority: number;
  limit: number;
  stockItem: string;
  refillBelow: number;
  refillTo: number;
  reserve: number;
  intervalTicks: number;
  itemRules?: ItemRule[];
}>;
export type PastedPipeDraft = {itemRules?:ItemRule[]; filter:string; mode:PipeMode; transport:ReturnType<typeof pipeDraft>};
const own = (object: object, key: string) => Object.prototype.hasOwnProperty.call(object,key);

function resolve(factory: Factory, id: string, samples: UnitSamples) {
  const pipe = factory.pipes[id];
  if (!own(factory.pipes,id) || !pipe || pipe.id !== id) throw new Error('管道已变化，请重新选择');
  const from = factory.groups[pipe.from], to = factory.groups[pipe.to];
  if (!own(factory.groups,pipe.from) || !own(factory.groups,pipe.to) || !from || !to || !!from.fluid !== !!to.fluid)
    throw new Error('管道端点缺失或类型不一致');
  const observed = own(samples,id) ? samples[id]?.unit : undefined;
  // A disabled packager can report the default item unit before its first run.
  const packaged = isPackageGroup(from) || isPackageGroup(to) || observed === 'package';
  if ((!!from.fluid && packaged) || (observed === 'fluid' && !from.fluid)) throw new Error('管道端点类型不一致');
  const kind: PipeKind = from.fluid ? 'fluid' : packaged ? 'package' : 'item';
  return {pipe,kind};
}

function extract(p: Partial<Pipe>, kind: PipeKind): PipeConfig {
  // Validate the full ordered table before cloning it, including nested fields.
  if ('itemRules' in p) {
    const problem=pipeControlError(p);
    if (problem) throw new Error(problem);
    if (kind !== 'item') throw new Error('多物品规则仅支持普通物品管道');
  }
  // Explicit extraction also sanitises input when callers bypass the TS type.
  const data = {
    kind,
    ...(p.itemRules ? {itemRules:structuredClone(p.itemRules)} : {}),
    filter: p.filter === undefined ? '' : p.filter,
    mode: p.mode === undefined ? 'natural' : p.mode,
    priority: p.priority === undefined ? 0 : p.priority,
    limit: p.limit === undefined ? 0 : p.limit,
    stockItem: p.stockItem === undefined ? '' : p.stockItem,
    refillBelow: p.refillBelow === undefined ? 0 : p.refillBelow,
    refillTo: p.refillTo === undefined ? 0 : p.refillTo,
    reserve: p.reserve === undefined ? 0 : p.reserve,
    intervalTicks: p.intervalTicks === undefined ? 0 : p.intervalTicks,
  };
  if (typeof data.filter !== 'string' || (data.mode !== 'natural' && data.mode !== 'spread'))
    throw new Error('管道过滤条件或运输模式无效');
  const problem = pipeControlError(data);
  if (problem) throw new Error(problem);
  if (kind !== 'item' && (data.stockItem || data.refillBelow || data.refillTo || data.reserve || data.intervalTicks))
    throw new Error('智能物流仅支持物品管道');
  if (data.itemRules) {
    for (const row of data.itemRules) {
      row.conditions.forEach(c=>Object.freeze(c));
      Object.freeze(row.conditions); Object.freeze(row);
    }
    Object.freeze(data.itemRules);
  }
  return Object.freeze(data);
}

export function copyPipeConfig(factory: Factory, id: string, samples: UnitSamples = {}): PipeConfig {
  const {pipe,kind} = resolve(factory,id,samples);
  const data=extract(pipe,kind);
  // Never carry a hidden legacy filter into a new rule table.
  return data.itemRules && data.filter ? Object.freeze({...data,filter:''}) : data;
}

function target(factory: Factory, id: string, clip: PipeConfig, samples: UnitSamples) {
  const {pipe,kind} = resolve(factory,id,samples);
  if (kind !== clip.kind) throw new Error('只可粘贴到同类型管道，未应用任何配置');
  const config=extract(clip,kind);
  if (pipe.itemRules && !config.itemRules) throw new Error('请先转为单物品并保存，避免覆盖多物品规则。');
  if (config.itemRules && config.filter) throw new Error('多物品模板不能带过滤表达式。');
  return {pipe,config};
}

// Check the final state, not each intermediate edit: pasting a common reserve
// to every member together is valid. The controller remains authoritative.
function checkGroups(factory:Factory, checked:ReturnType<typeof target>[]) {
  if (!checked.some(t=>t.config.itemRules) || !Object.keys(factory.distributions??{}).length) return;
  const pipes={...factory.pipes};
  for(const {pipe,config} of checked) pipes[pipe.id]={...pipe,...config};
  const issue=validateFactoryReferences({...factory,pipes}).find(i=>i.path.startsWith('distributions.'));
  if(issue) throw new Error('分配组冲突：'+issue.message);
}

export function pastePipeDraft(factory: Factory, id: string, clip: PipeConfig, samples: UnitSamples = {}): PastedPipeDraft {
  const {pipe,config} = target(factory,id,clip,samples);
  checkGroups(factory,[{pipe,config}]);
  return {filter:config.filter, mode:config.mode, transport:pipeDraft({...pipe,...config}),
    ...(config.itemRules ? {itemRules:structuredClone(config.itemRules)} : {})};
}

export function buildPipePasteBatch(factory: Factory, ids: readonly string[], clip: PipeConfig,
  samples: UnitSamples = {}, idFactory:()=>string = ()=>crypto.randomUUID()): BatchRequest {
  const targets = [...new Set(ids)];
  if (!targets.length) throw new Error('请先选择目标管道');
  // Finish compatibility checks on every target before allocating request IDs.
  const checked = targets.map(id=>target(factory,id,clip,samples));
  checkGroups(factory,checked);
  const requests:PipeEditRequest[] = [];
  for (const {pipe,config} of checked) {
    const before = extract(pipe,config.kind);
    const edits:Partial<Pipe> = {};
    for (const key of Object.keys(config) as (keyof PipeConfig)[]) {
      if (key === 'itemRules') {
        if (config.itemRules && ruleKey(config.itemRules)!==ruleKey(before.itemRules)) edits.itemRules=structuredClone(config.itemRules);
      } else if (key !== 'kind' && config[key] !== before[key]) Object.assign(edits, { [key]:config[key] });
    }
    if (Object.keys(edits).length) requests.push({type:'PipeEdit',pipeId:pipe.id,edits,reqId:idFactory()});
  }
  if (!requests.length) throw new Error('所选管道配置已相同，无需保存');
  return {type:'BatchRequest',requests,reqId:idFactory()};
}
