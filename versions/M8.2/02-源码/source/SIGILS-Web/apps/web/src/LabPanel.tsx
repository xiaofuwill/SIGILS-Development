import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './labPanel.css';

const presets = {
  default: ['运行示例', 'A–D 按 2:2:1:1 分配。E–H 可 Ctrl 多选建组，记得启用这些管道。'],
  roundRobin: ['轮询', 'A–D 每轮 16 件，共 256 件。16 轮后各收 64 件。'],
  equal: ['平均', 'A–C 各收 33 件，余 1 件留在原料仓。点 +2 后各再收 1 件。'],
  weighted: ['比例', 'A–C 按 1:2:3，每轮 60 件，共 600 件。C 扩至 512 件，预期 100 / 200 / 300。'],
  balance: ['均衡', '起始 A 64/128、B 128/512、C 32/64，均可补货。B 满足率最低，先收 16 件。'],
  overflow: ['溢出', 'G 主仓余 13 件空间，共投 64 件。G 收 13 件，H 备仓收 51 件。'],
};
type Preset = keyof typeof presets;
const keys = Array.from('ABCDEFGH');
type Inventory = {count:number; capacity:number; rate:number};
type Target = Inventory & {name:string; online:boolean};
type Status = {preset:Preset; token:string; consuming:boolean; source:Inventory; targets:Record<string,Target>};
type Props = {endpoint:string; canWrite:boolean; onReset:()=>void};

function labURL(endpoint:string) {
  const match = /^ws:\/\/(127\.0\.0\.1|localhost):(3282|3283|3382)\/?$/.exec(endpoint);
  return match ? 'http://' + match[1] + ':' + match[2] + '/lab' : '';
}
async function request(url:string, signal:AbortSignal, body?:object, token=''):Promise<Status> {
  const response = await fetch(url, {
    signal, cache:'no-store', credentials:'omit', redirect:'error',
    ...(body ? {method:'POST',headers:{'Content-Type':'application/json','X-Sigils-Lab':token},body:JSON.stringify(body)} : {}),
  });
  if (response.status===429) throw Error('操作过快，请稍后再试。');
  if (!response.ok) throw Error('实验请求未完成，请检查连接和库存，再核对当前状态。');
  const data = await response.json();
  if (data.service!=='sigils-distribution-lab' || data.ok!==true || !data.token || !data.source ||
    !Object.prototype.hasOwnProperty.call(presets,data.preset) || !keys.every(k=>data.targets?.[k])) throw Error('不是分配实验服务。');
  return data;
}

// Uncontrolled input until submission: monitor refreshes never interrupt typing.
function Quantity({label,initial=0,add=false,apply}:{label:string;initial?:number;add?:boolean;apply:(value:number)=>void}) {
  return <form className="lab-quantity" onSubmit={e=>{
    e.preventDefault();
    const input=e.currentTarget.elements.namedItem('value') as HTMLInputElement;
    if (input.checkValidity()) apply(input.valueAsNumber);
  }}>
    <input name="value" aria-label={label} title={label} required type="number" defaultValue={initial}
      min={add?1:0} step="1" max={add?100000:1024}/>
    <button type="submit" aria-label={'应用'+label}>{add?'补料':'设置'}</button>
  </form>;
}

export function LabPanel(props:Props) {
  const url=labURL(props.endpoint);
  return url ? <Controls key={url} {...props} url={url}/> : null;
}

