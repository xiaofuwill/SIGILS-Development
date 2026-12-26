import type { ItemRule, Pipe } from '../../../packages/factory-model/src/index';
import type { ITEM_REASONS, ItemDetails } from '../../../packages/protocol/src/index';
import { matchesPipeDetail } from './monitor';
import './itemMonitor.css';

type Observation = ItemDetails['rows'][number];
const reasons: Record<typeof ITEM_REASONS[number], string> = {
  idle: '暂无判断', disabled: '已禁用', interval: '间隔未到，沿用上次读数', condition: '条件不成立',
  unknown: '条件结果未知', satisfied: '未触发或已补齐', reserved: '受来源保留限制', empty: '来源无库存',
  filtered: '过滤无匹配', pipeLimit: '整管额度用尽', pushLimit: '达到推送次数上限', pending: '等待回执，尚未计入',
  moving: '已确认实收', partial: '部分实收', blocked: '未接收，不代表满仓', missing: '端点缺失',
  error: '读取或运输异常', paused: '组已暂停', groupLimit: '组额度用尽', remainder: '平均分配不足一份', waiting: '综合等待',
};
const ops = {lt: '<', le: '≤', eq: '=', ne: '≠', ge: '≥', gt: '>'};
const results = {true: '成立', false: '不成立', unknown: '未知'};
const format = new Intl.NumberFormat('en-US', {maximumFractionDigits: 1}).format;
const value = (n?: number) => n === undefined ? '未知' : format(n);
const limit = (n?: number) => n ? format(n) + ' 件/轮' : '不限';

export function MonitorClock({sampledAtMs, stale}: {sampledAtMs?: number|undefined; stale?: boolean|undefined}) {
  return <div className="im-clock" data-stale={!!stale}>
    {stale && <strong role="status">连接中断或待同步，数据已过期，请勿作为实时依据。</strong>}
    {sampledAtMs !== undefined ? '控制器采样 ' + sampledAtMs + ' ms' : '暂无明细样本'}
  </div>;
}

export function PipeLimits({pipe}: {pipe: Pipe}) {
  return <div className="im-note">管道{pipe.enabled === false ? '已禁用' : '已启用'} · 整管上限 {limit(pipe.limit)} · 间隔 {pipe.intervalTicks || 0} 刻</div>;
}

export function ItemDiagnostic({rule, row}: {rule: ItemRule; row?: Observation|undefined}) {
  return <div className="im-diagnostic">
    <div className="im-line">
      <span>{rule.enabled ? '行已启用' : '行已禁用'}</span>
      {row && <span className="im-reason" data-reason={row.reason}>{reasons[row.reason as keyof typeof reasons]}</span>}
    </div>
    <div className="im-note">{rule.refillTo ? '低于 ' + format(rule.refillBelow) + ' 补至 ' + format(rule.refillTo) : '不设补货线'}
      {' · 保留 '}{format(rule.reserve)} · 行上限 {limit(rule.limit)}</div>
    {row && <>
      <div className="im-note">最近判断 {row.atMs === undefined ? '暂无' : row.atMs + ' ms'}</div>
      <div className="im-readings"><span>来源 <b>{value(row.source)}</b></span><span>目标 <b>{value(row.target)}</b></span>
        <span>可发 <b>{value(row.available)}</b></span></div>
    </>}
    {!rule.conditions.length ? <div className="im-note">无附加条件</div> : <div className="im-checks">
      <b>{rule.match === 'all' ? '全部满足' : '任一满足'}</b>
      {rule.conditions.map((condition, i) => {
        const check = row?.checks?.find(c => c.index === i + 1);
        return <div className="im-check" key={i} data-result={check?.result}>
          <div>{condition.side === 'source' ? '来源' : '目标'} {condition.itemId} {ops[condition.op]} {format(condition.value)}</div>
          <span>读数 {value(check?.value)} · {check ? results[check.result] : '暂无判断'}</span>
        </div>;
      })}
    </div>}
    {row && <div className="im-receipts">5 秒均速 {format(row.recent5 / 5)} 件/秒 · 60 秒实收 {format(row.recent60)} 件 · 累计 {format(row.total)} 件</div>}
  </div>;
}

export function ItemMonitor({pipe, detail, stale}: {pipe: Pipe; detail?: ItemDetails; stale?: boolean}) {
  const data = matchesPipeDetail(detail, pipe) ? detail : undefined;
  return <section className="item-monitor" aria-label="物品运行诊断">
    <div className="im-line"><strong>物品运行诊断</strong><span>已生效配置 · {pipe.itemRules?.length ?? 0} 项</span></div>
    <PipeLimits pipe={pipe} />
    <MonitorClock sampledAtMs={data?.sampledAtMs} stale={stale} />
    <div className="im-note">来源和目标为判断时读数。可发已扣保留和过滤，未扣缺口与总额度。仅统计已确认件数，各行与整管累计周期可能不同。</div>
    {pipe.itemRules?.map((rule, i) => <article className="im-row" key={rule.itemId} data-item-id={rule.itemId}>
      <strong>{rule.itemId}</strong>
      <ItemDiagnostic rule={rule} row={data?.rows[i]} />
    </article>)}
  </section>;
}
