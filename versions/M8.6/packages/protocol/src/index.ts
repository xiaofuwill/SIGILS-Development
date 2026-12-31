import { distributionError, isDistributionId, itemId } from '../../factory-model/src/index';
import type { Distribution, DistributionId, Factory, Group, GroupId, Machine, MachineId, PeriphId, Pipe, PipeId } from "../../factory-model/src/index";

export const FACTORY_UPDATE_REQUEST_TYPES = [
  "PipeAdd", "PipeEdit", "PipeDel", "MachineAdd", "MachineEdit", "MachineDel",
  "GroupAdd", "GroupEdit", "GroupDel", "PeriphAdd", "PeriphDel",
  "DistributionAdd", "DistributionEdit", "DistributionDel",
] as const;
export type FactoryUpdateRequestType = typeof FACTORY_UPDATE_REQUEST_TYPES[number];

/**
 * Mutations that must be sent on their own, never inside a BatchRequest.
 * The controller validates `MachineMerge` as a single request because the
 * two-machine transfer is one atomic intent (see M7.2 RFC v2 §2).
 */
export const SINGLE_ONLY_REQUEST_TYPES = ["MachineMerge"] as const;
export type SingleOnlyRequestType = typeof SINGLE_ONLY_REQUEST_TYPES[number];

export function isSingleOnlyRequestType(value: unknown): value is SingleOnlyRequestType {
  return typeof value === "string" && (SINGLE_ONLY_REQUEST_TYPES as readonly string[]).includes(value);
}

/** Guards request types before they are written to the wire. */
export function isFactoryUpdateRequestType(value: unknown): value is FactoryUpdateRequestType {
  return typeof value === "string" && (FACTORY_UPDATE_REQUEST_TYPES as readonly string[]).includes(value);
}
export type MessageType =
  | "BatchRequest" | "ConfirmationResponse" | "IdleTimeout"
  | "SessionCreate" | "SessionJoin" | "SessionRejoin" | "SessionClose"
  | "FactoryGet" | "FactoryGetResponse" | "CcUpdatedFactory" | "CcConnectionChanged" | "MonitorGet" | "MonitorSample"
  | SingleOnlyRequestType
  | FactoryUpdateRequestType;

export interface Message { type: MessageType }
export interface Request extends Message { reqId: string }
/** v4.3 batches only dispatch factory-update handlers; other message types are ignored. */
export interface BatchRequest extends Request { type: "BatchRequest"; requests: FactoryUpdateRequest[] }
export interface ConfirmationResponse extends Message {
  type: "ConfirmationResponse";
  respondingTo: MessageType;
  reqId?: string;
  ok: boolean;
  error?: ErrorType;
  message?: string;
  ccReconnectToken?: string;
}
export interface IdleTimeout extends Message { type: "IdleTimeout"; message: string }
export interface LogisticsCapabilities { stockPolicy: 1; distributionPolicy: 1; itemRules: 1; itemDistribution: 1 }
export interface SessionCreateRequest extends Request, LogisticsCapabilities { type: "SessionCreate"; sessionId: string }
export interface SessionJoinRequest extends Request, LogisticsCapabilities { type: "SessionJoin"; sessionId: string }
export interface SessionRejoinRequest extends Request, LogisticsCapabilities { type: "SessionRejoin"; sessionId: string; ccReconnectToken: string }
export interface SessionCloseRequest extends Request { type: "SessionClose" }
export interface FactoryGetRequest extends Request, LogisticsCapabilities { type: "FactoryGet" }
export interface MonitorGetRequest extends Request {
  type: 'MonitorGet';
  groupIds: GroupId[];
  manual: boolean;
  itemPipeId?: PipeId;
  itemDistributionId?: DistributionId;
  distributionItemId?: string;
  devicePipeId?: PipeId;
  deviceOffset?: number;
}

