import type { Factory, Group } from "../../../packages/factory-model/src/index";
import { canMergeGroups, findGroupOwner, slotKey } from "./groupActions";

export type GroupRemovalPlan =
  | { kind: "empty"; source: Group; ownerId: string }
  | { kind: "merge"; source: Group; ownerId: string; targets: Group[] }
  | { kind: "blocked"; source?: Group; reason: string };

/** Non-empty Groups may only be removed by merging into a compatible sibling. */
export function planGroupRemoval(factory: Factory, groupId: string): GroupRemovalPlan {
  const source = factory.groups[groupId];
  if (!source) return { kind: "blocked", reason: `容器不存在：${groupId}` };
  const ownerId = findGroupOwner(factory, groupId);
  if (!ownerId) return { kind: "blocked", source, reason: "该容器没有有效的机器归属，拒绝删除。" };
  if (source.slots.length === 0) return { kind: "empty", source, ownerId };

  const owner = factory.machines[ownerId];
  if (!owner) return { kind: "blocked", source, reason: "该容器没有有效的机器归属，拒绝删除。" };
  const targets = owner.groups
    .filter(id => id !== groupId)
    .map(id => factory.groups[id])
    .filter((group): group is Group => Boolean(group))
    .filter(group => canMergeGroups(factory, groupId, group.id).ok)
    .sort((a, b) => a.id.localeCompare(b.id));

  if (!targets.length) {
    return { kind: "blocked", source, reason: "非空容器没有可合并的同机兼容目标。请先从同机其他容器拆分出兼容目标；若无法拆分，请取消删除。" };
  }
  // Defensive duplicate check; canMergeGroups should already reject this.
  const sourceKeys = new Set(source.slots.map(slotKey));
  if (targets.some(target => target.slots.some(slot => sourceKeys.has(slotKey(slot))))) {
    return { kind: "blocked", source, reason: "检测到重复槽位归属，拒绝执行合并。" };
  }
  return { kind: "merge", source, ownerId, targets };
}
