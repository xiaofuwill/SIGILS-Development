import { describe, expect, it } from "vitest";
import { machineMergePreview } from "../apps/web/src/machineMergePreview";
import { sampleFactory } from "../apps/web/src/sampleFactory";

describe("machine merge preview", () => {
  const preview = (f: typeof sampleFactory) => machineMergePreview(f, "machine:storage", "machine:processing");
  it("shows host, slot count and retained pipe endpoints", () => {
    const f = structuredClone(sampleFactory);
    delete f.pipes["pipe:main-input"];
    f.groups["group:main"]!.nickname = " Output ";
    f.groups["group:output"]!.nickname = "Output";
    const text = preview(f).details.join(" ");
    expect(text).toMatch(/折叠：.*group:main.*group:output.*追加 4/);
    expect(text).toContain("转移：");
    expect(text).toContain("group:output → group:overflow");
  });
  it("invalidates a previous preview when a pipe or slot changes without changing group IDs", () => {
    const f = structuredClone(sampleFactory);
    f.groups["group:main"]!.nickname = "Input";
    f.groups["group:input"]!.nickname = "Input";
    const a = preview(f);
    expect(a.details[0]).toContain("折叠 0");
    delete f.pipes["pipe:main-input"];
    const b = preview(f);
    expect(b.details[0]).toContain("折叠 1");
    expect(b.planFingerprint).not.toBe(a.planFingerprint);
    f.groups["group:main"]!.slots[0]!.slot = 77;
    expect(preview(f).planFingerprint).not.toBe(b.planFingerprint);
  });
  it("rejects a missing group instead of offering a partial preview", () => {
    const f = structuredClone(sampleFactory);
    delete f.groups["group:main"];
    expect(() => preview(f)).toThrow(/无法生成/);
  });
});
import {
  FACTORY_UPDATE_REQUEST_TYPES,
  isFactoryUpdateRequestType,
  isSingleOnlyRequestType,
  type MachineMergeRequest,
} from "../packages/protocol/src/index";
import { classifyRequest } from "../apps/web/src/websocket/syncGuard";

/**
 * M7.2 MachineMerge is a single-request mutation: the controller validates it on
 * its own and refuses it inside a BatchRequest (see RFC v2 §2). Keeping it out
 * of FACTORY_UPDATE_REQUEST_TYPES is what makes the batch guard reject it.
 */
describe("MachineMerge request type", () => {
  it("is a single-only type, not a batchable factory update", () => {
    expect(isSingleOnlyRequestType("MachineMerge")).toBe(true);
    expect(isFactoryUpdateRequestType("MachineMerge")).toBe(false);
    expect(FACTORY_UPDATE_REQUEST_TYPES).not.toContain("MachineMerge");
  });

  it("is classified as a mutation by the write gate", () => {
    expect(classifyRequest({ type: "MachineMerge" })).toBe("mutation");
    expect(classifyRequest({ type: "FactoryGet" })).toBe("read");
  });

  it("carries exactly the two machine ids", () => {
    const request: MachineMergeRequest = {
      type: "MachineMerge",
      reqId: "req-1",
      sourceMachineId: "minecraft:chest_0",
      targetMachineId: "minecraft:chest_1",
    };
    expect(Object.keys(request).sort()).toEqual(["reqId", "sourceMachineId", "targetMachineId", "type"]);
  });
});