/** Reject invalid selectors before transport (including nulls lost by Lua conversion). */
export function monitorSelectorError(q: Record<string, unknown>): string | null {
  if (q.type !== 'MonitorGet') return null;
  if ('devicePipeId' in q) {
    if (typeof q.devicePipeId !== 'string' || !q.devicePipeId || new TextEncoder().encode(q.devicePipeId).length > 512)
      return 'devicePipeId 须为单个管道 ID';
    if ('itemPipeId' in q || 'itemDistributionId' in q || 'distributionItemId' in q) return '设备与物品明细互斥';
  }
  if ('deviceOffset' in q && (!('devicePipeId' in q) || !count(q.deviceOffset) || q.deviceOffset > 2147483647))
    return '设备偏移须为非负整数，并指定 devicePipeId';
  if ('itemPipeId' in q) {
    if (typeof q.itemPipeId !== 'string' || !q.itemPipeId || new TextEncoder().encode(q.itemPipeId).length > 512) return 'itemPipeId 须为单个管道 ID';
    if ('itemDistributionId' in q || 'distributionItemId' in q) return 'itemPipeId 与分配组明细互斥';
  }
  if ('itemDistributionId' in q && (!isDistributionId(q.itemDistributionId) || new TextEncoder().encode(q.itemDistributionId).length > 512)) return 'itemDistributionId 须为分配组 ID';
  if ('distributionItemId' in q && (!('itemDistributionId' in q) || !itemId(q.distributionItemId)))
    return 'distributionItemId 须为物品注册 ID，并指定 itemDistributionId';
  return null;
}
export const PIPE_STATES = ['moving','idle','empty','blocked','filtered','satisfied','reserved','waiting','missing','disabled','error'] as const;
export const DISTRIBUTION_STATES = [...PIPE_STATES,'paused','unavailable'] as const;
export const ITEM_REASONS = [...PIPE_STATES,'interval','condition','unknown','pipeLimit','pushLimit','pending','partial',
  'paused','groupLimit','remainder'] as const;
export interface ItemCheck {
  /** One-based position in the saved conditions array. */
  index: number;
  value?: number;
  result: 'true' | 'false' | 'unknown';
}
export interface ItemDetails {
  pipeId: PipeId;
  sampledAtMs: number;
  rows: Array<{
    itemId: string;
    reason: string;
    atMs?: number;
    total: number;
    recent5: number;
    recent60: number;
    source?: number;
    target?: number;
    available?: number;
    checks?: ItemCheck[];
  }>;
}
export type DistributionItemMember = ItemDetails['rows'][number] & { pipeId: PipeId };
export interface DistributionDetails {
  distributionId: DistributionId;
  sampledAtMs: number;
  /** At most 16 summary rows; one row with at most 64 members on drill-down. */
  rows: Array<{
    itemId: string;
    state: string;
    /** Candidate count, not an inventory quantity. */
    available: number;
    total: number;
    recent5: number;
    recent60: number;
    members?: DistributionItemMember[];
  }>;
}
export const TRANSPORT_STATES = ['running','audit','halt','review','blocked'] as const;
export const SAFETY_DEVICE_LIMIT = 12;
export interface TransportSafety {
  state: typeof TRANSPORT_STATES[number];
  count: number;
  inflight: number;
  reason?: string;
  devices?: string[];
}
export interface MonitorSample extends Message {
  type: 'MonitorSample';
  reqId: string;
  ok: boolean;
  groups?: Record<GroupId, unknown>;
  pipes?: Record<PipeId, unknown>;
  distributions?: Record<DistributionId, unknown>;
  itemDetails?: ItemDetails;
  distributionDetails?: DistributionDetails;
  devices?: DevicePage;
  safety?: TransportSafety;
}
export type MonitorSelector = Pick<MonitorGetRequest, 'itemPipeId' | 'itemDistributionId' | 'distributionItemId' | 'devicePipeId' | 'deviceOffset'>;

export const DEVICE_PAGE_SIZE = 16;
export interface DevicePage {
  pipeId: PipeId;
  offset: number;
  total: number;
  online: number;
  recent: number;
  rejected: number;
  rows: Array<{
    id: string; online: boolean; sent: number; received: number; refused: number; ageMs: number;
    missingItem?: string; needed?: number; unknown?: boolean;
  }>;
}

const sampleRecord = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const count = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;
const counts = (x: Record<string, unknown>) => count(x.total) && count(x.recent5) && count(x.recent60)
  && x.recent5 <= x.recent60 && x.recent60 <= x.total;

