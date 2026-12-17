import { describe, expect, it } from "vitest";
import { autoPositions, layoutMemory } from '../apps/web/src/autoLayout';
import type { Factory } from "../packages/factory-model/src/index";
import { factoryToFlow, groupDisplayName, groupNodeSize, periphColor, slotChipLabel } from "../apps/web/src/factoryToFlow";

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
  it("separates auto-discovered machines without persisting coordinates or shifting saved positions", () => {
    const f = factoryWithMissing();
    const machines = () => factoryToFlow(f).nodes.filter(n => n.type === "machine");
    const [a,b] = machines();
    expect(b!.position.x).toBeGreaterThan(a!.position.x + Number(a!.style?.width));
    expect(f.machines[a!.id]!.x).toBeUndefined();
    Object.assign(f.machines[a!.id]!, { x: 0, y: 12 });
    expect(machines()[0]!.position).toEqual({ x: 0, y: 12 });
    expect(machines()[1]!.position.y).toBeGreaterThan(12 + Number(a!.style?.height));
  });
  it('keeps every untouched machine anchored across drag acknowledgements, folds and resync', () => {
    const f = factoryWithMissing();
    const memory = layoutMemory('');
    const before = factoryToFlow(f);
    memory.commit(autoPositions(f,before.nodes));
    const id = 'minecraft:chest_0', other = 'minecraft:chest_9';
    const fixed = memory.positions.get(other);
    Object.assign(f.machines[id]!, {x:900,y:2750});
    const snapshot = structuredClone(f);
    const {nodes} = factoryToFlow(snapshot, {autoLayout:memory.positions, groupFolds:new Map([[id+':g1',true]])});
    expect(nodes.find(n=>n.id===other)?.position).toEqual(fixed);
    expect(nodes.find(n=>n.id===id)?.position).toEqual({x:900,y:2750});
    memory.commit(autoPositions(snapshot,nodes));
    expect(memory.positions.has(id)).toBe(false);
    expect(snapshot).toEqual(f);
  });
  it('does not compact holes on removal and places new machines below occupied frames', () => {
    const f=factoryWithMissing();
    const first=autoPositions(f,factoryToFlow(f).nodes);
    const other='minecraft:chest_9';
    delete f.machines['minecraft:chest_0'];delete f.groups['minecraft:chest_0:g1'];
    f.machines.new={id:'new',groups:[]};
    const {nodes}=factoryToFlow(f,{autoLayout:first});
    const next=autoPositions(f,nodes);
    expect(next.has('minecraft:chest_0')).toBe(false);
    expect(next.get(other)).toEqual(first.get(other));
    expect(next.get('new')!.y).toBeGreaterThan(next.get(other)!.y+Number(nodes.find(n=>n.id===other)!.style?.height));
    expect(f.machines.new.x).toBeUndefined();
  });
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
    const collapsed = factoryToFlow(factoryWithMissing(), { groupFolds: new Map([["minecraft:chest_0:g1",true]]) });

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

  it("translates the default CC container names without rewriting them", () => {
    const inventory = groupDisplayName({ id: "minecraft:chest_0:g1", slots: [], nickname: "Inventory" });
    const fluid = groupDisplayName({ id: "minecraft:tank_0:fluids", slots: [], nickname: "Fluid tank", fluid: true });
    const custom = groupDisplayName({ id: "custom", slots: [], nickname: "Main" });

    expect(inventory).toBe("物品槽");
    expect(fluid).toBe("液体槽");
    expect(custom).toBe("Main");
  });

  it("numbers fluid slots the same way as item slots", () => {
    expect(slotChipLabel({ slot: 7 }, 0)).toBe("7");
    expect(slotChipLabel({}, 0)).toBe("1");
    expect(slotChipLabel({}, 4)).toBe("5");
  });

  it("sizes a machine to fit its group grid", () => {
    const { nodes } = factoryToFlow(factoryWithMissing());
    const machine = nodes.find(node => node.id === "minecraft:chest_0");
    expect(machine?.style?.width).toBeGreaterThanOrEqual(240);
    expect(machine?.style?.height).toBeGreaterThanOrEqual(150);
  });

  it("titles machines with the raw peripheral id and keeps the nickname separate", () => {
    const withNickname: Factory = {
      ...factoryWithMissing(),
      machines: {
        ...factoryWithMissing().machines,
        "minecraft:chest_0": { id: "minecraft:chest_0", groups: ["minecraft:chest_0:g1"], nickname: "Storage" },
      },
    };
    const machine = factoryToFlow(withNickname).nodes.find(node => node.id === "minecraft:chest_0");
    expect(machine?.data.label).toBe("minecraft:chest_0");
    expect(machine?.data.nickname).toBe("Storage");
  });

  it("labels pipes with nickname, filter or mode", () => {
    const base = factoryWithMissing();
    const factory: Factory = {
      ...base,
      pipes: {
        titled: { id: "titled", from: "minecraft:chest_0:g1", to: "minecraft:chest_9:g1", nickname: "Main feed", filter: "#ore" },
        filtered: { id: "filtered", from: "minecraft:chest_0:g1", to: "minecraft:chest_9:g1", filter: "#ore" },
        moded: { id: "moded", from: "minecraft:chest_0:g1", to: "minecraft:chest_9:g1", mode: "spread" },
      },
    };
    const edges = factoryToFlow(factory).edges;
    const labelOf = (id: string) => edges.find(edge => edge.id === id)?.label;
    expect(labelOf("titled")).toBe("Main feed (#ore)");
    expect(labelOf("filtered")).toBe("#ore");
    expect(labelOf("moded")).toBe("spread");
  });

  it("exposes the owning machine and drop-target state for container interactions", () => {
    const multiSlot: Factory = {
      ...factoryWithMissing(),
      groups: {
        ...factoryWithMissing().groups,
        "minecraft:chest_0:g1": {
          id: "minecraft:chest_0:g1",
          slots: [{ periphId: "minecraft:chest_0", slot: 1 }, { periphId: "minecraft:chest_0", slot: 2 }],
        },
      },
    };

    const readOnly = factoryToFlow(multiSlot);
    const writable = factoryToFlow(multiSlot, { canWrite: true, dropTargetId: "minecraft:chest_0:g1" });
    const readOnlyGroup = readOnly.nodes.find(node => node.id === "minecraft:chest_0:g1");
    const writableGroup = writable.nodes.find(node => node.id === "minecraft:chest_0:g1");

    expect(readOnlyGroup?.data.machineId).toBe("minecraft:chest_0");
    expect(readOnlyGroup?.data.canDragSlots).toBe(false);
    expect(writableGroup?.data.canDragSlots).toBe(true);
    expect(writableGroup?.data.dropTarget).toBe(true);
  });

  it("does not offer slot drags for single-slot or fluid containers", () => {
    const single = factoryToFlow(factoryWithMissing(), { canWrite: true });
    const singleGroup = single.nodes.find(node => node.id === "minecraft:chest_0:g1");
    expect(singleGroup?.data.canDragSlots).toBe(false);

    const fluid: Factory = {
      ...factoryWithMissing(),
      groups: {
        ...factoryWithMissing().groups,
        "minecraft:chest_0:g1": {
          id: "minecraft:chest_0:g1",
          fluid: true,
          slots: [{ periphId: "minecraft:chest_0" }, { periphId: "minecraft:chest_0" }],
        },
      },
    };
    const fluidGroup = factoryToFlow(fluid, { canWrite: true }).nodes.find(node => node.id === "minecraft:chest_0:g1");
    expect(fluidGroup?.data.canDragSlots).toBe(false);
  });
});
