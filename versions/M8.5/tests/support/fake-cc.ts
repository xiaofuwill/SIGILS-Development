import { diff } from "jsondiffpatch";
import { LOGISTICS_CAPABILITIES, supportsLogistics } from '../../apps/server/src/capabilities';
import { PIPE_MODES, pipeControlError, recipeGroupError, isPackageGroup, isNumberedItemGroup, validateFactoryReferences } from '../../packages/factory-model/src/index';
import type { Factory, Group, Machine, PeriphId, Pipe } from "../../packages/factory-model/src/index";

export type WireMessage = { type: string; reqId?: string; [key: string]: unknown };

export interface FakeCcOptions {
  factory?: Factory;
  /** Slot count of the inventory that `PeriphAdd` should create for a peripheral. */
  inventories?: Record<PeriphId, number>;
  /** Peripherals that expose tanks (no item inventory) and get a fluid group. */
  fluids?: PeriphId[];
  /** Explicit generated Group ids for `PeriphAdd`, mirroring machine templates. */
  groupPlans?: Record<PeriphId, string[]>;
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


/** Top-level keys accepted for each batch child. `type`/`reqId` are common. */
const REQUEST_KEYS: Record<string, Set<string>> = {
  PipeAdd: new Set(["type", "reqId", "pipe"]),
  PipeEdit: new Set(["type", "reqId", "pipeId", "edits"]),
  PipeDel: new Set(["type", "reqId", "pipeId"]),
  MachineAdd: new Set(["type", "reqId", "machine"]),
  MachineEdit: new Set(["type", "reqId", "machineId", "edits"]),
  MachineDel: new Set(["type", "reqId", "machineId"]),
  GroupAdd: new Set(["type", "reqId", "group", "machineId"]),
  GroupEdit: new Set(["type", "reqId", "groupId", "edits"]),
  GroupDel: new Set(["type", "reqId", "groupId"]),
  PeriphAdd: new Set(["type", "reqId", "periphId", "options"]),
  PeriphDel: new Set(["type", "reqId", "periphId"]),
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === "string";
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isPositiveInteger(value: unknown): boolean {
  return isFiniteNumber(value) && value >= 1 && Number.isInteger(value);
}

/** Reject unknown keys so callers cannot inject identity/relationship fields. */
function allowedKeysError(value: Record<string, unknown>, allowed: Set<string>, label: string): string | null {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) return `${label} contains unsupported field: ${key}`;
  }
  return null;
}

/** JSON arrays are contiguous in JS unless they were built sparsely. */
function contiguousArrayError(value: unknown, label: string): string | null {
  if (!Array.isArray(value)) return `${label} must be an array`;
  for (let index = 0; index < value.length; index += 1) {
    if (!(index in value)) return `${label} must not contain holes`;
  }
  return null;
}

/** Normalized slot identity, mirroring `sigils/batchValidation.lua#slotKey`. */
function slotKey(slot: Record<string, unknown>): string {
  return `${String(slot.periphId)}#${slot.slot === undefined ? "fluid" : String(slot.slot)}`;
}

function slotListError(
  value: unknown,
  label: string,
  options: { nonEmpty?: boolean; requireSlot?: boolean } = {},
): string | null {
  const arrayError = contiguousArrayError(value, label);
  if (arrayError) return arrayError;
  const slots = value as unknown[];
  if (options.nonEmpty && slots.length === 0) return `${label} must not be empty`;

  const seen = new Set<string>();
  for (let index = 0; index < slots.length; index += 1) {
    const slot = slots[index];
    const slotLabel = `${label}[${index + 1}]`;
    if (!isRecord(slot)) return `${slotLabel} must be an object`;
    const keysError = allowedKeysError(slot, new Set(["periphId", "slot"]), slotLabel);
    if (keysError) return keysError;
    if (!isNonEmptyString(slot.periphId)) return `${slotLabel}.periphId must be a non-empty string`;
    if (slot.slot !== undefined) {
      if (!isPositiveInteger(slot.slot)) return `${slotLabel}.slot must be a positive integer`;
    } else if (options.requireSlot) {
      return `${slotLabel}.slot is required for item groups`;
    }

    const key = slotKey(slot);
    if (seen.has(key)) return `${label} duplicates slot ${key}`;
    seen.add(key);
  }
  return null;
}

