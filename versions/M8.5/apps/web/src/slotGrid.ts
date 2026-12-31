import type { Factory, Slot } from '../../../packages/factory-model/src/index';

export const MAX_COLUMNS = 9;
export const VISIBLE_ITEMS = 7 * MAX_COLUMNS;

// The index belongs to the snapshot, not to a peripheral's slot numbering.
export function slotGridSize(count: number, fluid = false) {
  const columns = Math.max(1, Math.min(MAX_COLUMNS, count));
  const visible = fluid ? count : Math.min(count, VISIBLE_ITEMS);
  return { columns, rows: Math.max(1, Math.ceil(visible / MAX_COLUMNS)) + Number(count > visible) };
}

/** Compress runs only when adjacent in BOTH the array and the same inventory. */
export function tailDescription(slots: Slot[]) {
  if (slots.length <= VISIBLE_ITEMS) return null;
  const runs: string[] = [];
  for (let i = VISIBLE_ITEMS; i < slots.length;) {
    const first = slots[i++]!;
    let last = first.slot;
    while (i < slots.length && last !== undefined && slots[i]!.periphId === first.periphId && slots[i]!.slot === last + 1) {
      last = slots[i++]!.slot;
    }
    runs.push(first.periphId + ' #' + first.slot + (last === first.slot ? '' : '–' + last));
  }
  const count = slots.length - VISIBLE_ITEMS;
  const label = runs.length === 1
    ? '#' + slots[VISIBLE_ITEMS]!.slot + (count > 1 ? '–' + slots[slots.length - 1]!.slot : '') + ' · ' + count + ' 槽'
    : '聚合 · ' + count + ' 槽 · ' + runs.length + ' 段';
  return { label, title: '聚合 ' + count + ' 槽（共 ' + slots.length + ' 槽） · ' + runs.join('、') };
}

// Drag data is untrusted. Only a one-shot ticket leaves this editor, never a
// slot range or an editable list. Bind it to the exact displayed sequence.
export class SlotDrag {
  private active: { token: string; machineId: string; groupId: string; index: number; keys: string } | undefined;

  start(machineId: string, groupId: string, slots: Slot[], index: number) {
    const token = crypto.randomUUID();
    this.active = { token, machineId, groupId, index, keys: sequence(slots) };
    return token;
  }

  cancel() { this.active = undefined; }

  take(token: string, factory: Factory) {
    const drag = this.active;
    this.cancel();
    if (!drag || drag.token !== token) throw new Error('无效的槽位拖动，请重新拖动。');
    const { machineId, groupId, index } = drag;
    const group = factory.groups[groupId];
    if (!group || group.id !== groupId || group.fluid || !factory.machines[machineId]?.groups.includes(groupId) ||
        group.slots.length <= 1 || sequence(group.slots) !== drag.keys ||
        !Number.isInteger(index) || index < 0 || index > VISIBLE_ITEMS || index >= group.slots.length) {
      throw new Error('来源槽位或容器归属已变化，请重新拖动。');
    }
    const slots = index === VISIBLE_ITEMS ? group.slots.slice(index) : [group.slots[index]!];
    return { machineId, group, slots };
  }
}

function sequence(slots: Slot[]) {
  return JSON.stringify(slots);
}
