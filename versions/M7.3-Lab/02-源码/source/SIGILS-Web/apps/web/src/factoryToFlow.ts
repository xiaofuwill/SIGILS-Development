import { fitOpenedMachine } from './board';
import { MarkerType, type Edge, type Node } from "reactflow";
import { FIRST_GROUP_Y, GROUP_GAP, FRAME_X, FRAME_BOTTOM, overlaps, placeGroup, type Card } from './groupPlacement';
import type { Factory, Group, Slot } from "../../../packages/factory-model/src/index";

/** Slot chip geometry; mirrors the upstream editor's 9-column slot grid. */
export const SLOT_SIZE = 26;
export const SLOT_GAP = 2;
export const NODE_PADDING = 8;
export const HEADER_HEIGHT = 24;
/** Header + summary line + padding + border, measured from the rendered card. */
export const COLLAPSED_HEIGHT = 48;
export const MAX_COLUMNS = 9;
export { FIRST_GROUP_Y, GROUP_GAP } from './groupPlacement';
/** One muted line inside each container card shows the peripheral it came from. */
export const PERIPH_LINE_HEIGHT = 13;

/** Default nicknames assigned by CC, shown with Chinese labels in the editor. */
const GROUP_LABEL_OVERRIDES: Record<string, string> = {
  inventory: "物品槽",
  "fluid tank": "液体槽",
};

/** Container title for display only; the stored nickname is never rewritten. */
export function groupDisplayName(group: Group): string {
  const nickname = group.nickname?.trim();
  if (!nickname) return group.id;
  return GROUP_LABEL_OVERRIDES[nickname.toLowerCase()] ?? nickname;
}

/** Slot chips use numbers for item and fluid containers alike. */
export function slotChipLabel(slot: { slot?: number }, index: number): string {
  return String(slot.slot ?? index + 1);
}

export interface GroupNodeData {
  label: string;
  fluid: boolean;
  slots: Slot[];
  collapsed: boolean;
  missing: boolean;
  /** Owning machine, needed by the slot-drag payload. */
  machineId?: string;
  /** Peripheral IDs behind this container, shown inside the card. */
  periphIds: string[];
  /** Slot chips are draggable only while a write is allowed. */
  canDragSlots?: boolean;
  canConnect?: boolean;
  /** Highlighted while a compatible container is dragged over this one. */
  dropTarget?: boolean;
  onToggle?: () => void;
}

export const AUTO_FOLD_SLOTS = 320;

export interface MachineNodeData {
  slotCount: number;
  folded: boolean;
  onToggle?: () => void;
  /** Raw peripheral ID; renaming the machine nickname never changes this. */
  label: string;
  nickname?: string;
  groupCount: number;
  missing: boolean;
  /** Highlighted while a compatible machine is dragged over this one. */
  dropTarget?: boolean;
}

export interface FlowOptions {
  machineFolds?: ReadonlyMap<string,boolean>;
  onToggleMachine?: (machineId:string, folded:boolean) => void;
  collapsedGroups?: ReadonlySet<string>;
  onToggleGroup?: (groupId: string) => void;
  /** Container currently highlighted as a merge target. */
  dropTargetId?: string | null;
  /** Whether slot chips may start a drag. */
  canWrite?: boolean;
}

export function slotGridSize(slotCount: number): { columns: number; rows: number } {
  const columns = Math.max(1, Math.min(MAX_COLUMNS, slotCount));
  return { columns, rows: Math.max(1, Math.ceil(slotCount / MAX_COLUMNS)) };
}

/** Card size for a group node; a collapsed node only keeps its header. */
export function groupNodeSize(slotCount: number, collapsed: boolean): { width: number; height: number } {
  const { columns, rows } = slotGridSize(Math.max(1, slotCount));
  const width = columns * SLOT_SIZE + (columns - 1) * SLOT_GAP + NODE_PADDING * 2;
  const height = collapsed
    ? COLLAPSED_HEIGHT + PERIPH_LINE_HEIGHT
    : HEADER_HEIGHT + PERIPH_LINE_HEIGHT + rows * SLOT_SIZE + (rows - 1) * SLOT_GAP + NODE_PADDING * 2 + 6;
  return { width: Math.max(150, width), height };
}