function coordinatesError(value: Record<string, unknown>, label: string): string | null {
  for (const field of ["x", "y"]) {
    const candidate = value[field];
    if (candidate !== undefined && !isFiniteNumber(candidate)) {
      return `${label}.${field} must be a finite number`;
    }
  }
  return null;
}

function stringArrayError(value: unknown, label: string): string | null {
  const arrayError = contiguousArrayError(value, label);
  if (arrayError) return arrayError;
  const entries = value as unknown[];
  for (let index = 0; index < entries.length; index += 1) {
    if (!isNonEmptyString(entries[index])) return `${label}[${index + 1}] must be a non-empty string`;
  }
  return null;
}

/**
 * Mirrors `sigils/batchValidation.lua`: request shape, field whitelists, nested
 * objects, enums and finite-number checks. Returns `null` when the child is
 * valid, otherwise a diagnostic message.
 */
export function batchChildError(child: unknown): string | null {
  if (!isRecord(child)) return "child must be an object";
  if (typeof child.type !== "string") return "child type must be a string";
  const allowed = REQUEST_KEYS[child.type];
  if (!BATCH_CHILD_TYPES.has(child.type) || !allowed) return `unsupported child type: ${child.type}`;

  const prefix = `child (${child.type})`;
  const keysError = allowedKeysError(child, allowed, prefix);
  if (keysError) return keysError;
  if (child.reqId !== undefined && !isNonEmptyString(child.reqId)) {
    return `${prefix}: reqId must be a non-empty string`;
  }

  switch (child.type) {
    case "PipeAdd": {
      const pipe = child.pipe;
      if (!isRecord(pipe)) return "pipe must be an object";
      const pipeKeysError = allowedKeysError(
        pipe, new Set(["id", "from", "to", "mode", "nickname", "filter", "enabled", "priority", "limit",
          "stockItem", "refillBelow", "refillTo", "reserve", "intervalTicks", "itemRules", "perContainerLimit", "rotate", "skipOffline", "recipeId", "recipeRatio"]), "pipe",
      );
      if (pipeKeysError) return pipeKeysError;
      if (!isNonEmptyString(pipe.id) || !isNonEmptyString(pipe.from) || !isNonEmptyString(pipe.to)) {
        return "pipe requires non-empty id, from and to";
      }
      if (!isOptionalString(pipe.nickname) || !isOptionalString(pipe.filter)) {
        return "pipe nickname/filter must be strings";
      }
      if (pipe.mode !== undefined && !PIPE_MODES.some(m => m === pipe.mode)) return 'unsupported pipe.mode';
      return pipeControlError(pipe);
    }
    case "PipeEdit": {
      if (!isNonEmptyString(child.pipeId)) return "pipeId is required";
      if (!isRecord(child.edits)) return "edits must be an object";
      const editsKeysError = allowedKeysError(child.edits, new Set(["mode", "nickname", "filter", "enabled", "priority", "limit",
        "stockItem", "refillBelow", "refillTo", "reserve", "intervalTicks", "itemRules", "perContainerLimit", "rotate", "skipOffline", "recipeId", "recipeRatio"]), "edits");
      if (editsKeysError) return editsKeysError;
      if (!isOptionalString(child.edits.nickname) || !isOptionalString(child.edits.filter)) {
        return "edits nickname/filter must be strings";
      }
      const mode = child.edits.mode;
      if (mode !== undefined && !PIPE_MODES.some(m => m === mode)) return 'unsupported edits.mode';
      return pipeControlError(child.edits, 'edit');
    }
    case "PipeDel":
      return isNonEmptyString(child.pipeId) ? null : "pipeId is required";
    case "MachineAdd": {
      const machine = child.machine;
      if (!isRecord(machine)) return "machine must be an object";
      const machineKeysError = allowedKeysError(
        machine, new Set(["id", "groups", "nickname", "x", "y"]), "machine",
      );
      if (machineKeysError) return machineKeysError;
      if (!isNonEmptyString(machine.id)) return "machine.id is required";
      const groupsError = stringArrayError(machine.groups, "machine.groups");
      if (groupsError) return groupsError;
      if (!isOptionalString(machine.nickname)) return "machine.nickname must be a string";
      return coordinatesError(machine, "machine");
    }
    case "MachineEdit": {
      if (!isNonEmptyString(child.machineId)) return "machineId is required";
      if (!isRecord(child.edits)) return "edits must be an object";
      // groups / id / peripheral identity are relationship fields, not editable here.
      const editsKeysError = allowedKeysError(child.edits, new Set(["nickname", "x", "y"]), "edits");
      if (editsKeysError) return editsKeysError;
      if (!isOptionalString(child.edits.nickname)) return "edits.nickname must be a string";
      return coordinatesError(child.edits, "edits");
    }
    case "MachineDel":
      return isNonEmptyString(child.machineId) ? null : "machineId is required";
    case "GroupAdd": {
      const group = child.group;
      if (!isRecord(group)) return "group must be an object";
      const groupKeysError = allowedKeysError(
        group, new Set(["id", "slots", "nickname", "x", "y", "fluid"]), "group",
      );
      if (groupKeysError) return groupKeysError;
      if (!isNonEmptyString(group.id)) return "group.id is required";
      if (!isNonEmptyString(child.machineId)) return "machineId is required for GroupAdd";
      const fluid = group.fluid === true;
      const slotsError = slotListError(group.slots, "group.slots", { nonEmpty: true, requireSlot: !fluid });
      if (slotsError) return slotsError;
      if (!isOptionalString(group.nickname)) return "group.nickname must be a string";
      if (group.fluid !== undefined && typeof group.fluid !== "boolean") return "group.fluid must be a boolean";
      return coordinatesError(group, "group");
    }
    case "GroupEdit": {
      if (!isNonEmptyString(child.groupId)) return "groupId is required";
      if (!isRecord(child.edits)) return "edits must be an object";
      // id / owning-machine identity are not editable through GroupEdit.
      const editsKeysError = allowedKeysError(
        child.edits, new Set(["nickname", "x", "y", "fluid", "slots"]), "edits",
      );
      if (editsKeysError) return editsKeysError;
      if (!isOptionalString(child.edits.nickname)) return "edits.nickname must be a string";
      if (child.edits.fluid !== undefined && typeof child.edits.fluid !== "boolean") {
        return "edits.fluid must be a boolean";
      }
      if (child.edits.slots !== undefined) {
        const slotsError = slotListError(child.edits.slots, "edits.slots", {
          nonEmpty: true,
          requireSlot: child.edits.fluid === false,
        });
        if (slotsError) return slotsError;
      }
      return coordinatesError(child.edits, "edits");
    }
    case "GroupDel":
      return isNonEmptyString(child.groupId) ? null : "groupId is required";
    case "PeriphAdd": {
      if (!isNonEmptyString(child.periphId)) return "periphId is required";
      const options = child.options;
      if (options === undefined || options === null) return null;
      if (!isRecord(options)) return "options must be an object";
      // PeriphAdd initialises a Machine; only presentation/placement is safe.
      const optionsKeysError = allowedKeysError(options, new Set(["nickname", "x", "y"]), "options");
      if (optionsKeysError) return optionsKeysError;
      if (!isOptionalString(options.nickname)) return "options.nickname must be a string";
      return coordinatesError(options, "options");
    }
    case "PeriphDel":
      return isNonEmptyString(child.periphId) ? null : "periphId is required";
    default:
      return `unsupported child type: ${child.type}`;
  }
}

