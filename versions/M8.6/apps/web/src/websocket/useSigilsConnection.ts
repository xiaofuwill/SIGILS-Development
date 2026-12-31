import { useCallback, useEffect, useRef, useState } from "react";
import { diff, patch, type Delta } from "jsondiffpatch";
import { LOGISTICS_CAPABILITIES, supportsLogistics } from '../../../server/src/capabilities';
import { frames, Receiver } from '../../../server/src/frames';
import { reconcileMachineMerge } from '../mergeReconcile';
import { compactRequest } from '../../../../packages/protocol/src/compact';
import { encodeFactory, decodeFactory } from '../../../../packages/factory-model/src/slotCodec';
import type { Distribution, Factory, Pipe } from "../../../../packages/factory-model/src/index";
import { isDistributionId } from "../../../../packages/factory-model/src/index";
import { isFactoryUpdateRequestType, isSingleOnlyRequestType, validDistributionDetails, validDevicePage, type MonitorSelector } from "../../../../packages/protocol/src/index";
import { classifyRequest, FactorySyncGuard, type RequestKind, type SyncGuardSnapshot } from "./syncGuard";
import {
  matchPending,
  readConfirmationEnvelope,
  validateSnapshotCoverage,
  validateSuccessPayload,
  type PendingSnapshot,
} from "./responseGuard";

export type ConnectionStatus = "offline" | "connecting" | "joining" | "loading" | "connected" | "reconnecting" | "error";

type MergeCheck = (snapshot: Factory) => { outcome: "success" | "not_applied" | "unresolved"; reason: string };

export type RequestResult = {
  mergeCheck?: ReturnType<MergeCheck> | undefined;
  reqId: string;
  type: string;
  ok: boolean;
  message?: string;
  /** Auto-dissolutions reported by the controller on a committed cascade. */
  dissolvedDistributionIds?: string[];
  /** No response arrived before the deadline: the outcome is unknown, not failed. */
  timedOut?: boolean;
  /** Request was terminated by a connection/session lifecycle event before any response. */
  aborted?: boolean;
  /** FactoryGet only: validated snapshot bound to this exact request (isolated clone). */
  snapshot?: Factory;
  /** FactoryGet only: whether the snapshot covered all mutations issued before it. */
  coverageOk?: boolean;
  /** Session code and connection epoch captured when the request was sent. */
  sessionCode?: string;
  epoch?: number;
};

type PendingRequest = {
  batch: ReturnType<typeof batchWrites>;
  distributionWrites: Map<string, Distribution | undefined>;
  itemWrites: Map<string, unknown>;
  containerWrites: Map<string, ContainerFields>;
  checkMerge?: MergeCheck | undefined;
  type: string;
  timer: number;
  sessionCode: string;
  epoch: number;
  mutationSeq: number;
  kind: RequestKind;
};
type ConnectionOptions = {
  onFactoryUpdate?: (factory: Factory) => void;
};

const RECONNECT_DELAY_MS = 3000;
const REQUEST_TIMEOUT_MS = 15000;
const HEARTBEAT_INTERVAL_MS = 45000;
const HEARTBEAT_TIMEOUT_MS = 60000;

/** Editor-originated messages that are not factory mutations. */
const EDITOR_MESSAGE_TYPES = new Set(["FactoryGet", "SessionJoin", "SessionClose", "BatchRequest"]);

/**
 * Reject anything the v4.3 controller would silently ignore. A batch item with an
 * unknown type still produces `ok: true`, so a typo must be caught before sending.
 */
function assertSupportedRequest(request: { type: string; [key: string]: unknown }): void {
  if (isFactoryUpdateRequestType(request.type)) return;
  if (isSingleOnlyRequestType(request.type)) return;
  if (!EDITOR_MESSAGE_TYPES.has(request.type)) throw new Error(`不支持的消息类型：${request.type}`);
  if (request.type !== "BatchRequest") return;

  const requests = request.requests;
  if (!Array.isArray(requests) || requests.length === 0) throw new Error("BatchRequest 至少需要包含一个请求。");
  for (const child of requests) {
    const type = (child as { type?: unknown } | null)?.type;
    if (!isFactoryUpdateRequestType(type)) throw new Error(`BatchRequest 包含不支持的类型：${String(type)}`);
  }
}

function newRequestId(): string {
  return crypto.randomUUID();
}

/** 同步相关日志：包含 reqId、类型、Session / epoch，便于排查错配与迟到响应。 */
function logSync(reason: string, details: Record<string, unknown>): void {
  console.warn(`[sigils-sync] ${reason}`, details);
}

// Clipboard clears may be encoded by omitting default values. Container-only
// settings and itemRules are checked separately, including whole-table edits.
const pipeDefaults = {
  nickname: '', mode: 'natural', filter: '', priority: 0, limit: 0, intervalTicks: 0,
  stockItem: '', reserve: 0, refillBelow: 0, refillTo: 0, enabled: true,
} satisfies Partial<Pipe>;
const pipeKeys = Object.keys(pipeDefaults) as (keyof typeof pipeDefaults)[];

