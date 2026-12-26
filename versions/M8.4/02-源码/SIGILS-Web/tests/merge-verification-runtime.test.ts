// @vitest-environment jsdom
import { createElement, useEffect, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { diff } from "jsondiffpatch";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encodeFactory } from '../packages/factory-model/src/slotCodec';
import type { Factory } from "../packages/factory-model/src/index";
import { sampleFactory } from "../apps/web/src/sampleFactory";
import { confirmationDisabledReason, type ConfirmationState } from "../apps/web/src/confirmation";
import { useMachineMergeVerification } from "../apps/web/src/useMachineMergeVerification";
import { useSigilsConnection } from "../apps/web/src/websocket/useSigilsConnection";
import { ConfirmDialog } from "../apps/web/src/components/ConfirmDialog";

type SocketEvent = { data?: string; code?: number; reason?: string };

class FakeSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: FakeSocket[] = [];

  url: string;
  readyState = 0;
  sent: Array<Record<string, unknown>> = [];
  private listeners = new Map<string, Array<(event: SocketEvent) => void>>();

  constructor(url: string) {
    this.url = url;
    FakeSocket.instances.push(this);
  }

  addEventListener(type: string, listener: (event: SocketEvent) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: (event: SocketEvent) => void): void {
    const list = this.listeners.get(type);
    if (!list) return;
    this.listeners.set(type, list.filter(candidate => candidate !== listener));
  }

  send(data: string): void {
    if (data === "ping") {
      this.emit("message", { data: "pong" });
      return;
    }
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }

  close(code = 1000, reason = ""): void {
    if (this.readyState === FakeSocket.CLOSED) return;
    this.readyState = FakeSocket.CLOSED;
    this.emit("close", { code, reason });
  }

  open(): void {
    this.readyState = FakeSocket.OPEN;
    this.emit("open", {});
  }

  deliver(message: unknown, wireFactory = false): void {
    const msg = {stockPolicy:1, distributionPolicy:1, itemRules:1, itemDistribution:1, ...message as Record<string, unknown>, v:2} as Record<string,unknown>;
    if (msg.factory && !wireFactory) msg.factory=encodeFactory(msg.factory as Factory).factory;
    this.emit("message", { data: JSON.stringify(msg) });
  }

  private emit(type: string, event: SocketEvent): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

type Api = {
  connection: ReturnType<typeof useSigilsConnection>;
  confirmation: ConfirmationState | null;
  setConfirmation: Dispatch<SetStateAction<ConfirmationState | null>>;
};

type HarnessProps = {
  apiRef: MutableRefObject<Api | null>;
  onResolved: (completed: ConfirmationState) => void;
};

function Harness({ apiRef, onResolved }: HarnessProps) {
  const connection = useSigilsConnection();
  const [confirmation, setConfirmation] = useState<ConfirmationState | null>(null);

  useEffect(() => {
    apiRef.current = { connection, confirmation, setConfirmation };
  }, [apiRef, connection, confirmation]);

  useMachineMergeVerification({ connection, confirmation, setConfirmation, onMergeResolved: onResolved });

  const stateText = `${connection.status}|${connection.stale ? "stale" : "fresh"}|${connection.pendingCount}`;
  const confirmationText = confirmation
    ? [confirmation.reqId ? "req" : "", confirmation.verifying ? "verifying" : "", confirmation.submitting ? "submitting" : "", confirmation.error ?? ""]
        .filter(Boolean)
        .join("|")
    : "none";
  const joinSlots = connection.factory?.groups["group:main"]?.slots.length ?? -1;

  return createElement(
    "div",
    null,
    createElement("div", { "data-testid": "connection" }, stateText),
    createElement("div", { "data-testid": "confirmation" }, confirmationText),
    createElement("div", { "data-testid": "join-slots" }, String(joinSlots)),
    confirmation && createElement(ConfirmDialog, {
      ...confirmation,
      disabledReason: confirmationDisabledReason(confirmation, connection.status === "connected", connection),
      submitting: Boolean(confirmation.submitting),
      cancelDisabled: Boolean(confirmation.submitting) && !confirmation.verifying,
      error: confirmation.error ?? "",
      onCancel: () => setConfirmation(null),
      onAccept: () => connection.sendRequest({ type: "MachineMerge", ...MERGE_REQUEST }),
    }),
    createElement(
      "button",
      {
        "data-testid": "cancel",
        onClick: () => {
          // Mirrors App.tsx cancelConfirmation: terminal verification waits may exit.
          if (confirmation?.submitting && !confirmation.verifying) return;
          setConfirmation(null);
        },
      },
      "cancel",
    ),
  );
}

const MERGE_REQUEST = { sourceMachineId: "machine:storage", targetMachineId: "machine:processing" };
const MERGED_GROUPS = ["group:input", "group:output", "group:main", "group:overflow"];