export function validDevicePage(value: unknown, query: MonitorSelector): value is DevicePage {
  if (!query.devicePipeId || monitorSelectorError({type:'MonitorGet', ...query}) || !sampleRecord(value) ||
      value.pipeId !== query.devicePipeId || value.offset !== (query.deviceOffset ?? 0) || !count(value.offset) ||
      !count(value.total) || !count(value.online) || !count(value.recent) || !count(value.rejected) ||
      !Array.isArray(value.rows) || value.rows.length !== Math.min(DEVICE_PAGE_SIZE, Math.max(0, value.total - value.offset))) return false;
  const ids = new Set<string>();
  let online = 0, recent = 0, rejected = 0;
  for (const row of value.rows) {
    if (!sampleRecord(row) || typeof row.id !== 'string' || !row.id || ids.has(row.id) || typeof row.online !== 'boolean' ||
        !count(row.sent) || !count(row.received) || !count(row.refused) ||
        (row.sent || row.received ? !count(row.ageMs) : row.ageMs !== -1) ||
        ('missingItem' in row && !itemId(row.missingItem)) || ('needed' in row && !count(row.needed)) ||
        ('unknown' in row && typeof row.unknown !== 'boolean')) return false;
    ids.add(row.id);
    if (row.online) online++;
    if (count(row.ageMs) && row.ageMs < 60000) recent++;
    if (row.refused) rejected++;
  }
  const other = value.total - ids.size;
  return value.online >= online && value.online <= online + other && value.recent >= recent && value.recent <= recent + other &&
    value.rejected >= rejected && value.rejected <= rejected + other;
}

/** Bound and correlate drill-down data independently from the factory mutation ledger. */
export function validDistributionDetails(value: unknown, query: MonitorSelector): value is DistributionDetails {
  if (!query.itemDistributionId || query.itemPipeId || !sampleRecord(value) || value.distributionId !== query.itemDistributionId ||
      !count(value.sampledAtMs) || !Array.isArray(value.rows) || value.rows.length > 16) return false;
  const selected = query.distributionItemId;
  if (selected !== undefined && value.rows.length !== 1) return false;
  const items = new Set<string>();
  for (const row of value.rows) {
    if (!sampleRecord(row) || !itemId(row.itemId) || items.has(row.itemId) || !counts(row) ||
        !DISTRIBUTION_STATES.some(state => state === row.state) || !count(row.available) || row.available > 64) return false;
    items.add(row.itemId);
    if (selected === undefined) {
      if ('members' in row) return false;
      continue;
    }
    if (selected !== row.itemId || !Array.isArray(row.members) || row.members.length > 64 || row.available > row.members.length) return false;
    const pipes = new Set<string>();
    for (const m of row.members) {
      if (!sampleRecord(m) || m.itemId !== selected || typeof m.pipeId !== 'string' || !m.pipeId || pipes.has(m.pipeId) ||
          !ITEM_REASONS.some(reason => reason === m.reason) || !counts(m)) return false;
      pipes.add(m.pipeId);
      for (const key of ['atMs','source','target','available']) if (key in m && !count(m[key])) return false;
      if ('checks' in m && (!Array.isArray(m.checks) || m.checks.length > 4 || m.checks.some((c: unknown, i: number) =>
        !sampleRecord(c) || c.index !== i + 1 || ('value' in c && !count(c.value)) ||
        !['true','false','unknown'].some(result => result === c.result)))) return false;
    }
  }
  return true;
}
export interface FactoryGetResponse extends ConfirmationResponse, LogisticsCapabilities {
  type: "ConfirmationResponse"; respondingTo: "FactoryGet"; reqId: string; ok: true; factory: Factory;
}
export interface FactoryUpdateResponse extends ConfirmationResponse {
  type: "ConfirmationResponse";
  respondingTo: FactoryUpdateRequestType | 'BatchRequest';
  dissolvedDistributionIds?: DistributionId[];
  reqId: string;
  ok: true;
  diff: unknown[];
}
/** Relay to editor: invalidate the previous controller snapshot even on a live replacement. */
export interface CcConnectionChanged extends Message { type: 'CcConnectionChanged'; online: boolean }
export interface CcUpdatedFactory extends Message { type: "CcUpdatedFactory"; diff: unknown[] }

