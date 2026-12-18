import { describe, expect, it } from "vitest";
import { FACTORY_UPDATE_REQUEST_TYPES, hasRequestId, isMessageEnvelope } from "../packages/protocol/src/index";

describe("wire protocol contract", () => {
  it("retains the original factory mutation message names", () => {
    expect(FACTORY_UPDATE_REQUEST_TYPES).toEqual([
      "PipeAdd", "PipeEdit", "PipeDel", "MachineAdd", "MachineEdit", "MachineDel",
      "GroupAdd", "GroupEdit", "GroupDel", "PeriphAdd", "PeriphDel",
    ]);
  });
  it("recognizes message envelopes without accepting malformed values", () => {
    expect(isMessageEnvelope({ type: "FactoryGet" })).toBe(true);
    expect(isMessageEnvelope(null)).toBe(false);
    expect(hasRequestId({ type: "PipeDel", reqId: "abc" })).toBe(true);
    expect(hasRequestId({ type: "PipeDel", reqId: 4 })).toBe(false);
  });
});
