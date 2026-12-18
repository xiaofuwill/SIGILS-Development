import { describe, expect, it } from "vitest";
import type { Factory } from "../packages/factory-model/src/index";
import { factoryToFlow, groupNodeSize, periphColor } from "../apps/web/src/factoryToFlow";

function factoryWithMissing(): Factory {
  return {
    machines: {
      "minecraft:chest_0": { id: "minecraft:chest_0", groups: ["minecraft:chest_0:g1"] },
      "minecraft:chest_9": { id: "minecraft:chest_9", groups: ["minecraft:chest_9:g1"] },
    },
    groups: {
      "minecraft:chest_0:g1": { id: "minecraft:chest_0:g1", slots: [{ periphId: "minecraft:chest_0", slot: 1 }] },
      "minecraft:chest_9:g1": { id: "minecraft:chest_9:g1", slots: [{ periphId: "minecraft:chest_9", slot: 1 }] },
    },
    pipes: {},
    missing: { "minecraft:chest_9": true },
    available: {},
  };
}

describe("factoryToFlow node rendering data", () => {
  it("flags nodes whose peripherals are missing", () => {
    const { nodes } = factoryToFlow(factoryWithMissing());
    const byId = new Map(nodes.map(node => [node.id, node]));

    expect(byId.get("minecraft:chest_9:g1")?.data.missing).toBe(true);
    expect(byId.get("minecraft:chest_9")?.data.missing).toBe(true);
    expect(byId.get("minecraft:chest_0:g1")?.data.missing).toBe(false);
    expect(byId.get("minecraft:chest_0")?.data.missing).toBe(false);
  });

  it("exposes slots and a collapse state on group nodes", () => {
    const expanded = factoryToFlow(factoryWithMissing());
    const collapsed = factoryToFlow(factoryWithMissing(), { collapsedGroups: new Set(["minecraft:chest_0:g1"]) });

    const expandedGroup = expanded.nodes.find(node => node.id === "minecraft:chest_0:g1");
    const collapsedGroup = collapsed.nodes.find(node => node.id === "minecraft:chest_0:g1");
    expect(expandedGroup?.data.slots).toHaveLength(1);
    expect(expandedGroup?.data.collapsed).toBe(false);
    expect(collapsedGroup?.data.collapsed).toBe(true);
  });

  it("keeps collapsed groups shorter than expanded ones", () => {
    const expanded = groupNodeSize(9, false);
    const collapsed = groupNodeSize(9, true);
    expect(collapsed.height).toBeLessThan(expanded.height);
    expect(expanded.width).toBe(9 * 26 + 8 * 2 + 16);
  });

  it("gives each peripheral a stable colour", () => {
    expect(periphColor("minecraft:chest_0")).toBe(periphColor("minecraft:chest_0"));
    expect(periphColor("minecraft:chest_0")).toMatch(/^hsl\(\d+, 60%, 38%\)$/);
    expect(periphColor("minecraft:chest_0")).not.toBe(periphColor("minecraft:chest_1"));
  });

  it("sizes a machine to fit its group grid", () => {
    const { nodes } = factoryToFlow(factoryWithMissing());
    const machine = nodes.find(node => node.id === "minecraft:chest_0");
    expect(machine?.style?.width).toBeGreaterThanOrEqual(240);
    expect(machine?.style?.height).toBeGreaterThanOrEqual(150);
  });
});
