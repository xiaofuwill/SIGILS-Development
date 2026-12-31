import {createServer as http} from 'node:http';
import {createServer as https} from 'node:https';
import {readFileSync} from 'node:fs';
import {WebSocketServer} from 'ws';
import {Store,digest} from './store.mjs';
import {Passkeys,Quota,need} from './auth.mjs';
import {attach} from './bridge.mjs';

const assets=new Map(Object.entries({'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/view.js':['view.js','text/javascript'],'/styles.css':['styles.css','text/css'],'/mark.svg':['mark.svg','image/svg+xml']}).map(([key,[file,mime]])=>[key,[readFileSync(new URL('../public/'+file,import.meta.url)),mime]]));
async function json(req){
  need(req.headers['content-type']?.split(';')[0]==='application/json',415);
  const parts=[];let size=0;
  for await(const chunk of req){size+=chunk.length;need(size<=32768,413);parts.push(chunk)}
  const v=JSON.parse(Buffer.concat(parts).toString());need(v&&typeof v==='object'&&!Array.isArray(v),400);return v;
}
export async function launch({dir,port=8390,tls,open,interval=2500,gateway}){
  // Use one configured origin, independent of any forwarding headers.
  if(typeof open!=='function')throw Error('缺少上游连接器');
  if(gateway&&(tls||!gateway.socket?.startsWith('/')||!['https://viewer.example.test:18453'].includes(gateway.origin)))throw Error('无效网关');
  const httpsOnly=Boolean(tls||gateway);
  const draining=()=>gateway?.draining?.()===true;
  let origin,wsOrigin,host,store,auth;
  const secure=httpsOnly?'Secure; ':'';
  const prefix=httpsOnly?'__Host-sigils10-':'local-sigils10-';
  const cookie=(name,value,age)=>prefix+name+'='+value+'; Path=/; HttpOnly; '+secure+'SameSite=Strict; Max-Age='+age;
  const read=(req,name)=>{const tag=prefix+name+'=';return String(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(tag))?.slice(tag.length)||''};
  const principal=req=>digest(read(req,'session'));
  const limit=new Quota(),live=new Map();
  const revoke=()=>{for(const [ws,c] of live)if(!store.current(c.hash))c.finish(4001)};
  const wss=new WebSocketServer({noServer:true,maxPayload:4096,perMessageDeflate:false});
  async function serve(req,res){
    const reply=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data))};
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), publickey-credentials-get=(self), publickey-credentials-create=(self)');
    res.setHeader('Content-Security-Policy',"default-src 'self'; connect-src 'self' "+wsOrigin+"; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    try{
      need(req.headers.host===host&&(!req.headers.origin||req.headers.origin===origin));
      const path=req.url;
      if(req.method==='GET'&&assets.has(path)){
        const [bytes,mime]=assets.get(path);res.writeHead(200,{'Content-Type':mime+'; charset=utf-8'});return res.end(bytes);
      }
      const hash=principal(req),user=store.current(hash);
      if(req.method==='GET'&&path==='/api/me')return reply(200,user?{role:user.role,label:user.label,readOnly:true}:{role:null});
      if(req.method==='GET'&&path==='/api/devices'){
        need(user?.role==='owner');return reply(200,store.list().map(v=>({...v,current:v.handle===user.handle})));
      }
      need(req.method==='POST',404);need(req.headers.origin===origin);
      if(draining())return reply(503,{ok:false});
      const body=await json(req),match=/^\/api\/(enroll|login)\/(options|verify)$/.exec(path);
      if(match){
        need(limit.take('passkey:'+req.socket.remoteAddress,36),429);
        const [,mode,step]=match;
        if(step==='options'){
          const {options,key}=await auth.options(mode,body);res.setHeader('Set-Cookie',cookie('challenge',key,100));return reply(200,options);
        }
        const token=await auth.verify(mode,read(req,'challenge'),body);
        if(user){store.end(hash);revoke()}
        res.setHeader('Set-Cookie',[cookie('challenge','',0),cookie('session',token,28800)]);return reply(200,{ok:true});
      }
      if(path==='/api/logout'){
        store.end(hash);res.setHeader('Set-Cookie',[cookie('session','',0),cookie('challenge','',0)]);revoke();return reply(200,{ok:true});
      }
      need(store.current(hash)?.role==='owner');
      if(path==='/api/invite'){need(limit.take('issue:'+hash,5),429);return reply(200,{invite:store.issue('viewer')})}
      if(path==='/api/revoke'){
        need(typeof body.handle==='string'&&body.handle!==user.handle);need(store.remove(body.handle),404);revoke();return reply(200,{ok:true});
      }
      reply(404,{ok:false});
    }catch(e){if(!res.headersSent)reply(e.status||403,{ok:false})}
  }
  const server=tls?https({...tls,minVersion:'TLSv1.2'},serve):http(serve);
  server.headersTimeout=10000;server.requestTimeout=15000;server.maxConnections=60;
  server.on('upgrade',(req,socket,head)=>{
    socket.on('error',()=>socket.destroy());
    if(draining())return socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
    const hash=principal(req),u=store.current(hash);
    if(req.headers.host!==host||req.headers.origin!==origin||req.url!=='/v2'||!u||live.size>=(gateway?3:12)||!limit.take('connect:'+u.handle,18))return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    wss.handleUpgrade(req,socket,head,ws=>{
      const finish=attach(ws,{open,interval,authorized:()=>!!store.current(hash),allowJoin:()=>limit.take('join:'+u.handle,6)&&limit.take('joins',25)});
      live.set(ws,{hash,finish});ws.on('close',()=>live.delete(ws));
    });
  });
  await new Promise((yes,no)=>{
    server.once('error',no);
    if(gateway)server.listen(gateway.socket,yes);else server.listen(port,'127.0.0.1',yes);
  });
  origin=gateway?.origin??((tls?'https://':'http://')+'localhost:'+server.address().port);
  host=new URL(origin).host;wsOrigin=origin.replace(/^http/,'ws');
  try{store=new Store(dir,origin);auth=new Passkeys(store,origin)}catch(err){server.close();throw err}
  const sweep=setInterval(()=>{store.sweep();auth.clean();limit.clean();revoke()},2000);
  return {origin,store,connections:()=>live.size,async close(){
    clearInterval(sweep);for(const [ws,c] of live){c.finish(1001);ws.terminate()}
    wss.close();const closed=new Promise(resolve=>server.close(resolve));server.closeAllConnections();await closed;store.close();
  }};
}
