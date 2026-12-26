import { SAFETY_DEVICE_LIMIT, type TransportSafety } from '../../../packages/protocol/src/index';

const labels = {
  running: '运行中', audit: '全局待核账', halt: '已停运', review: '复核中', blocked: '启动受阻',
} satisfies Record<TransportSafety['state'], string>;

const reasons = new Map([
  ['read','设备读取异常'], ['unknown','已发出，回执未知'], ['unclean','上次未正常结束或恢复了备份'],
  ['missing','首次启用或缺少安全标记'], ['marker','安全标记读写失败，需检查磁盘'],
  ['roster','设备不在允许清单'], ['scheduler','调度异常，需检查现场'],
  ['persistence','工厂保存未确认，已停止新运输。请核对主备与实物，不要重发。'],
]);

/** Read-only: the monitor sample is neither a complete ledger nor an authorization. */
export function SafetyCenter({safety}: {safety: TransportSafety | undefined}) {
  const status = !safety ? '状态未知' : safety.state === 'running' && safety.count > 0
    ? '局部隔离' : labels[safety.state];
  const devices = safety?.devices;
  return <details className="safety-center" data-warning={!!safety && (safety.state !== 'running' || safety.count > 0)}>
    <summary><span aria-live="polite">运输安全 · {status}</span> ｜ 异常中心</summary>
    <section className="float-card nowheel nopan" aria-label="运输异常中心">
      <h2>异常中心 · {status}</h2>
      {safety ? <>
        <div>隔离设备 {safety.count} · 在途 {safety.inflight}</div>
        {safety.reason && <div>原因：<code>{reasons.get(safety.reason) ?? safety.reason}</code></div>}
        {!!devices?.length && <>
          <div>关联设备（最多 {SAFETY_DEVICE_LIMIT} 台，非核账清单）</div>
          <div className="periph-id-list">{devices.map(id => <code key={id}>{id}</code>)}</div>
        </>}
        {safety.inflight > 0 && <p className="notice">等待在途操作结算，期间不要重复投料或核账。</p>}
        {safety.state === 'blocked' && <p className="error">先在 CC 检查启动失败原因和安全标记读写情况，不要手动删除标记。</p>}
        {safety.state === 'review' && <p className="notice">复核期间保持停运，等待 CC 本地复核结果。</p>}
      </> : <p className="notice">暂无有效安全采样。旧版控制器可能未上报，请在 CC 本地查看，不能据此判断运输正常。</p>}
      <p className="notice">人工核账须在 CC 本地执行。Web 只读，不能远程放行。</p>
      <p>CC 终端：R 暂停并读取，核对无误后按 C 再读确认；X 取消复核，Q 停机。</p>
      <ol>
        <li>暂停相关外部写入。异常重启后按全厂独立设备台账核查，不要只看当前管图。</li>
        <li>核对源、目标实物与已确认数量，记录操作者、清单版本和差额。未发出不等于回执未知，不要重放旧任务。</li>
        <li>两次读取一致仍需人工核差。读数变化、设备缺失或差额不明时保持隔离，勿靠重启或改管解锁。</li>
      </ol>
    </section>
  </details>;
}