// Capture only explicit fields at send time. Each axis / setting is last-write
// wins; unrelated edits and the number or ordering of deltas are not evidence.
function batchWrites(request: Record<string, unknown>) {
  const requests = request.type === 'BatchRequest' && Array.isArray(request.requests) ? request.requests : [request];
  const merge = request.type === 'MachineMerge'
    ? {sourceMachineId:String(request.sourceMachineId),targetMachineId:String(request.targetMachineId)} : undefined;
  const removed = new Set<string>();
  const added = new Map<string,{from:string;to:string}>();
  const machineNames = new Map<string,string>();
  const machines = new Map<string, {x?: number; y?: number}>();
  const groupNames = new Map<string, string>();
  const pipes = new Map<string, Map<keyof typeof pipeDefaults, unknown>>();
  for (const q of requests) {
    if (q.type === 'MachineDel') {machines.delete(q.machineId);machineNames.delete(q.machineId);}
    if (q.type === 'MachineEdit' && typeof q.edits?.nickname === 'string') machineNames.set(q.machineId,q.edits.nickname);
    if (q.type === 'PipeDel') {removed.add(q.pipeId);added.delete(q.pipeId);}
    if (q.type === 'PipeAdd' && q.pipe) {
      removed.delete(q.pipe.id);
      added.set(q.pipe.id,{from:q.pipe.from,to:q.pipe.to});
    }
    if (q.type === 'GroupDel') groupNames.delete(q.groupId);
    if (q.type === 'GroupEdit' && typeof q.edits?.nickname === 'string')
      groupNames.set(q.groupId, q.edits.nickname);
    if (q.type === 'PipeDel') pipes.delete(q.pipeId);
    if (!q.edits || typeof q.edits !== 'object') continue;
    if (q.type === 'MachineEdit') {
      const pos = machines.get(q.machineId) ?? {};
      for (const axis of ['x','y'] as const) {
        if (q.edits[axis] === undefined) continue;
        pos[axis] = q.edits[axis];
        machines.set(q.machineId, pos);
      }
    } else if (q.type === 'PipeEdit') {
      const fields = pipes.get(q.pipeId) ?? new Map<keyof typeof pipeDefaults, unknown>();
      for (const key of pipeKeys) {
        if (q.edits[key] === undefined) continue;
        fields.set(key, q.edits[key]);
        pipes.set(q.pipeId, fields);
      }
    }
  }
  // A reconnect is a same-ID replacement. Verify it before publishing the snapshot.
  const [remove,add]=requests;
  const replacement:Pipe|undefined=remove?.type==='PipeDel' && add?.type==='PipeAdd' && remove.pipeId===add.pipe?.id &&
    (requests.length===2 || (requests.length===3 && ['DistributionAdd','DistributionEdit'].includes(requests[2]?.type)))
    ? structuredClone(add.pipe) : undefined;
  return { machines, pipes, groupNames, replacement, removed, added, machineNames, merge };
}

function verifyBatch(before: Factory, next: Factory, batch: PendingRequest['batch'] | undefined) {
  if (!batch) return;
  if (batch.merge && reconcileMachineMerge(before,batch.merge,next).outcome !== 'success')
    throw Error('合并回执与预期的机器、容器或管道不一致，请重新同步核对');
  for (const id of batch.removed) if (Object.prototype.hasOwnProperty.call(next.pipes,id))
    throw Error('删除回执中仍有原管道，请重新同步核对');
  for (const [id,ends] of batch.added) {
    const p=next.pipes[id];
    if (!p || p.from!==ends.from || p.to!==ends.to) throw Error('新增或改接的管道端点与请求不一致');
  }
  for(const [id,name] of batch.machineNames) {
    const m=next.machines[id];
    if(!m || (m.nickname??'')!==name)throw Error('机器昵称与请求不一致');
  }
  if(batch.replacement){
    const expected=batch.replacement,saved=next.pipes[expected.id];
    if(!saved || saved.from!==expected.from || saved.to!==expected.to || saved.id!==expected.id)
      throw Error(expected.id+'：改接回执与请求的管道端点不一致');
    if((saved.nickname??'')!==(expected.nickname??'') || pipeKeys.some(k=>(saved[k]??pipeDefaults[k])!==(expected[k]??pipeDefaults[k])) ||
      diff(saved.itemRules,expected.itemRules))throw Error(expected.id+'：改接回执与请求的运输设置不一致');
  }
  for (const [id, nickname] of batch.groupNames) {
    const saved = next.groups[id];
    if (!saved || (saved.nickname ?? '') !== nickname)
      throw Error(id + '：分组昵称与批量请求不一致');
  }
  for (const [id, pos] of batch.machines) {
    const saved = next.machines[id];
    if (!saved || (pos.x !== undefined && saved.x !== pos.x) || (pos.y !== undefined && saved.y !== pos.y))
      throw Error(id + '：批量布局坐标与请求不一致');
  }
  for (const [id, fields] of batch.pipes) {
    const saved = next.pipes[id];
    for (const [key, expected] of fields) {
      if (!saved || (saved[key] ?? pipeDefaults[key]) !== expected)
        throw Error(id + '：管道配置 ' + key + ' 与请求不一致');
    }
  }
}

/** Explicit group writes yield whole-record deltas, even in a batch. */
function distributionWrites(request: Record<string, unknown>): Map<string, Distribution | undefined> {
  const children = request.type === 'BatchRequest' && Array.isArray(request.requests) ? request.requests : [request];
  const expected = new Map<string, Distribution | undefined>();
  for (const q of children) if (q.type.startsWith('Distribution'))
    expected.set(q.distributionId, q.type === 'DistributionDel' ? undefined : structuredClone(q.distribution));
  return expected;
}

type ContainerFields = Pick<Pipe, 'mode' | 'perContainerLimit' | 'rotate' | 'skipOffline' | 'recipeId' | 'recipeRatio' | 'stockItem' | 'reserve' | 'refillBelow' | 'refillTo' | 'priority' | 'intervalTicks' | 'limit' | 'filter' | 'enabled'>;
function containerKey(p: ContainerFields) {
  // Leaving container may either clear the recipe ingredient or replace it with
  // a stock policy. Compare both outcomes, treating omitted clears as defaults.
  const stock=[p.stockItem ?? '', p.reserve ?? 0, p.refillBelow ?? 0, p.refillTo ?? 0];
  if (p.mode !== 'container') return [p.mode ?? 'natural', ...stock];
  return [p.mode, p.perContainerLimit, p.rotate ?? true, p.skipOffline ?? false, p.recipeId ?? '', p.recipeRatio ?? 0,
    ...stock, p.priority ?? 0, p.intervalTicks ?? 0, p.limit ?? 0, p.filter ?? '', p.enabled ?? true];
}