/** Stable HSL colour per peripheral, matching the upstream `stringToColor`. */
export function periphColor(periphId: string): string {
  let hash = 0;
  for (let i = 0; i < periphId.length; i += 1) {
    hash = periphId.charCodeAt(i) + ((hash << 5) - hash);
    hash &= hash;
  }
  return `hsl(${((100 * hash) % 360 + 360) % 360}, 60%, 38%)`;
}

export function factoryToFlow(factory: Factory, options: FlowOptions = {}): { nodes: Node[]; edges: Edge[] } {
  const collapsedGroups = options.collapsedGroups ?? new Set<string>();
  const isMissing = (periphId: string) => factory.missing[periphId] === true;

  // Compute this once per container, including those shared by several pipes.
  const missingGroups = new Set(Object.values(factory.groups)
    .filter(group => group.slots.length > 0 && group.slots.every(slot => isMissing(slot.periphId)))
    .map(group => group.id));

  const groupData = (group: Group, machineId?: string): GroupNodeData => {
    const collapsed = collapsedGroups.has(group.id);
    return {
      label: groupDisplayName(group),
      periphIds: [...new Set(group.slots.map(slot => slot.periphId))],
      fluid: group.fluid === true,
      slots: group.slots,
      collapsed,
      missing: missingGroups.has(group.id),
      ...(machineId ? { machineId } : {}),
      canConnect: Boolean(options.canWrite),
    canDragSlots: Boolean(options.canWrite) && Boolean(machineId) && group.fluid !== true && group.slots.length > 1 && !collapsed,
      dropTarget: options.dropTargetId === group.id,
      ...(options.onToggleGroup ? { onToggle: () => options.onToggleGroup?.(group.id) } : {}),
    };
  };

  const machineNodes: Node[] = [];
  const foldedOwner = new Map<string,string>();
  const ownedIds = new Set<string>();
  const groupNodes: Node[] = [];

  for (const machine of Object.values(factory.machines)) {
    const owned = machine.groups
      .map(groupId => factory.groups[groupId])
      .filter((group): group is Group => Boolean(group));

    const slotCount = owned.reduce((sum,g)=>sum+g.slots.length,0);
    const folded = options.machineFolds?.get(machine.id) ?? (slotCount > AUTO_FOLD_SLOTS);
    const occupied: Card[] = [];
    let cursorY = FIRST_GROUP_Y;
    let rightEdge = 200;
    const periphIds = new Set<string>();

    for (const group of owned) {
      ownedIds.add(group.id);
      for (const slot of group.slots) periphIds.add(slot.periphId);
      if (folded) {
        foldedOwner.set(group.id,machine.id);
        continue;
      }
      const collapsed = collapsedGroups.has(group.id);
      const size = groupNodeSize(group.slots.length, collapsed);
      // Keep non-overlapping saved positions. Repair old overlaps only in the
      // projection, in machine group order, without writing during a read.
      const wanted = {x:group.x ?? FRAME_X, y:group.y ?? cursorY, ...size};
      const {x,y} = occupied.some(b=>overlaps(wanted,b)) ? placeGroup(wanted,occupied) : wanted;
      occupied.push({x,y,...size});
      cursorY = Math.max(cursorY, y + size.height + GROUP_GAP);
      rightEdge = Math.max(rightEdge, x + size.width);

      groupNodes.push({
        id: group.id,
        type: "group",
        zIndex: 2,
        parentId: machine.id,
        extent: [[FRAME_X, FIRST_GROUP_Y], [Infinity, Infinity]],
        position: { x, y },
        // React Flow's default node adds padding/border; zero it so the wrapper
        // box is exactly the size used for slot-grid and machine layout maths.
        style: { width: size.width, height: size.height, padding: 0, border: "none", background: "transparent" },
        data: groupData(group, machine.id),
        draggable: true,
        // Deletion must go through the inspector action so CC receives GroupDel.
        deletable: false,
      });
    }

    const missing = periphIds.size > 0 && [...periphIds].every(isMissing);
    machineNodes.push({
      id: machine.id,
      type: "machine",
      position: { x: machine.x ?? 0, y: machine.y ?? 0 },
      style: {
        width: folded ? 276 : Math.max(240, rightEdge + FRAME_X),
        height: folded ? 86 : Math.max(150, cursorY - GROUP_GAP + FRAME_BOTTOM),
        padding: 0, border: "none", background: "transparent",
      },
      data: {
        label: machine.id,
        ...(machine.nickname ? { nickname: machine.nickname } : {}),
        groupCount: machine.groups.length,
        slotCount, folded,
        ...(options.onToggleMachine ? {onToggle:()=>options.onToggleMachine?.(machine.id,!folded)} : {}),
        missing,
        dropTarget: options.dropTargetId === machine.id,
      } satisfies MachineNodeData,
      draggable: true,
      // Deletion must go through the inspector action so CC receives the cascade.
      deletable: false,
    });
  }

  // Auto-discovered machines may have no saved coordinates. Lay out only those
  // machines below the positioned ones without writing UI defaults back to CC.
  const unplaced: Node[] = [];
  let rowY = 0;
  for (const node of machineNodes) {
    const m = factory.machines[node.id]!;
    if (m.x == null && m.y == null) unplaced.push(node);
    else rowY = Math.max(rowY, node.position.y + Number(node.style?.height) + 48);
  }
  unplaced.sort((a, b) => a.id.localeCompare(b.id));
  const columns = Math.ceil(Math.sqrt(unplaced.length));
  let rowX = 0, rowHeight = 0;
  unplaced.forEach((node, index) => {
    if (index && index % columns === 0) {
      rowY += rowHeight + 48;
      rowX = rowHeight = 0;
    }
    node.position = { x: rowX, y: rowY };
    rowX += Number(node.style?.width) + 48;
    rowHeight = Math.max(rowHeight, Number(node.style?.height));
  });

  // Groups without an owning machine are still rendered so the state stays visible.
  for (const group of Object.values(factory.groups)) {
    if (ownedIds.has(group.id)) continue;
    const collapsed = collapsedGroups.has(group.id);
    const size = groupNodeSize(group.slots.length, collapsed);
    groupNodes.push({
      id: group.id,
      type: "group",
      zIndex: 2,
      position: { x: group.x ?? 0, y: group.y ?? 0 },
      style: { width: size.width, height: size.height, padding: 0, border: "none", background: "transparent" },
      data: groupData(group),
      draggable: true,
      deletable: false,
    });
  }

  const edges: Edge[] = Object.values(factory.pipes).map((pipe): Edge => {
    const from = factory.groups[pipe.from];
    const to = factory.groups[pipe.to];
    const missing = !from || !to || missingGroups.has(pipe.from) || missingGroups.has(pipe.to);
    const kind = missing ? "missing" : from.fluid ? "fluid" : "item";
    const color = { item: "#50a9c5", fluid: "#65b849", missing: "#f26464" }[kind];
    return {
      id: pipe.id,
      // Proxy only the visible endpoints. The Factory keeps the exact group IDs.
      source: foldedOwner.get(pipe.from) ?? pipe.from,
      target: foldedOwner.get(pipe.to) ?? pipe.to,
      type: "verticalPipe",
      // Body < clickable pipe < group/handles. A wide invisible hit path
      // would consume the narrow strip below an output.
      zIndex: 1,
      interactionWidth: 10,
      className: `pipe-${kind}`,
      markerEnd: { type: MarkerType.ArrowClosed, color, markerUnits: "userSpaceOnUse", width: 28, height: 28 },
      label: pipe.nickname
        ? `${pipe.nickname}${pipe.filter ? ` (${pipe.filter})` : ""}`
        : pipe.filter || pipe.mode || "管道",
      labelBgPadding: [7, 4],
      labelBgBorderRadius: 0,
      animated: false,
      style: { stroke: `var(--pipe-stroke, ${color})`, strokeWidth: 2 },
    };
  });

  const frames=machineNodes.map(n=>options.machineFolds?.get(n.id)===false ? fitOpenedMachine(n) : n);
  return { nodes: [...frames, ...groupNodes], edges };
}