/** All Machines that list `groupId` in `machine.groups`. */
function collectGroupOwners(factory: Factory, groupId: string): string[] {
  const owners: string[] = [];
  for (const machine of Object.values(factory.machines)) {
    if (machine.groups.includes(groupId) && !owners.includes(machine.id)) owners.push(machine.id);
  }
  return owners;
}

function duplicateMachineGroup(machine: Machine): string | null {
  const seen = new Set<string>();
  for (const groupId of machine.groups) {
    if (seen.has(groupId)) return groupId;
    seen.add(groupId);
  }
  return null;
}

/** Machine ids that reference at least one of `groupIds`. */
export function collectAffectedMachineIds(factory: Factory, groupIds: Set<string>): Set<string> {
  const machines = new Set<string>();
  for (const machine of Object.values(factory.machines)) {
    if (machine.groups.some(groupId => groupIds.has(groupId))) machines.add(machine.id);
  }
  return machines;
}

/** Mirror of `BatchValidation.collectPeriphDelScope`. */
export function collectPeriphDelScope(
  factory: Factory,
  periphId: string,
): { groups: Set<string>; machines: Set<string>; pipes: Set<string> } {
  const groups = new Set<string>();
  for (const [groupId, group] of Object.entries(factory.groups)) {
    if (group.slots.some(slot => slot.periphId === periphId)) groups.add(groupId);
  }
  const machines = collectAffectedMachineIds(factory, groups);
  const pipes = new Set<string>();
  for (const [pipeId, pipe] of Object.entries(factory.pipes)) {
    if (groups.has(pipe.from) || groups.has(pipe.to)) pipes.add(pipeId);
  }
  return { groups, machines, pipes };
}

