import { distributionError, isDistributionId } from '../../factory-model/src/index';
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
  | "FactoryGet" | "FactoryGetResponse" | "CcUpdatedFactory"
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
export interface LogisticsCapabilities { stockPolicy: 1; distributionPolicy: 1 }
export interface SessionCreateRequest extends Request, LogisticsCapabilities { type: "SessionCreate"; sessionId: string }
export interface SessionJoinRequest extends Request, LogisticsCapabilities { type: "SessionJoin"; sessionId: string }
export interface SessionRejoinRequest extends Request, LogisticsCapabilities { type: "SessionRejoin"; sessionId: string; ccReconnectToken: string }
export interface SessionCloseRequest extends Request { type: "SessionClose" }
export interface FactoryGetRequest extends Request { type: "FactoryGet" }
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
export interface PipeEditRequest extends Request { type: "PipeEdit"; pipeId: PipeId; edits: Partial<Pipe> }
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
  | BatchRequest | SessionJoinRequest | SessionCloseRequest | FactoryGetRequest
  | FactoryUpdateRequest | MachineMergeRequest;

/** Runtime guard for the common message envelope. Detailed payload validation follows by type. */
export function isMessageEnvelope(value: unknown): value is { type: string } {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    && typeof (value as Record<string, unknown>).type === "string";
}

export function hasRequestId(value: unknown): value is { type: string; reqId: string } {
  return isMessageEnvelope(value) && typeof (value as Record<string, unknown>).reqId === "string";
}
