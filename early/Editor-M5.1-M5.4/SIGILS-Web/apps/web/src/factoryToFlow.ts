import type { Edge, Node } from "reactflow";
import type { Factory } from "../../../packages/factory-model/src/index";

export function factoryToFlow(factory: Factory): { nodes: Node[]; edges: Edge[] } {
  const groupParents = new Map<string, string>();
  for (const machine of Object.values(factory.machines)) {
    for (const groupId of machine.groups) groupParents.set(groupId, machine.id);
  }

  const nodes: Node[] = [];
  for (const machine of Object.values(factory.machines)) {
    nodes.push({
      id: machine.id,
      type: "machine",
      position: { x: machine.x ?? 0, y: machine.y ?? 0 },
      style: { width: 290, height: 300 },
      data: { label: machine.nickname || machine.id, groups: machine.groups.length },
      draggable: true,
    });
  }
  for (const [index, group] of Object.values(factory.groups).entries()) {
    const parentId = groupParents.get(group.id);
    const fallbackX = 20;
    const fallbackY = 70 + (index % 3) * 92;
    nodes.push({
      id: group.id,
      type: "group",
      ...(parentId ? { parentId, extent: "parent" as const } : {}),
      position: { x: group.x ?? fallbackX, y: group.y ?? fallbackY },
      data: { label: group.nickname || group.id, slots: group.slots.length, fluid: Boolean(group.fluid) },
      draggable: true,
    });
  }

  const edges: Edge[] = Object.values(factory.pipes).map((pipe) => ({
    id: pipe.id,
    source: pipe.from,
    target: pipe.to,
    label: pipe.filter || pipe.mode || "pipe",
    animated: false,
    style: { strokeWidth: 2 },
  }));
  return { nodes, edges };
}
