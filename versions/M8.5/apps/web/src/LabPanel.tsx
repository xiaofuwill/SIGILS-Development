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
const multiPresets = {
  r3line:['单管四轮 · A01','仅 A 启用。单步四次，A 的 minecraft:iron_ingot / minecraft:coal 依次为 12/20、36/28、60/32、64/32。'],
  r3equal:['平均','A–C 平分，每台各收 33 / 1，来源余 1 / 2。按顺序再投 2 / 1 后单步。'],
  r3weighted:['比例','A–C 按 1:2:3 分配，首轮分别收 100 / 10、200 / 20、300 / 30。'],
  r3roundRobin:['轮询','每项限 4。A 禁用 minecraft:iron_ingot，首轮 B 收 4 / 0，A 收 0 / 4。'],
  r3balance:['均衡','各补至 64。A 从 8 / 48 补至 24 / 48，B 从 48 / 8 补至 48 / 24。'],
  r3overflow:['溢出','首轮 A 拒收 minecraft:iron_ingot，B 接收 20 / 0，A 接收 0 / 11。下轮 A 恢复。'],
  r3limit:['共享限额','每管限 12，组限 30。首轮 A、B、C 分别收 12 / 0、3 / 9、0 / 6。'],
  r3fault:['回执故障','首轮 B 的 4 件回执丢失，A 确认 6 件后整组停止本轮。下轮恢复。库存变化不等于已确认实收。'],
};
const allPresets = {...presets,...multiPresets};
const iron='minecraft:iron_ingot', coal='minecraft:coal';
type Preset = keyof typeof presets;
type MultiPreset = keyof typeof multiPresets;
const isMulti=(preset:Preset|MultiPreset):preset is MultiPreset=>Object.prototype.hasOwnProperty.call(multiPresets,preset);
const keys = Array.from('ABCDEFGH');
type Inventory = {count:number; capacity:number; rate:number; items:Record<string,number>};
type Target = Inventory & {name:string; online:boolean};
type Status = {preset:Preset|MultiPreset; token:string; running:boolean; round:number; consuming:boolean; source:Inventory; targets:Record<string,Target>};
type Run = (command:Record<string,unknown>,message:string)=>Promise<void>;
type Props = {endpoint:string; canWrite:boolean; onReset:()=>void};

