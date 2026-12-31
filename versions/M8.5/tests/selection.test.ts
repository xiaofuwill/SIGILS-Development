import {it,expect} from 'vitest';
import {LIMIT} from '../apps/web/src/board';
import {layoutBatch,machinesInBox,toggleId} from '../apps/web/src/selection';
import {cleanAreas} from '../apps/web/src/workshops';
import type {Node} from 'reactflow';
const machines=Array.from({length:50},(_,i):Node=>({type:'machine',id:'m'+i,position:{x:i*100,y:10},style:{width:90,height:90},data:{}}));
it('only intersects machines and appends without duplicating',()=>{
  const hit=machinesInBox([...machines,{...machines[0]!,type:'group',id:'group'}],{x:80,y:50,width:100,height:100},['m0','m3']);
  expect(hit).toEqual(['m0','m3','m1']);expect(toggleId(hit,'m0')).toEqual(['m3','m1']);
});
it('sends 50 coordinates in a single layout transaction or rejects all',()=>{
  const next=new Map(machines.map(n=>[n.id,{x:n.position.x+100,y:250}]));
  const batch=layoutBatch(machines,next)!;expect(batch.type).toBe('BatchRequest');expect(batch.requests).toHaveLength(50);
  expect(batch.requests.every(r=>r.type==='MachineEdit' && Object.keys(r.edits).join(',')==='x,y')).toBe(true);
  next.set('m49',{x:8170,y:0});expect(layoutBatch(machines,next)?.requests).toHaveLength(50);
  next.set('m49',{x:LIMIT-90,y:0});expect(layoutBatch(machines,next)?.requests).toHaveLength(50);
  next.set('m49',{x:LIMIT-89,y:0});expect(()=>layoutBatch(machines,next)).toThrow(/超出画板/);
  expect(machines[0]?.position.x).toBe(0);
});
it('deduplicates regions, drops obsolete IDs and removes empty regions',()=>{
  const a={id:'area:111',members:['m0','m1','old','m0'],name:'A',color:'#abcdef',folded:true};
  expect(cleanAreas([a,{...a,id:'area:222'},null],{m0:{id:'m0',groups:[]},m1:{id:'m1',groups:[]}})).toEqual([{...a,members:['m0','m1']}]);
});