function Controls({url,canWrite,onReset}:Props & {url:string}) {
  const [state,setState]=useState<Status>();
  const [open,setOpen]=useState(false);
  const [busy,setBusy]=useState(false);
  const [issue,setIssue]=useState('');
  const [notice,setNotice]=useState('');
  const [next,setNext]=useState<Preset>('default');
  const dialog=useRef<HTMLDialogElement>(null);
  const writing=useRef(false);
  const version=useRef(0);
  useEffect(()=>{
    const reader=new AbortController();
    let timer:number;
    async function refresh() {
      const seq=version.current;
      if (!writing.current) {
        try {
          const data=await request(url,reader.signal);
          if (!reader.signal.aborted && seq===version.current) {setState(data);setIssue('');}
        } catch {
          if (!reader.signal.aborted && seq===version.current) setIssue('实验状态更新失败，正在重新读取…');
        }
      }
      if (open && !reader.signal.aborted) timer=window.setTimeout(refresh,1000);
    }
    void refresh();
    return ()=>{reader.abort();window.clearTimeout(timer)};
  },[url,open]);
  useEffect(()=>{if (open) dialog.current?.showModal()},[open]);
  if (!state) return null;
  const {targets,source,preset,consuming,token}=state;
  async function run(command:Record<string,unknown>,message:string) {
    if (!canWrite || writing.current || issue) return;
    if (command.action==='reset' && !window.confirm('切换或重置实验将丢弃本次工厂编辑、库存和统计，并刷新页面。确定继续？')) return;
    writing.current=true;
    version.current++;
    setBusy(true);setNotice('');
    const write=new AbortController();
    const timeout=window.setTimeout(()=>write.abort(),10000);
    try {
      const result=await request(url,write.signal,command,token);
      setState(result);setNotice(message);
      if (command.action==='reset') onReset();
    } catch (e) {
      setNotice(e instanceof Error && e.name==='Error' ? e.message : '操作结果未知；请核对状态，不会自动重发。');
    } finally {
      window.clearTimeout(timeout);
      writing.current=false;setBusy(false);
    }
  }
  const add=(amount:number)=>void run({action:'add',amount},'已补入 '+amount+' 件铁锭。');
  return <>
    <button className="lab-entry secondary-button" onClick={()=>{setNext(preset);setOpen(true)}} aria-haspopup="dialog">实验台</button>
    {open && createPortal(<dialog className="lab-panel" ref={dialog} aria-labelledby="lab-title"
      onClose={()=>setOpen(false)} onKeyDown={e=>e.stopPropagation()}>
      <header><strong id="lab-title">分配实验台</strong><span>LABX · 内存模拟</span>
        <button onClick={()=>dialog.current?.close()} aria-label="关闭实验台">关闭</button></header>
      <div className="lab-body">
        <fieldset disabled={!canWrite || busy || !!issue}>
          <div className="lab-line">
            <label>当前 · {presets[preset][0]}</label>
            <select aria-label="选择实验预设" value={next} onChange={e=>setNext(e.target.value as Preset)}>
              {Object.entries(presets).map(([id,[name]])=><option key={id} value={id}>{name}</option>)}
            </select>
            <button className="lab-reset" onClick={()=>void run({action:'reset',preset:next,confirm:true},'请刷新页面。')}>
              {next===preset?'重置实验':'切换实验'}</button>
          </div>
          <p>{presets[next][1]}{next!=='default' && ' 初始自动供料和消耗均停止。'}</p>
          <div className="lab-line"><b>原料仓 · 铁锭</b><strong>{source.count.toLocaleString()} 件</strong>
            <button onClick={()=>void run({action:'clear',target:'source'},'已清空原料仓。')}>清空原料仓</button></div>
          <div className="lab-line">{[1,2,100,600].map(n=><button key={n} onClick={()=>add(n)}>+{n}</button>)}
            <Quantity label="自定义补料件数" initial={64} add apply={add}/></div>
          <div className="lab-line">供料 · 件/秒
            <Quantity key={source.rate} label="自动供料速度" initial={source.rate}
              apply={rate=>void run({action:'supply',rate},'供料速度已设为 '+rate+' 件/秒。')}/>
            <button onClick={()=>void run({action:'supply',rate:0},'自动供料已停止。')}>停止供料</button>
            <button className="lab-consume" onClick={()=>void run({action:'consume',enabled:!consuming},consuming?'已停止消耗。':'已恢复消耗。')}>
              {consuming?'停止消耗':'恢复消耗'}</button></div>
          <div className="lab-scroll"><table><thead><tr><th>目标</th><th>库存 / 容量</th><th>消耗 · 件/秒</th><th>模拟操作</th></tr></thead>
            <tbody>{keys.map(key=>{
              const t=targets[key]!;
              return <tr key={key} className={t.online?'':'lab-offline'}>
                <th scope="row">{t.name}{!t.online && ' · 离线'}</th>
                <td><div className="lab-stock">{t.count} / {t.capacity}
                  <meter aria-label={key+' 库存'} min={0} max={t.capacity} value={t.count}/></div></td>
                <td><Quantity key={t.rate} initial={t.rate} label={key+' 消耗速度'}
                  apply={rate=>void run({action:'rate',target:key,rate},key+' 消耗已设为 '+rate+' 件/秒。')}/></td>
                <td><div className="lab-line">
                  <button aria-label={key+' 填满'} onClick={()=>void run({action:'fill',target:key},key+' 已填满。')}>填满</button>
                  <button aria-label={key+' 清空'} onClick={()=>void run({action:'clear',target:key},key+' 已清空。')}>清空</button>
                  <button aria-label={key+(t.online?' 离线':' 恢复')} onClick={()=>void run({action:'online',target:key,enabled:!t.online},key+(t.online?' 已离线。':' 已恢复。'))}>
                    {t.online?'离线':'恢复'}</button>
                </div></td>
              </tr>;
            })}</tbody>
          </table></div>
        </fieldset>
        <p>速率 0–1024 件/秒，补料 1–100000 件。离线时保留库存。要持续模拟满仓，请先停止消耗。</p>
      </div>
      <footer role="status">{issue || (!canWrite ? '当前只读，请先保存或放弃草稿并确认连接。' : busy ? '执行中…' : notice || '运输由 Lua 控制，关闭面板后继续运行。')}</footer>
    </dialog>,document.body)}
  </>;
}
