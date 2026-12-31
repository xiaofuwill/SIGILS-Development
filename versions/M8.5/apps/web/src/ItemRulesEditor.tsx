import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ITEM_CONDITION_OPS, itemId, type ItemCondition, type ItemRule } from '../../../packages/factory-model/src/index';
import { parseCount, quantities, rowIssue } from './itemRuleFields';
import './itemRulesEditor.css';

export { rulesProblem } from './itemRuleFields';

type Props = {
  rules: ItemRule[];
  onChange: (rows: ItemRule[]) => void;
  disabled: boolean;
  grouped: boolean;
  suggestions: string[];
};

const comparisons: Record<ItemCondition['op'], string> = {
  lt: '< 小于', le: '≤ 小于等于', eq: '= 等于', ne: '≠ 不等于', ge: '≥ 大于等于', gt: '> 大于',
};

// Page-session only. No local storage, registry catalogue or translation data.
let recent: string[] = [];
function remember(id: string) {
  if (itemId(id)) recent = [id, ...recent.filter(other => other !== id)].slice(0, 12);
}

type FieldProps<T> = {
  name: string; label: string; value: T; onChange: (v: T) => void; disabled: boolean;
  'data-field': string; 'aria-invalid': boolean; 'aria-describedby': string | undefined;
};

function IdField({ name, label, value, onChange, suggestions, ...attrs }: FieldProps<string> & { suggestions: string[] }) {
  const [search, setSearch] = useState<string | null>(null);
  const query = search?.trim().toLowerCase() ?? '';
  const matches = (id: string) => id.includes(query);
  const sources = search === null ? [] : suggestions.filter(matches);
  const history = recent.filter(matches);
  const select = (id: string) => {
    remember(id);
    onChange(id);
    setSearch(null);
  };
  return <div className="ire-id">
    <label>{label}
      <input {...attrs} aria-label={name} type="text" value={value} spellCheck={false} autoCapitalize="none"
        autoComplete="off" placeholder="minecraft:iron_ingot" onChange={e => onChange(e.currentTarget.value)}
        onBlur={e => remember(e.currentTarget.value)} />
    </label>
    {!attrs.disabled && <button type="button" className="ire-search" aria-expanded={search !== null}
      onClick={() => setSearch(search === null ? '' : null)}>{search === null ? '搜索 ID' : '收起搜索'}</button>}
    {!attrs.disabled && search !== null && <div className="ire-picker">
      <input type="search" aria-label={name + ' 搜索'} placeholder="输入 ID 片段" value={search}
        onChange={e => setSearch(e.currentTarget.value)} />
      {history.length > 0 && <div>本次会话最近使用{history.map(id =>
        <button type="button" key={id} onClick={() => select(id)}>{id}</button>)}</div>}
      {sources.length > 0 && <div>来源建议（{sources.length}）{sources.slice(0, 30).map(id =>
        <button type="button" key={id} onClick={() => select(id)}>{id}</button>)}
        {sources.length > 30 && '仅显示前 30 项，请缩小搜索范围。'}</div>}
      {!sources.length && !history.length && '没有匹配的建议，可直接手输完整注册 ID。'}
    </div>}
  </div>;
}

function CountField({ name, label, value, onChange, ...attrs }: FieldProps<number>) {
  // Keep the user's invalid spelling visible while the controlled draft stores NaN.
  const [invalidText, setInvalidText] = useState('');
  return <label>{label}<input {...attrs} type="text" inputMode="numeric" autoComplete="off" aria-label={name}
    value={Number.isNaN(value) ? invalidText : String(value ?? '')} onChange={e => {
      const text = e.currentTarget.value;
      const next = parseCount(text);
      setInvalidText(Number.isNaN(next) ? text : '');
      onChange(next);
    }} /></label>;
}

function Remove({ label, disabled, onRemove }: { label: string; disabled: boolean; onRemove: () => void }) {
  const [pending, setPending] = useState(false);
  return pending && !disabled ? <div className="ire-confirm">
    <span>确定删除{label}？</span>
    <button type="button" onClick={() => setPending(false)}>取消</button>
    <button type="button" className="ire-remove" onClick={() => { setPending(false); onRemove(); }}>确认删除</button>
  </div> : <button type="button" className="ire-remove" disabled={disabled} aria-label={'删除' + label}
    onClick={() => setPending(true)}>删除</button>;
}

