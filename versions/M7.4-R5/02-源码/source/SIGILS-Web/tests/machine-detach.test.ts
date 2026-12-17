import { describe, expect, it, vi } from "vitest";
import { buildMachineDetach } from "../apps/web/src/machineDetach";
import { validateFactoryReferences, type Factory, type Slot } from "../packages/factory-model/src/index";
import { FakeCc } from "./support/fake-cc";

const position = { x: -42.5, y: 300 };
const item = (periphId: string, slot: number): Slot => ({ periphId, slot });

function fixture(): Factory {
  return {
    machines: {
      host: { id: "host", groups: ["first", "mixed", "last", "stay"], nickname: "生产线", x: 10, y: 20 },
      peer: { id: "peer", groups: ["external"] },
    },
    groups: {
      first: { id: "first", slots: [item("b", 3)], nickname: "输入", x: 20, y: 80 },
      mixed: { id: "mixed", slots: [item("b", 4), item("host", 2), item("b", 2), item("c", 1)], nickname: "缓存" },
      last: { id: "last", slots: [item("b", 1)] },
      stay: { id: "stay", slots: [item("host", 1)] },
      external: { id: "external", slots: [item("peer", 1)] },
    },
    pipes: {
      input: { id: "input", from: "external", to: "first", nickname: "进料", mode: "spread", filter: "#ores" },
      internal: { id: "internal", from: "first", to: "last", mode: "natural" },
      loop: { id: "loop", from: "last", to: "last", filter: "" },
      output: { id: "output", from: "last", to: "mixed" },
      kept: { id: "kept", from: "mixed", to: "external" },
    },
    available: { spare: true }, missing: { c: true },
  };
}

function apply(factory: Factory, periphId: string) {
  const before = structuredClone(factory);
  const batch = buildMachineDetach(factory, "host", periphId, position);
  const add = batch.requests[0];
  if (add?.type !== "MachineAdd") throw new Error("Expected MachineAdd first");
  const ids = [batch.reqId, ...batch.requests.map(child => child.reqId)];
  expect(new Set(ids).size).toBe(ids.length);
  expect(add.machine).toEqual({ id: add.machine.id, groups: [], ...position });
  const cc = new FakeCc({ factory });
  cc.receive({ ...batch });
  expect(cc.lastSent).toMatchObject({ ok: true, reqId: batch.reqId, respondingTo: "BatchRequest" });
  expect(cc.saveCount).toBe(1);
  expect(factory).toEqual(before);
  expect(validateFactoryReferences(cc.factory)).toEqual([]);
  expect(cc.factory.pipes).toEqual(before.pipes);
  expect(cc.factory.available).toEqual(before.available);
  expect(cc.factory.missing).toEqual(before.missing);
  const target = cc.factory.machines[add.machine.id]!;
  return { batch, after: cc.factory, target, moved: target.groups.map(id => cc.factory.groups[id]!) };
}

