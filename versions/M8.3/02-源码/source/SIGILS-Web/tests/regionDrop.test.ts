import {it,expect} from 'vitest';
import type {Node} from 'reactflow';
import {projectRegions} from '../apps/web/src/regions';
import {incomingRegion,joinPosition,sameRegion} from '../apps/web/src/regionDrop';
import {overlaps,rectangle} from '../apps/web/src/groupPlacement';
const machine=(id:string,x:number,y=0):Node=>({id,type:'machine',data:{},position:{x,y},width:300,height:240});
const region={id:'area:a',name:'A',color:'#ff0000',members:['1','2'],folded:false};
const fixed=[machine('1',0),machine('2',680),machine('3',1200)];
it('hits the title, machine and empty region interior, not its own moving outline',()=>{
  const {nodes}=projectRegions(fixed,[],[region]);
  for(const point of [{x:100,y:-32},{x:100,y:120},{x:445,y:120}]){
    expect(incomingRegion(nodes,'3',point)?.id).toBe(region.id);
    expect(incomingRegion(nodes,'2',point)).toBeUndefined();
  }
  expect(incomingRegion(nodes,'3',{x:1100,y:120})).toBeUndefined();
});
it('only allows merging peers, including two ungrouped machines',()=>{
  const areas=[region,{...region,id:'area:b',members:['3']}];
  expect(sameRegion(areas,'1','2')).toBe(true);
  expect(sameRegion(areas,'1','3')).toBe(false);
  expect(sameRegion(areas,'1','4')).toBe(false);
  expect(sameRegion(areas,'4','5')).toBe(true);
});
it('uses the folded card as target but keeps hidden machine space occupied',()=>{
  const {nodes}=projectRegions(fixed,[],[{...region,folded:true}]);
  expect(incomingRegion(nodes,'3',{x:50,y:-10})?.id).toBe(region.id);
  expect(incomingRegion(nodes,'3',{x:710,y:100})).toBeUndefined();
  const source=rectangle(fixed[0]!);
  expect(joinPosition(source,'3',region,fixed,true)).toEqual({x:340,y:0});
  const crowded=[...fixed,machine('4',340)];
  const next=joinPosition(source,'3',region,crowded,false);
  expect(next).toBeDefined();
  for(const n of crowded.filter(n=>n.id!=='3'))expect(overlaps({...source,...next},rectangle(n),40,40)).toBe(false);
});
