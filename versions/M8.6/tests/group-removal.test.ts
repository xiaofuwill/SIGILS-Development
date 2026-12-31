import { fixtureAt } from "./support/fixture";
import { describe, expect, it } from "vitest";
import type { Factory, Slot } from "../packages/factory-model/src/index";
import { planGroupRemoval } from "../apps/web/src/groupRemoval";

const slot = (n: number): Slot => ({ periphId: "chest", slot: n });
const base: Factory = {
  machines: { m1: { id: "m1", groups: ["g1", "g2"] }, m2: { id: "m2", groups: ["g3"] } },
  groups: {
    g1: { id: "g1", slots: [slot(1), slot(2)] },
    g2: { id: "g2", slots: [slot(3)] },
    g3: { id: "g3", slots: [slot(4)] },
  },
  pipes: {}, missing: {}, available: {},
};

describe("planGroupRemoval", () => {
  it("allows direct removal of an empty group", () => {
    const factory = structuredClone(base);
    fixtureAt(factory.groups, "g1").slots = [];
    expect(planGroupRemoval(factory, "g1").kind).toBe("empty");
  });
  it("requires merge for a non-empty group and only offers same-machine targets", () => {
    const plan = planGroupRemoval(base, "g1");
    expect(plan.kind).toBe("merge");
    if (plan.kind === "merge") expect(plan.targets.map(group => group.id)).toEqual(["g2"]);
  });
  it("blocks a non-empty group with no compatible sibling", () => {
    const factory = structuredClone(base);
    fixtureAt(factory.machines, "m1").groups = ["g1"];
    expect(planGroupRemoval(factory, "g1").kind).toBe("blocked");
  });
  it("blocks orphan groups", () => {
    expect(planGroupRemoval(base, "orphan").kind).toBe("blocked");
  });
});
