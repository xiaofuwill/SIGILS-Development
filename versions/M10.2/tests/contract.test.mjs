import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter,once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {attach,project,sample} from '../src/bridge.mjs';
import {Store,digest} from '../src/store.mjs';
import {Quota} from '../src/auth.mjs';
import {factory,monitor,localFixture} from './fixture.mjs';

const graph=project(factory());
const group=graph.groups[0].id,tank=graph.groups[410].id;
const reading=()=>monitor(factory(),[group,tank]);
const projectTank=g=>sample({groups:{[tank]:g}},graph,[tank]).stocks[0];

test('view contains labels and links, omits slot ranges and raw controller details',()=>{
  assert.deepEqual([graph.machines.length,graph.groups.length,graph.pipes.length,graph.pipes.filter(x=>x.enabled).length],[338,418,124,6]);
  assert.deepEqual(Object.keys(graph.groups[0]).sort(),['fluid','id','name']);
  const raw=reading();raw.safety.devices=['internal'];raw.groups[group].items[0].detail='internal';
  const r=sample(raw,graph,[group]);assert.deepEqual(r.stocks.map(s=>s.id),[group]);
  assert.deepEqual(r.safety,{state:'running',count:0});assert.ok(!JSON.stringify(r).includes('internal'));
  assert.deepEqual(project({groups:[],machines:{},pipes:[]}),{machines:[],groups:[],pipes:[],distributions:0});
});
test('an empty Lua table is empty only with a consistent fluid reading',()=>{
  const t=reading().groups[tank];
  const empty=projectTank({...t,items:{},total:0});assert.equal(empty.total,0);assert.deepEqual(empty.items,[]);
  for(const change of [{total:1},{total:24001},{items:{}},{items:null},{other:-1},{fluid:false},{total:3.5}])
    assert.deepEqual(projectTank({...t,...change}),{id:tank,state:'unavailable'});
  const partial=projectTank({...t,other:1,total:24100,capacity:20000});
  assert.equal(partial.total,24100);assert.ok(!('capacity' in partial));
  assert.equal(projectTank({state:'missing'}).state,'missing');
});
test('unit and counter inconsistencies never appear as zero flow',()=>{
  const raw=reading(),[a,b,c]=graph.pipes;raw.pipes[a.id].unit='package';raw.pipes[b.id].recent60=40000;raw.pipes[c.id].unit='unknown';
  raw.safety.inflight=-1;const r=sample(raw,graph,[]);
  assert.equal(r.routes[0].unit,'package');assert.deepEqual(r.routes.slice(1,3).map(x=>x.state),['unknown','unknown']);
  assert.deepEqual(r.safety,{state:'unknown',count:null});assert.deepEqual(r.stocks,[]);
});
test('local store persists devices, consumes one invitation and removes linked sessions',()=>{
  const dir=mkdtempSync(join(tmpdir(),'sigils-contract-')),site='https://localhost:8098';let s;
  try{
    s=new Store(dir,site);const hash=digest(s.issue('viewer'));
    s.enroll(hash,'local-view','reader',{id:'device',counter:0,publicKey:Buffer.from([1])});
    assert.ok(!s.invitation(hash));const first=digest(s.start('device')),second=digest(s.start('device'));
    assert.equal(s.current(first).role,'viewer');s.end(first);assert.ok(!s.current(first));s.close();s=null;
    assert.throws(()=>new Store(dir,'https://localhost:8099'),/另一站点/);
    s=new Store(dir,site);assert.equal(s.current(second).label,'reader');assert.ok(s.remove('local-view'));assert.ok(!s.current(second));
  }finally{s?.close();rmSync(dir,{recursive:true,force:true,maxRetries:3})}
});
test('six pairing attempts per minute, quota resets on expiry',t=>{
  t.mock.timers.enable({apis:['Date'],now:1000});const q=new Quota();
  for(let i=0;i<6;i++)assert.ok(q.take('one',6));assert.ok(!q.take('one',6));assert.ok(q.take('two',6));
  t.mock.timers.tick(60000);assert.ok(q.take('one',6));
});
class Screen extends EventEmitter {
  readyState=1;bufferedAmount=0;
  submit(v){this.emit('message',Buffer.from(JSON.stringify(v)),false)}
  send(v){const m=JSON.parse(v);this.emit('view:'+m.type,m)}
  close(code){this.readyState=3;this.ended=code;this.emit('close')}
}
test('no active permission or exhausted pairing allowance leaves upstream unopened',()=>{
  for(const [active,allowed,expected] of [[false,true,4001],[true,false,4029]]){
    const screen=new Screen();let opened=0;
    const finish=attach(screen,{authorized:()=>active,allowJoin:()=>allowed,open:()=>{opened++}});
    try{screen.submit({op:'join',code:'DEMO'});assert.equal(opened,0);assert.equal(screen.ended,expected)}finally{finish()}
  }
});
test('only a read selection can be sent after pairing, no mutation reaches the simulated controller',{timeout:6000},async()=>{
  const f=await localFixture(),screen=new Screen();
  const finish=attach(screen,{open:f.open,authorized:()=>true,allowJoin:()=>true});
  try{
    const next=once(screen,'view:sample');screen.submit({op:'join',code:f.code});await next;
    screen.submit({op:'update',groups:[group]});assert.equal(screen.ended,4008);
    assert.equal(f.stats.joins,1);assert.equal(f.stats.snapshots,1);assert.equal(f.stats.samples,1);assert.equal(f.stats.writes,0);
  }finally{finish();await f.close()}
});
test('a quick factory refresh respects the Lua sampling interval',{timeout:6000},async()=>{
  const f=await localFixture(),screen=new Screen();const finish=attach(screen,{open:f.open,authorized:()=>true,allowJoin:()=>true});
  try{
    const first=once(screen,'view:sample');screen.submit({op:'join',code:f.code});await first;
    const reread=once(screen,'view:sample');f.notify();await reread;
    assert.equal(f.stats.snapshots,2);assert.equal(f.stats.samples,2);assert.equal(f.stats.writes,0);
  }finally{finish();await f.close()}
});

test('recovery flags never claim a healthy locked route or disclose raw endpoint details',()=>{
  for(const [state,count,reason,code] of [['running',2,'auto_read','checking'],['running',2,'read','isolated'],['running',2,'unknown','uncertain'],['running',1,'private-error','isolated'],['audit',3,'unknown','uncertain'],['review',2,'auto_read',undefined],['halt',1,'auto_read',undefined],['running',0,'auto_read',undefined]]){
    const data=reading();data.safety={state,count,inflight:0,reason,devices:['not-for-client']};
    const actual=sample(data,graph,[]).safety;assert.deepEqual(actual,{state,count,...(code?{recovery:code}:{})});
  }
});
