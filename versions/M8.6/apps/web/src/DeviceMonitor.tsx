import { DEVICE_PAGE_SIZE, type DevicePage } from '../../../packages/protocol/src/index';

type Props = {page?:DevicePage; offset?:number; select:(offset?:number)=>void; stale:boolean};
export function DeviceMonitor({page,offset,select,stale}:Props) {
  if (offset === undefined) return <button className="wide-button secondary-button" disabled={stale} onClick={()=>select(0)}>查看物理设备</button>;
  return <section style={{overflowWrap:'anywhere'}}>
    <button className="secondary-button" onClick={()=>select()}>收起设备明细</button>
    {stale || !page ? <div className="muted">{stale?'连接已失效':'等待设备采样'}</div> : <>
      <div>在线 {page.online}/{page.total} · 近 60 秒收发 {page.recent} · 累计拒收设备 {page.rejected}</div>
      <div className="muted">来源与目标按物理设备去重，仅统计本管实际收发。</div>
      {page.rows.map(row=><div key={row.id} className="relations">
        <code>{row.id}</code> · {row.online?'在线':'离线'}
        <div>发出 {row.sent} · 实收 {row.received} · 拒收 {row.refused}</div>
        <div className="muted">{row.ageMs===-1?'暂无收发':'上次收发 '+Math.floor(row.ageMs/1000)+' 秒前'}</div>
        {row.unknown ? '缺口未知' : row.missingItem && <div>缺少 {row.missingItem}{row.needed!==undefined && ' × '+row.needed}</div>}
      </div>)}
      <div className="dist-tabs">
        <button disabled={!offset} onClick={()=>select(Math.max(0,offset-DEVICE_PAGE_SIZE))}>上一页</button>
        <span>{Math.floor(offset/DEVICE_PAGE_SIZE)+1} / {Math.max(1,Math.ceil(page.total/DEVICE_PAGE_SIZE))}</span>
        <button disabled={offset+DEVICE_PAGE_SIZE>=page.total} onClick={()=>select(offset+DEVICE_PAGE_SIZE)}>下一页</button>
      </div>
    </>}
  </section>;
}
