import {expect,it} from 'vitest';
import {visibleRouteRects} from './pipeRoute';
const header={left:10,top:40,right:70,bottom:78,header:true};
it('preserves machine drag handles under bent and near-miss transparent pipe hits',()=>{
  for(const y of [55,38]){
    const rects=visibleRouteRects([{x:-40,y:110},{x:-40,y},{x:120,y},{x:120,y:80}], [header,{...header,left:50,right:90}]);
    const visible=(x:number,y:number)=>rects.some(r=>r.x<=x&&r.x+r.width>=x&&r.y<=y&&r.y+r.height>=y);
    expect(visible(55,44)).toBe(false);expect(visible(80,44)).toBe(false);
    expect(visible(110,44)).toBe(true);expect(visible(55,38)).toBe(true);
  }
});
it('skips SVG clips when clear of all headers',()=>{
  expect(visibleRouteRects([{x:120,y:100},{x:120,y:20}],[header])).toEqual([]);
});
