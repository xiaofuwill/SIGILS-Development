import type { Factory } from "../../../packages/factory-model/src/index";
import { planMachineMerge } from "./mergeReconcile";

/** Derive the dialog and its re-confirmation key from the same read-only plan. */
export function machineMergePreview(factory: Factory, sourceId: string, targetId: string) {
  const result = planMachineMerge(factory, sourceId, targetId);
  if (!result.ok) throw new Error("无法生成合并预览：" + result.reason);
  const { plan } = result;
  const source = factory.machines[sourceId]!;
  const target = factory.machines[targetId]!;
  const label = (id: string, nickname?: string) => nickname && nickname !== id ? `${nickname}（${id}）` : id;
  const group = (id: string) => label(id, factory.groups[id]?.nickname);
  const affected = new Set([...source.groups, ...target.groups]);
  const pipes = Object.values(factory.pipes).filter(p => affected.has(p.from) || affected.has(p.to))
    .sort((a, b) => a.id.localeCompare(b.id));
  const summary = `将「${label(sourceId, source.nickname)}」并入「${label(targetId, target.nickname)}」，然后删除源机器。`;
  const details = [
    `预计折叠 ${plan.deletedGroups.length} 个，整体转移 ${plan.transferred.length} 个。实际结果以游戏端为准。`,
    ...plan.entries.map(({ groupId, hostGroupId }) => {
      const count = factory.groups[groupId]!.slots.length;
      return hostGroupId !== undefined
        ? `折叠：${group(groupId)} → ${group(hostGroupId)}，追加 ${count} 个槽位，移除原容器 ID。`
        : `转移：${group(groupId)}，保留 ID 和 ${count} 个槽位。`;
    }),
    `目标容器 ID 和关联管道端点不变（${pipes.length} 条管道）。`,
    ...pipes.map(p => `管道 ${p.id}：${p.from} → ${p.to}`),
    "只调整工厂记录，不移除物理外设。",
  ];
  const planFingerprint = JSON.stringify([summary, details, source.groups, target.groups,
    [...affected].map(id => {
      const g = factory.groups[id]!;
      return [id, g.nickname, g.fluid, g.slots.map(slot => [slot.periphId, slot.slot])];
    }), pipes.map(p => [p.id, p.from, p.to])]);
  return { summary, details, planFingerprint, movedGroups: [...source.groups] };
}
