import {describe,it,expect} from 'vitest';
import {pipeDraft, policyDraft} from './pipeSettings';
import {convertMode,toRules,ruleEdits} from './ruleConversion';
const base={id:'x',from:'a',to:'b',intervalTicks:10,limit:32};
const one={...base,stockItem:'minecraft:iron_ingot',refillBelow:16,refillTo:64,reserve:128};
const rows=toRules(policyDraft(one));
const many={...base,itemRules:rows};
describe('rule conversion',()=>{
  it('moves the active policy into the table and clears legacy fields atomically',()=>{
    expect(ruleEdits(one,pipeDraft(base),true,rows)).toEqual({itemRules:rows,stockItem:'',refillBelow:0,refillTo:0,reserve:0});
    expect(rows[0]).toMatchObject({itemId:one.stockItem,refillBelow:16,refillTo:64,reserve:128,limit:0,conditions:[]});
  });
  it('starts with a disabled unrestricted legacy draft even for incomplete rows',()=>{
    const draft=convertMode(toRules(policyDraft()),policyDraft(many));
    expect(draft).toMatchObject({filter:'',pause:true,rows:undefined,policy:{stockItem:'',intervalTicks:'10'}});
    expect(ruleEdits(many,{...pipeDraft(many),enabled:false,policy:draft.policy},true)).toEqual({itemRules:false,enabled:false});
  });
  it('clears the prior filter on conversion and never regenerates an exact pattern',()=>{
    const draft=convertMode(undefined,policyDraft(one));
    expect(draft).toMatchObject({rows,filter:'',pause:false});
    expect(ruleEdits({...one,filter:'&iron'}, {...pipeDraft(one),policy:draft.policy},true,draft.rows))
      .toMatchObject({itemRules:rows,stockItem:'',filter:''});
    expect(ruleEdits({...many,filter:'&old'},pipeDraft(many),true,rows)).toEqual({filter:''});
    expect(convertMode(toRules(policyDraft(),'factory.a:some-id/1'),policyDraft()).filter).toBe('');
  });
  it('rejects empty IDs and unsupported routes, omits unchanged tables',()=>{
    expect(()=>ruleEdits(base,pipeDraft(base),true,toRules(policyDraft()))).toThrow();
    expect(()=>ruleEdits(many,pipeDraft(many),false,rows)).toThrow();
    expect(ruleEdits(many,pipeDraft(many),true,rows)).toEqual({});
  });
});