// A mixed batch may edit the same pipe more than once. Check the final effective
// mode, including an implicit true and a switch back with omitted clear values.
function containerWrites(request: Record<string, unknown>, factory: Factory | null) {
  const children = request.type === 'BatchRequest' && Array.isArray(request.requests) ? request.requests : [request];
  const expected = new Map<string, ContainerFields>();
  for (const child of children) {
    if (child.type === 'PipeDel') expected.delete(child.pipeId);
    const add = child.type === 'PipeAdd';
    const data = add ? child.pipe : child.type === 'PipeEdit' ? child.edits : undefined;
    if (!data || typeof data !== 'object') continue;
    const id = add ? data.id : child.pipeId;
    const before = add ? undefined : expected.get(id) ?? factory?.pipes[id];
    if (before?.mode === 'container' || data.mode === 'container' || expected.has(id) ||
        'perContainerLimit' in data || 'rotate' in data || 'skipOffline' in data || 'recipeId' in data || 'recipeRatio' in data) expected.set(id, {...before, ...data});
  }
  return expected;
}

// A nickname change in the same batch is not proof that conditions were saved.
// Keep the final expected table for each explicitly edited pipe.
function itemWrites(request: Record<string, unknown>, factory: Factory | null): Map<string, unknown> {
  const children = request.type === 'BatchRequest' && Array.isArray(request.requests) ? request.requests : [request];
  const rules = new Map<string, unknown>();
  for (const child of children) {
    if (child.type === 'PipeDel') rules.delete(child.pipeId);
    // A legacy edit must preserve the entire saved rule table.
    const saved = child.type === 'PipeEdit' && factory?.pipes[child.pipeId]?.itemRules;
    if (saved && !rules.has(child.pipeId)) rules.set(child.pipeId, saved);
    const data = child.type === 'PipeAdd' ? child.pipe : child.type === 'PipeEdit' ? child.edits : undefined;
    if (data && typeof data === 'object' && 'itemRules' in data) {
      rules.set(child.type === 'PipeAdd' ? data.id : child.pipeId, data.itemRules === false ? undefined : structuredClone(data.itemRules));
    }
  }
  return rules;
}

// The current snapshot has already passed the V2 codec. Pure numeric layout
// deltas cannot alter ownership, slots or routes. Build a new map once per
// collection and never expose a partially applied batch to the live editor.
function layoutDiffs(current: Factory, diffs: unknown[]): Factory | undefined {
  if (!diffs.length) return;
  const next = {...current};
  for (const diff of diffs) {
    if (!diff || typeof diff !== 'object' || Array.isArray(diff) || Object.keys(diff).length !== 1) return;
    const key = Object.keys(diff)[0];
    if (key !== 'machines' && key !== 'groups') return;
    const changes = (diff as Record<string,unknown>)[key];
    if (!changes || typeof changes !== 'object' || Array.isArray(changes) || !Object.keys(changes).length) return;
    if (key === 'machines' && next.machines === current.machines) next.machines = {...current.machines};
    if (key === 'groups' && next.groups === current.groups) next.groups = {...current.groups};
    for (const [id, fields] of Object.entries(changes)) {
      if (!Object.prototype.hasOwnProperty.call(next[key],id) || !fields || typeof fields !== 'object' || Array.isArray(fields) || !Object.keys(fields).length) return;
      const pos: {x?:number;y?:number} = {};
      for (const [axis, delta] of Object.entries(fields)) {
        if (axis !== 'x' && axis !== 'y') return;
        if (!Array.isArray(delta) || (delta.length !== 1 && delta.length !== 2) || !delta.every(Number.isFinite)) return;
        pos[axis] = delta[delta.length-1];
      }
      if (key === 'machines') next.machines[id] = {...next.machines[id]!, ...pos};
      else next.groups[id] = {...next.groups[id]!, ...pos};
    }
  }
  return next;
}

export function applyDiffs(current: Factory, diffs: unknown): Factory {
  if (!Array.isArray(diffs)) throw new Error("服务端返回的 diff 不是数组");
  const layout = layoutDiffs(current, diffs);
  if (layout) return layout;
  let next: unknown = structuredClone(encodeFactory(current).factory);
  for (const diff of diffs) {
    // Prevent distribution IDs from being interpreted as array metadata or prototype fields.
    if (diff && typeof diff === 'object' && 'distributions' in diff) {
      const changes = diff.distributions;
      if (!changes || typeof changes !== 'object' || Array.isArray(changes)) throw new Error('无效的分配组增量');
      for (const [id, change] of Object.entries(changes)) {
        if (!isDistributionId(id) || !Array.isArray(change) || !(change.length === 1 || change.length === 2 ||
            (change.length === 3 && change[1] === 0 && change[2] === 0))) throw new Error('无效的分配组增量：' + id);
      }
    }
    if (diff && typeof diff === 'object' && 'pipes' in diff && diff.pipes && typeof diff.pipes === 'object') {
      for (const [id, fields] of Object.entries(diff.pipes)) {
        if (!fields || typeof fields !== 'object' || Array.isArray(fields) || !('itemRules' in fields)) continue;
        const delta = fields.itemRules;
        if (!Array.isArray(delta) || !(delta.length === 1 || delta.length === 2 ||
            (delta.length === 3 && delta[1] === 0 && delta[2] === 0))) throw new Error(id + '：itemRules 只允许整表增量');
      }
    }
    // jsondiffpatch.patch mutates its left-hand object; always patch a private clone.
    next = patch(next, diff as Delta);
    if (!next || typeof next !== "object") throw new Error("应用工厂 diff 后得到无效数据");
  }
  return decodeFactory({formatVersion:2, factory:next});
}

