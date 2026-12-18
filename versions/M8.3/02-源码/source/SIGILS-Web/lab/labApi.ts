import {randomBytes} from 'node:crypto';
import type {IncomingMessage, ServerResponse} from 'node:http';

const presets = ['default','roundRobin','equal','weighted','balance','overflow',
  'r3line','r3equal','r3weighted','r3roundRobin','r3balance','r3overflow','r3limit','r3fault'];
export function localHost(host:string|undefined, port:number) {
  return host === '127.0.0.1:' + port || host === 'localhost:' + port;
}
export function localOrigin(origin:string|undefined, port:number) {
  const ui = port === 3284 ? 8284 : port === 3382 ? 18280 : undefined;
  if (!ui) return false;
  return origin === 'http://127.0.0.1:' + ui || origin === 'http://localhost:' + ui;
}

// Strict, flat commands. No file paths, factory writes, raw peripheral IDs,
// expressions, caller-controlled request IDs or scripts cross this channel.
function valid(q:Record<string,unknown>) {
  if (!q || typeof q !== 'object' || Array.isArray(q)) return false;
  const keys = (...names:string[]) => Object.keys(q).length === names.length+1 &&
    names.every(name=>Object.hasOwn(q,name));
  const target = typeof q.target === 'string' && /^[A-H]$/.test(q.target);
  const rate = typeof q.rate === 'number' && Number.isInteger(q.rate) && q.rate>=0 && q.rate<=1024;
  const amount = typeof q.amount === 'number' && Number.isInteger(q.amount) && q.amount>=1 && q.amount<=100000;
  if (Object.hasOwn(q,'itemId')) {
    if (!(target || q.target==='source') || typeof q.itemId!=='string' || q.itemId.length>256 ||
        !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(q.itemId)) return false;
    if (q.action==='clear') return keys('target','itemId');
    return (q.action==='add' || q.action==='consume') && keys('target','itemId','amount') && amount;
  }
  switch (q.action) {
    case 'step': case 'run': case 'pause': return keys();
    case 'reset': return keys('preset','confirm') && q.confirm === true &&
      typeof q.preset === 'string' && presets.includes(q.preset);
    case 'add': return keys('amount') && amount;
    case 'supply': return keys('rate') && rate;
    case 'consume': return keys('enabled') && typeof q.enabled === 'boolean';
    case 'online': return keys('target','enabled') && target && typeof q.enabled === 'boolean';
    case 'rate': return keys('target','rate') && target && rate;
    case 'fill': return keys('target') && target;
    case 'clear': return keys('target') && (target || q.target === 'source');
    default: return false;
  }
}

type Execute = (request:Record<string,unknown>, done:(result:Record<string,unknown>)=>void)=>boolean;
const secret = () => randomBytes(24).toString('hex');
export function labApi(port:number, execute:Execute) {
  let token = secret(), lastReset = -Infinity;
  const recent:number[] = [];
  return (req:IncomingMessage,res:ServerResponse) => {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Vary','Origin');
    res.setHeader('Content-Type','application/json; charset=utf-8');
    res.setHeader('X-Content-Type-Options','nosniff');
    const reply = (status:number, body:unknown={ok:false}) => {
      res.writeHead(status);
      res.end(JSON.stringify(body));
    };
    const origin = req.headers.origin;
    if (!origin || !localOrigin(origin,port) || !localHost(req.headers.host,port)) return reply(403);
    res.setHeader('Access-Control-Allow-Origin',origin);
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods','GET, POST');
      res.setHeader('Access-Control-Allow-Headers','Content-Type, X-Sigils-Lab');
      res.setHeader('Access-Control-Max-Age','300');
      return reply(204);
    }
    if (req.method !== 'POST' && req.method !== 'GET') return reply(405);
    const size = Number(req.headers['content-length'] || 0);
    if (req.headers['transfer-encoding'] || !Number.isInteger(size) || size>512 ||
        (req.method === 'GET' && size!==0)) return reply(413);
    if (req.method === 'POST') {
      if (req.headers['x-sigils-lab'] !== token) return reply(403);
      if (req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json') return reply(415);
    }
    let text = '';
    req.setTimeout(4000,()=>req.destroy());
    req.on('error',()=>res.destroy());
    req.setEncoding('utf8');
    req.on('data',chunk=>{text+=chunk});
    req.on('end',()=>{
      let q:Record<string,unknown> = {action:'status'};
      if (req.method === 'POST') {
        if (req.headers['x-sigils-lab'] !== token) return reply(403);
        try { q=JSON.parse(text); } catch {return reply(400)}
        if (!valid(q)) return reply(400);
      }
      const now = performance.now();
      while (recent.length && recent[0]!<=now-1000) recent.shift();
      if (recent.length>=20 || (q.action==='reset' && now-lastReset<500)) return reply(429);
      recent.push(now);
      if (!execute(q,result=>{
        if (result.ok!==true) return reply(409,{ok:false,error:result.error});
        if (q.action==='reset') token=secret();
        reply(200,{...result,service:'sigils-distribution-lab',token});
      })) return reply(503);
      if (q.action==='reset') lastReset=now;
    });
  };
}
