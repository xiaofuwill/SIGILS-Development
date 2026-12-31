import { createContext, useCallback, useContext, type ReactNode } from 'react';
import {monitorRows} from './monitorRows';
import { useStore, type Node, type ReactFlowState } from 'reactflow';
import type { StockSample } from './monitor';

export const StockMode = createContext(false);
export const StockRows=monitorRows<StockSample>();
const Refresh=createContext<(id:string)=>void>(()=>{});
export const Stocks={Provider({value,children}:{value:{groups:Record<string,StockSample>;refresh:(id:string)=>void};children:ReactNode}){
  return <Refresh.Provider value={value.refresh}><StockRows.Provider value={value.groups}>{children}</StockRows.Provider></Refresh.Provider>;
}};

// React Flow's measured positions include the machine origin, even during a drag.
export function visibleStockIds(nodes: Iterable<Node>, [tx,ty,zoom]: [number,number,number], width:number, height:number) {
  const ids: string[] = [];
  if (!width || !height) return ids;
  for (const n of nodes) {
    if (n.type !== 'group' || n.hidden || n.data.collapsed || !n.positionAbsolute) continue;
    if (!n.width || !n.height) continue;
    const x = n.positionAbsolute.x * zoom + tx, y = n.positionAbsolute.y * zoom + ty;
    if (x < width && y < height && x + n.width * zoom > 0 && y + n.height * zoom > 0) ids.push(n.id);
  }
  return ids;
}

// Do not re-render the editor for every pan pixel or unrelated store mutation.
export function useStockIds(enabled: boolean) {
  return useStore(useCallback((s: ReactFlowState) => enabled
    ? visibleStockIds(s.nodeInternals.values(), s.transform, s.width, s.height) : [], [enabled]),
    (a,b) => a.length === b.length && a.every((id,i) => b[i] === id));
}

// Keep registry IDs verbatim until a common item catalogue exists.
const format = new Intl.NumberFormat('en-US');
// Keep the precise reading in the inspector and accessible text on the canvas.
export function stockNumber(value:number) {
  if(value<100000)return format.format(value);
  const power=value>=1e12?12:value>=1e8?8:4;
  const unit=power===12?'万亿':power===8?'亿':'万';
  const n=value/10**power;
  const digits=n>=100?0:1;
  const rounded=Number(n.toFixed(digits));
  if(rounded>=10000&&power<12)return '≈1'+(power===4?'亿':'万亿');
  return (rounded===n?'':'≈')+rounded+unit;
}
export function StockDetail({sample}:{sample:StockSample|undefined}) {
  if(sample?.state!=='ok')return null;
  return <section className="stock-detail" aria-label="完整库存读数">
    {sample.items.map(({name,count},i)=><div key={i}><code>{name}</code><b>{format.format(count)} {sample.fluid?'mB':'件'}</b></div>)}
    {sample.fluid&&<div>合计 {format.format(sample.total??0)}{sample.capacity?' / '+format.format(sample.capacity):''} mB</div>}
    {sample.other>0&&<div>另有 {format.format(sample.other)} 种</div>}
  </section>;
}
const fluids:Record<string,string>={'minecraft:water':'水','minecraft:lava':'熔岩','create:honey':'蜂蜜','create:chocolate':'巧克力','minecraft:milk':'牛奶','forge:milk':'牛奶'};
function FluidMeter({sample}:{sample:StockSample}) {
  const {items,other,capacity,total=0}=sample;
  const label=(name:string)=>Object.prototype.hasOwnProperty.call(fluids,name)?fluids[name]:name;
  const kinds=items.length+other;
  const name=items[0]?.name ?? '';
  const title=items.map(i=>label(i.name)+' · '+i.name+'  '+format.format(i.count)+' mB').join('\n')
    +(other?'\n其他 '+other+' 种':'')+'\n'+(capacity?'总容量 '+format.format(capacity)+' mB':'容量未知');
  const pct=capacity?total/capacity*100:undefined;
  const percent=pct===undefined?'':pct>0&&pct<0.1?'<0.1%':pct<100&&pct>99.9?'>99.9%':Number(pct.toFixed(1))+'%';
  return <div className="fluid-summary" title={title.trim()}>
    <div className="fluid-line"><span>{kinds ? label(name) : '空罐'}{kinds>1?' 等 '+kinds+' 种':''}</span>
      <b>{capacity?percent:'容量未知'}</b></div>
    {capacity ? <div className="fluid-track" role="progressbar" aria-label="液体库存" aria-valuenow={total} aria-valuemin={0} aria-valuemax={capacity} aria-valuetext={format.format(total)+' mB / '+format.format(capacity)+' mB'}>
      <div className="fluid-fill" style={{width:pct+'%'}} />
    </div> : <div className="fluid-track unknown-capacity" aria-hidden="true"/>}
    <div className="fluid-amount" title={format.format(total)+(capacity?' / '+format.format(capacity):'')+' mB'}>{stockNumber(total)}{capacity?' / '+stockNumber(capacity):''} mB</div>
  </div>;
}
export function StockSummary({id, missing}: {id:string; missing:boolean}) {
  const refresh=useContext(Refresh);
  const sample=StockRows.useRow(id);
  const state = missing ? 'missing' : sample?.state ?? 'unknown';
  // A successful explicit read replaces the manual prompt, not its refresh action.
  const manual = sample?.manual;
  if(state==='ok' && sample?.fluid)return <FluidMeter sample={sample}/>;
  return <div className="stock-summary" data-state={state}>
    {(state === 'manual' || (state === 'ok' && manual)) &&
      <button type="button" className="stock-refresh nodrag nopan" title="手动刷新库存"
        onClick={event => {event.stopPropagation(); refresh(id);}}>刷新</button>}
    {state === 'ok' && sample ? <>
      {sample.items.slice(0,3).map(({name,count},i) => <div className="stock-row" key={i}>
        <span className="stock-name" title={name}>{name.startsWith('minecraft:') ? name.slice(10) : name}</span>
        <span className="stock-count" title={format.format(count)} aria-label={format.format(count)+' 件'}>
          {count<100000?format.format(count):<><span className="stock-exact">{format.format(count)}</span><span className="stock-short">{stockNumber(count)}</span></>}
        </span>
      </div>)}
      {sample.other > 0 && <div className="stock-other">其他 {format.format(sample.other)} 种</div>}
      {!sample.items.length && !sample.other && <div className="stock-note">空容器</div>}
    </> : <div className="stock-note">{state === 'manual' ? '需手动刷新' : state === 'missing' ? '外设缺失' : state === 'unavailable' ? '库存不可用' : '无数据'}</div>}
  </div>;
}