let apiRef: MutableRefObject<Api | null>;

function clone<T>(value: T): T {
  return structuredClone(value);
}

function mergedFactory(): Factory {
  const merged = clone(sampleFactory);
  delete merged.machines["machine:storage"];
  const target = merged.machines["machine:processing"];
  if (!target) throw new Error("fixture missing machine:processing");
  target.groups = [...MERGED_GROUPS];
  return merged;
}

function withExtraSlot(factory: Factory): Factory {
  const next = clone(factory);
  const group = next.groups["group:main"];
  if (!group) throw new Error("fixture missing group:main");
  group.slots = [...group.slots, { periphId: "minecraft:chest_9", slot: 1 }];
  return next;
}

function withTargetNickname(factory: Factory, nickname: string): Factory {
  const next = clone(factory);
  const target = next.machines["machine:processing"];
  if (!target) throw new Error("fixture missing machine:processing");
  target.nickname = nickname;
  return next;
}

function renderHarness(): { resolved: ConfirmationState[] } {
  const resolved: ConfirmationState[] = [];
  const onResolved = (completed: ConfirmationState) => {
    resolved.push(completed);
    apiRef.current?.setConfirmation(null);
  };
  render(createElement(Harness, { apiRef, onResolved }));
  return { resolved };
}

function api(): Api {
  const current = apiRef.current;
  if (!current) throw new Error("harness not mounted");
  return current;
}

function sentOf(socket: FakeSocket, type: string): Array<Record<string, unknown>> {
  return socket.sent.filter(message => message.type === type);
}

function lastSent(socket: FakeSocket, type: string): Record<string, unknown> {
  const matches = sentOf(socket, type);
  const last = matches[matches.length - 1];
  if (!last) throw new Error(`no ${type} sent yet`);
  return last;
}

function reqIdOf(message: Record<string, unknown>): string {
  const reqId = message.reqId;
  if (typeof reqId !== "string") throw new Error("message missing reqId");
  return reqId;
}

async function connectSession(code = "ABCD"): Promise<FakeSocket> {
  await act(async () => { api().connection.connect(code); });
  await act(async () => { vi.advanceTimersByTime(0); });
  const socket = FakeSocket.instances[FakeSocket.instances.length - 1];
  if (!socket) throw new Error("no FakeSocket created");
  await act(async () => { socket.open(); });
  const join = lastSent(socket, "SessionJoin");
  await act(async () => {
    socket.deliver({ type: "ConfirmationResponse", reqId: reqIdOf(join), respondingTo: "SessionJoin", ok: true });
  });
  const snapshot = lastSent(socket, "FactoryGet");
  await act(async () => {
    socket.deliver({ type: "ConfirmationResponse", reqId: reqIdOf(snapshot), respondingTo: "FactoryGet", ok: true, factory: clone(sampleFactory) });
  });
  expect(api().connection.status).toBe("connected");
  return socket;
}

function startMerge(): string {
  let reqId = "";
  act(() => {
    reqId = api().connection.sendRequest({ type: "MachineMerge", ...MERGE_REQUEST });
    api().setConfirmation({
      kind: "machine-merge",
      title: "合并机器",
      summary: "storage -> processing",
      details: [],
      confirmLabel: "合并",
      reqId,
      submitting: true,
      beforeFactory: clone(sampleFactory),
      mergeRequest: { ...MERGE_REQUEST },
    });
  });
  return reqId;
}

async function timeOutMerge(): Promise<string> {
  await act(async () => { vi.advanceTimersByTime(15000); });
  const confirmation = api().confirmation;
  expect(confirmation?.verifying).toBe(true);
  const verifyReqId = confirmation?.verifyReqId;
  if (!verifyReqId) throw new Error("verification request was not recorded");
  return verifyReqId;
}

async function deliverSnapshot(socket: FakeSocket, reqId: string, factory: Factory): Promise<void> {
  await act(async () => {
    socket.deliver({ type: "ConfirmationResponse", reqId, respondingTo: "FactoryGet", ok: true, factory });
  });
}