describe("buildMachineDetach", () => {
  it("moves every matching slot in source order and replays only cascaded pipes once", () => {
    const f = fixture();
    const { batch, after, target, moved } = apply(f, "b");
    expect(target.id).toBe("b");
    expect(after.machines.host).toEqual({ ...f.machines.host, groups: ["mixed", "stay"] });
    expect(after.machines.peer).toEqual(f.machines.peer);
    expect(after.groups.stay).toEqual(f.groups.stay);
    expect(after.groups.mixed).toEqual({ ...f.groups.mixed, slots: [item("host", 2), item("c", 1)] });
    expect(moved).toEqual([
      f.groups.first,
      { id: expect.any(String), nickname: "缓存", slots: [item("b", 4), item("b", 2)] },
      f.groups.last,
    ]);
    expect(moved[1]!.id).not.toBe("mixed");
    const restored = batch.requests.flatMap(r => r.type === "PipeAdd" ? [r.pipe.id] : []);
    expect(restored.sort()).toEqual(["input", "internal", "loop", "output"]);
  });

  it("splits a single mixed group without deleting its owner or duplicating pipes", () => {
    const f = fixture();
    f.machines.host!.groups = ["mixed"];
    delete f.groups.first;
    delete f.groups.last;
    delete f.groups.stay;
    f.pipes = { kept: f.pipes.kept! };
    const { batch, after, moved } = apply(f, "c");
    expect(batch.requests.map(r => r.type)).toEqual(["MachineAdd", "GroupEdit", "GroupAdd"]);
    expect(after.machines.host).toEqual(f.machines.host);
    expect(moved.map(g => g.slots)).toEqual([[item("c", 1)]]);
    expect(after.groups.mixed!.slots).toEqual([item("b", 4), item("host", 2), item("b", 2)]);
  });

  it("reserves real and planned IDs even when the original host and nonce fallback collide", () => {
    const f = fixture();
    f.groups.first!.slots.push(item("host", 3));
    for (const id of ["host:detached:deadbeef", "host:g1"]) {
      f.groups[id] = { id, slots: [item(id, 1)] };
      f.machines.peer!.groups.push(id);
    }
    const uuid = vi.spyOn(crypto, "randomUUID").mockReturnValue("deadbeef-0000-4000-8000-000000000000");
    try {
      const { after, target, moved } = apply(f, "host");
      expect(target.id).not.toBe("host");
      expect(f.groups[target.id]).toBeUndefined();
      expect(moved.map(g => g.slots)).toEqual([[item("host", 3)], [item("host", 2)], [item("host", 1)]]);
      expect(moved.slice(0, 2).every(g => !f.groups[g.id])).toBe(true);
      expect(after.machines.host!.groups).toEqual(["first", "mixed", "last"]);
    } finally {
      uuid.mockRestore();
    }
  });

  it("preserves fluid slots without inventing item numbers, alongside item slots", () => {
    const f = fixture();
    f.groups.tank = { id: "tank", fluid: true, slots: [{ periphId: "host" }, { periphId: "b" }] };
    f.machines.host!.groups.push("tank");
    const { moved, after } = apply(f, "b");
    expect(moved.at(-1)).toMatchObject({ fluid: true, slots: [{ periphId: "b" }] });
    expect(after.groups.tank!.slots).toEqual([{ periphId: "host" }]);
  });

  it("copies all M7.4 pipe settings when recreating a whole group's pipes", () => {
    const f = fixture();
    const pipe = { ...f.pipes.input!, enabled: false, priority: -4, limit: 8 };
    f.pipes.input = pipe;
    const { batch } = apply(f, "b");
    expect(batch.requests).toContainEqual({ type: "PipeAdd", reqId: expect.any(String), pipe });
  });

  it("does not commit partial moves when a late request or the single save fails", () => {
    const f = fixture();
    const batch = buildMachineDetach(f, "host", "b", position);
    const cc = new FakeCc({ factory: f });
    cc.failSaves = 1;
    cc.receive({ ...batch });
    expect(cc.lastSent).toMatchObject({ ok: false });
    expect(cc.saveCount).toBe(1);
    expect(cc.factory).toEqual(f);
    cc.receive({ ...batch, requests: [...batch.requests, { type: "GroupDel", groupId: "absent" }] });
    expect(cc.lastSent).toMatchObject({ ok: false });
    expect(cc.saveCount).toBe(1);
    expect(cc.factory).toEqual(f);
  });

  it("refuses missing selections, invalid positions and the only peripheral", () => {
    const f = fixture();
    expect(() => buildMachineDetach(f, "unknown", "b", position)).toThrow(/机器/);
    expect(() => buildMachineDetach(f, "host", "unknown", position)).toThrow(/外设/);
    expect(() => buildMachineDetach(f, "peer", "peer", position)).toThrow(/唯一/);
    expect(() => buildMachineDetach(f, "host", "b", { x: NaN, y: 0 })).toThrow(/位置/);
  });

  it("refuses corrupt ownership, slots and pipe endpoints instead of planning partial data loss", () => {
    const plan = (f: Factory) => () => buildMachineDetach(f, "host", "b", position);
    const f = fixture();
    f.machines.peer!.groups.push("first");
    expect(plan(f)).toThrow(/多台/);
    f.machines.peer!.groups.pop();
    f.groups.first!.slots.push(item("b", 1));
    expect(plan(f)).toThrow(/重复/);
    f.groups.first!.slots.pop();
    f.groups.external!.slots.push(item("b", 5));
    expect(plan(f)).toThrow(/机器以外/);
    f.groups.external!.slots.pop();
    f.groups.first!.x = Infinity;
    expect(plan(f)).toThrow(/位置/);
    delete f.groups.first!.x;
    delete f.groups.external;
    expect(plan(f)).toThrow(/端点/);
    delete f.groups.mixed;
    expect(plan(f)).toThrow(/容器/);
  });
});
