import { diff } from "jsondiffpatch";
import type { Factory, Group, Machine, PeriphId, Pipe } from "../../packages/factory-model/src/index";

export type WireMessage = { type: string; reqId?: string; [key: string]: unknown };

export interface FakeCcOptions {
  factory?: Factory;
  /** Slot count of the inventory that `PeriphAdd` should create for a peripheral. */
  inventories?: Record<PeriphId, number>;
  /** Peripherals that expose tanks (no item inventory) and get a fluid group. */
  fluids?: PeriphId[];
}

export function emptyFactory(): Factory {
  return { pipes: {}, machines: {}, groups: {}, missing: {}, available: {} };
}

const clone = <T>(value: T): T => structuredClone(value);

type Handler = (staged: Factory, message: WireMessage) => void;

/** BatchRequest may only contain factory mutations, never reads or sessions. */
const BATCH_CHILD_TYPES = new Set([
  "PipeAdd", "PipeEdit", "PipeDel",
  "MachineAdd", "MachineEdit", "MachineDel",
  "GroupAdd", "GroupEdit", "GroupDel",
  "PeriphAdd", "PeriphDel",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

/** Mirrors sigils/batchValidation.lua for required fields. */
function batchChildError(child: unknown): string | null {
  if (!isRecord(child)) return "child must be an object";
  if (typeof child.type !== "string") return "child type must be a string";
  if (!BATCH_CHILD_TYPES.has(child.type)) return `unsupported child type: ${child.type}`;
  switch (child.type) {
    case "PipeAdd": {
      const pipe = child.pipe;
      if (!isRecord(pipe) || !isNonEmptyString(pipe.id) || !isNonEmptyString(pipe.from) || !isNonEmptyString(pipe.to)) {
        return "PipeAdd requires pipe.id/from/to";
      }
      return null;
    }
    case "PipeEdit":
      return isNonEmptyString(child.pipeId) && isRecord(child.edits) ? null : "PipeEdit requires pipeId and edits";
    case "PipeDel":
      return isNonEmptyString(child.pipeId) ? null : "PipeDel requires pipeId";
    case "MachineAdd":
      return isRecord(child.machine) && isNonEmptyString(child.machine.id) && Array.isArray(child.machine.groups)
        ? null : "MachineAdd requires machine.id and machine.groups";
    case "MachineEdit":
      return isNonEmptyString(child.machineId) && isRecord(child.edits) ? null : "MachineEdit requires machineId and edits";
    case "MachineDel":
      return isNonEmptyString(child.machineId) ? null : "MachineDel requires machineId";
    case "GroupAdd":
      return isRecord(child.group) && isNonEmptyString(child.group.id) && Array.isArray(child.group.slots)
        ? null : "GroupAdd requires group.id and group.slots";
    case "GroupEdit":
      return isNonEmptyString(child.groupId) && isRecord(child.edits) ? null : "GroupEdit requires groupId and edits";
    case "GroupDel":
      return isNonEmptyString(child.groupId) ? null : "GroupDel requires groupId";
    case "PeriphAdd":
      return isNonEmptyString(child.periphId) ? null : "PeriphAdd requires periphId";
    case "PeriphDel":
      return isNonEmptyString(child.periphId) ? null : "PeriphDel requires periphId";
    default:
      return `unsupported child type: ${child.type}`;
  }
}

/**
 * In-memory model of SIGILS v4.3 `controller.lua` + `factory.lua`.
 *
 * Mirrors the game-side flow that matters for the editor: staged clone ->
 * ordered handler execution -> single save -> commit -> confirmation carrying
 * jsondiffpatch deltas. Batch children must be known mutation types with their
 * required fields; invalid batches are rejected before any mutation.
 */
export class FakeCc {
  factory: Factory;
  sent: WireMessage[] = [];
  /** Number of upcoming saves that should fail, to exercise the rollback path. */
  failSaves = 0;

  private readonly inventories: Record<PeriphId, number>;
  private readonly fluids: Set<PeriphId>;

  constructor(options: FakeCcOptions = {}) {
    this.factory = clone(options.factory ?? emptyFactory());
    this.inventories = { ...(options.inventories ?? {}) };
    this.fluids = new Set(options.fluids ?? []);
  }

  get lastSent(): WireMessage | undefined {
    return this.sent[this.sent.length - 1];
  }

  /** `FactoryGet` is handled inline because its response carries the factory. */
  receive(message: WireMessage): void {
    if (message.type === "FactoryGet") {
      this.sent.push({
        type: "ConfirmationResponse",
        respondingTo: "FactoryGet",
        ...(message.reqId ? { reqId: message.reqId } : {}),
        ok: true,
        factory: clone(this.factory),
      });
      return;
    }

    if (message.type === "BatchRequest") {
      this.receiveBatch(message);
      return;
    }

    const handler = this.handlers[message.type];
    // v4.3 `applySingleRequest` returns silently when no handler exists.
    if (!handler) return;

    this.commit(message, staged => handler.call(this, staged, message));
  }

  /** v4.3 `applyBatchRequest`: contiguous array, ordered children, one save. */
  private receiveBatch(message: WireMessage): void {
    const requests = message.requests;
    const valid = Array.isArray(requests)
      && requests.length > 0
      && requests.every(item => batchChildError(item) === null);
    if (!valid) {
      this.sendConfirmation(message, false);
      return;
    }

    this.commit(message, staged => {
      // Ordered execution: array order is part of the protocol.
      for (const request of requests as WireMessage[]) {
        const handler = this.handlers[request.type];
        if (!handler) throw new Error(`unsupported batch child: ${request.type}`);
        handler.call(this, staged, request);
      }
    });
  }

  private commit(message: WireMessage, run: (staged: Factory) => void): void {
    const before = clone(this.factory);
    const staged = clone(this.factory);

    try {
      run(staged);
    } catch {
      this.sendConfirmation(message, false);
      return;
    }

    if (this.failSaves > 0) {
      this.failSaves -= 1;
      this.sendConfirmation(message, false);
      return;
    }

    this.factory = staged;
    const forward = diff(before, staged);
    this.sendConfirmation(message, true, forward ? [forward] : []);
  }

  private sendConfirmation(message: WireMessage, ok: boolean, deltas: unknown[] = []): void {
    this.sent.push({
      type: "ConfirmationResponse",
      respondingTo: message.type,
      ...(message.reqId ? { reqId: message.reqId } : {}),
      ok,
      diff: deltas,
    });
  }

  private readonly handlers: Record<string, Handler> = {
    PipeAdd: (staged, message) => {
      const pipe = message.pipe as Pipe;
      staged.pipes[pipe.id] = clone(pipe);
    },
    PipeEdit: (staged, message) => {
      const pipe = staged.pipes[message.pipeId as string];
      if (!pipe) throw new Error("pipe not found");
      Object.assign(pipe, message.edits as Partial<Pipe>);
    },
    PipeDel: (staged, message) => {
      delete staged.pipes[message.pipeId as string];
    },
    MachineAdd: (staged, message) => {
      const machine = message.machine as Machine;
      staged.machines[machine.id] = clone(machine);
    },
    MachineEdit: (staged, message) => {
      const machine = staged.machines[message.machineId as string];
      if (!machine) throw new Error("machine not found");
      Object.assign(machine, message.edits as Partial<Machine>);
    },
    MachineDel: (staged, message) => {
      delete staged.machines[message.machineId as string];
    },
    GroupAdd: (staged, message) => {
      const group = message.group as Group;
      staged.groups[group.id] = clone(group);
      if (message.machineId) {
        const machine = staged.machines[message.machineId as string];
        // v4.3 indexes machine.groups without a nil check, which raises.
        if (!machine) throw new Error("machine not found");
        machine.groups = [...machine.groups, group.id];
      }
    },
    GroupEdit: (staged, message) => {
      const group = staged.groups[message.groupId as string];
      if (!group) throw new Error("group not found");
      Object.assign(group, message.edits as Partial<Group>);
    },
    GroupDel: (staged, message) => {
      this.deleteGroup(staged, message.groupId as string);
    },
    PeriphAdd: (staged, message) => {
      const periphId = message.periphId as string;
      const { machine, groups } = this.buildMachine(periphId);
      Object.assign(machine, (message.options as Partial<Machine> | undefined) ?? {});
      delete staged.available[periphId];
      staged.machines[machine.id] = machine;
      for (const group of Object.values(groups)) staged.groups[group.id] = group;
    },
    PeriphDel: (staged, message) => {
      this.deletePeripheral(staged, message.periphId as string);
    },
  };

  /** v4.3 `groupDel`: drops the group, its pipes, and the machine when it empties. */
  private deleteGroup(staged: Factory, groupId: string): void {
    delete staged.groups[groupId];

    for (const [pipeId, pipe] of Object.entries(staged.pipes)) {
      if (pipe.from === groupId || pipe.to === groupId) delete staged.pipes[pipeId];
    }

    for (const machine of Object.values(staged.machines)) {
      if (!machine.groups.includes(groupId)) continue;
      machine.groups = machine.groups.filter(id => id !== groupId);
      if (machine.groups.length === 0) delete staged.machines[machine.id];
      // v4.3 stops after the first machine that owned the group.
      break;
    }
  }

  /** v4.3 `periphDel`: strips the peripheral's slots, deleting groups that empty. */
  private deletePeripheral(staged: Factory, periphId: string): void {
    delete staged.missing[periphId];

    for (const groupId of Object.keys(staged.groups)) {
      const group = staged.groups[groupId];
      if (!group) continue;
      const keptSlots = group.slots.filter(slot => slot.periphId !== periphId);
      if (keptSlots.length === 0) this.deleteGroup(staged, groupId);
      else if (keptSlots.length !== group.slots.length) group.slots = keptSlots;
    }
  }

  /** Mirrors `machine.lua` templates: one group per slot, or one fluid group. */
  private buildMachine(periphId: string): { machine: Machine; groups: Record<string, Group> } {
    const groups: Record<string, Group> = {};
    const machine: Machine = { id: periphId, groups: [] };

    if (this.fluids.has(periphId)) {
      const groupId = `${periphId}:fluids`;
      groups[groupId] = { id: groupId, nickname: "Fluid tank", fluid: true, slots: [{ periphId }] };
      machine.groups.push(groupId);
      return { machine, groups };
    }

    const groupId = `${periphId}:g1`;
    const size = this.inventories[periphId] ?? 1;
    groups[groupId] = {
      id: groupId,
      nickname: "Inventory",
      slots: Array.from({ length: size }, (_, index) => ({ periphId, slot: index + 1 })),
    };
    machine.groups.push(groupId);
    return { machine, groups };
  }

  /**
   * Recompute `missing` / `available` for the peripherals on the network and
   * emit `CcUpdatedFactory`, mirroring `updateWithPeriphChanges`.
   */
  syncPeripherals(currentPeriphIds: PeriphId[]): void {
    const before = clone(this.factory);
    const current = new Set(currentPeriphIds);
    const represented = new Set<PeriphId>();
    for (const group of Object.values(this.factory.groups)) {
      for (const slot of group.slots) represented.add(slot.periphId);
    }

    for (const periphId of represented) if (!current.has(periphId)) this.factory.missing[periphId] = true;
    for (const periphId of current) if (!represented.has(periphId)) this.factory.available[periphId] = true;
    for (const periphId of Object.keys(this.factory.missing)) if (current.has(periphId)) delete this.factory.missing[periphId];
    for (const periphId of Object.keys(this.factory.available)) if (!current.has(periphId)) delete this.factory.available[periphId];

    const delta = diff(before, this.factory);
    if (delta) this.sent.push({ type: "CcUpdatedFactory", diff: [delta] });
  }
}
