import type { Factory } from '../../../packages/factory-model/src/index';

// Mirror Factory.groupDel: both directions, including disabled pipes, once per ID.
export function groupMergeWarning(factory: Factory, sourceId: string, targetId: string) {
  const affected = Object.values(factory.pipes).filter(p => p.from === sourceId || p.to === sourceId);
  if (!affected.length) return null;
  const label = (id: string, name?: string) => name ? name + '（' + id + '）' : id;
  const details = affected.map(p =>
    label(p.id, p.nickname) + ' · ' + (p.enabled === false ? '已停用' : '已启用') + ' · ' + p.from + ' → ' + p.to);
  const deleted = new Set(affected.map(p => p.id));
  for (const group of Object.values(factory.distributions ?? {})) {
    const lost = group.members.filter(m => deleted.has(m.pipeId)).length;
    if (lost && group.members.length - lost < 2) {
      details.push('分配组「' + group.name + '」将解散。' +
        (lost < group.members.length ? '剩余管道不会删除，已启用的管道将独立运行。' : ''));
    }
  }
  return {
    title: '合并容器将删除 ' + affected.length + ' 条管道',
    summary: '将「' + sourceId + '」的槽位并入「' + targetId + '」后，源容器和以下管道将被删除，管道不会转接。',
    details,
  };
}