export function ItemRulesEditor({ rules, onChange, disabled, grouped, suggestions }: Props) {
  const uid = useId();
  const root = useRef<HTMLDivElement>(null);
  // Slot keys travel with local moves/deletes, never with an editable ID.
  // Keep them outside the wire rows so a parent may freely clone the draft.
  const serial = useRef(0);
  const [slots, setSlots] = useState(() => rules.map((row, i) => ({
    key: 'row-' + i, conditions: row.conditions.map((_, j) => j),
  })));
  const keys = rules.map((row, i) => ({
    key: slots[i]?.key ?? 'row-' + i,
    conditions: row.conditions.map((_, j) => slots[i]?.conditions[j] ?? j),
  }));
  const [open, setOpen] = useState<number | null>(0);
  const [focus, setFocus] = useState<string | null>(null);
  const choices = useMemo(() => [...new Set(suggestions.filter(itemId))], [suggestions]);
  const locked = disabled || grouped;
  const reveal = (i: number, field: string) => {
    setOpen(i);
    setFocus(i + ':' + field);
  };
  useLayoutEffect(() => {
    if (!focus) return;
    root.current?.querySelector<HTMLElement>('[data-field="' + focus + '"]')?.focus();
    setFocus(null);
  }, [focus]);

  function add() {
    if (locked || rules.length >= 16) return;
    setSlots([...keys, { key: 'new-' + ++serial.current, conditions: [] }]);
    onChange([...rules, { itemId: '', enabled: true, refillBelow: 0, refillTo: 0, reserve: 0, limit: 0, match: 'all', conditions: [] }]);
    reveal(rules.length, 'itemId');
  }
  function move(from: number, to: number) {
    if (disabled || to < 0 || to >= rules.length) return;
    const next = rules.slice();
    next.splice(to, 0, ...next.splice(from, 1));
    keys.splice(to, 0, ...keys.splice(from, 1));
    setSlots(keys);
    onChange(next);
    setOpen(to);
  }

  return <div ref={root} className="item-rules-editor" data-testid="item-rules-editor">
    <div className="ire-bar"><strong>物品规则 · {rules.length}/16</strong>
      <button type="button" disabled={locked || rules.length >= 16} onClick={add}>添加物品</button>
    </div>
    <div className="ire-note">{grouped ? '组内物品 ID、增删和来源保留由分配组统一管理。调整本管行序不会改变组顺序。' :
      '仅运输已启用的物品。输入完整注册 ID，或搜索来源和本次会话记录。'}</div>
    {(rules.length < 1 || rules.length > 16) && <div role="alert">请设置 1 到 16 行物品规则</div>}
    {rules.map((row, i) => {
      const prefix = '第 ' + (i + 1) + ' 行';
      const panelId = uid + '-row-' + i;
      const issue = rowIssue(row, i, rules);
      const attrs = (key: string) => ({
        'data-field': i + ':' + key, 'aria-invalid': issue?.field === key,
        'aria-describedby': issue?.field === key ? panelId + '-error' : undefined,
        disabled,
      });
      const update = (patch: Partial<ItemRule>) => {
        if (!disabled) onChange(rules.map((r, k) => k === i ? { ...r, ...patch } : r));
      };
      const expanded = open === i;
      return <div className="ire-card" key={keys[i]!.key} data-rule-index={i} data-enabled={row.enabled}>
        <div className="ire-bar">
          <button type="button" className="ire-heading" aria-expanded={expanded} aria-controls={panelId}
            onClick={() => setOpen(expanded ? null : i)}>
            <span>{i + 1}. {row.itemId || '待填写 ID'}</span>
            <small>{expanded ? '收起' : '展开'} · {row.conditions.length} 条条件</small>
          </button>
          <label className="ire-toggle"><input type="checkbox" {...attrs('enabled')} checked={row.enabled}
            aria-label={prefix + ' 启用'} onChange={e => update({ enabled: e.currentTarget.checked })} />启用</label>
        </div>
        {issue && <button type="button" className="ire-error" id={panelId + '-error'}
          onClick={() => reveal(i, issue.field)}>{issue.message}</button>}
        <div className="ire-body" id={panelId} hidden={!expanded}>
          <div className="ire-actions">
            <button type="button" disabled={disabled || i === 0} onClick={() => move(i, i - 1)}>上移</button>
            <button type="button" disabled={disabled || i === rules.length - 1} onClick={() => move(i, i + 1)}>下移</button>
            <Remove label={prefix} disabled={locked || rules.length <= 1} onRemove={() => {
              setSlots(keys.filter((_, k) => k !== i));
              onChange(rules.filter((_, k) => k !== i));
              setOpen(Math.min(i, rules.length - 2));
            }} />
          </div>
          <IdField {...attrs('itemId')} disabled={locked} name={prefix + ' 物品 ID'} label="物品 ID" value={row.itemId}
            suggestions={choices} onChange={itemId => update({ itemId })} />
          <div className="ire-grid">
            {(Object.keys(quantities) as (keyof typeof quantities)[]).map(key =>
              <CountField key={key} {...attrs(key)} label={quantities[key]} name={prefix + ' ' + quantities[key]}
                value={row[key]} disabled={disabled || (grouped && key === 'reserve')} onChange={n => update({ [key]: n })} />)}
          </div>
          <div className="ire-note">补货两项均为 0 时关闭，否则启动值须大于 0 且小于补至值。单项限额 0 表示不限。</div>
          <label>条件组合 · {row.conditions.length}/4
            <select {...attrs('match')} aria-label={prefix + ' 条件组合'} value={row.match}
              onChange={e => update({ match: e.currentTarget.value as ItemRule['match'] })}>
              <option value="all">全部满足</option><option value="any">任一满足</option>
            </select>
          </label>
          {!row.conditions.length && <div className="ire-note">无条件时始终通过。</div>}
          {row.conditions.map((c, j) => {
            const title = prefix + ' 条件 ' + (j + 1);
            const change = (patch: Partial<ItemCondition>) => update({ conditions: row.conditions.map((old, k) =>
              k === j ? { ...old, ...patch } : old) });
            return <div key={keys[i]!.conditions[j]} className="ire-condition" data-condition-index={j}>
              <div className="ire-bar"><strong>条件 {j + 1}</strong>
                <Remove label={title} disabled={disabled} onRemove={() => {
                  keys[i]!.conditions.splice(j, 1);
                  setSlots(keys);
                  update({ conditions: row.conditions.filter((_, k) => k !== j) });
                }} />
              </div>
              <label>读取库存
                <select {...attrs(j + '.side')} aria-label={title + ' 读取库存'} value={c.side}
                  onChange={e => change({ side: e.currentTarget.value as ItemCondition['side'] })}>
                  <option value="source">来源</option><option value="target">目标</option>
                </select>
              </label>
              <IdField {...attrs(j + '.itemId')} name={title + ' 物品 ID'} label="物品 ID" suggestions={choices}
                value={c.itemId} onChange={itemId => change({ itemId })} />
              <div className="ire-grid">
                <label>比较符<select {...attrs(j + '.op')} aria-label={title + ' 比较符'} value={c.op}
                  onChange={e => change({ op: e.currentTarget.value as ItemCondition['op'] })}>
                  {ITEM_CONDITION_OPS.map(op => <option key={op} value={op}>{comparisons[op]}</option>)}
                </select></label>
                <CountField {...attrs(j + '.value')} name={title + ' 比较值'} label="比较值" value={c.value}
                  onChange={value => change({ value })} />
              </div>
            </div>;
          })}
          <button type="button" {...attrs('conditions')} disabled={disabled || row.conditions.length >= 4} onClick={() => {
            keys[i]!.conditions.push(-(++serial.current));
            setSlots(keys);
            update({ conditions: [...row.conditions, { side: 'target', itemId: row.itemId, op: 'ge', value: 0 }] });
            reveal(i, row.conditions.length + '.itemId');
          }}>添加条件</button>
        </div>
      </div>;
    })}
  </div>;
}