/** Snapshot Group table identities so PeriphAdd overwrites can be detected. */
export function captureGroupTables(factory: Factory): Map<string, Group> {
  return new Map(Object.entries(factory.groups));
}

/** Return the first pre-existing Group id whose table was replaced. */
export function findOverwrittenGroup(before: Map<string, Group>, factory: Factory): string | null {
  for (const [groupId, previous] of before) {
    if (factory.groups[groupId] !== previous) return groupId;
  }
  return null;
}

function mergeSet(target: Set<string>, source: Set<string>): void {
  for (const value of source) target.add(value);
}

/** Affected Groups, Machines and Pipes for one request. */
function scopeForRequest(
  factory: Factory,
  request: WireMessage,
): { groups: Set<string>; machines: Set<string>; pipes: Set<string> } {
  if (request.type === "PeriphDel") {
    return collectPeriphDelScope(factory, request.periphId as string);
  }

  const groups = collectAffectedGroupIds([request]);
  const pipes = collectAffectedPipeIds([request]);
  const machines = collectAffectedMachineIds(factory, groups);
  if (request.type === "MachineAdd" && isRecord(request.machine)) {
    machines.add(request.machine.id as string);
  } else if (request.type === "MachineDel") {
    machines.add(request.machineId as string);
  } else if (request.type === "PeriphAdd") {
    // Machine.fromPeriphId uses the peripheral id as the Machine id.
    machines.add(request.periphId as string);
  }
  return { groups, machines, pipes };
}

function groupFinalSlotsError(group: Group, edits: unknown): string | null {
  let fluid = group.fluid === true;
  let slots: unknown = group.slots;
  if (isRecord(edits)) {
    if (edits.fluid !== undefined) fluid = edits.fluid === true;
    if (edits.slots !== undefined) slots = edits.slots;
  }
  return slotListError(slots, "group.slots", { nonEmpty: true, requireSlot: !fluid });
}

function pipeEndpointsError(factory: Factory, pipe: Record<string, unknown>): string | null {
  const from = factory.groups[pipe.from as string];
  const to = factory.groups[pipe.to as string];
  if (!from) return `pipe ${String(pipe.id)} from group not found: ${String(pipe.from)}`;
  if (!to) return `pipe ${String(pipe.id)} to group not found: ${String(pipe.to)}`;
  if ((from.fluid === true) !== (to.fluid === true)) {
    return `pipe ${String(pipe.id)} endpoints must have the same fluid type`;
  }
  return null;
}

/**
 * Factory-dependent checks for one request, mirroring
 * `sigils/batchValidation.lua#validateFactoryIntegrity`.
 */
