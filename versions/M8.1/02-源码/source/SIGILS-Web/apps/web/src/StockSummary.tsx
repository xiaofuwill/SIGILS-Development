import { createContext, useCallback, useContext } from 'react';
import { useStore, type Node, type ReactFlowState } from 'reactflow';
import type { StockSample } from './monitor';

export const StockMode = createContext(false);
export const Stocks = createContext<{ groups: Record<string, StockSample>; refresh: (id:string) => void }>({ groups: {}, refresh: () => {} });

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

// Display aliases only. Counts are keyed by the unmodified registry ID, also in the tooltip.
const common:Record<string,string>={
  'minecraft:iron_ingot':'铁锭','minecraft:gold_ingot':'金锭','minecraft:copper_ingot':'铜锭',
  'minecraft:iron_ore':'铁矿石','minecraft:gold_ore':'金矿石','minecraft:copper_ore':'铜矿石',
  'minecraft:raw_iron':'粗铁','minecraft:raw_gold':'粗金','minecraft:raw_copper':'粗铜',
  'minecraft:coal':'煤炭','minecraft:charcoal':'木炭','minecraft:redstone':'红石粉',
  'minecraft:diamond':'钻石','minecraft:emerald':'绿宝石','minecraft:cobblestone':'圆石',
  'create:item_vault':'物品保险库','create:creative_crate':'创造板条箱','create:brass_ingot':'黄铜锭',
  'create:zinc_ingot':'锌锭','create:andesite_alloy':'安山合金',
};
const format = new Intl.NumberFormat('en-US');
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
    <div className="fluid-amount">{format.format(total)}{capacity?' / '+format.format(capacity):''} mB</div>
  </div>;
}
export function StockSummary({id, missing}: {id:string; missing:boolean}) {
  const { groups, refresh } = useContext(Stocks);
  const sample = groups[id];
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
        <span className="stock-name" title={name}>{Object.prototype.hasOwnProperty.call(common,name) ? common[name] : name}</span>
        <span className="stock-count" title={format.format(count)}>{format.format(count)}</span>
      </div>)}
      {sample.other > 0 && <div className="stock-other">其他 {format.format(sample.other)} 种</div>}
      {!sample.items.length && !sample.other && <div className="stock-note">空容器</div>}
    </> : <div className="stock-note">{state === 'manual' ? '需手动刷新' : state === 'missing' ? '外设缺失' : state === 'unavailable' ? '库存不可用' : '无数据'}</div>}
  </div>;
}
