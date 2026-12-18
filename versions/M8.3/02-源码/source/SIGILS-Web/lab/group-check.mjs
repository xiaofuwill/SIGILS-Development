// From SIGILS-Web: node --import tsx lab/group-check.mjs (SIGILS_NATIVE=0 or 1).
// Own both children. No editor, child or endpoint is shared with a running site.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {WebSocket} from 'ws';
import {Receiver,frames} from '../apps/server/src/frames.ts';
import {LOGISTICS_CAPABILITIES,supportsLogistics} from '../apps/server/src/capabilities.ts';
import {compactRequest} from '../packages/protocol/src/compact.ts';
import {validDistributionDetails} from '../packages/protocol/src/index.ts';
import {decodeFactory} from '../packages/factory-model/src/slotCodec.ts';
import {applyDiffs} from '../apps/web/src/websocket/useSigilsConnection.ts';
import {parseMonitor} from '../apps/web/src/monitor.ts';

const cwd=fileURLToPath(new URL('../',import.meta.url));
const caps={stockPolicy:1,distributionPolicy:1,itemRules:1,itemDistribution:1};
const sessionId='LABX', distributionId='dist:metals';
const iron='minecraft:iron_ingot', coal='minecraft:coal', items=[iron,coal];
const src='minecraft:chest_0', target=i=>'minecraft:barrel_'+(i+1), group=id=>id+':g1';
const ids=['a','b','c','d'];
const member=(pipeId,i)=>({pipeId,weight:i+1});
const native=process.env.SIGILS_NATIVE==='1';
const log=(test,fields={})=>console.log(JSON.stringify({test,native,...fields}));
const trace=process.env.SIGILS_TRACE==='1';
const peers=[],children=[];
let cc,editor,driver,lines,factory,seq=0,timeout;
function start(exe,args,env=process.env){
  const child=spawn(exe,args,{cwd,env,stdio:['pipe','pipe','inherit'],windowsHide:true});
  children.push(child);
  return child;
}
async function connect(){
  const ws=new WebSocket('ws://127.0.0.1:3381');
  peers.push(ws);
  await once(ws,'open');
  return ws;
}
function send(ws,q){for(const part of frames(JSON.stringify(q)))ws.send(part)}
function receive(ws){
  return new Promise((resolve,reject)=>{
    const rx=new Receiver(()=>ws.terminate());
    const finish=(err,value)=>{
      rx.clear();ws.off('message',read).off('close',closed).off('error',finish);
      if(err)reject(err);else resolve(value);
    };
    const closed=code=>finish(Error('unexpected WebSocket close: '+code));
    const read=raw=>{try{const text=rx.read(String(raw));if(text!==undefined)finish(null,JSON.parse(text))}catch(e){finish(e)}};
    ws.on('message',read).once('close',closed).once('error',finish);
  });
}
async function exchange(ws,q){const p=receive(ws);send(ws,q);return p}
async function host(q){
  driver.stdin.write(JSON.stringify(q)+'\n');
  const {value,done}=await lines.next();
  assert.ok(!done,'private Lua driver exited');
  const result=JSON.parse(value);
  if(!q.request)assert.ok(result.ok,value);
  return result;
}
function capable(reply){
  assert.ok(supportsLogistics(reply));
  for(const [key,value] of Object.entries(caps))assert.equal(reply[key],value,key);
}
async function hello(ws,type,extra={}){
  const reqId='hello'+(++seq);
  const reply=await exchange(ws,{type,reqId,v:2,sessionId,...caps,...extra});
  assert.equal(reply.reqId,reqId);assert.equal(reply.ok,true);assert.equal(reply.respondingTo,type);
  capable(reply);
  return reply.ccReconnectToken;
}
async function denied(){
  const q={type:'BatchRequest',v:2,reqId:'locked'+(++seq),requests:[
    {type:'DistributionDel',reqId:'child',distributionId}]};
  const reply=await exchange(editor,q);
  assert.equal(reply.reqId,q.reqId);assert.equal(reply.ok,false);assert.match(reply.message,/snapshot/);
}
// Synchronous test pump: send a real editor request, pass exactly what the production
// relay delivered to the CC host, and decode exactly what the relay sent back.
async function ask(payload,expected=true){
  const input={...payload,reqId:'g'+(++seq)};
  const q=expected?compactRequest(input):{...input,v:2};
  const forwarded=await exchangeAcross(editor,cc,q);
  assert.deepEqual(forwarded,q);
  const ack=await host({request:forwarded});
  const reply=await exchangeAcross(cc,editor,ack);
  assert.deepEqual(reply,ack);
  if(trace)log('wire',{request:q,reply});
  assert.equal(reply.v,2);assert.equal(reply.reqId,q.reqId);
  assert.equal(reply.ok,expected,JSON.stringify({q,reply}));
  if(q.type==='MonitorGet' && expected)assert.equal(reply.type,'MonitorSample');
  else if(q.type!=='MonitorGet'){
    assert.equal(reply.type,'ConfirmationResponse');assert.equal(reply.respondingTo,q.type);
  }
  if(q.type==='FactoryGet'&&expected)capable(reply);
  return reply;
}
async function exchangeAcross(from,to,q){const p=receive(to);send(from,q);return p}
async function snapshot(){
  const reply=await ask({type:'FactoryGet',...caps});
  return decodeFactory({formatVersion:2,factory:reply.factory});
}
async function change(request){
  const ack=await ask(request);
  factory=applyDiffs(factory,ack.diff);
  assert.deepEqual(factory,await snapshot());
  return ack;
}
async function rollback(request){
  const ack=await ask(request,false);
  assert.deepEqual(ack.diff??[],[]);assert.deepEqual(await snapshot(),factory);
  return ack;
}
const batch=requests=>({type:'BatchRequest',requests:requests.map((r,i)=>({...r,reqId:'child'+i}))});
const edit=(pipeId,edits)=>({type:'PipeEdit',pipeId,edits});
const dist=changes=>({type:'DistributionEdit',distributionId,distribution:{...factory.distributions[distributionId],...changes}});
const rule=(itemId,fields={})=>({itemId,enabled:true,refillBelow:0,refillTo:0,reserve:0,limit:0,match:'all',conditions:[],...fields});
const stock=(id,counts,chunk=64)=>({id,stacks:counts.map((count,i)=>({itemId:items[i],count,chunk}))});
async function setup(mode,counts,{n=3,initial=[],chunk,limit=0,pipeLimit=0,rows=()=>({}),order=items,enabled=true,sourceSlots}={}){
  const physical=[stock(src,counts,chunk),...initial.map((pair,i)=>stock(target(i),pair))];
  await host({setup:{stock:physical,targets:n,sourceSlots}});
  factory=await snapshot();
  assert.deepEqual(factory.distributions,{});
  const pipes=Array.from({length:n},(_,i)=>{
    const id=ids[i]??'p'+i;
    const itemRules=order.map(item=>rule(item,rows(id,item)));
    if(i%2===0)itemRules.reverse(); // The first member is deliberately not the group order.
    return {type:'PipeAdd',pipe:{id,from:group(src),to:group(target(i)),mode:'natural',enabled:true,limit:pipeLimit,itemRules}};
  });
  const distribution={name:'铁煤',enabled,mode,limit,intervalTicks:0,itemOrder:order,
    members:pipes.map((p,i)=>member(p.pipe.id,i))};
  await change(batch([...pipes,{type:'DistributionAdd',distributionId,distribution}]));
  assert.deepEqual(factory.distributions[distributionId].itemOrder,order);
  assert.deepEqual(factory.pipes.a.itemRules.map(r=>r.itemId),[...order].reverse());
}
async function step(seconds=.1){
  const status=await host({step:seconds});
  const calls=Object.values(status.calls);
  assert.ok(calls.length<=128,'shared push limit');
  if(trace)log('step',{calls,lists:status.lists});
  return {calls,lists:status.lists};
}
async function sample(fields={},groupIds=[]){
  const raw=await ask({type:'MonitorGet',groupIds,...fields});
  const view=parseMonitor(raw,groupIds,factory);
  const summary=view.distributions[distributionId];
  if(factory.distributions[distributionId])assert.ok(summary,'Web rejected group summary');
  if(!fields.itemDistributionId)assert.ok(!Object.hasOwn(raw,'distributionDetails'));
  if(!fields.itemPipeId)assert.ok(!Object.hasOwn(raw,'itemDetails'));
  return {raw,view,summary};
}
const total=arr=>arr.reduce((a,b)=>a+b,0);
function receipts(row,n){assert.deepEqual([row.total,row.recent5,row.recent60],[n,n,n])}
async function detail(item){
  const fields={itemDistributionId:distributionId,...(item?{distributionItemId:item}:{})};
  const {raw}=await sample(fields);
  const d=raw.distributionDetails;
  assert.ok(validDistributionDetails(d,fields),'Web rejected distributionDetails');
  assert.equal(d.distributionId,distributionId);assert.ok(Number.isSafeInteger(d.sampledAtMs)&&d.sampledAtMs>=0);
  const {itemOrder,members}=factory.distributions[distributionId];
  assert.deepEqual(d.rows.map(r=>r.itemId),item?[item]:itemOrder);assert.ok(d.rows.length<=16);
  for(const row of d.rows){
    assert.equal(typeof row.state,'string');
    assert.ok(Number.isInteger(row.available)&&row.available>=0&&row.available<=members.length);
    if(!item)assert.ok(!Object.hasOwn(row,'members'));
    else {
      assert.deepEqual(row.members.map(m=>m.pipeId),members.map(m=>m.pipeId));assert.ok(row.members.length<=64);
      for(const m of row.members){assert.equal(m.itemId,item);assert.equal(typeof m.reason,'string')}
    }
  }
  return item?d.rows[0]:d.rows;
}
async function inventory(expected){
  const groupIds=expected.map((_,i)=>group(i===0?src:target(i-1)));
  const {view,summary}=await sample({},groupIds);
  const counts=groupIds.map(id=>{
    const row=view.groups[id];assert.equal(row.state,'ok',id);assert.equal(row.other,0);
    return items.map(item=>row.items.find(v=>v.name===item)?.count??0);
  });
  assert.deepEqual(counts,expected);
  return summary;
}
async function verify(test,left,received,initial=[]){
  const actual=received.map((r,i)=>r.map((n,j)=>n+(initial[i]?.[j]??0)));
  const summary=await inventory([left,...actual]);
  const totals=received.map(total);
  receipts(summary,total(totals));
  summary.members.forEach((m,i)=>receipts(m,totals[i]));
  const rows=await detail();
  for(const [i,item] of items.entries()){
    const counts=received.map(r=>r[i]);
    const row=await detail(item);
    receipts(rows[i],total(counts));receipts(row,total(counts));
    row.members.forEach((m,j)=>receipts(m,counts[j]));
  }
  const {raw}=await sample({itemPipeId:'a'});
  assert.equal(raw.itemDetails.pipeId,'a');
  assert.deepEqual(raw.itemDetails.rows.map(r=>r.itemId),[coal,iron]);
  raw.itemDetails.rows.forEach(r=>receipts(r,received[0][items.indexOf(r.itemId)]));
  log(test,{items,left,received,total:summary.total});
}

