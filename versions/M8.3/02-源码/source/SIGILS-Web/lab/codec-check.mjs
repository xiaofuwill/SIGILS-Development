import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { deepStrictEqual } from 'node:assert';
import { encodeFactory,decodeFactory } from '../packages/factory-model/src/slotCodec.ts';
const cases=[];
if(process.argv[2]) cases.push(JSON.parse(readFileSync(process.argv[2],'utf8').replace(/^\uFEFF/,'')));
for(const [count,size] of [[10,1620],[2,10000],[1,1620]]) {
 const f={machines:{},pipes:{},distributions:{},groups:{},missing:{},available:{}};
 for(let i=0;i<count;i++) {
  const id='vault_'+i; f.machines[id]={id,groups:[id]};
  const slots=Array.from({length:size},(_,j)=>({periphId:id,slot:j+1}));
  if(count===1) {slots.reverse(); slots[50].filter='&精矿';}
  f.groups[id]={id,nickname:'测试',slots};
 }
 cases.push(f);
}
const input=cases.map(f=>JSON.stringify([f,encodeFactory(f)])+'\n').join('');
const r=spawnSync('python',['-X','utf8','lab/codec-check.py'],{input,encoding:'utf8',maxBuffer:16000000});
if(r.status!==0) throw Error(r.stderr);
const lines=r.stdout.trim().split(/\r?\n/);deepStrictEqual(lines.length,cases.length);
for(const [i,line] of lines.entries()){
 const f=cases[i]; const doc=JSON.parse(line);deepStrictEqual(decodeFactory(doc),f);
 console.log('TS -> Lua -> TS equal',Object.keys(f.machines).length,'machines',Buffer.byteLength(JSON.stringify(f)),'->',Buffer.byteLength(JSON.stringify(doc)),'bytes');
}
