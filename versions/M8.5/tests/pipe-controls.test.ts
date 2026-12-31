import {describe,it,expect} from 'vitest';
import {pipeDraft,transportEdits} from '../apps/web/src/pipeSettings';
import {EMPTY_FACTORY,validateFactoryShape} from '../packages/factory-model/src/index';
import {factoryToFlow} from '../apps/web/src/factoryToFlow';

const pipe={id:'p',from:'a',to:'b'};
describe('M7.4 pipe controls',()=>{
  it('keeps omitted legacy values, and saves only changed controls',()=>{
    expect(transportEdits(pipe,pipeDraft(pipe))).toEqual({});
    const options={enabled:false,priority:-1000,limit:2147483647};
    expect(transportEdits(pipe,pipeDraft({...pipe,...options}))).toEqual(options);
    expect(transportEdits({...pipe,...options},pipeDraft(pipe))).toEqual({enabled:true,priority:0,limit:0});
  });
  it('normalizes cleared controls at save without sending unchanged defaults',()=>{
    const cleared={enabled:true, priority:'', limit:''};
    expect(transportEdits(pipe,cleared)).toEqual({});
    expect(transportEdits({...pipe,priority:-3,limit:64},cleared)).toEqual({priority:0,limit:0});
    expect(transportEdits({...pipe,priority:3,limit:7},{...cleared,priority:'3'})).toEqual({limit:0});
  });
  it.each([{priority:'1.5'},{priority:'-1001'},{priority:'1001'},{limit:'-3'},{limit:'2147483648'},{limit:'1.5'},{priority:'-'},{limit:'1e'}])('rejects %o',change=>{
    expect(()=>transportEdits(pipe,{...pipeDraft(),...change})).toThrow();
  });
  it('rejects invalid fields at the snapshot boundary and marks disabled pipes',()=>{
    for(const bad of [{enabled:'true'},{priority:1.5},{limit:-1}])
      expect(validateFactoryShape({...EMPTY_FACTORY,pipes:{p:{...pipe,...bad}}})).not.toHaveLength(0);
    const edge=factoryToFlow({...EMPTY_FACTORY,pipes:{p:{...pipe,enabled:false}}}).edges[0]!;
    expect(edge.className).toContain('pipe-disabled');expect(edge.label).toContain('已禁用');
  });
});