export function useSigilsConnection(options: ConnectionOptions = {}) {
  const [status, setStatus] = useState<ConnectionStatus>("offline");
  const [factory, setFactory] = useState<Factory | null>(null);
  const snapshotEndpoint=useRef('');
  const factoryRef = useRef<Factory | null>(null);
  const [sessionCode, setSessionCode] = useState("");
  const [endpoint, setEndpoint] = useState(import.meta.env.VITE_SIGILS_WS_URL || "ws://127.0.0.1:3285");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [lastResult, setLastResult] = useState<RequestResult | null>(null);
  /** Per-request terminal results: a verification read must not depend on a single shared slot. */
  const [requestResults, setRequestResults] = useState<Record<string, RequestResult>>({});
  const [sync, setSync] = useState<SyncGuardSnapshot>({
    stale: false, staleReason: "", mutationPending: false, pendingCount: 0,
  });
  const [syncing, setSyncing] = useState(false);
  const guardRef = useRef(new FactorySyncGuard());
  const socketRef = useRef<WebSocket | null>(null);
  // A previous epoch's snapshot must never authorize writes during reconnect.
  const joinedRef = useRef<WebSocket | null>(null);
  const readyRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | undefined>(undefined);
  const heartbeatTimerRef = useRef<number | undefined>(undefined);
  const heartbeatDeadlineRef = useRef<number | undefined>(undefined);
  const shouldReconnectRef = useRef(false);
  const generationRef = useRef(0);
  const pendingRef = useRef(new Map<string, PendingRequest>());
  /** 当前会话码；用于拒绝旧 Session 的迟到响应。 */
  const sessionCodeRef = useRef("");
  /** 每条 WebSocket 连接递增；旧连接代际的响应一律拒绝。 */
  const epochRef = useRef(0);
  /** 每发出一个 mutation 递增；用于证明恢复快照覆盖了此前全部写入。 */
  const mutationSeqRef = useRef(0);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const publishSyncState = useCallback(() => {
    setSync(guardRef.current.snapshot());
    setSyncing([...pendingRef.current.values()].some(pending => pending.type === "FactoryGet"));
  }, []);

  const publishResult = useCallback((result: RequestResult) => {
    setLastResult(result);
    setRequestResults(current => {
      const next: Record<string, RequestResult> = { ...current, [result.reqId]: result };
      // Only the latest read and explicit verification reads need full snapshots.
      // Keep the terminal status of earlier reads in the bounded result history.
      if (result.snapshot) for (const [id,old] of Object.entries(current)) {
        if (!old.snapshot || old.mergeCheck) continue;
        const {snapshot: _released, ...status}=old;
        next[id]=status;
      }
      const ids = Object.keys(next);
      if (ids.length > 64) {
        const oldest = ids[0];
        if (oldest !== undefined) delete next[oldest];
      }
      return next;
    });
  }, []);

  /** App-level freeze after an unresolved reconciliation (RFC §6.4). */
  const markStale = useCallback((reason: string) => {
    guardRef.current.markStale(reason);
    publishSyncState();
  }, [publishSyncState]);

  /** 只有严格匹配并通过载荷校验的响应才能走到这里。 */
  const settlePending = useCallback((reqId: string) => {
    const pending = pendingRef.current.get(reqId);
    if (pending) {
      window.clearTimeout(pending.timer);
      pendingRef.current.delete(reqId);
    }
    guardRef.current.finish(reqId);
    publishSyncState();
  }, [publishSyncState]);

  /**
   * 连接/会话生命周期终止时必须为每一个在途请求发布可消费终态：
   * 尤其是核实用的 FactoryGet，否则确认框会永远等不到结果（AUD-01）。
   */
  const clearPending = useCallback((message: string) => {
    const aborted: RequestResult[] = [];
    for (const [reqId, pending] of pendingRef.current.entries()) {
      window.clearTimeout(pending.timer);
      guardRef.current.finish(reqId);
      aborted.push({
        reqId,
        type: pending.type,
        ok: false,
        aborted: true,
        message: `${message} 请求结果未知，请重新同步工厂。`,
        sessionCode: pending.sessionCode,
        epoch: pending.epoch,
      });
    }
    if (aborted.length) setNotice(message);
    pendingRef.current.clear();
    for (const result of aborted) publishResult(result);
    publishSyncState();
  }, [publishResult, publishSyncState]);

  const stopTimers = useCallback(() => {
    if (reconnectTimerRef.current !== undefined) window.clearTimeout(reconnectTimerRef.current);
    if (heartbeatTimerRef.current !== undefined) window.clearInterval(heartbeatTimerRef.current);
    if (heartbeatDeadlineRef.current !== undefined) window.clearTimeout(heartbeatDeadlineRef.current);
    reconnectTimerRef.current = undefined;
    heartbeatTimerRef.current = undefined;
    heartbeatDeadlineRef.current = undefined;
  }, []);

  const sendRaw = useCallback((message: { type: string; reqId: string; [key: string]: unknown }) => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) throw new Error("当前没有可用的 WebSocket 连接");
    for (const frame of frames(JSON.stringify(compactRequest(message)))) socket.send(frame);
  }, []);

  // Telemetry is deliberately outside FactorySyncGuard and the mutation/ACK ledger.
  const monitorRef = useRef<{id:string; selector:MonitorSelector; receive:(data:Record<string,unknown>)=>void} | null>(null);
  const queryMonitor = useCallback((groupIds:string[],manual:boolean,receive:(data:Record<string,unknown>)=>void,
    itemPipeId?:string, itemDistributionId?:string, distributionItemId?:string, devicePipeId?:string, deviceOffset?:number) => {
    if (pendingRef.current.size || socketRef.current?.readyState!==WebSocket.OPEN ||
        readyRef.current!==socketRef.current || guardRef.current.stale()) return false;
    const id='read-'+newRequestId();
    const selector: MonitorSelector = {};
    if (itemPipeId !== undefined) selector.itemPipeId = itemPipeId;
    if (itemDistributionId !== undefined) selector.itemDistributionId = itemDistributionId;
    if (distributionItemId !== undefined) selector.distributionItemId = distributionItemId;
    if (devicePipeId !== undefined) selector.devicePipeId = devicePipeId;
    if (deviceOffset !== undefined) selector.deviceOffset = deviceOffset;
    monitorRef.current={id,receive,selector};
    try { sendRaw({type:'MonitorGet',reqId:id,groupIds,manual,...selector}); return true; }
    catch { monitorRef.current=null; return false; }
  },[sendRaw]);

  const sendRequest = useCallback(<T extends { type: string }>(request: T, checkMerge?: MergeCheck) => {
    assertSupportedRequest(request as { type: string; [key: string]: unknown });
    if (request.type === 'FactoryGet' && (!joinedRef.current || joinedRef.current !== socketRef.current))
      throw new Error('尚未成功加入会话，请重新连接。');
    if (classifyRequest(request) === 'mutation' && (!readyRef.current || readyRef.current !== socketRef.current))
      throw new Error('尚未完成 M8.3 能力协商和工厂同步，禁止写入。');
    const rules = itemWrites(request, factoryRef.current);
    const policies = distributionWrites(request);
    const reqId = newRequestId();
    // 唯一写入门禁 + FactoryGet 单飞：stale / 已有 mutation / 已有 FactoryGet
    // 时直接抛错，即使 UI 的禁用状态失效也不会产生第二个请求。
    const kind = guardRef.current.begin(reqId, request);
    if (kind === "mutation") mutationSeqRef.current += 1;
    if (request.type === 'FactoryGet') readyRef.current = null;
    if (request.type === 'FactoryGet' || kind === 'mutation') monitorRef.current=null;
    const requestSessionCode = sessionCodeRef.current;
    const requestEpoch = epochRef.current;
    const message = { ...request, reqId, ...(request.type === 'FactoryGet' ? LOGISTICS_CAPABILITIES : {}) };
    const requestSocket = socketRef.current;
    const timer = window.setTimeout(() => {
      pendingRef.current.delete(reqId);
      const timedOut = guardRef.current.noteTimeout(reqId);
      publishSyncState();
      const timeoutMessage = request.type === 'SessionJoin'
        ? '加入会话超时，正在重新连接。'
        : `${request.type} 请求超时，结果未知；请点击「重新同步工厂」确认当前状态。`;
      publishResult({
        reqId, type: request.type, ok: false, message: timeoutMessage, timedOut: true,
        sessionCode: requestSessionCode, epoch: requestEpoch,
      });
      setNotice(timeoutMessage);
      if (timedOut?.kind === "mutation") setError(timeoutMessage);
      if (request.type === 'SessionJoin' && requestSocket === socketRef.current) {
        joinedRef.current = readyRef.current = null;
        setStatus('reconnecting');
        setError(timeoutMessage);
        requestSocket?.close(4008, 'Join timeout');
      } else if (request.type === "FactoryGet") {
        setStatus("error");
        setError(timeoutMessage);
      }
    }, REQUEST_TIMEOUT_MS);
    pendingRef.current.set(reqId, {
      checkMerge,
      batch: batchWrites(request),
      distributionWrites: policies,
      itemWrites: rules,
      containerWrites: containerWrites(request, factoryRef.current),
      type: request.type,
      timer,
      sessionCode: requestSessionCode,
      epoch: requestEpoch,
      mutationSeq: mutationSeqRef.current,
      kind,
    });
    publishSyncState();
    try {
      sendRaw(message as { type: string; reqId: string; [key: string]: unknown });
    } catch (sendError) {
      window.clearTimeout(timer);
      pendingRef.current.delete(reqId);
      guardRef.current.finish(reqId);
      if(kind==='mutation' || request.type==='FactoryGet') {
        readyRef.current=null;
        guardRef.current.markStale('发送中断，结果未知。请重新同步工厂，未确认的写入不会重发。');
      }
      publishSyncState();
      throw sendError;
    }
    return reqId;
  }, [sendRaw, publishSyncState, publishResult]);

  const applyIncomingDiff = useCallback((diffs: unknown, pending?: PendingRequest) => {
    if (guardRef.current.stale()) {
      // stale 期间画面保留，但不接受任何增量；恢复只能靠完整快照。
      setNotice("工厂状态不可信，已忽略增量变更；请点击「重新同步工厂」。");
      return;
    }
    const current = factoryRef.current;
    if (!current) {
      guardRef.current.markStale("收到工厂变更时尚未加载初始工厂快照");
      publishSyncState();
      setError("收到工厂变更时尚未加载初始工厂快照，已忽略该变更。请点击「重新同步工厂」。");
      return;
    }
    try {
      const next = applyDiffs(current, diffs);
      if (pending) for (const [id, expected] of pending.containerWrites) {
        const saved = next.pipes[id];
        if (!saved || diff(containerKey(saved), containerKey(expected)))
          throw new Error(id + '：按容器模式、上限、轮换、跳过离线、配方或库存策略与请求不一致');
      }
      if (pending) for (const [id, rules] of pending.itemWrites) {
        if (!Object.prototype.hasOwnProperty.call(next.pipes, id) || diff(next.pipes[id]?.itemRules, rules))
          throw new Error(id + '：itemRules 写入回执缺少对应增量或与请求不一致');
      }
      // Compare the full replacement, not just its ID. If members were
      // subsequently deleted, compare the surviving ordered subset only.
      if (pending) for (const [id, expected] of pending.distributionWrites) {
        const touched = (diffs as Array<{ distributions?: Record<string, unknown[]> }>)
          .some(delta => Object.prototype.hasOwnProperty.call(delta?.distributions ?? {}, id));
        let saved = expected;
        if (expected) {
          const members = expected.members.filter(m => Object.prototype.hasOwnProperty.call(next.pipes, m.pipeId));
          saved = members.length < 2 ? undefined : {...expected, members};
        }
        const actual = Object.prototype.hasOwnProperty.call(next.distributions ?? {}, id) ? next.distributions?.[id] : undefined;
        if (!touched || diff(actual, saved))
          throw new Error(id + '：分配写入回执缺少对应增量或与请求不一致（含 itemOrder）');
      }
      if (pending && Array.isArray(diffs)) for (const delta of diffs) {
        // An implicit shrink/dissolution must not reorder items; a group-only
        // edit must never overwrite independent per-pipe rules.
        for (const id of Object.keys(delta?.distributions ?? {})) {
          const old = current.distributions?.[id], saved = next.distributions?.[id];
          if (pending.distributionWrites.has(id) || !old?.itemOrder) continue;
          const members = old.members.filter(m => Object.prototype.hasOwnProperty.call(next.pipes, m.pipeId));
          if (diff(saved, members.length < 2 ? undefined : {...old, members}))
            throw new Error(id + '：多物品分配组发生意外更改，请核对成员和 itemOrder');
        }
        for (const id of Object.keys(delta?.pipes ?? {})) {
          if (!pending.itemWrites.has(id) && current.pipes[id] && next.pipes[id] &&
              diff(current.pipes[id]?.itemRules, next.pipes[id]?.itemRules))
            throw new Error(id + '：意外修改 itemRules');
        }
      }
      // Preserve the more specific policy diagnostics before generic batch fields.
      verifyBatch(current, next, pending?.batch);
      factoryRef.current = next;
      setFactory(next);
      optionsRef.current.onFactoryUpdate?.(next);
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : "无法应用工厂变更";
      guardRef.current.markStale(`工厂变更无法应用：${detail}`);
      publishSyncState();
      setError(`${detail}；工厂状态已标记为不可信，写入已冻结。`);
    }
  }, [publishSyncState]);

  const handleMessage = useCallback((raw: unknown, socket: WebSocket) => {
    if (socket !== socketRef.current) return;
    if (raw === "pong") {
      if (heartbeatDeadlineRef.current !== undefined) window.clearTimeout(heartbeatDeadlineRef.current);
      heartbeatDeadlineRef.current = undefined;
      return;
    }
    if (typeof raw !== "string") return;

    let message: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || typeof (parsed as Record<string, unknown>).type !== "string") {
        throw new Error("消息格式无效");
      }
      message = parsed as Record<string, unknown>;
      if (message.v !== 2) {
        shouldReconnectRef.current=false;
        socket.close(4009, "V2 required");
        throw new Error("需要 M8.3 V2 中继和控制器");
      }
    } catch (cause) {
      setError(cause instanceof Error ? `收到无效消息：${cause.message}` : "收到无效消息");
      return;
    }

    if (message.type === 'CcConnectionChanged' && typeof message.online === 'boolean' && joinedRef.current === socket) {
      // The editor socket survived, but no response from the previous CC may
      // settle a request or authorize a write, even an in-flight FactoryGet.
      readyRef.current = null;
      monitorRef.current = null;
      const reason = message.online ? '游戏端已重新连接，请重新同步工厂。' : '游戏端已断开，请在恢复后重新同步工厂。';
      markStale(reason);
      clearPending(reason);
      setStatus('error');
      setError(reason);
      setNotice(reason);
      return;
    }
    if (message.type === 'MonitorSample' || (message.type === 'ConfirmationResponse' && message.respondingTo === 'MonitorGet')) {
      const read=monitorRef.current;
      if (read && read.id===message.reqId) {
        monitorRef.current=null;
        if (('devices' in message && (!validDevicePage(message.devices, read.selector) || 'itemDetails' in message || 'distributionDetails' in message)) ||
            ('distributionDetails' in message && (!validDistributionDetails(message.distributionDetails, read.selector) || 'itemDetails' in message)))
          read.receive({type:'MonitorSample',reqId:read.id,ok:false});
        else read.receive(message);
      }
      return;
    }
    if (message.type === "ConfirmationResponse") {
      // 1) 先校验 envelope，再匹配 pending；任何一步失败都不得改变状态。
      const envelope = readConfirmationEnvelope(message);
      if (!envelope.ok) {
        logSync("忽略无效响应", { reason: envelope.reason });
        setError(`忽略无效响应：${envelope.reason}`);
        return;
      }
      const response = envelope.value;
      const pending = pendingRef.current.get(response.reqId);
      const context = {
        sessionCode: sessionCodeRef.current,
        epoch: epochRef.current,
        mutationSeq: mutationSeqRef.current,
      };
      const matched = matchPending(
        pending
          ? {
            reqId: response.reqId,
            type: pending.type,
            sessionCode: pending.sessionCode,
            epoch: pending.epoch,
            mutationSeq: pending.mutationSeq,
            kind: pending.kind,
          } satisfies PendingSnapshot
          : undefined,
        response,
        context,
      );
      if (!matched.ok) {
        logSync("拒绝响应", {
          reqId: response.reqId,
          respondingTo: response.respondingTo,
          reason: matched.reason,
          sessionCode: context.sessionCode,
          epoch: context.epoch,
        });
        if (!pending) setNotice(`忽略未匹配响应：${matched.reason}`);
        else setError(matched.reason);
        return;
      }
      const record = matched.value;

      // 2) 明确失败响应：匹配通过后才是确定的失败结果，可以收敛 pending。
      if (!response.ok) {
        settlePending(record.reqId);
        const detail = `${String(response.message || "请求失败")}${response.error ? ` (${String(response.error)})` : ""}`;
        publishResult({
          reqId: record.reqId, type: record.type, ok: false, message: detail,
          sessionCode: record.sessionCode, epoch: record.epoch,
        });
        if (record.type === "SessionJoin") {
          shouldReconnectRef.current = false;
          setStatus("error");
          setError(`加入会话失败：${detail}`);
          socket.close(4009, "Session join failed");
          return;
        }
        if (record.type === "FactoryGet") {
          guardRef.current.markStale(`工厂快照请求失败：${detail}`);
          publishSyncState();
          setStatus("error");
          setError(`工厂快照请求失败：${detail}；写入保持冻结。`);
          return;
        }
        // Older relays only signal a CC change by refusing the next edit.
        if (record.kind === 'mutation' && (response.error === 'PeerNotConnected' ||
            (response.error === 'UnknownError' && response.message === 'M8.3 controller snapshot required before policy edits'))) {
          readyRef.current = null;
          markStale('游戏端连接已变化，请重新同步工厂。');
        }
        setNotice(`${record.type}：${detail}`);
        return;
      }

      // Require both the relay handshake and the controller's own snapshot.
      if ((record.type === 'SessionJoin' || record.type === 'FactoryGet') && !supportsLogistics(message)) {
        shouldReconnectRef.current = false;
        setError('需要支持智能物流、分配组和多物品分配的 M8.3 中继和控制器，已停止连接。');
        readyRef.current = null;
        socket.close(4009, 'stockPolicy:1 distributionPolicy:1 itemRules:1 itemDistribution:1 required');
        return;
      }

      // 3) 成功响应先做 payload 校验；FactoryGet 还要做完整结构/引用校验。
      const payload = validateSuccessPayload(record.type, response);
      if (!payload.ok) {
        logSync("拒绝响应载荷", { reqId: record.reqId, type: record.type, reason: payload.reason });
        setError(`响应载荷无效：${payload.reason}`);
        return;
      }

      let snapshotFactory: Factory | undefined;
      if (payload.value.kind === "factory") {
        try {
          snapshotFactory = decodeFactory({formatVersion:2,factory:payload.value.factory});
        } catch (cause) {
          const detail = cause instanceof Error ? cause.message : "工厂数据校验失败";
          logSync("快照校验失败", { reqId: record.reqId, reason: detail });
          markStale(detail);
          setError(detail + '；快照未应用，写入已冻结，请重新同步工厂。');
          return;
        }
      }

      // 4) 全部校验通过后才收敛 pending。
      settlePending(record.reqId);

      if (record.type === "SessionJoin") {
        publishResult({
          reqId: record.reqId, type: record.type, ok: true,
          sessionCode: record.sessionCode, epoch: record.epoch,
        });
        joinedRef.current = socket;
        setStatus("loading");
        setError("");
        try {
          sendRequest({ type: "FactoryGet" });
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : "无法请求工厂数据");
        }
        return;
      }

      if (record.type === "FactoryGet") {
        // 5) 同步屏障：快照必须覆盖发出快照前的全部 mutation。
        const coverage = validateSnapshotCoverage(record.mutationSeq, mutationSeqRef.current);
        if (!coverage.ok) {
          logSync("快照未覆盖后续写入", {
            reqId: record.reqId,
            snapshotSeq: record.mutationSeq,
            currentSeq: mutationSeqRef.current,
          });
          const uncovered: RequestResult = {
            reqId: record.reqId, type: record.type, ok: true, coverageOk: false,
            sessionCode: record.sessionCode, epoch: record.epoch,
          };
          if (snapshotFactory) uncovered.snapshot = structuredClone(snapshotFactory);
          publishResult(uncovered);
          setNotice(`${coverage.reason}；请再次点击「重新同步工厂」。`);
          return;
        }
        if (!snapshotFactory) {
          publishResult({
            reqId: record.reqId, type: record.type, ok: false, message: "工厂快照缺失；写入状态保持不变。",
            sessionCode: record.sessionCode, epoch: record.epoch,
          });
          setError("工厂快照缺失；写入状态保持不变。");
          return;
        }
        // Bind an isolated clone to this response: later increments may replace the
        // live factoryRef, but verification must classify this request's snapshot
        // (AUD-03). A clone is isolation, not a stronger immutability guarantee.
        if (joinedRef.current !== socket) {
          markStale('会话尚未加入，请重新连接。');
          setStatus('error');
          return;
        }
        readyRef.current = socket;
        const boundSnapshot = structuredClone(snapshotFactory);
        const wasStale = guardRef.current.stale();
        factoryRef.current = snapshotFactory;
        snapshotEndpoint.current=endpoint;
        setFactory(snapshotFactory);
        optionsRef.current.onFactoryUpdate?.(snapshotFactory);
        // The verification belongs to this read, not to the lifetime of its dialog.
        let mergeCheck: ReturnType<MergeCheck> | undefined;
        try {
          mergeCheck = pending?.checkMerge?.(boundSnapshot);
        } catch {
          mergeCheck = { outcome: "unresolved", reason: "快照比对异常" };
        }
        const unresolved = mergeCheck?.outcome === "unresolved";
        if (unresolved) guardRef.current.markStale("机器合并结果无法判定，等待人工核对");
        else guardRef.current.clearStale();
        publishSyncState();
        publishResult({
          reqId: record.reqId, type: record.type, ok: true, coverageOk: true,
          snapshot: boundSnapshot, mergeCheck, sessionCode: record.sessionCode, epoch: record.epoch,
        });
        setStatus("connected");
        setError("");
        setNotice(unresolved ? "无法判定合并是否执行，写入已冻结，请人工核对。" : wasStale ? "已重新同步工厂，写入已恢复。" : "已同步游戏端工厂数据");
        return;
      }

      // Old controllers can silently skip a batch child; verify its ACK before reporting success.
      if (payload.value.kind === 'diff') {
        const deltas = payload.value.diff;
        applyIncomingDiff(deltas, pending);
        if (guardRef.current.stale()) {
          const reason = guardRef.current.staleReason();
          setError(reason);
          publishResult({reqId:record.reqId, type:record.type, ok:false, aborted:true, message:reason,
            sessionCode:record.sessionCode, epoch:record.epoch});
          return;
        }
      }
      const dissolved = message.dissolvedDistributionIds;
      const cascade = Array.isArray(dissolved) && dissolved.length && dissolved.every(isDistributionId)
        ? { dissolvedDistributionIds: dissolved, message: '成员不足两条，已自动解散分配组：' + dissolved.join('、') }
        : undefined;
      if (cascade) setNotice(cascade.message);
      publishResult({
        reqId: record.reqId, type: record.type, ok: true, ...cascade,
        sessionCode: record.sessionCode, epoch: record.epoch,
      });

      return;
    }

    if (message.type === "CcUpdatedFactory") {
      if (readyRef.current===socket) applyIncomingDiff(message.diff);
      return;
    }
    if (message.type === "IdleTimeout") {
      shouldReconnectRef.current = false;
      setStatus("offline");
      setError(`游戏端因空闲关闭会话：${String(message.message || "Idle timeout")}`);
      socket.close();
      return;
    }
    if (message.type === "SessionClose") {
      shouldReconnectRef.current = false;
      setStatus("offline");
      setError("游戏端已主动关闭编辑会话。");
      socket.close();
    }
  }, [applyIncomingDiff, sendRequest, publishSyncState, settlePending, publishResult, markStale, clearPending, endpoint]);

  const openSocket = useCallback((generation: number, code: string, isReconnect = false) => {
    if (generation !== generationRef.current || !shouldReconnectRef.current) return;
    // 每条新连接递增代际；旧连接的迟到响应即使混入也不会被匹配。
    epochRef.current += 1;
    setStatus(isReconnect ? "reconnecting" : "connecting");
    setError("");
    let socket: WebSocket;
    try {
      socket = new WebSocket(endpoint);
    } catch (cause) {
      setStatus("error");
      setError(cause instanceof Error ? cause.message : "无法创建 WebSocket");
      return;
    }
    joinedRef.current = readyRef.current = null;
    socketRef.current = socket;

    socket.addEventListener("open", () => {
      if (socket !== socketRef.current) return;
      setStatus("joining");
      setError("");
      heartbeatTimerRef.current = window.setInterval(() => {
        if (socket.readyState !== WebSocket.OPEN) return;
        if (heartbeatDeadlineRef.current !== undefined) {
          socket.close(4008, "Heartbeat timeout");
          return;
        }
        socket.send("ping");
        heartbeatDeadlineRef.current = window.setTimeout(() => {
          socket.close(4008, "Heartbeat timeout");
        }, HEARTBEAT_TIMEOUT_MS);
      }, HEARTBEAT_INTERVAL_MS);
      try {
        sendRequest({ type: "SessionJoin", sessionId: code, ...LOGISTICS_CAPABILITIES });
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "发送 SessionJoin 失败");
        socket.close();
      }
    });
    const receiver = new Receiver(() => socket.close(4008,'Frame timeout'));
    socket.addEventListener('close', () => receiver.clear());
    socket.addEventListener("message", event => {
      if (socketRef.current !== socket) return;
      try {
        const full = event.data === 'pong' ? 'pong' : receiver.read(event.data);
        if(full!==undefined) handleMessage(full,socket);
      } catch {
        setError('消息校验失败，已停止写入并重新同步。');
        socket.close(4008,'Invalid frames');
      }
    });
    socket.addEventListener("error", () => {
      if (socket === socketRef.current) setError("WebSocket 连接发生错误；将尝试重新连接。");
    });
    socket.addEventListener("close", event => {
      if (socket !== socketRef.current) return;
      if (event.code === 4009 && shouldReconnectRef.current) {
        shouldReconnectRef.current = false;
        setError('版本不兼容，需要 M8.3 中继和控制器。');
      }
      stopTimers();
      socketRef.current = joinedRef.current = readyRef.current = null;
      monitorRef.current = null;
      // 断线不解除 stale；只有 pending 写入才会新增 stale。
      guardRef.current.noteConnectionLost();
      clearPending("连接中断，未确认的请求不会自动重发；重新连接后会重新读取工厂快照。");
      if (shouldReconnectRef.current) {
        setStatus("reconnecting");
        reconnectTimerRef.current = window.setTimeout(() => openSocket(generation, code, true), RECONNECT_DELAY_MS);
      } else {
        setStatus("offline");
      }
    });
  }, [endpoint, sendRaw, sendRequest, handleMessage, stopTimers, clearPending]);

  const connect = useCallback((code: string, resume=false) => {
    const normalized = code.trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(normalized)) {
      setError("Session Code 必须是 SIGILS 生成的四位大写英文字母。");
      setStatus("error");
      return;
    }
    if (!/^wss?:\/\//i.test(endpoint)) {
      setError("服务器地址必须以 ws:// 或 wss:// 开头。");
      setStatus("error");
      return;
    }
    // A manual retry is available only for the same editor target. Keep the last
    // snapshot visible, but wait for a fresh handshake and read before writing.
    if (resume && (normalized!==sessionCode || !factoryRef.current || endpoint!==snapshotEndpoint.current)) return;
    const previous=socketRef.current;
    socketRef.current = joinedRef.current = readyRef.current = null;
    monitorRef.current=null;
    previous?.close(1000, "Switch session");
    stopTimers();
    generationRef.current += 1;
    shouldReconnectRef.current = true;
    // 切换会话：旧请求全部失效，不能等 close 事件（可能与新连接竞态）。
    guardRef.current.noteConnectionLost();
    clearPending("已切换会话，上一会话未确认的请求不会重发。");
    sessionCodeRef.current = normalized;
    setSessionCode(normalized);
    if (!resume) {
      factoryRef.current = null;
      setFactory(null);
    }
    setError("");
    setNotice("");
    // Disable submit immediately and never open a superseded session.
    setStatus("connecting");
    const generation = generationRef.current;
    window.setTimeout(() => openSocket(generation, normalized), 0);
  }, [endpoint, openSocket, stopTimers, clearPending, sessionCode]);

  const disconnect = useCallback(() => {
    shouldReconnectRef.current = false;
    generationRef.current += 1;
    sessionCodeRef.current = "";
    stopTimers();
    guardRef.current.noteConnectionLost();
    clearPending("已主动断开连接。");
    const socket = socketRef.current;
    socketRef.current = joinedRef.current = readyRef.current = null;
    monitorRef.current=null;
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close(1000, "Editor disconnected");
    setStatus("offline");
  }, [stopTimers, clearPending]);

  useEffect(() => () => {
    shouldReconnectRef.current = false;
    generationRef.current += 1;
    stopTimers();
    const socket = socketRef.current;
    socketRef.current = null;
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close(1000, "Component unmounted");
    for (const pending of pendingRef.current.values()) window.clearTimeout(pending.timer);
    pendingRef.current.clear();
  }, [stopTimers]);

  return {
    status, factory, sessionCode, endpoint, setEndpoint, error, notice, lastResult, requestResults,
    pendingCount: sync.pendingCount, stale: sync.stale, staleReason: sync.staleReason,
    mutationPending: sync.mutationPending, syncing,
    connect, disconnect, sendRequest, markStale, queryMonitor,
  };
}