function labURL(endpoint:string) {
  const match = /^ws:\/\/(127\.0\.0\.1|localhost):(3284|3382)\/?$/.exec(endpoint);
  return match ? 'http://' + match[1] + ':' + match[2] + '/lab' : '';
}
async function request(url:string, signal:AbortSignal, body?:object, token=''):Promise<Status> {
  const response = await fetch(url, {
    signal, cache:'no-store', credentials:'omit', redirect:'error',
    ...(body ? {method:'POST',headers:{'Content-Type':'application/json','X-Sigils-Lab':token},body:JSON.stringify(body)} : {}),
  });
  if (response.status===429) throw Error('操作过快，请稍后再试。');
  if (response.status===409) {
    const result=await response.json();
    throw Error(result.error || '该操作不适用于当前预设，请核对库存。');
  }
  if (!response.ok) throw Error('实验请求未完成，请检查连接和库存，再核对当前状态。');
  const data = await response.json();
  if (data.service!=='sigils-distribution-lab' || data.ok!==true || !data.token || !data.source ||
    !Object.prototype.hasOwnProperty.call(allPresets,data.preset) || !keys.every(k=>data.targets?.[k]) ||
    typeof data.running!=='boolean' || !Number.isSafeInteger(data.round) || data.round<0 ||
    ![data.source,...keys.map(k=>data.targets[k])].every(t=>t.items && typeof t.items==='object' && !Array.isArray(t.items)))
    throw Error('不是分配实验服务。');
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
  const [expanded,setExpanded]=useState(false);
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
      if ((open || expanded) && !reader.signal.aborted) timer=window.setTimeout(refresh,1000);
    }
    void refresh();
    return ()=>{reader.abort();window.clearTimeout(timer)};
  },[url,open,expanded]);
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
  const add=(amount:number)=>void run({action:'add',amount},'已补入 '+amount+' 件 '+iron+'。');
  const disabled=!canWrite || busy || !!issue;
  const status=issue || (!canWrite ? '当前只读，请先保存或放弃草稿并确认连接。' : busy ? '执行中…' : notice);
  return <>
    {createPortal(<MultiLab state={state} expanded={expanded} toggle={()=>{setExpanded(!expanded);setNotice('')}}
      disabled={disabled} status={status} run={run}/>,document.body)}
    <button className="lab-entry secondary-button" onClick={()=>{setNext(isMulti(preset)?'default':preset);setNotice('');setOpen(true)}} aria-haspopup="dialog">实验台</button>
    {open && createPortal(<dialog className="lab-panel" ref={dialog} aria-labelledby="lab-title"
      onClose={()=>setOpen(false)} onKeyDown={e=>e.stopPropagation()}>
      <header><strong id="lab-title">分配实验台</strong><span>LABX · 内存模拟</span>
        <button onClick={()=>dialog.current?.close()} aria-label="关闭实验台">关闭</button></header>
      <div className="lab-body">
        <fieldset disabled={disabled}>
          <div className="lab-line">
            <label>当前 · {allPresets[preset][0]}</label>
            <select aria-label="选择实验预设" value={next} onChange={e=>setNext(e.target.value as Preset)}>
              {Object.entries(presets).map(([id,[name]])=><option key={id} value={id}>{name}</option>)}
            </select>
            <button className="lab-reset" onClick={()=>void run({action:'reset',preset:next,confirm:true},'请刷新页面。')}>
              {next===preset?'重置实验':'切换实验'}</button>
          </div>
          <p>{presets[next][1]}{next!=='default' && ' 初始自动供料和消耗均停止。'}</p>
          {isMulti(preset) ? <p>当前为多物品预设。请关闭此窗口，使用底部「多物品实验台」；或切换回上方单物品预设。</p> : <>
          <div className="lab-line"><b>原料仓 · {iron}</b><strong>{source.count.toLocaleString()} 件</strong>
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
          </>}
        </fieldset>
        {!isMulti(preset) && <p>速率 0–1024 件/秒，补料 1–100000 件。离线时保留库存。要持续模拟满仓，请先停止消耗。</p>}
      </div>
      <footer role="status">{status || '运输由 Lua 控制，关闭面板不改变运行状态。'}</footer>
    </dialog>,document.body)}
  </>;
}

