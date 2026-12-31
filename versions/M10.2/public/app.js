import {mountView,node} from './view.js';
const $=id=>document.getElementById(id);
const panels=['sign','enroll','pair','working','monitor'];
let user,ws,watch='',queued='',watchTimer;
const view=mountView(watchGroups);
function show(id,error=''){
  $('gate').hidden=id==='monitor';for(const p of panels)$(p).hidden=p!==id;
  $('state').textContent=id==='monitor'?'只读在线':user?'已登录':'只读';
  $('error').textContent=error;$('error').hidden=!error;$('account').hidden=!user;
  $('cancel').hidden=!ws;
}
async function api(path,body){
  const res=await fetch('/api/'+path,{cache:'no-store',signal:AbortSignal.timeout(12000),...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
  if(!res.ok)throw Error(res.status===429?'操作较频繁，请稍后再试。':'操作未完成，请重新核对设备权限或邀请凭据。');
  return res.json();
}
async function refresh(msg=''){
  try{const me=await api('me');user=me.role?me:null;show(user?'pair':'sign',msg)}catch{user=null;show('sign','服务暂不可用，请稍后刷新。')}
}
async function passkey(mode){
  const form=mode==='enroll';const invite=$('invite').value.trim();$('invite').value='';$('step').textContent='请在设备上确认通行密钥。';show('working');
  try{
    if(!window.PublicKeyCredential?.parseCreationOptionsFromJSON||!window.PublicKeyCredential?.parseRequestOptionsFromJSON)throw Error('请使用支持通行密钥的新版本浏览器。');
    const options=await api(mode+'/options',form?{invite,label:$('label').value}:{});
    const credential=form?await navigator.credentials.create({publicKey:PublicKeyCredential.parseCreationOptionsFromJSON(options)}):await navigator.credentials.get({publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(options)});
    await api(mode+'/verify',credential.toJSON());$('label').value='';await refresh();
  }catch(err){show(form?'enroll':'sign',err.name==='Error'?err.message:'未能完成通行密钥验证，请重试。')}
}
$('bind').onclick=()=>show('enroll');$('back').onclick=()=>{$('invite').value='';show('sign')};
$('login').onclick=()=>passkey('login');$('enroll').onsubmit=e=>{e.preventDefault();passkey('enroll')};
function clearGraph(resetTab=false){
  clearTimeout(watchTimer);queued=watch='';view.clear(resetTab);
}
function disconnect(reason=''){
  const old=ws;ws=null;if(old&&old.readyState<2)old.close(1000);
  clearGraph();$('code').value='';show(user?'pair':'sign',reason);
}
const reasons={4000:'本次配对已结束，请在主控重新开启。',4001:'设备授权已结束，请重新登录。',4004:'配对未成功，请核对四位字母或先断开桌面编辑器。',4010:'采样中断，请重新配对。',4029:'配对过于频繁，请稍后再试。'};
$('pair').onsubmit=e=>{
  e.preventDefault();const code=$('code').value.trim().toUpperCase();$('code').value='';if(!/^[A-Z]{4}$/.test(code)||ws)return;
  clearGraph(true);const socket=ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/v2');
  $('step').textContent='等待游戏主控响应…';show('working');
  socket.onopen=()=>{if(socket===ws)socket.send(JSON.stringify({op:'join',code}))};
  socket.onmessage=e=>{
    if(socket!==ws)return;
    try{
      const m=JSON.parse(e.data);
      if(m.type==='sync'){clearGraph();$('step').textContent='正在同步工厂…';show('working');return}
      if(m.type==='snapshot'){
        show('monitor');view.snapshot(m.graph);return;
      }
      if(m.type==='sample'&&view.update(m))return;
      throw Error();
    }catch{disconnect('数据暂时无法显示，请重新配对。')}
  };
  socket.onclose=e=>{if(ws!==socket)return;const reason=reasons[e.code]||'连接已断开，请检查游戏主控和中继连接。';disconnect(reason);if(e.code===4001||e.code===1006){$('settings').close();refresh(reason)}};
};
$('cancel').onclick=$('leave').onclick=()=>disconnect();
function watchGroups(ids){
  const key=JSON.stringify(ids);if(queued===key)return;
  clearTimeout(watchTimer);queued=key;
  if(key===watch)return;
  const socket=ws;
  watchTimer=setTimeout(()=>{
    if(socket!==ws||socket?.readyState!==1||queued!==key)return;
    watch=key;socket.send(JSON.stringify({op:'watch',groups:ids}));
  },180);
}
async function devices(){
  $('devices').replaceChildren();$('owner').hidden=user?.role!=='owner';if($('owner').hidden)return;
  for(const d of await api('devices')){
    const row=node('div',null,'device');row.append(node('span',d.label+' · '+(d.role==='owner'?'所有者':'只读')+(d.current?' · 本机':'')));
    if(!d.current){const b=node('button','撤销','quiet');b.onclick=async()=>{if(!confirm('撤销这台设备的登录权限？'))return;try{await api('revoke',{handle:d.handle});await devices()}catch{managementError()}};row.append(b)}$('devices').append(row);
  }
}
function managementError(){$('failure').textContent='操作未完成，请检查设备授权。'}
$('account').onclick=async()=>{
  $('failure').textContent='';$('self').textContent=user.label+' · 工厂只读';$('settings').showModal();try{await devices()}catch{managementError()}
};
$('done').onclick=()=>$('settings').close();
$('settings').onclose=()=>{$('gift').hidden=true;$('giftcode').value='';$('copy').textContent='复制邀请凭据';$('devices').replaceChildren();$('self').textContent='';$('failure').textContent=''};
$('issue').onclick=async()=>{try{const result=await api('invite',{});if(!$('settings').open)return;$('giftcode').value=result.invite;$('gift').hidden=false;$('copy').textContent='复制邀请凭据'}catch{managementError()}};
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText($('giftcode').value);$('copy').textContent='已复制'}catch{managementError()}};
$('logout').onclick=async()=>{disconnect();try{await api('logout',{});$('settings').close();user=null;show('sign')}catch{managementError()}};
window.addEventListener('pagehide',()=>{disconnect();$('settings').close();$('invite').value=''});
window.addEventListener('pageshow',e=>{if(e.persisted)refresh()});
refresh();
