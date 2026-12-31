import type { Pipe } from '../../../packages/factory-model/src/index';

// The router and SVG share flow-space sizes. Bound very long filters without
// changing the saved expression or making the label wider than a container.
const widthOf = (s: string) => Array.from(s).reduce((w,c) => w + (c.charCodeAt(0)<128 ? 7.5 : 13), 0);
function shorten(s: string, width: number) {
  if (widthOf(s) <= width) return s;
  let text = '';
  for (const c of s) {
    if (widthOf(text + c + '…') > width) break;
    text += c;
  }
  return text + '…';
}

export type PipeLabel = ReturnType<typeof pipeLabel>;
export function pipeLabel(pipe: Pipe, unit: string) {
  const name = (pipe.enabled === false ? '已禁用 · ' : '') + (pipe.nickname?.trim() || (pipe.mode === 'container' ? '按容器' : pipe.mode === 'spread' ? '分散管道' : '管道'));
  const filter = pipe.recipeId ? '配方 ' + pipe.recipeId + ' · ' + pipe.stockItem + ' × ' + pipe.recipeRatio : pipe.itemRules ? pipe.itemRules.length + ' 种' + (pipe.filter?.trim() ? ' · ' + pipe.filter.trim() : '') : pipe.filter?.trim() || '无过滤';
  const priority = String(pipe.priority ?? 0);
  const limit = pipe.mode === 'container'
    ? '整管 ' + (pipe.limit || '不限') + ' · 每容器 ' + pipe.perContainerLimit + ' · ' + (pipe.rotate === false ? '固定' : '轮换')
    : pipe.limit ? String(pipe.limit) + unit : '';
  const heading = shorten(name, 114);
  const condition = shorten(filter, 217 - widthOf(heading));
  const titleWidth = widthOf(heading) + widthOf(condition) + 21;
  const width = Math.ceil(Math.max(162, titleWidth + 22, widthOf(limit) + 67));
  const compactText = '优先级 ' + priority + (limit ? ' · 上限 ' + limit : '');
  const compactWidth = Math.ceil(titleWidth + widthOf(compactText) + 88);
  return {
    heading, condition, priority, limit, compactText,
    full: name + '（' + filter + '） · ' + compactText,
    size: { width, height: limit ? 66 : 49 }, compactSize: { width: compactWidth, height: 24 },
  };
}