function MultiLab({state,expanded,toggle,disabled,status,run}:{
  state:Status;expanded:boolean;toggle:()=>void;disabled:boolean;status:string;run:Run;
}) {
  const {preset,source,targets,running,round}=state;
  const active=isMulti(preset);
  const [next,setNext]=useState<MultiPreset>(active?preset:'r3line');
  const [target,setTarget]=useState('source');
  const [itemId,setItemId]=useState(iron);
  const [quantity,setQuantity]=useState('16');
  const amount=Number(quantity);
  const validAmount=Number.isInteger(amount) && amount>=1 && amount<=100000;
  const validItem=itemId.length<=256 && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(itemId);
  const locations=['source',...keys];
  // Status validation checks every location key before this component renders.
  const stock=(k:string)=>k==='source'?source:targets[k]!;
  const ids=Array.from(new Set([iron,coal,...locations.flatMap(k=>Object.keys(stock(k).items))]));
  const adjust=(action:'add'|'consume'|'clear')=>{
    const verb={add:'投料',consume:'消耗',clear:'清空'}[action];
    void run({action,target,itemId,...(action==='clear'?{}:{amount})},
      (target==='source'?'来源':target)+' 已'+verb+' '+itemId+(action==='clear'?'。':' × '+amount+'。'));
  };
  return <section className="lab-r3" aria-label="多物品模拟控制" onKeyDown={e=>{
    e.stopPropagation(); if (e.key==='Escape' && expanded) toggle();
  }}>
    <button className="lab-r3-toggle" aria-label="多物品实验台" aria-expanded={expanded} aria-controls="lab-r3-body"
      onClick={()=>{if(!expanded) setNext(active?preset:'r3line'); toggle()}}>多物品实验台 · {expanded?'收起':'展开'}</button>
    {expanded && <div id="lab-r3-body">
      <fieldset disabled={disabled}>
        <div className="lab-r3-line">
          <strong>当前 · {allPresets[preset][0]}</strong>
          <select aria-label="选择多物品预设" value={next} onChange={e=>setNext(e.target.value as MultiPreset)}>
            {Object.entries(multiPresets).map(([id,[name]])=><option key={id} value={id}>{name}</option>)}
          </select>
          <button className="lab-reset" onClick={()=>void run({action:'reset',preset:next,confirm:true},'正在刷新实验…')}>
            {next===preset?'重置实验':'切换实验'}</button>
          {active && <><span>第 {round} 轮 · {running?'运行中':'已暂停'}</span>
            <button disabled={running} onClick={()=>void run({action:'step'},'已执行一轮。')}>单步</button>
            <button disabled={running} onClick={()=>void run({action:'run'},'已连续运行，关闭网页不会暂停。')}>连续运行</button>
            <button disabled={!running} onClick={()=>void run({action:'pause'},'已暂停。')}>暂停</button></>}
        </div>
        <p>{next!==preset && '预览 · '}{multiPresets[next][1]}{next!=='r3line' && ' 数值顺序：minecraft:iron_ingot / minecraft:coal。'}</p>
        {active ? <>
          <div className="lab-r3-line lab-r3-stock">
            <select aria-label="库存位置" value={target} onChange={e=>setTarget(e.target.value)}>
              {locations.map(k=><option key={k} value={k}>{k==='source'?'来源':targets[k]!.name}</option>)}
            </select>
            <input aria-label="物品 ID" value={itemId} list="lab-r3-ids" maxLength={256} spellCheck={false}
              aria-invalid={!validItem} onChange={e=>setItemId(e.target.value)}/>
            <datalist id="lab-r3-ids">{ids.map(id=><option key={id} value={id}/>)}</datalist>
            <input aria-label="操作件数" type="number" value={quantity} min={1} step={1} max={100000}
              aria-invalid={!validAmount} onChange={e=>setQuantity(e.target.value)}/>
            <button disabled={!validItem || !validAmount} onClick={()=>adjust('add')}>投料</button>
            <button disabled={!validItem || !validAmount} onClick={()=>adjust('consume')}>消耗</button>
            <button disabled={!validItem} onClick={()=>adjust('clear')}>清空</button>
          </div>
          <p>{!validItem?'请输入完整的小写注册 ID，例如 minecraft:iron_ingot。':!validAmount?'请输入 1–100000 之间的整数。':
            '点库存数量选择位置和 ID。清空只影响所选 ID，手动改动不计入实收。离线保留库存。'}</p>
          <div className="lab-r3-table"><table>
            <thead><tr><th>位置</th>{ids.map(id=><th key={id}>{id}</th>)}<th>合计 / 容量</th><th>模拟操作</th></tr></thead>
            <tbody>{locations.map(k=>{
              const t=k==='source'?undefined:targets[k];
              const name=t?.name ?? '来源';
              return <tr key={k} className={t && !t.online?'lab-offline':''}>
                <th scope="row">{name}{t && !t.online && ' · 离线'}</th>
                {ids.map(id=><td key={id}><button aria-label={name+' '+id+' 库存 '+(stock(k).items[id]??0)}
                  aria-pressed={target===k && itemId===id} onClick={()=>{setTarget(k);setItemId(id)}}>{stock(k).items[id]??0}</button></td>)}
                <td>{stock(k).count} / {stock(k).capacity}</td>
                <td>{t && <button aria-label={k+(t.online?' 离线':' 恢复')}
                  onClick={()=>void run({action:'online',target:k,enabled:!t.online},k+(t.online?' 已离线。':' 已恢复。'))}>
                  {t.online?'离线':'恢复'}</button>}</td>
              </tr>;
            })}</tbody>
          </table></div>
        </> : <p>请先切换实验。切换后从第 0 轮暂停，不自动供料或消耗。</p>}
      </fieldset>
      <footer role="status">{status || 'LABX · 内存模拟 · 每轮 100 毫秒模拟时间，收起不改变运行状态。'}</footer>
    </div>}
  </section>;
}
