// Generate a standalone example with only the shared view and synthetic values.
import {readFileSync,writeFileSync} from 'node:fs';
import {factory,monitor} from './tests/fixture.mjs';
import {project,sample} from './src/bridge.mjs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
const read=name=>readFileSync(new URL('public/'+name,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const encode=obj=>JSON.stringify(obj).replaceAll('<','\\u003c');
export const demo=new URL('SIGILS-M10-离线体验.html',import.meta.url);
export function build(){
  const raw=factory(),graph=project(raw),ids=graph.groups.map(g=>g.id);
  const values=sample(monitor(raw,ids),graph,ids);
  const panel=read('index.html').match(/<section id="monitor" hidden>([\s\S]*?)<\/section>\s*<\/main>/)?.[1];
  if(!panel||!panel.includes('id="note"'))throw Error('需要同步只读视图');
  const mark='data:image/svg+xml;base64,'+Buffer.from(read('mark.svg')).toString('base64');
  const html=panel.replace('FACTORY &nbsp; / &nbsp; LIVE','FACTORY &nbsp; / &nbsp; DEMO').replace('断开连接','重置视图');
  const view=read('view.js').replaceAll('export function ','function ');
  return [
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data:; connect-src \'none\'; base-uri \'none\'; form-action \'none\'">',
    '<title>SIGILS · 工厂监控离线体验</title><link rel="icon" href="'+mark+'"><style>',read('styles.css'),
    '.tag{background:#2e261b;color:#ffca88;border-color:#674824}.demo{color:#ffca88;font-size:13px;margin:14px 0 8px}.demo strong{font-weight:640}.strip{margin-top:10px}',
    '</style></head><body><header><div class="bar"><div class="brand"><img src="'+mark+'" width="34" height="34" alt="">SIGILS<span>工厂监控</span></div><span class="tag">离线体验</span></div></header>',
    '<main><section id="monitor">'+html.replace('<div class="strip">','<p class="demo"><strong>模拟工厂</strong>　仅展示示例数据，未连接游戏或服务器。</p><div class="strip">')+'</section></main>',
    '<script>"use strict";',view,
    'const graph='+encode(graph)+',values='+encode(values)+';',
    'const screenView=mountView(()=>{},{demo:true});',
    'function reset(){screenView.clear(true);screenView.snapshot(graph);screenView.update(values)}',
    'document.getElementById("leave").onclick=reset;reset();',
    '</script></body></html>',''
  ].join('\n');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const html=build();writeFileSync(demo,html,'utf8');console.log('SIGILS offline demo',Buffer.byteLength(html),'bytes');
}
