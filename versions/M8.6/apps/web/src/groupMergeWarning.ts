import type { Factory } from '../../../packages/factory-model/src/index';

// Mirror Factory.groupDel: both directions, including disabled pipes, once per ID.
function lostPipes(factory: Factory, groups: Set<string>, names?: ReadonlyMap<string,string>) {
  const affected = Object.values(factory.pipes).filter(p => groups.has(p.from) || groups.has(p.to));
  if (!affected.length) return null;
  const label = (id: string, name?: string) => name ? name + '（' + id + '）' : id;
  const details = affected.map((p,i) => {
    const title=names ? (p.nickname || '管道 #'+(i+1)) : label(p.id, p.nickname);
    return title + ' · ' + (p.enabled === false ? '已停用' : '已启用') + ' · ' +
      (names?.get(p.from) ?? p.from) + ' → ' + (names?.get(p.to) ?? p.to);
  });
  const deleted = new Set(affected.map(p => p.id));
  for (const group of Object.values(factory.distributions ?? {})) {
    const lost = group.members.filter(m => deleted.has(m.pipeId)).length;
    if (lost && group.members.length - lost < 2) {
      details.push('分配组「' + group.name + '」将解散。' +
        (lost < group.members.length ? '剩余管道不会删除，已启用的管道将独立运行。' : ''));
    } else if (lost) details.push('分配组「' + group.name + '」将移除 ' + lost + ' 条成员，剩余 ' + (group.members.length-lost) + ' 条。');
  }
  return {count:affected.length,details};
}

export function deletionWarning(factory: Factory, kind: 'machine-delete'|'group-delete'|'peripheral-delete', id: string, names: ReadonlyMap<string,string>) {
  // Factory.periphDel also deletes groups with no retained slots. Mixed groups survive.
  const ids=kind==='machine-delete' ? factory.machines[id]?.groups??[] : kind==='group-delete' ? [id] :
    Object.values(factory.groups).filter(g=>g.slots.every(slot=>slot.periphId===id)).map(g=>g.id);
  const lost=lostPipes(factory,new Set(ids),names);
  if(!lost)return null;
  const action=kind==='machine-delete'?'删除机器':kind==='group-delete'?'删除容器':'移除外设';
  const subject=kind==='group-delete' ? names.get(id) ?? id : id;
  return {title:action+'将同时删除 '+lost.count+' 条管道',
    summary:action+'「'+subject+'」后，将移除 '+ids.length+' 个容器。以下管道不会自动改接。',details:lost.details};
}

export function groupMergeWarning(factory: Factory, sourceId: string, targetId: string) {
  const lost=lostPipes(factory,new Set([sourceId]));
  if(!lost)return null;
  const {count,details}=lost;
  return {
    title: '合并容器将删除 ' + count + ' 条管道',
    summary: '将「' + sourceId + '」的槽位并入「' + targetId + '」后，源容器和以下管道将被删除，管道不会转接。',
    details,
  };
}
