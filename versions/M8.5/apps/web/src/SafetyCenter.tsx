import { SAFETY_DEVICE_LIMIT, type TransportSafety } from '../../../packages/protocol/src/index';

const labels = {
  running: '运行中', audit: '全局待核账', halt: '已停运', review: '复核中', blocked: '启动受阻',
} satisfies Record<TransportSafety['state'], string>;

const recovery = new Map([
  ['recovering','正在读取上次和本次涉及的设备'],
  ['busy','等待外设调用完成'],
  ['unavailable','部分设备暂时不可读，正在重试'],
  ['unstable','库存或设备发生变化，正在重新检查'],
  ['reconfigured','工厂配置已更新，正在重新检查'],
]);
const reasons = new Map([
  ...recovery,
  ['read','设备读取异常'], ['unknown','已发出，回执未知'], ['unclean','上次未正常结束或恢复了备份'],
  ['missing','首次启用或缺少安全标记'], ['marker','安全标记读写失败，需检查磁盘'],
  ['roster','设备不在允许清单'], ['scheduler','调度异常，需检查现场'],
  ['persistence','工厂保存未确认，已停止新运输。请核对主备与实物，不要重发。'],
]);

/** Read-only: the monitor sample is neither a complete ledger nor an authorization. */
export function SafetyCenter({safety}: {safety: TransportSafety | undefined}) {
  // Older controllers also send audit but still require their local procedure.
  const automatic = safety?.state === 'audit' && recovery.has(safety.reason ?? '');
  const status = !safety ? '状态未知' : automatic ? '自动恢复中'
    : safety.reason === 'unknown' && safety.state === 'audit' ? '回执待核实'
    : safety.state === 'running' && safety.count > 0 ? '局部隔离' : labels[safety.state];
  const devices = safety?.devices;
  return <details className="safety-center" data-warning={!!safety && (safety.state !== 'running' || safety.count > 0)}>
    <summary><span aria-live="polite">运输安全 · {status}</span> ｜ 异常中心</summary>
    <section className="float-card nowheel nopan" aria-label="运输异常中心">
      <h2>异常中心 · {status}</h2>
      {safety ? <>
        <div>{automatic ? '检查设备' : '隔离设备'} {safety.count} · 在途 {safety.inflight}</div>
        {safety.reason && <div>原因：<code>{reasons.get(safety.reason) ?? safety.reason}</code></div>}
        {!!devices?.length && <>
          <div>关联设备（最多 {SAFETY_DEVICE_LIMIT} 台，非核账清单）</div>
          <div className="periph-id-list">{devices.map(id => <code key={id}>{id}</code>)}</div>
        </>}
        {safety.inflight > 0 && <p className="notice">等待在途操作结算，期间不要重复投料或核账。</p>}
        {safety.state === 'blocked' && <p className="error">先在 CC 检查启动失败原因和安全标记读写情况，不要手动删除标记。</p>}
        {safety.state === 'review' && <p className="notice">复核期间保持停运，等待 CC 本地复核结果。</p>}
      </> : <p className="notice">暂无有效安全采样。旧版控制器可能未上报，请在 CC 本地查看，不能据此判断运输正常。</p>}
      {automatic && <p className="notice">主控会自动重试。两次读数稳定后，按当前库存恢复调度，无需按键。</p>}
      {safety?.state === 'audit' && !automatic && safety.reason !== 'unknown' &&
        <p className="notice">当前主控未报告自动恢复，请查看主控状态。</p>}
      {safety?.reason === 'unknown' && <p className="notice">有运输缺少有效回执，已隔离。系统不会重发该操作。</p>}
    </section>
  </details>;
}