export interface DistributionAddRequest extends Request { type: 'DistributionAdd'; distributionId: DistributionId; distribution: Distribution }
export interface DistributionEditRequest extends Request { type: 'DistributionEdit'; distributionId: DistributionId; distribution: Distribution }
export interface DistributionDelRequest extends Request { type: 'DistributionDel'; distributionId: DistributionId }

/** DistributionEdit is a complete replacement, never a patch. CC validates references on the final staged factory. */
export function distributionRequestError(request: Record<string, unknown>, child = false): string | null {
  const {type, distributionId, distribution} = request;
  if (type !== 'DistributionAdd' && type !== 'DistributionEdit' && type !== 'DistributionDel') return null;
  if (!isDistributionId(distributionId)) return '无效的分配组 ID。';
  if (request.reqId !== undefined && (typeof request.reqId !== 'string' || !request.reqId)) return '无效请求 ID。';
  for (const key of Object.keys(request)) {
    if (key === 'type' || key === 'reqId' || key === 'distributionId') continue;
    if (key === 'v' && !child && request.v === 2) continue;
    if (key === 'distribution' && type !== 'DistributionDel') continue;
    return type + ' 不支持字段：' + key;
  }
  return type === 'DistributionDel' ? null : distributionError(distribution);
}

export interface PipeAddRequest extends Request { type: "PipeAdd"; pipe: Pipe }
/** Empty nickname means remove the optional nickname property; empty filter remains a valid filter. */
export type PipeEdits = Partial<Omit<Pipe, 'itemRules'>> & { itemRules?: NonNullable<Pipe['itemRules']> | false };
export interface PipeEditRequest extends Request { type: "PipeEdit"; pipeId: PipeId; edits: PipeEdits }
export interface PipeDelRequest extends Request { type: "PipeDel"; pipeId: PipeId }
export interface MachineAddRequest extends Request { type: "MachineAdd"; machine: Machine }
export interface MachineEditRequest extends Request { type: "MachineEdit"; machineId: MachineId; edits: Partial<Machine> }
export interface MachineDelRequest extends Request { type: "MachineDel"; machineId: MachineId }
export interface MachineMergeRequest extends Request {
  type: "MachineMerge";
  sourceMachineId: MachineId;
  targetMachineId: MachineId;
}
export interface GroupAddRequest extends Request { type: "GroupAdd"; group: Group; machineId: MachineId }
export interface GroupEditRequest extends Request { type: "GroupEdit"; groupId: GroupId; edits: Partial<Group> }
export interface GroupDelRequest extends Request { type: "GroupDel"; groupId: GroupId }
export interface PeriphAddRequest extends Request { type: "PeriphAdd"; periphId: PeriphId; options?: Partial<Machine> }
export interface PeriphDelRequest extends Request { type: "PeriphDel"; periphId: PeriphId }

export type ErrorType = "UnknownError" | "PeerNotConnected" | "SessionIdNotExist" | "SessionHasEditor" | "SessionIdTaken" | "BadReconnectToken";
export type FactoryUpdateRequest =
  | DistributionAddRequest | DistributionEditRequest | DistributionDelRequest
  | PipeAddRequest | PipeEditRequest | PipeDelRequest
  | MachineAddRequest | MachineEditRequest | MachineDelRequest
  | GroupAddRequest | GroupEditRequest | GroupDelRequest
  | PeriphAddRequest | PeriphDelRequest;
export type EditorRequest =
  | BatchRequest | SessionJoinRequest | SessionCloseRequest | FactoryGetRequest | MonitorGetRequest
  | FactoryUpdateRequest | MachineMergeRequest;

/** Runtime guard for the common message envelope. Detailed payload validation follows by type. */
export function isMessageEnvelope(value: unknown): value is { type: string } {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    && typeof (value as Record<string, unknown>).type === "string";
}

export function hasRequestId(value: unknown): value is { type: string; reqId: string } {
  return isMessageEnvelope(value) && typeof (value as Record<string, unknown>).reqId === "string";
}
