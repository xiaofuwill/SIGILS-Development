import { useState } from 'react';
import { FILTER_GUIDE } from '../../../packages/filter-syntax/src/index';

export function FilterGuide({disabled, onApply}: {disabled: boolean; onApply: (expression: string) => void}) {
  const [active, setActive] = useState(0);
  const section = FILTER_GUIDE[active]!;
  return <details className="filter-guide">
    <summary>过滤规则与示例</summary>
    <div className="filter-categories" role="group" aria-label="过滤分类">
      {FILTER_GUIDE.map(({title}, i) => <button key={title} type="button" aria-pressed={i === active}
        onClick={() => setActive(i)}>{title}</button>)}
    </div>
    <p>{section.hint}</p>
    <div className="muted">点示例替换输入，保存后生效。</div>
    <div className="examples">
      {section.examples.map(item => <button type="button" className="example" key={item.name} disabled={disabled}
        onClick={event => {
          onApply(item.expression);
          event.currentTarget.closest('details')!.open = false;
          document.getElementById('pipe-filter')?.focus();
        }}>
        <strong>{item.name}</strong><code>{item.expression}</code><span>{item.meaning}</span>
      </button>)}
    </div>
  </details>;
}
