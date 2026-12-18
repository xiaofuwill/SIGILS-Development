import assert from 'node:assert/strict';
import {itemCase} from './item-case.mjs';
const pct=(values,p)=>[...values].sort((a,b)=>a-b)[Math.ceil(values.length*p)-1];
await itemCase(import.meta.url,async({page,el,preset,writes,acks})=>{
  await preset('r3line');
  for(const [id,type] of [['minecraft:barrel_1','MachineEdit'],['minecraft:barrel_1:g1','GroupEdit'],['create:item_vault_82:g1','GroupEdit']]){
    const title=el('[data-id="'+id+'"] '+(type==='MachineEdit'?'.machine-title':'.group-title'));
    const releases=[], gaps=[];
    for(let i=0;i<10;i++){
      const b=await title.boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2, dir=i%2?-1:1;
      const start=writes.length;
      const hit=await page.evaluate(({x,y})=>{const t=document.elementFromPoint(x,y);return [t?.outerHTML.slice(0,280),t?.closest('.react-flow__node')?.className,t?.closest('.react-flow__node')?.getAttribute('data-id')]},{x,y});
      assert.equal(hit[2],id,JSON.stringify({hit,b,i}));
      await page.mouse.move(x,y);
      await page.evaluate(()=>{
        window.framesSeen=[];window.upTime=0;
        const sample=t=>{if(!window.upTime){window.framesSeen.push(t);requestAnimationFrame(sample)}};
        requestAnimationFrame(sample);
        window.addEventListener('pointerup',()=>window.upTime=performance.now(),{once:true,capture:true});
      });
      // First movement brings the starting card away from the frame clamp.
      const offset=i===0&&type==='GroupEdit'?16:0;
      await page.mouse.down();await page.mouse.move(x+32*dir+offset,y+20*dir+offset,{steps:12});await page.mouse.up();
      await page.waitForFunction(()=>window.upTime && !document.querySelector('.operation-note')?.textContent?.match(/正在写入|松开/));
      const result=await page.evaluate(async()=>{
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        return {release:Math.round(performance.now()-window.upTime),gaps:window.framesSeen.slice(1).map((t,i)=>Math.round((t-window.framesSeen[i])*10)/10)};
      });
      const req=writes[start];assert.equal(writes.length,start+1,JSON.stringify({id,hit,b,i,result,after:await title.boundingBox(),prior:writes.at(-1)?.edits}));assert.equal(req.type,type);
      assert.equal(acks.find(a=>a.reqId===req.reqId)?.ok,true);
      assert(req.edits.x%20===0 && req.edits.y%20===0,JSON.stringify(req.edits));
      releases.push(result.release);gaps.push(...result.gaps);
    }
    assert(gaps.length>10);
    console.log('DRAG '+JSON.stringify({id,releases,frames:gaps.length,releaseP50:pct(releases,.5),releaseP95:pct(releases,.95),gapP50:pct(gaps,.5),gapP95:pct(gaps,.95)}));
  }
});
