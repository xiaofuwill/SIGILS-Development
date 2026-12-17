import type { Pipe } from '../../../packages/factory-model/src/index';
import { pipeControlError } from '../../../packages/factory-model/src/index';

export const pipeDraft = (p?: Pipe) => ({
  enabled: p?.enabled !== false,
  priority: String(p?.priority ?? 0),
  limit: String(p?.limit ?? 0),
});

export function transportEdits(pipe: Pipe, draft: ReturnType<typeof pipeDraft>): Partial<Pipe> {
  const values = { priority: draft.priority.trim() || '0', limit: draft.limit.trim() || '0' };
  if (!/^-?\d+$/.test(values.priority)) throw new Error('优先级须为整数，范围 -1000 到 1000。');
  if (!/^\d+$/.test(values.limit)) throw new Error('单次数量须为非负整数，0 表示不限。');
  const { enabled } = draft;
  const priority = Number(values.priority), limit = Number(values.limit);
  const problem = pipeControlError({ enabled, priority, limit });
  if (problem) throw new Error(problem);
  return {
    ...(enabled !== (pipe.enabled ?? true) ? { enabled } : {}),
    ...(priority !== (pipe.priority ?? 0) ? { priority } : {}),
    ...(limit !== (pipe.limit ?? 0) ? { limit } : {}),
  };
}
