import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "reactflow/dist/style.css";
import "./style.css";
import './integrated.css';
import './polish.css';
import './guides.css';
import './fonts.css';

// Opt-in, local-only frame gaps. Do not count time with a hidden tab.
if (new URLSearchParams(location.search).get('timing') === '1') {
  const report = document.createElement('output');
  report.setAttribute('aria-label','画布帧间隔');
  report.style.cssText='position:fixed;bottom:3px;right:4px;z-index:9999;background:#171717;color:#fff;font:12px monospace;pointer-events:none';
  document.body.append(report);
  const keys = document.createElement('output');
  keys.style.cssText = report.style.cssText+';bottom:24px';
  document.body.append(keys);
  let generation=0;
  const samples:string[]=[];
  document.addEventListener('visibilitychange',()=>{generation++;samples.length=0;keys.textContent='';});
  window.addEventListener('keydown', e=>{
    const all=e.ctrlKey && e.key.toLowerCase()==='a';
    if ((!all && e.key!=='Escape') || !e.isTrusted || e.repeat || document.hidden ||
        (e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable]')) return;
    const count=document.querySelectorAll('.react-flow__node-machine').length;
    if(count<200 || !!document.querySelector('.multi-count')===all) return;
    const started=performance.now(), token=++generation;
    function frame(){
      if(token!==generation || document.hidden || performance.now()-started>3000) return;
      const n=document.querySelector('.multi-count');
      const painted=document.querySelectorAll('.react-flow__node-machine.selected').length;
      if((all ? n?.textContent?.includes(String(count)) && painted===count : !n && !painted)) {
        requestAnimationFrame(()=>{
          if(token!==generation || document.hidden) return;
          samples.push((all?'A':'E')+Math.round(performance.now()-started));
          if(samples.length>12)samples.shift();
          keys.textContent='选择绘制近似 ms '+samples.join(' ');
        });
      } else requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  },true);
  let prev = 0, start = 0;
  const gaps: number[] = [];
  document.addEventListener('visibilitychange', () => {
    prev = start = gaps.length = 0;
    report.textContent = document.hidden ? '采样已暂停' : '';
  });
  function measure(t:number) {
    if (!document.hidden) {
      if (prev) gaps.push(t-prev); else start=t;
      prev=t;
      if (t-start>=5000 && gaps.length) {
        const chips=document.querySelectorAll('.group-slot').length;
        gaps.sort((a,b)=>a-b);
        const p95=gaps[Math.ceil(gaps.length*.95)-1]!;
        report.textContent='帧采样 '+Math.round(t-start)+'ms · '+gaps.length+' 帧 · P95 '+p95.toFixed(1)+'ms · >50ms '+gaps.filter(n=>n>50).length+' · 槽格 '+chips;
        gaps.length=0; start=t;
      }
    }
    requestAnimationFrame(measure);
  }
  requestAnimationFrame(measure);
}

async function mount(){
  if(import.meta.env.VITE_SIGILS_PREVIEW==='true'){
    document.title='SIGILS · M8.6 整合预览';
    const {install}=await import('./simulation');
    const query=new URLSearchParams(location.search);
    await install(query.has('atlas')||query.has('stress'));
  }
  ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode><App /></React.StrictMode>,
);
}
void mount().catch(()=>{document.getElementById('root')!.textContent=import.meta.env.VITE_SIGILS_PREVIEW==='true'?'预览数据加载失败，请检查本地预览服务。':'编辑器未能启动，请重新加载网页。';});