export function groupIntegrityError(child: unknown, factory: Factory): string | null {
  if (!isRecord(child)) return "child must be an object";

  if (child.type === "GroupAdd") {
    const group = child.group;
    if (!isRecord(group)) return "group must be an object";
    if (!factory.machines[child.machineId as string]) return `machine not found: ${String(child.machineId)}`;
    if (factory.groups[group.id as string]) return `group id already exists: ${String(group.id)}`;
    return groupFinalSlotsError(group as unknown as Group, undefined);
  }

  if (child.type === "GroupEdit") {
    const group = factory.groups[child.groupId as string];
    if (!group) return `group not found: ${String(child.groupId)}`;
    const owners = collectGroupOwners(factory, child.groupId as string);
    if (owners.length !== 1) {
      return `group ${String(child.groupId)} must have exactly one owner, got: ${owners.join(", ")}`;
    }
    const owner = owners[0]!;
    const machine = factory.machines[owner];
    if (!machine) return `machine not found: ${owner}`;
    const duplicate = duplicateMachineGroup(machine);
    if (duplicate) return `machine ${machine.id} lists group twice: ${duplicate}`;
    return groupFinalSlotsError(group, child.edits);
  }

  if (child.type === "GroupDel") {
    const group = factory.groups[child.groupId as string];
    if (!group) return `group not found: ${String(child.groupId)}`;
    const owners = collectGroupOwners(factory, child.groupId as string);
    if (owners.length !== 1) {
      return `group ${String(child.groupId)} must have exactly one owner, got: ${owners.join(", ")}`;
    }
    const owner = owners[0]!;
    const machine = factory.machines[owner];
    if (!machine) return `machine not found: ${owner}`;
    const duplicate = duplicateMachineGroup(machine);
    if (duplicate) return `machine ${machine.id} lists group twice: ${duplicate}`;
    return null;
  }

  if (child.type === "PipeAdd") {
    const pipe = child.pipe;
    if (!isRecord(pipe)) return "pipe must be an object";
    if (factory.pipes[pipe.id as string]) return `pipe id already exists: ${String(pipe.id)}`;
    return pipeEndpointsError(factory, pipe);
  }

  if (child.type === "MachineAdd") {
    const machine = child.machine;
    if (!isRecord(machine)) return "machine must be an object";
    if (factory.machines[machine.id as string]) return `machine id already exists: ${String(machine.id)}`;
    const candidate = machine as unknown as Machine;
    const duplicate = duplicateMachineGroup(candidate);
    if (duplicate) return `machine ${candidate.id} lists group twice: ${duplicate}`;
    for (const groupId of candidate.groups) {
      if (!factory.groups[groupId]) {
        return `machine ${candidate.id} references missing group: ${groupId}`;
      }
      const owners = collectGroupOwners(factory, groupId);
      if (owners.length > 0) {
        return `machine ${candidate.id} references group already owned by ${owners.join(", ")}: ${groupId}`;
      }
    }
    return null;
  }

  if (child.type === "MachineDel") {
    const machine = factory.machines[child.machineId as string];
    if (!machine) return `machine not found: ${String(child.machineId)}`;
    if (machine.groups.length > 0) return `machine still owns groups: ${machine.groups.join(", ")}`;
    return null;
  }

  if (child.type === "PeriphAdd") {
    // Machine.fromPeriphId uses the peripheral id as the Machine id.
    if (factory.machines[child.periphId as string]) {
      return `machine id already exists: ${String(child.periphId)}`;
    }
    return null;
  }

  return null;
}

/** Mirror of `BatchValidation.collectAffectedGroupIds`. */
export function collectAffectedGroupIds(requests: unknown[]): Set<string> {
  const affected = new Set<string>();
  for (const request of requests) {
    if (!isRecord(request)) continue;
    if (request.type === "GroupAdd" && isRecord(request.group) && isNonEmptyString(request.group.id)) {
      affected.add(request.group.id);
    } else if ((request.type === "GroupEdit" || request.type === "GroupDel")
      && isNonEmptyString(request.groupId)) {
      affected.add(request.groupId);
    } else if (request.type === "MachineAdd" && isRecord(request.machine)
      && Array.isArray(request.machine.groups)) {
      for (const groupId of request.machine.groups) {
        if (isNonEmptyString(groupId)) affected.add(groupId);
      }
    }
  }
  return affected;
}

/** Mirror of `BatchValidation.collectAffectedPipeIds`. */
export function collectAffectedPipeIds(requests: unknown[]): Set<string> {
  const affected = new Set<string>();
  for (const request of requests) {
    if (!isRecord(request)) continue;
    if (request.type === "PipeAdd" && isRecord(request.pipe) && isNonEmptyString(request.pipe.id)) {
      affected.add(request.pipe.id);
    } else if (request.type === "PipeEdit" && isNonEmptyString(request.pipeId)) {
      affected.add(request.pipeId);
    }
  }
  return affected;
}

