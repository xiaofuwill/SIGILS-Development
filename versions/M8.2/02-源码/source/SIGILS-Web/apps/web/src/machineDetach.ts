import type { Factory, Slot } from "../../../packages/factory-model/src/index";
import type { BatchRequest, FactoryUpdateRequest } from "../../../packages/protocol/src/index";
import { slotKey } from "./groupActions";
import { nicknameError } from "./nickname";

/** A re-added group/pipe must pass the same nickname checks as a new one. */
function checkNickname(id: string, nickname?: string): void {
  const problem = nickname !== undefined && nicknameError(nickname);
  if (problem) throw new Error(`无法还原 ${id}：${problem}`);
}

/**
 * Transfer one peripheral without re-discovering it or changing its slot identities.
 * Send the whole batch once: CC validates each child against the staged factory,
 * then checks ownership, persists and commits only the final state.
 */
export function buildMachineDetach(
  factory: Factory,
  machineId: string,
  periphId: string,
  position: { x: number; y: number },
): BatchRequest {
  const source = factory.machines[machineId];
  if (!machineId || !source || source.id !== machineId) throw new Error("找不到要拆分的机器。");
  if (!periphId) throw new Error("请选择要拆出的外设。");
  if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) throw new Error("新机器的位置无效。");

  const owned = new Set(source.groups);
  if (owned.size !== source.groups.length) throw new Error("机器包含重复的容器，无法安全拆分。");
  for (const other of Object.values(factory.machines)) {
    if (other !== source && other.groups.some(id => owned.has(id))) {
      throw new Error("容器同时属于多台机器，无法安全拆分。");
    }
  }
  for (const group of Object.values(factory.groups)) {
    if (!owned.has(group.id) && group.slots.some(slot => slot.periphId === periphId)) {
      throw new Error("该外设还有槽位在当前机器以外，无法安全拆分。");
    }
  }

  // Machine and group IDs share React Flow's node namespace. Detaching the
  // original host commonly collides with the source machine's own ID.
  const taken = new Set([...Object.keys(factory.machines), ...Object.keys(factory.groups), ...Object.keys(factory.pipes)]);
  const nonce = crypto.randomUUID();
  const fallback = `${periphId}:detached:${nonce.slice(0, 8)}`;
  let targetId = periphId;
  if (taken.has(targetId) || targetId in Object.prototype) {
    targetId = fallback;
    for (let n = 2; taken.has(targetId); n++) targetId = `${fallback}:${n}`;
  }
  taken.add(targetId);
  let groupNumber = 0;
  function newGroupId(): string {
    let id: string;
    do { id = `${periphId}:g${++groupNumber}`; } while (taken.has(id));
    taken.add(id);
    return id;
  }

  const requests: FactoryUpdateRequest[] = [];
  const reqId = () => `${nonce}:${requests.length + 1}`;
  requests.push({ type: "MachineAdd", reqId: reqId(), machine: { id: targetId, groups: [], x: position.x, y: position.y } });
  const seen = new Set<string>();
  const affected = new Set<string>();
  const movedWhole = new Set<string>();
  let hasRemainder = false;
  for (const groupId of source.groups) {
    const group = factory.groups[groupId];
    if (!groupId || !group || group.id !== groupId) throw new Error(`找不到机器中的容器：${groupId}`);
    const moving: Slot[] = [], remaining: Slot[] = [];
    for (const slot of group.slots) {
      if (!slot.periphId || (slot.slot === undefined ? !group.fluid : !Number.isInteger(slot.slot) || slot.slot < 1)) {
        throw new Error(`容器 ${groupId} 中有无效槽位。`);
      }
      const key = slotKey(slot);
      if (seen.has(key)) throw new Error(`槽位 ${key} 重复，无法安全拆分。`);
      seen.add(key);
      (slot.periphId === periphId ? moving : remaining).push({ ...slot });
    }
    if (remaining.length) hasRemainder = true;
    if (!moving.length) continue;
    affected.add(groupId);
    checkNickname(groupId, group.nickname);
    if ((group.x !== undefined && !Number.isFinite(group.x)) || (group.y !== undefined && !Number.isFinite(group.y))) {
      throw new Error(`容器 ${groupId} 的位置无效，无法还原。`);
    }
    if (remaining.length) {
      // Keep the original group and its pipes on the source machine.
      requests.push({ type: "GroupEdit", reqId: reqId(), groupId, edits: { slots: remaining } });
    } else {
      // Ownership cannot be edited directly. Free the ID before reusing it.
      movedWhole.add(groupId);
      requests.push({ type: "GroupDel", reqId: reqId(), groupId });
    }
    requests.push({
      type: "GroupAdd", reqId: reqId(), machineId: targetId,
      group: { ...group, id: remaining.length ? newGroupId() : groupId, slots: moving },
    });
  }
  if (!affected.size) throw new Error("该外设在当前机器中没有槽位。");
  if (!hasRemainder) throw new Error("机器中没有其他外设，不能拆出唯一的外设。");

  // GroupDel cascades to both incoming and outgoing pipes. Replay once per
  // pipe, after both endpoints exist (including self-loops and moved pairs).
  for (const [id, pipe] of Object.entries(factory.pipes)) {
    if (!affected.has(pipe.from) && !affected.has(pipe.to)) continue;
    const from = factory.groups[pipe.from], to = factory.groups[pipe.to];
    if (!from || !to || Boolean(from.fluid) !== Boolean(to.fluid)) {
      throw new Error(`管道 ${id} 的端点缺失或类型不兼容，无法拆分。`);
    }
    if (!movedWhole.has(pipe.from) && !movedWhole.has(pipe.to)) continue;
    if (!id || id !== pipe.id) throw new Error("管道编号不一致，无法安全还原。");
    checkNickname(id, pipe.nickname);
    requests.push({ type: "PipeAdd", reqId: reqId(), pipe: { ...pipe } });
  }
  // GroupDel cascades through PipeDel and may shrink/dissolve a distribution.
  // Remove the affected policies explicitly first and restore them only after
  // all their pipes exist again, in the same atomic batch.
  const restored = new Set(requests.flatMap(r => r.type === 'PipeAdd' ? [r.pipe.id] : []));
  const policies = Object.entries(factory.distributions ?? {}).filter(([, d]) =>
    d.members.some(m => restored.has(m.pipeId)));
  // Keep MachineAdd first: placeDetached uses that entry to set the coordinates.
  for (const [index, [distributionId]] of policies.entries()) {
    requests.splice(1 + index, 0, {type: 'DistributionDel', reqId: reqId(), distributionId});
  }
  for (const [distributionId, distribution] of policies) {
    requests.push({type: 'DistributionAdd', reqId: reqId(), distributionId, distribution: structuredClone(distribution)});
  }
  return { type: "BatchRequest", reqId: nonce, requests };
}