async function modes(){
  await setup('equal',[100,5]);
  const {lists}=await step();
  assert.equal(lists[src],1);for(let i=0;i<3;i++)assert.equal(lists[target(i)],1);
  await verify('A05 equal',[1,2],[[33,1],[33,1],[33,1]]);
  const before=await host({action:'status'});
  await detail();await detail(coal);await sample({itemPipeId:'a'});
  assert.deepEqual(await host({action:'status'}),before,'detail reads must not list or push');
  await step();
  assert.ok((await detail(iron)).members.every(r=>r.reason==='remainder'));
  await host({action:'add',...stock(src,[2,1])});await step();
  await verify('A05 remainder recovery',[0,0],[[34,2],[34,2],[34,2]]);
  await setup('weighted',[600,60]);await step();
  await verify('A05 weighted 1:2:3',[0,0],[[100,10],[200,20],[300,30]]);

  await setup('roundRobin',[12,12],{rows:(id,item)=>({enabled:!(id==='a'&&item===iron),limit:4})});
  await step();await verify('A06 roundRobin',[8,8],[[0,4],[4,0],[0,0]]);
  assert.equal((await detail(iron)).members[0].reason,'disabled');
  await step();await verify('A06 independent cursors',[4,4],[[0,4],[4,4],[4,0]]);
  const initial=[[8,48],[48,8]];
  await setup('balance',[16,16],{n:2,initial,rows:()=>({refillBelow:63,refillTo:64})});
  await step();await verify('A06 balance',[0,0],[[16,0],[0,16]],initial);
  await setup('overflow',[20,11],{n:2});
  await host({action:'fault',dest:target(0),itemId:iron,max:0});
  await step();await verify('A06 overflow',[0,0],[[0,11],[20,0]]);
  await host({action:'fault'});await host({action:'add',...stock(src,[2,3])});await step();
  await verify('A06 primary recovery',[0,0],[[2,14],[20,0]]);
}
async function limits(){
  await setup('overflow',[5,5],{n:2,limit:1});
  for(let round=0;round<10;round++){
    const {calls}=await step();assert.deepEqual(calls.map(c=>c.itemId),[items[round%2]]);
    if(!round)assert.equal((await detail(coal)).members[0].reason,'groupLimit');
  }
  await verify('A07 itemOrder rotates under one-unit quota',[0,0],[[5,5],[0,0]]);
  await step(6);const five=await detail(iron);
  assert.deepEqual([five.total,five.recent5,five.recent60],[5,0,5]);
  await step(60);const minute=await detail(iron);
  assert.deepEqual([minute.total,minute.recent5,minute.recent60],[5,0,0]);
  await setup('overflow',[15,45],{limit:30,pipeLimit:12});
  await step();await verify('A07 shared group and pipe quotas',[0,30],[[12,0],[3,9],[0,6]]);
  await step();await verify('A07 quotas reset',[0,0],[[12,12],[3,21],[0,12]]);
  await setup('overflow',[20,20],{n:2,limit:12,pipeLimit:10,rows:(id,item)=>({enabled:id==='a'||item!==iron})});
  await host({action:'fault',dest:target(0),itemId:iron,max:3});
  const partial=await step();
  assert.deepEqual(partial.calls.map(c=>[c.request,c.moved]),[[10,3],[7,7],[2,2]]);
  await verify('A07 partial releases both budgets',[17,11],[[3,7],[0,2]]);
  await setup('overflow',[15,15],{limit:10,pipeLimit:6});
  await host({action:'fault',dest:target(1),itemId:iron,unknown:true});
  const lost=await step();
  assert.deepEqual(lost.calls.map(c=>[c.itemId,c.moved,!!c.unknown]),[[iron,6,false],[iron,4,true]]);
  const summary=await inventory([[5,15],[6,0],[4,0],[0,0]]);
  assert.equal(summary.state,'error');receipts(summary,6);receipts(await detail(iron),6);receipts(await detail(coal),0);
  await host({action:'fault'});await step();
  receipts(await inventory([[5,5],[6,6],[4,4],[0,0]]),16);
  log('A07 unknown ACK',{calls:lost.calls,confirmed:6,afterRecovery:16});
  await setup('overflow',[80,80],{n:2,chunk:1,rows:(_,item)=>({limit:item===iron?40:30})});
  const guard=await step();assert.equal(guard.calls.length,128);
  await verify('A07 shared 128 pushes',[0,32],[[40,30],[40,18]]);
  await step();await verify('A07 push budget restored',[0,0],[[40,60],[40,20]]);
}
async function online(id,enabled){
  const {update}=await host({action:'online',id,enabled});
  assert.equal(update.type,'CcUpdatedFactory');
  const event=await exchangeAcross(cc,editor,update);
  factory=applyDiffs(factory,event.diff);assert.deepEqual(factory,await snapshot());
  assert.equal(!!factory.missing[id],!enabled);
}
async function recovery(){
  await setup('overflow',[20,20],{n:2,enabled:false,limit:8});
  assert.equal((await step()).calls.length,0);assert.equal((await sample()).summary.state,'paused');
  assert.equal((await detail(iron)).members[0].reason,'paused');
  await change(dist({enabled:true}));
  await host({action:'fault',unreadable:src});assert.equal((await step()).calls.length,0);
  await host({action:'fault'});await online(target(0),false);
  await step();const missing=await detail(iron);
  assert.equal(missing.members[0].reason,'missing');
  await online(target(0),true);await step();
  await verify('paused, unreadable, detach, attach',[12,12],[[0,8],[8,0]]);
  await setup('overflow',[20,20],{n:2,limit:5,rows:(_,item)=>item===iron?{conditions:[{side:'target',itemId:coal,op:'ge',value:1}]}:{}});
  await step();await verify('condition closed',[20,15],[[0,5],[0,0]]);
  const check=(await detail(iron)).members[0];
  assert.equal(check.reason,'condition');assert.deepEqual(check.checks,[{index:1,value:0,result:'false'}]);
  await step();await verify('condition opens next step',[15,15],[[5,5],[0,0]]);
}
async function competition(){
  // Split four existing members between two groups in one transaction.
  // The high-priority group sees ten iron and gets six. With reserve two,
  // the low-priority group can take only two iron and four coal.
  await setup('overflow',[10,6],{n:4,rows:()=>({reserve:2})});
  const other='dist:fast';
  const fast={...factory.distributions[distributionId],members:['c','d'].map(member),limit:6};
  await change(batch([dist({members:['a','b'].map(member)}),edit('c',{priority:5}),edit('d',{priority:5}),
    {type:'DistributionAdd',distributionId:other,distribution:fast}]));
  await step();
  const summary=await inventory([[2,2],[2,4],[0,0],[6,0],[0,0]]);
  receipts(summary,6);receipts(await detail(iron),2);receipts(await detail(coal),4);
  receipts((await sample()).view.distributions[other],6);
  log('atomic split and priority competition',{first:[6,0],second:[2,4],left:[2,2]});
}
async function changes(){
  await setup('equal',[30,15]);
  for(const itemOrder of [undefined,[iron],[iron,iron],[iron,coal,'minecraft:gold_ingot']]){
    const bad=dist({itemOrder});if(!itemOrder)delete bad.distribution.itemOrder;
    await rollback(bad);
  }
  await rollback(batch([dist({limit:123}),edit('b',{itemRules:[rule(iron,{reserve:1}),rule(coal)]})]));
  await rollback(edit('a',{itemRules:false}));await rollback(edit('b',{itemRules:[rule(iron)]}));
  await rollback(dist({mode:'balance'}));
  const update=ids.slice(0,3).map(id=>edit(id,{itemRules:[rule(coal,{reserve:3,enabled:false}),rule(iron,{reserve:6,refillBelow:10,refillTo:12})]}));
  await change(batch([dist({mode:'balance',itemOrder:[coal,iron]}),...update]));
  await step();assert.equal((await detail(iron)).total,24);assert.equal((await detail(coal)).total,0);
  await inventory([[6,15],[12,0],[12,0],[0,0]]);
  await change({type:'PipeDel',pipeId:'a'});
  assert.deepEqual(factory.distributions[distributionId].members.map(m=>m.pipeId),['b','c']);
  receipts(await detail(iron),0);
  const result=await change({type:'PipeDel',pipeId:'b'});
  assert.deepEqual(result.dissolvedDistributionIds,[distributionId]);assert.deepEqual(factory.distributions,{});
  assert.deepEqual(factory.pipes.c.itemRules,update[2].edits.itemRules);
  assert.equal((await sample({itemDistributionId:distributionId})).raw.distributionDetails,undefined);
  await host({action:'add',...stock(src,[5,0])});await step();
  await inventory([[6,15],[12,0],[12,0],[5,0]]);
  await setup('equal',[6,6]);await host({action:'failSave'});
  const failed=await ask(batch([dist({limit:2}),edit('c',{limit:5})]),false);
  assert.match(failed.message,/save/i);assert.deepEqual(failed.diff??[],[]);
  assert.match((await ask(dist({enabled:false}),false)).message,/restart/i);
  assert.match((await ask({type:'FactoryGet',...caps},false)).message,/restart/i);
  // This controller locks even FactoryGet after save failure. Inspect active RAM
  // privately, not via an alternate editor or a retry of the rejected mutation.
  const state=await host({action:'inspect'});
  assert.deepEqual(decodeFactory({formatVersion:2,factory:state.factory}),factory);
  log('validation, atomic reserve+mode edit, prune, dissolve, independent recovery, save rollback');
}
async function bounds(){
  const order=[...items,...Array.from({length:14},(_,i)=>'lab:item_'+i)];
  await setup('equal',[64,64],{n:64,order});await step();
  const rows=await detail();assert.equal(rows.length,16);
  const row=await detail(iron);assert.equal(row.members.length,64);receipts(row,64);
  assert.ok(row.members.every(m=>m.total===1));
  for(const fields of [{distributionItemId:coal},{itemDistributionId:distributionId,itemPipeId:'a'}]){
    const bad={type:'MonitorGet',groupIds:[],...fields};
    assert.throws(()=>compactRequest(bad));await ask(bad,false);
  }
  log('bounded monitor',{rows:rows.length,members:row.members.length,available:row.available});
}
async function run(){
  assert.deepEqual(LOGISTICS_CAPABILITIES,caps);
  const relay=start(process.execPath,['--import','tsx','apps/server/src/index.ts'],{...process.env,HOST:'127.0.0.1',PORT:'3381'});
  const [ready]=await Promise.race([once(relay.stdout,'data'),once(relay,'exit')]);
  assert.match(String(ready),/^\[sigils-relay\] listening on 127\.0\.0\.1:3381\s*$/);
  driver=start('python',['-B','-X','utf8','lab/group-host.py']);
  lines=createInterface({input:driver.stdout})[Symbol.asyncIterator]();assert.equal((await lines.next()).value,'ready');
  const old={...caps};delete old.itemDistribution;
  for(const type of ['SessionCreate','SessionJoin','SessionRejoin','FactoryGet']){
    const ws=await connect(),closed=once(ws,'close');
    send(ws,{type,sessionId,v:2,reqId:'legacy',...old});assert.equal((await closed)[0],4009);
  }
  cc=await connect();const token=await hello(cc,'SessionCreate');
  editor=await connect();await hello(editor,'SessionJoin');await denied();
  await host({setup:{targets:2,stock:[]}});
  const stale=await host({request:{type:'FactoryGet',reqId:'old',v:2,...old}});assert.equal(stale.ok,false);
  factory=await snapshot();
  const previous=cc,closed=once(previous,'close');cc=await connect();
  await hello(cc,'SessionRejoin',{ccReconnectToken:token});await closed;await denied();
  assert.deepEqual(await snapshot(),factory);
  log('capability gate, correlated snapshot, rejoin',caps);
  await modes();await limits();await recovery();await competition();await changes();await bounds();
  log('M8.3 itemDistribution',{status:'PASS'});
}
try{
  await Promise.race([run(),new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('group-check timeout at request '+seq)),60000)})]);
}catch(e){log('M8.3 itemDistribution',{status:'FAIL',request:seq,error:e.stack??String(e)});process.exitCode=1}
finally{
  clearTimeout(timeout);
  for(const ws of peers)ws.terminate();
  await Promise.all(children.map(async child=>{
    if(child.exitCode!==null||child.signalCode!==null)return;
    const done=once(child,'close');child.kill();await done;
  }));
}