/** Mirror of `BatchValidation.validateFactoryReferences`, run on the staged Factory. */
export function factoryReferencesError(
  factory: Factory,
  affectedGroupIds: Set<string>,
  affectedPipeIds: Set<string> = new Set(),
  affectedMachineIds: Set<string> = new Set(),
): string | null {
  const machines = new Map<string, Machine>();
  for (const groupId of affectedGroupIds) {
    if (!factory.groups[groupId]) continue;
    const owners = collectGroupOwners(factory, groupId);
    if (owners.length !== 1) {
      return `group ${groupId} must have exactly one owner, got: ${owners.join(", ")}`;
    }
    const owner = owners[0]!;
    const machine = factory.machines[owner];
    if (!machine) return `machine not found: ${owner}`;
    machines.set(owner, machine);
  }
  for (const machineId of affectedMachineIds) {
    const machine = factory.machines[machineId];
    if (machine) machines.set(machineId, machine);
  }

  if (factory.distributions && Object.keys(factory.distributions).length) {
    const error = validateFactoryReferences(factory).find(issue => issue.path.startsWith('distributions.'));
    if (error) return error.message;
  }
  const recipeError = recipeGroupError(factory.pipes);
  if (recipeError) return recipeError.message;
  const checkedPipes = new Set<string>();
  const checkPipe = (pipeId: string): string | null => {
    if (checkedPipes.has(pipeId)) return null;
    checkedPipes.add(pipeId);
    const pipe = factory.pipes[pipeId];
    if (!pipe) return null;
    const error = pipeControlError(pipe) ?? pipeEndpointsError(factory, pipe as unknown as Record<string, unknown>);
    if (error) return error;
    if (pipe.mode === 'container' && (!isNumberedItemGroup(factory.groups[pipe.from]) || !isNumberedItemGroup(factory.groups[pipe.to])))
      return '按容器模式仅支持普通编号物品槽';
    if (pipe.itemRules) {
      if ([factory.groups[pipe.from], factory.groups[pipe.to]].some(g => !g || g.fluid || !g.slots.length || isPackageGroup(g)))
        return '多物品规则仅支持普通物品管道';

    }
    return null;
  };

  for (const pipeId of affectedPipeIds) {
    const error = checkPipe(pipeId);
    if (error) return error;
  }
  for (const [pipeId, pipe] of Object.entries(factory.pipes)) {
    if (affectedGroupIds.has(pipe.from) || affectedGroupIds.has(pipe.to)) {
      const error = checkPipe(pipeId);
      if (error) return error;
    }
  }

  for (const machine of machines.values()) {
    const duplicate = duplicateMachineGroup(machine);
    if (duplicate) return `machine ${machine.id} lists group twice: ${duplicate}`;
    for (const ownedGroupId of machine.groups) {
      if (!factory.groups[ownedGroupId]) {
        return `machine ${machine.id} references missing group: ${ownedGroupId}`;
      }
    }

    const seen = new Map<string, string>();
    for (const groupId of machine.groups) {
      const group = factory.groups[groupId];
      if (!group) continue;
      for (const slot of group.slots) {
        const key = slotKey(slot as unknown as Record<string, unknown>);
        const owner = seen.get(key);
        if (owner) {
          return `slot ${key} on machine ${machine.id} is referenced by both ${owner} and ${groupId}`;
        }
        seen.set(key, groupId);
      }
    }
  }
  return null;
}

