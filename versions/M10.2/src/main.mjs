import {homedir} from 'node:os';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {launch} from './server.mjs';
import {localEditor} from './local.mjs';
import {Store} from './store.mjs';
process.umask(0o077);
const cfg=process.env;
const port=8390;
if(Boolean(cfg.M10_CERT)!==Boolean(cfg.M10_KEY))throw Error('需要同时配置站点证书和私钥');
const tls=cfg.M10_CERT?{cert:readFileSync(cfg.M10_CERT),key:readFileSync(cfg.M10_KEY)}:null;
const origin=(tls?'https':'http')+'://localhost:'+port;
const dir=join(cfg.LOCALAPPDATA||homedir(),'SIGILS-M10',tls?'tls':'local');
const action=process.argv[2]||'start';
if(action==='preview'&&(!process.stdin.isTTY||!process.stdout.isTTY))throw Error('预览入口需要本机交互终端');
if(action==='start'||action==='preview'){
  const app=await launch({port,dir,tls,open:localEditor});
  console.log('SIGILS · 只读预览   '+app.origin+'   仅本机');
  let closing=false;
  async function stop(){if(closing)return;closing=true;await app.close();process.exit(0)}
  for(const sig of ['SIGTERM','SIGINT'])process.once(sig,stop);
  if(action==='preview'){
    const {createInterface}=await import('node:readline');
    const {spawn}=await import('node:child_process');
    const terminal=createInterface({input:process.stdin,output:process.stdout});
    const menu=()=>console.log('输入 1 生成所有者邀请，2 查看设备，0 停止预览。');
    console.log('首次使用请选择 1，然后在网页点“首次使用 · 绑定设备”。请勿把邀请发给其他人。');
    menu();
    terminal.on('line',line=>{
      switch(line.trim()){
        case '0':return terminal.close();
        case '1':console.log('一次性所有者邀请，10 分钟内有效。\n'+app.store.issue('owner'));break;
        case '2':console.table(app.store.list());break;
      }
      menu();
    });
    terminal.once('close',stop);
    if(process.platform==='win32'){
      const ui=spawn('rundll32.exe',['url.dll,FileProtocolHandler',app.origin],{stdio:'ignore',windowsHide:true});
      ui.on('error',()=>console.log('请在本机浏览器中打开上面的地址。'));ui.unref();
    }
  }
}else{
  if(!process.stdout.isTTY)throw Error('设备操作仅限本机交互终端');
  const s=new Store(dir,origin);
  try{
    if(action==='owner')console.log('在 '+origin+' 打开绑定设备，邀请仅可用一次，十分钟内有效。请勿向他人提供。\n'+s.issue('owner'));
    else if(action==='list')console.table(s.list());
    else if(action==='revoke'&&process.argv[3])console.log(s.remove(process.argv[3])?'已撤销设备':'未找到该设备');
    else throw Error('用法：node src/main.mjs [start|preview|owner|list|revoke 设备编号]');
  }finally{s.close()}
}