beforeEach(() => {
  apiRef = { current: null };
  FakeSocket.instances = [];
  vi.useFakeTimers();
  (globalThis as unknown as { WebSocket: typeof FakeSocket }).WebSocket = FakeSocket;
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("AUD-01/AUD-03 runtime flow (hook + App-level state + fake WebSocket)", () => {
  it.each([
    ['SessionJoin', 'stockPolicy'], ['FactoryGet', 'stockPolicy'],
    ['SessionJoin', 'distributionPolicy'], ['FactoryGet', 'distributionPolicy'],
    ['SessionJoin', 'itemRules'], ['FactoryGet', 'itemRules'],
    ['SessionJoin', 'itemDistribution'], ['FactoryGet', 'itemDistribution'],
  ] as const)('rejects %s without %s', async (stage, capability) => {
    renderHarness();
    await act(async () => { api().connection.connect('ABCD'); });
    await act(async () => { vi.advanceTimersByTime(0); });
    const socket = FakeSocket.instances[0]!;
    await act(async () => { socket.open(); });
    for (const type of ['SessionJoin','FactoryGet']) {
      expect(lastSent(socket,type)).toMatchObject({stockPolicy:1,distributionPolicy:1,itemRules:1, itemDistribution:1});
      await act(async () => { socket.deliver({type:'ConfirmationResponse',reqId:reqIdOf(lastSent(socket,type)),
        respondingTo:type,ok:true,[capability]:type===stage?undefined:1,
        ...(type==='FactoryGet'?{factory:clone(sampleFactory)}:{})}); });
      if(type===stage)break;
    }
    expect(socket.readyState).toBe(FakeSocket.CLOSED);
    expect(api().connection.status).toBe('offline');
    expect(api().connection.factory).toBeNull();
    expect(api().connection.error).toContain('M8.3');
  });

  it('M8.3: requests item telemetry only on demand and keeps it out of the mutation ledger', async () => {
    renderHarness();
    const socket=await connectSession();
    const receive=vi.fn();
    expect(api().connection.queryMonitor([],false,receive)).toBe(true);
    expect(lastSent(socket,'MonitorGet')).not.toHaveProperty('itemPipeId');
    expect(api().connection.queryMonitor([],false,receive,'a')).toBe(true);
    const read=lastSent(socket,'MonitorGet');
    expect(read.itemPipeId).toBe('a');
    const itemDetails={pipeId:'a',sampledAtMs:100,rows:[]};
    act(()=>socket.deliver({type:'MonitorSample',reqId:read.reqId,ok:true,itemDetails}));
    expect(receive).toHaveBeenCalledWith(expect.objectContaining({itemDetails}));
    expect(api().connection.pendingCount).toBe(0);
  });

  it('B13-A: accepts implicit rotate=true but rejects a partial ACK that drops rotate=false', async () => {
    renderHarness();
    const socket=await connectSession();
    const pipeId='pipe:main-input';
    const f=clone(sampleFactory); f.groups['group:input']!.slots=[{periphId:'chest_a',slot:1}];
    let reqId='';
    act(()=>{reqId=api().connection.sendRequest({type:'FactoryGet'});});
    await deliverSnapshot(socket,reqId,f);
    act(()=>{reqId=api().connection.sendRequest({type:'PipeEdit',pipeId,edits:{mode:'container',perContainerLimit:64,rotate:true}});});
    act(()=>socket.deliver({type:'ConfirmationResponse',reqId,respondingTo:'PipeEdit',ok:true,
      diff:[{pipes:{[pipeId]:{mode:['natural','container'],perContainerLimit:[64]}}}]}));
    expect(api().connection.lastResult).toMatchObject({reqId,ok:true});
    act(()=>{reqId=api().connection.sendRequest({type:'PipeEdit',pipeId,edits:{perContainerLimit:8,rotate:false}});});
    act(()=>socket.deliver({type:'ConfirmationResponse',reqId,respondingTo:'PipeEdit',ok:true,
      diff:[{pipes:{[pipeId]:{perContainerLimit:[64,8]}}}]}));
    expect(api().connection.lastResult).toMatchObject({reqId,ok:false});
    expect(api().connection.stale).toBe(true);
    expect(api().connection.factory?.pipes[pipeId]?.perContainerLimit).toBe(64);
    expect(api().connection.error).toContain('按容器');
  });

  it.each([
    ['stockItem', {stockItem:'mod:iron'}],
    ['reserve', {reserve:7}],
    ['refillBelow', {refillBelow:4}],
    ['refillTo', {refillTo:12}],
  ] as const)('B13-B: leaving container rejects a valid but mismatched %s in the final batch ACK', async (_, mismatch) => {
    renderHarness();
    const socket=await connectSession(), pipeId='pipe:main-input';
    const f=clone(sampleFactory);
    f.groups['group:input']!.slots=[{periphId:'chest_a',slot:1}];
    const before={id:pipeId,from:'group:main',to:'group:input',mode:'container' as const,perContainerLimit:8,
      recipeId:'alloy',recipeRatio:1,stockItem:'mod:iron'};
    f.pipes[pipeId]=before;
    let reqId='';
    act(()=>{reqId=api().connection.sendRequest({type:'FactoryGet'});});
    await deliverSnapshot(socket,reqId,f);
    const clear={mode:'spread',perContainerLimit:0,rotate:false,recipeId:'',recipeRatio:0,stockItem:''};
    const policy={stockItem:'mod:copper',reserve:6,refillBelow:3,refillTo:10};
    act(()=>{reqId=api().connection.sendRequest({type:'BatchRequest',requests:[
      {type:'PipeEdit',reqId:'leave',pipeId,edits:clear}, {type:'PipeEdit',reqId:'policy',pipeId,edits:policy},
    ]});});
    const after={id:pipeId,from:before.from,to:before.to,mode:'spread',...policy,...mismatch};
    act(()=>socket.deliver({type:'ConfirmationResponse',reqId,respondingTo:'BatchRequest',ok:true,
      diff:[{pipes:{[pipeId]:diff(before,after)}}]}));
    expect(api().connection.lastResult).toMatchObject({reqId,ok:false});
    expect(api().connection.stale).toBe(true);
    expect(api().connection.factory?.pipes[pipeId]).toEqual(before);
    expect(api().connection.error).toContain('库存策略');
  });

  it.each([true,false])('B13-B: leaving container verifies an omitted stockItem clear (applied=%s)', async applied => {
    renderHarness();
    const socket=await connectSession(), pipeId='pipe:main-input';
    const f=clone(sampleFactory);
    f.groups['group:input']!.slots=[{periphId:'chest_a',slot:1}];
    const ordinary={id:pipeId,from:'group:main',to:'group:input'};
    const before={...ordinary,mode:'container' as const,perContainerLimit:8,recipeId:'alloy',recipeRatio:1,stockItem:'mod:iron'};
    f.pipes[pipeId]=before;
    let reqId='';
    act(()=>{reqId=api().connection.sendRequest({type:'FactoryGet'});});
    await deliverSnapshot(socket,reqId,f);
    act(()=>{reqId=api().connection.sendRequest({type:'PipeEdit',pipeId,edits:{mode:'natural',perContainerLimit:0,
      rotate:false,recipeId:'',recipeRatio:0,stockItem:''}});});
    const after=applied?ordinary:{...ordinary,stockItem:before.stockItem};
    act(()=>socket.deliver({type:'ConfirmationResponse',reqId,respondingTo:'PipeEdit',ok:true,
      diff:[{pipes:{[pipeId]:diff(before,after)}}]}));
    expect(api().connection.lastResult).toMatchObject({reqId,ok:applied});
    expect(api().connection.stale).toBe(!applied);
    expect(api().connection.factory?.pipes[pipeId]).toEqual(applied?ordinary:before);
  });

  it('M8.3: commits item replacements and removal only after the matching delta', async () => {
    renderHarness();
    const socket=await connectSession();
    const pipeId='pipe:main-input';
    const f=clone(sampleFactory); f.groups['group:input']!.slots=[{periphId:'chest_a',slot:1}];
    let reqId='';
    act(()=>{reqId=api().connection.sendRequest({type:'FactoryGet'});});
    await deliverSnapshot(socket,reqId,f);
    const rules=[{itemId:'a:b',enabled:true,refillBelow:0,refillTo:0,reserve:0,limit:0,match:'any',conditions:[]}];
    for (const itemRules of [rules,false]) {
      act(()=>{reqId=api().connection.sendRequest({type:'PipeEdit',pipeId,edits:{itemRules}});});
      const delta=itemRules ? [rules] : [rules,0,0];
      act(()=>socket.deliver({type:'ConfirmationResponse',reqId,respondingTo:'PipeEdit',ok:true,diff:[{pipes:{[pipeId]:{itemRules:delta}}}]}));
      expect(api().connection.lastResult).toMatchObject({reqId,ok:true});
      expect(api().connection.factory?.pipes[pipeId]?.itemRules).toEqual(itemRules || undefined);
    }
  });

  it('M8.3: freezes on a malformed snapshot and will not publish dropped rules on a legacy edit', async () => {
    renderHarness();
    const socket=await connectSession();
    const pipeId='pipe:main-input';
    const f=clone(sampleFactory); f.groups['group:input']!.slots=[{periphId:'chest_a',slot:1}];
    const itemRules=f.pipes[pipeId]!.itemRules=[{itemId:'a:b',enabled:true,refillBelow:0,refillTo:0,reserve:0,limit:0,match:'any',conditions:[]}];
    let reqId='';
    act(()=>{reqId=api().connection.sendRequest({type:'FactoryGet'});});
    const wire=encodeFactory(f).factory;
    const malformed={...wire,pipes:{...wire.pipes,[pipeId]:{...wire.pipes[pipeId],itemRules:false}}};
    act(()=>socket.deliver({type:'ConfirmationResponse',reqId,respondingTo:'FactoryGet',ok:true,factory:malformed},true));
    expect(api().connection.stale).toBe(true);
    expect(api().connection.error).toContain('itemRules');
    expect(api().connection.factory?.pipes[pipeId]?.itemRules).toBeUndefined();
    await deliverSnapshot(socket,reqId,f);
    expect(api().connection.stale).toBe(false);
    act(()=>{reqId=api().connection.sendRequest({type:'PipeEdit',pipeId,edits:{enabled:false}});});
    act(()=>socket.deliver({type:'ConfirmationResponse',reqId,respondingTo:'PipeEdit',ok:true,
      diff:[{pipes:{[pipeId]:{enabled:[false],itemRules:[itemRules,0,0]}}}]}));
    expect(api().connection.stale).toBe(true);
    expect(api().connection.factory?.pipes[pipeId]?.itemRules).toEqual(itemRules);
    expect(api().connection.lastResult).toMatchObject({reqId,ok:false});
  });

  it('M8.3: rejects a partial ACK before publishing a nickname without the requested item rules', async () => {
    renderHarness();
    const socket=await connectSession();
    const pipeId='pipe:main-input';
    const f=clone(sampleFactory); f.groups['group:input']!.slots=[{periphId:'chest_a',slot:1}];
    let reqId='';
    act(()=>{reqId=api().connection.sendRequest({type:'FactoryGet'});});
    act(()=>socket.deliver({type:'ConfirmationResponse',reqId,respondingTo:'FactoryGet',ok:true,factory:f}));
    const itemRules=[{itemId:'a:b',enabled:true,refillBelow:0,refillTo:0,reserve:0,limit:0,match:'any',conditions:[]}];
    act(()=>{reqId=api().connection.sendRequest({type:'PipeEdit',pipeId,edits:{nickname:'new',itemRules}});});
    act(()=>socket.deliver({type:'ConfirmationResponse',reqId,respondingTo:'PipeEdit',ok:true,diff:[{pipes:{[pipeId]:{nickname:['new']}}}]}));
    expect(api().connection.lastResult).toMatchObject({reqId,ok:false});
    expect(api().connection.stale).toBe(true);
    expect(api().connection.factory?.pipes[pipeId]?.nickname).toBeUndefined();
    expect(api().connection.error).toContain('itemRules');
  });

  it('M8.2: a nominally successful batch missing the group delta freezes writes instead of silently succeeding', async () => {
    renderHarness();
    const socket = await connectSession();
    let reqId = '';
    act(() => { reqId = api().connection.sendRequest({type:'BatchRequest',requests:[{type:'DistributionDel',distributionId:'d'}]}); });
    act(() => socket.deliver({type:'ConfirmationResponse',reqId,respondingTo:'BatchRequest',ok:true,diff:[]}));
    expect(api().connection.lastResult).toMatchObject({reqId,ok:false});
    expect(api().connection.stale).toBe(true);
    expect(api().connection.error).toContain('缺少对应增量');
  });

  it('M8.2: waits for the matching ACK, reports cascade dissolution, and blocks writes during reconnect', async () => {
    renderHarness();
    const socket = await connectSession();
    const f = clone(sampleFactory);
    for (const id of ['group:input','group:output']) f.groups[id]!.slots = [{ periphId:id, slot:1 }];
    f.pipes.b = { id:'b', from:'group:main', to:'group:overflow' };
    let reqId = '';
    act(() => { reqId = api().connection.sendRequest({type:'FactoryGet'}); });
    act(() => socket.deliver({type:'ConfirmationResponse',reqId,respondingTo:'FactoryGet',ok:true,factory:f}));
    const distribution = {name:'测试',mode:'equal',limit:0,intervalTicks:0,enabled:true,
      members:[{pipeId:'pipe:main-input',weight:1},{pipeId:'b',weight:1}]};
    const add = {type:'DistributionAdd',distributionId:'d',distribution};
    act(() => { reqId = api().connection.sendRequest(add); });
    expect(lastSent(socket,'DistributionAdd')).toMatchObject({...add,reqId,v:2});
    expect(api().connection.factory?.distributions).toEqual({});
    act(() => socket.deliver({type:'ConfirmationResponse',reqId,respondingTo:add.type,ok:true,diff:[{distributions:{d:[distribution]}}]}));
    expect(api().connection.factory?.distributions).toEqual({d:distribution});
    act(() => { reqId = api().connection.sendRequest({type:'PipeDel',pipeId:'b'}); });
    act(() => socket.deliver({type:'ConfirmationResponse',reqId,respondingTo:'PipeDel',ok:true,
      dissolvedDistributionIds:['d'],diff:[{pipes:{b:[0,0,0]},distributions:{d:[0,0,0]}}]}));
    expect(api().connection.factory?.distributions).toEqual({});
    expect(api().connection.lastResult?.dissolvedDistributionIds).toEqual(['d']);
    expect(api().connection.notice).toContain('自动解散');
    act(() => { socket.close(1008); vi.advanceTimersByTime(3000); });
    const next = FakeSocket.instances[1]!;
    act(() => next.open());
    expect(()=>api().connection.sendRequest({type:'BatchRequest',requests:[add]})).toThrow(/协商/);
    act(() => next.deliver({type:'ConfirmationResponse',reqId:reqIdOf(lastSent(next,'SessionJoin')),respondingTo:'SessionJoin',ok:true}));
    expect(()=>api().connection.sendRequest(add)).toThrow(/协商/);
    expect(sentOf(next,'BatchRequest')).toHaveLength(0);
    expect(sentOf(next,'DistributionAdd')).toHaveLength(0);
  });

  it.each(["applied", "unchanged"])("G3 T4: reconnect (%s) never re-enables the aborted merge dialog", async state => {
    const { resolved } = renderHarness();
    const socket = await connectSession();
    const reqId = startMerge();
    await act(async () => { socket.close(1008, "drop"); });
    expect(api().connection.requestResults[reqId]?.aborted).toBe(true);
    expect(api().connection.stale).toBe(true);
    await act(async () => { vi.advanceTimersByTime(3000); });
    const reconnect = FakeSocket.instances[1];
    if (!reconnect) throw new Error("no reconnect socket");
    await act(async () => { reconnect.open(); });
    const join = lastSent(reconnect, "SessionJoin");
    await act(async () => {
      reconnect.deliver({ type: "ConfirmationResponse", reqId: reqIdOf(join), respondingTo: "SessionJoin", ok: true });
    });
    await deliverSnapshot(reconnect, reqIdOf(lastSent(reconnect, "FactoryGet")),
      state === "applied" ? mergedFactory() : clone(sampleFactory));
    expect(api().connection.status).toBe("connected");
    expect(api().connection.stale).toBe(false);
    const accept = screen.getByRole("button", { name: "合并" }) as HTMLButtonElement;
    expect(accept.disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toContain("结果未知");
    fireEvent.click(accept);
    expect(sentOf(socket, "MachineMerge")).toHaveLength(1);
    expect(sentOf(reconnect, "MachineMerge")).toHaveLength(0);
    expect(resolved).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(api().confirmation).toBeNull();
    expect(api().connection.stale).toBe(false);
  });

  it("T01 disconnect while verifying yields a terminal state, keeps writes frozen, never resends", async () => {
    renderHarness();
    const socket = await connectSession();
    startMerge();
    expect(sentOf(socket, "MachineMerge")).toHaveLength(1);

    await timeOutMerge();
    expect(sentOf(socket, "FactoryGet")).toHaveLength(2);
    expect(api().confirmation?.error).toContain("正在向 CC 核实");

    await act(async () => { socket.close(1000, "drop"); });
    const afterDrop = api().confirmation;
    expect(afterDrop?.submitting).toBe(false);
    expect(afterDrop?.verifying).toBe(false);
    expect(afterDrop?.verifyReqId).toBeUndefined();
    expect(afterDrop?.error).toContain("连接中断");
    expect(api().connection.pendingCount).toBe(0);
    expect(api().connection.stale).toBe(true);
    expect(sentOf(socket, "MachineMerge")).toHaveLength(1);

    await act(async () => { vi.advanceTimersByTime(3000); });
    const reconnect = FakeSocket.instances[FakeSocket.instances.length - 1];
    if (!reconnect) throw new Error("no reconnect socket");
    await act(async () => { reconnect.open(); });
    const join = lastSent(reconnect, "SessionJoin");
    await act(async () => {
      reconnect.deliver({ type: "ConfirmationResponse", reqId: reqIdOf(join), respondingTo: "SessionJoin", ok: true });
    });
    const snapshot = lastSent(reconnect, "FactoryGet");
    await deliverSnapshot(reconnect, reqIdOf(snapshot), mergedFactory());

    expect(api().connection.stale).toBe(false);
    expect(api().confirmation?.error).toContain("连接中断");
    expect((screen.getByRole("button", { name: "合并" }) as HTMLButtonElement).disabled).toBe(true);
    expect(sentOf(socket, "MachineMerge")).toHaveLength(1);
    expect(sentOf(reconnect, "MachineMerge")).toHaveLength(0);

    await act(async () => { fireEvent.click(screen.getByTestId("cancel")); });
    expect(api().confirmation).toBeNull();
    expect(api().connection.stale).toBe(false);
  });

  it("T02 verification snapshot timeout terminates the dialog without success/not_applied", async () => {
    renderHarness();
    await connectSession();
    startMerge();
    await timeOutMerge();

    await act(async () => { vi.advanceTimersByTime(15000); });
    const confirmation = api().confirmation;
    expect(confirmation?.verifying).toBe(false);
    expect(confirmation?.submitting).toBe(false);
    expect(confirmation?.error).toContain("工厂快照请求超时");
    expect(confirmation?.error).not.toContain("未执行本次合并");
    expect(api().connection.stale).toBe(true);
    expect(api().connection.pendingCount).toBe(0);

    await act(async () => { fireEvent.click(screen.getByTestId("cancel")); });
    expect(api().confirmation).toBeNull();
    expect(api().connection.stale).toBe(true);
  });

  it("T03 verification classifies the bound snapshot, not the drifted live factory", async () => {
    const { resolved } = renderHarness();
    const socket = await connectSession();
    startMerge();
    const verifyReqId = await timeOutMerge();

    const merged = mergedFactory();
    const drifted = withExtraSlot(merged);
    const delta = diff(encodeFactory(merged).factory, encodeFactory(drifted).factory);
    await act(async () => {
      socket.deliver({ type: "ConfirmationResponse", reqId: verifyReqId, respondingTo: "FactoryGet", ok: true, factory: merged });
      socket.deliver({ type: "CcUpdatedFactory", diff: [delta] });
    });

    expect(resolved).toHaveLength(1);
    expect(resolved[0]?.kind).toBe("machine-merge");
    expect(api().confirmation).toBeNull();
    expect(api().connection.stale).toBe(false);
    expect(api().connection.factory?.groups["group:main"]?.slots).toHaveLength(5);
    expect(sentOf(socket, "FactoryGet")).toHaveLength(2);
    expect(sentOf(socket, "MachineMerge")).toHaveLength(1);
  });

  it("T04 session switch and late responses cannot revive or misclassify the old dialog", async () => {
    const { resolved } = renderHarness();
    const socket = await connectSession();
    startMerge();
    const verifyReqId = await timeOutMerge();

    await act(async () => { api().connection.connect("WXYZ"); });
    const switched = api().confirmation;
    expect(switched?.submitting).toBe(false);
    expect(switched?.verifying).toBe(false);
    expect(switched?.error).toContain("会话已切换");

    await act(async () => { vi.advanceTimersByTime(0); });
    const next = FakeSocket.instances[FakeSocket.instances.length - 1];
    if (!next) throw new Error("no switched socket");
    await act(async () => { next.open(); });
    const join = lastSent(next, "SessionJoin");
    await act(async () => {
      next.deliver({ type: "ConfirmationResponse", reqId: reqIdOf(join), respondingTo: "SessionJoin", ok: true });
    });
    const snapshot = lastSent(next, "FactoryGet");
    await deliverSnapshot(next, reqIdOf(snapshot), mergedFactory());

    // Late response on the closed socket, and an old reqId on the new socket.
    await act(async () => {
      socket.deliver({ type: "ConfirmationResponse", reqId: verifyReqId, respondingTo: "FactoryGet", ok: true, factory: mergedFactory() });
      next.deliver({ type: "ConfirmationResponse", reqId: verifyReqId, respondingTo: "FactoryGet", ok: true, factory: mergedFactory() });
    });

    expect(resolved).toHaveLength(0);
    expect(api().confirmation?.error).toContain("会话已切换");
    expect(sentOf(socket, "MachineMerge")).toHaveLength(1);
    expect(sentOf(next, "MachineMerge")).toHaveLength(0);
  });

  it("T05 multiple in-flight requests get per-request aborted results on disconnect", async () => {
    renderHarness();
    const socket = await connectSession();
    const mergeReqId = startMerge();

    let readReqId = "";
    await act(async () => { readReqId = api().connection.sendRequest({ type: "FactoryGet" }); });
    expect(api().connection.pendingCount).toBe(2);
    act(() => {
      api().setConfirmation({
        kind: "machine-merge",
        title: "合并机器",
        summary: "storage -> processing",
        details: [],
        confirmLabel: "合并",
        submitting: true,
        verifying: true,
        verifyReqId: readReqId,
        beforeFactory: clone(sampleFactory),
        mergeRequest: { ...MERGE_REQUEST },
      });
    });

    await act(async () => { api().connection.disconnect(); });
    expect(api().connection.pendingCount).toBe(0);
    expect(api().connection.requestResults[mergeReqId]?.aborted).toBe(true);
    expect(api().connection.requestResults[readReqId]?.aborted).toBe(true);
    expect(api().confirmation?.verifying).toBe(false);
    expect(api().confirmation?.error).toContain("连接中断");
    expect(sentOf(socket, "MachineMerge")).toHaveLength(1);
  });

  it("T06a not_applied keeps writes usable and does not resend the merge", async () => {
    renderHarness();
    const socket = await connectSession();
    startMerge();
    const verifyReqId = await timeOutMerge();

    await deliverSnapshot(socket, verifyReqId, clone(sampleFactory));
    const confirmation = api().confirmation;
    expect(confirmation?.error).toContain("受影响部分当前与请求前一致");
    expect((screen.getByRole("button", { name: "合并" }) as HTMLButtonElement).disabled).toBe(false);
    expect(api().connection.stale).toBe(false);
    expect(api().connection.pendingCount).toBe(0);
    expect(sentOf(socket, "MachineMerge")).toHaveLength(1);
    expect(sentOf(socket, "FactoryGet")).toHaveLength(2);
  });

  it("T06b unresolved freezes writes and preserves the unknown outcome", async () => {
    renderHarness();
    const socket = await connectSession();
    startMerge();
    const verifyReqId = await timeOutMerge();

    await deliverSnapshot(socket, verifyReqId, withTargetNickname(mergedFactory(), "Processing Renamed"));
    const confirmation = api().confirmation;
    expect(confirmation?.error).toContain("无法判定合并是否执行");
    expect(api().connection.stale).toBe(true);
    expect(api().connection.pendingCount).toBe(0);
    expect(sentOf(socket, "MachineMerge")).toHaveLength(1);
  });

  it.each(["conflict", "success", "unchanged", "timeout", "disconnect"])("A1 cancel during verification: %s", async outcome => {
    const { resolved } = renderHarness();
    const socket = await connectSession();
    startMerge();
    const id = await timeOutMerge();
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(api().confirmation).toBeNull();
    expect(api().connection.stale).toBe(true);
    if (outcome === "timeout") await act(async () => { vi.advanceTimersByTime(15000); });
    else if (outcome === "disconnect") await act(async () => { socket.close(); });
    else await deliverSnapshot(socket, id, outcome === "conflict" ? withTargetNickname(mergedFactory(), "Changed")
      : outcome === "success" ? mergedFactory() : clone(sampleFactory));
    const frozen = outcome !== "success" && outcome !== "unchanged";
    expect(api().connection.stale).toBe(frozen);
    expect(api().confirmation).toBeNull();
    expect(resolved).toHaveLength(0);
    expect(sentOf(socket, "MachineMerge")).toHaveLength(1);
    if (outcome === "conflict") {
      expect(api().connection.notice).not.toContain("写入已恢复");
      expect(() => api().connection.sendRequest({ type: "PipeEdit", pipeId: "pipe:main-input", edits: { nickname: "review" } })).toThrow();
      expect(sentOf(socket, "PipeEdit")).toHaveLength(0);
    }
  });

  it("T07 E10 full combination: committed state observed after loss -> success, no resend, writes usable", async () => {
    const { resolved } = renderHarness();
    const socket = await connectSession();
    startMerge();
    const verifyReqId = await timeOutMerge();

    await deliverSnapshot(socket, verifyReqId, mergedFactory());

    // 响应丢失后客户端从未看到 rejected/save_failed；核实快照证明合并已提交。
    expect(resolved).toHaveLength(1);
    expect(resolved[0]?.kind).toBe("machine-merge");
    expect(api().confirmation).toBeNull();
    expect(api().connection.stale).toBe(false);
    expect(api().connection.mutationPending).toBe(false);
    expect(sentOf(socket, "MachineMerge")).toHaveLength(1);
    expect(sentOf(socket, "FactoryGet")).toHaveLength(2);

    // 写门禁恢复：后续合法 mutation 能再次发送，不自动重发合并。
    await act(async () => {
      api().connection.sendRequest({ type: "PipeEdit", pipeId: "pipe:main-input", edits: { nickname: "review" } });
    });
    expect(sentOf(socket, "PipeEdit")).toHaveLength(1);
    expect(sentOf(socket, "MachineMerge")).toHaveLength(1);
  });

  it("ConfirmDialog cancel gate can exit during verification but stays disabled for a real mutation", () => {
    const onCancel = vi.fn();
    const base = {
      title: "确认机器合并", summary: "s", details: [], confirmLabel: "确认合并",
      disabledReason: null, submitting: true, error: "", onAccept: vi.fn(), onCancel,
    };
    const view = render(createElement(ConfirmDialog, { ...base, cancelDisabled: false }));
    const cancel = screen.getByRole("button", { name: "取消" });
    expect((cancel as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(cancel);
    expect(onCancel).toHaveBeenCalledTimes(1);
    view.unmount();

    onCancel.mockClear();
    render(createElement(ConfirmDialog, { ...base, cancelDisabled: true }));
    const blocked = screen.getByRole("button", { name: "取消" }) as HTMLButtonElement;
    expect(blocked.disabled).toBe(true);
    fireEvent.click(blocked);
    expect(onCancel).not.toHaveBeenCalled();
  });
});