/** Backward-compatible alias: slot ownership only. */
export function slotOwnershipError(factory: Factory, affectedGroupIds: Set<string>): string | null {
  return factoryReferencesError(factory, affectedGroupIds);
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
  /** Number of save attempts, mirroring `Factory.saveFactory` calls. */
  saveCount = 0;

  private readonly inventories: Record<PeriphId, number>;
  private readonly fluids: Set<PeriphId>;
  private readonly groupPlans: Record<PeriphId, string[]>;

  constructor(options: FakeCcOptions = {}) {
    this.factory = clone(options.factory ?? emptyFactory());
    this.inventories = { ...(options.inventories ?? {}) };
    this.fluids = new Set(options.fluids ?? []);
    this.groupPlans = { ...(options.groupPlans ?? {}) };
  }

  get lastSent(): WireMessage | undefined {
    return this.sent[this.sent.length - 1];
  }

  /** `FactoryGet` is handled inline because its response carries the factory. */
  receive(message: WireMessage): void {
    if (message.type === "FactoryGet") {
      if (!supportsLogistics(message)) {
        this.sendConfirmation(message, false, [], 'Missing M8.3 capabilities');
        return;
      }
      this.sent.push({
        ...LOGISTICS_CAPABILITIES,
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

    const schemaError = batchChildError(message);
    if (schemaError) {
      this.sendConfirmation(message, false, [], schemaError);
      return;
    }
    const integrityError = groupIntegrityError(message, this.factory);
    if (integrityError) {
      this.sendConfirmation(message, false, [], integrityError);
      return;
    }

    const scope = scopeForRequest(this.factory, message);
    this.commit(
      message,
      staged => handler.call(this, staged, message),
      staged => factoryReferencesError(staged, scope.groups, scope.pipes, scope.machines),
      message.type === "PeriphAdd",
    );
  }

  /** v4.3 `applyBatchRequest`: contiguous array, ordered children, one save. */
  private receiveBatch(message: WireMessage): void {
    const requests = message.requests;
    if (!Array.isArray(requests) || requests.length === 0) {
      this.sendConfirmation(message, false, [], "requests must be a non-empty array");
      return;
    }
    for (const request of requests) {
      const error = batchChildError(request);
      if (error) {
        this.sendConfirmation(message, false, [], error);
        return;
      }
    }
    const affectedGroups = new Set<string>();
    const affectedMachines = new Set<string>();
    const affectedPipes = new Set<string>();

    this.commit(message, staged => {
      // Ordered execution: array order is part of the protocol.
      for (const [index, request] of (requests as WireMessage[]).entries()) {
        const integrityError = groupIntegrityError(request, staged);
        if (integrityError) throw new Error(integrityError);

        const scope = scopeForRequest(staged, request);
        mergeSet(affectedGroups, scope.groups);
        mergeSet(affectedMachines, scope.machines);
        mergeSet(affectedPipes, scope.pipes);

        const groupRefs = request.type === "PeriphAdd" ? captureGroupTables(staged) : null;
        const handler = this.handlers[request.type];
        if (!handler) throw new Error(`unsupported batch child: ${request.type}`);
        handler.call(this, staged, request);

        if (groupRefs) {
          const overwritten = findOverwrittenGroup(groupRefs, staged);
          if (overwritten) {
            throw new Error(
              `request ${index + 1} (${request.type}): periph add would overwrite group id: ${overwritten}`,
            );
          }
        }
      }
    }, staged => factoryReferencesError(staged, affectedGroups, affectedPipes, affectedMachines));
  }

  private commit(
    message: WireMessage,
    run: (staged: Factory) => void,
    validate?: (staged: Factory) => string | null,
    protectGroupTables = false,
  ): void {
    const before = clone(this.factory);
    const staged = clone(this.factory);
    const groupTables = protectGroupTables ? captureGroupTables(staged) : null;

    try {
      run(staged);
      if (groupTables) {
        const overwritten = findOverwrittenGroup(groupTables, staged);
        if (overwritten) throw new Error(`periph add would overwrite group id: ${overwritten}`);
      }
      const validationError = validate?.(staged);
      if (validationError) throw new Error(validationError);
    } catch (error) {
      this.sendConfirmation(message, false, [], error instanceof Error ? error.message : undefined);
      return;
    }

    // Validation succeeded; this mirrors the single Factory.saveFactory call.
    this.saveCount += 1;
    if (this.failSaves > 0) {
      this.failSaves -= 1;
      this.sendConfirmation(message, false);
      return;
    }

    this.factory = staged;
    const forward = diff(before, staged);
    // The CC encoder replaces a whole rule table, never individual array slots.
    const changes = (forward as { pipes?: Record<string, unknown> } | undefined)?.pipes;
    for (const [id, change] of Object.entries(changes ?? {})) {
      const oldRules = before.pipes[id]?.itemRules, newRules = staged.pipes[id]?.itemRules;
      if (oldRules && newRules && change && typeof change === 'object' && 'itemRules' in change)
        change.itemRules = [oldRules, newRules];
    }
    this.sendConfirmation(message, true, forward ? [forward] : []);
  }

  private sendConfirmation(message: WireMessage, ok: boolean, deltas: unknown[] = [], failure?: string): void {
    this.sent.push({
      type: "ConfirmationResponse",
      respondingTo: message.type,
      ...(message.reqId ? { reqId: message.reqId } : {}),
      ok,
      diff: deltas,
      ...(!ok && failure ? { message: failure } : {}),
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
      const edits = clone(message.edits as Record<string, unknown>);
      if (edits.itemRules === false) {
        delete pipe.itemRules;
        delete edits.itemRules;
      }
      Object.assign(pipe, edits);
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

    const planned = this.groupPlans[periphId];
    if (planned) {
      planned.forEach((groupId, index) => {
        groups[groupId] = { id: groupId, slots: [{ periphId, slot: index + 1 }] };
        machine.groups.push(groupId);
      });
      return { machine, groups };
    }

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
