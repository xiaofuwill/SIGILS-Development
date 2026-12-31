import { itemRulesError, type ItemRule, type Pipe } from '../../../packages/factory-model/src/index';
import { ruleKey } from './distributionItems';
import type { PipeEdits } from '../../../packages/protocol/src/index';
import { pipeDraft, policyDraft, policyEdits, transportEdits, type PolicyDraft } from './pipeSettings';

export function toRules(policy:PolicyDraft, dormantId=''):ItemRule[] {
  const values=policyEdits({id:'',from:'',to:''},policy);
  return [{itemId:values.stockItem||dormantId,enabled:true,limit:0,match:'all',conditions:[],
    refillBelow:values.refillBelow??0,refillTo:values.refillTo??0,reserve:values.reserve??0}];
}

export function convertMode(rules:ItemRule[]|undefined, policy:PolicyDraft, dormantId='') {
  // An empty legacy filter accepts everything. Never pick a row implicitly or
  // start unrestricted transport when discarding the table.
  return {
    rows: rules ? undefined : toRules(policy,dormantId),
    policy: {...policyDraft(),intervalEnabled:policy.intervalEnabled,intervalTicks:policy.intervalTicks},
    filter: '', pause: !!rules,
  };
}

export function ruleEdits(pipe:Pipe,draft:ReturnType<typeof pipeDraft>,itemRoute:boolean,rules?:ItemRule[],filter=pipe.filter??''):PipeEdits {
  if (draft.mode === 'container' && rules) throw Error('按容器模式不能使用多物品规则。');
  if(!itemRoute && (rules || pipe.itemRules))throw Error('仅普通物品管道支持规则表。');
  // Only the resulting policy is validated, not an invalid intermediate mix.
  const {itemRules:old,...legacy}=pipe;
  const edits:PipeEdits=transportEdits(legacy,draft,itemRoute,filter);
  if(rules){
    const issue=itemRulesError(rules);
    if(issue)throw Error(issue);
    if(draft.policy.refillEnabled||draft.policy.reserveEnabled)throw Error('请先清除原单物品配置。');
    if(ruleKey(old)!==ruleKey(rules))edits.itemRules=rules;
    if(pipe.filter)edits.filter='';
  }else if(old)edits.itemRules=false;
  return edits;
}
