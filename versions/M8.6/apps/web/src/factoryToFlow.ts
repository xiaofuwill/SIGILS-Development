import { COMPACT_GROUP_WIDTH, membershipIndex } from './distributionCanvas';
import { slotGridSize, VISIBLE_ITEMS } from './slotGrid';
export { slotGridSize, MAX_COLUMNS } from './slotGrid';
import { pipeLabel, type PipeLabel } from './pipeLabel';
import type { PipeFlags } from './PipeStats';
import { fitOpenedMachine } from './board';
import { arrangeMachines, type AutoLayout } from './autoLayout';
import { MarkerType, type Edge, type Node } from "reactflow";
import { FIRST_GROUP_Y, GROUP_GAP, SIDE_GAP, FRAME_X, FRAME_BOTTOM, overlaps, placeGroup, type Card } from './groupPlacement';
import { isPackageGroup, type Factory, type Group, type Slot } from "../../../packages/factory-model/src/index";

/** Slot chip geometry; mirrors the upstream editor's 9-column slot grid. */
export const SLOT_SIZE = 26;
export const SLOT_GAP = 2;
export const NODE_PADDING = 8;
export const HEADER_HEIGHT = 24;
/** Header + summary line + padding + border, measured from the rendered card. */
export const COLLAPSED_HEIGHT = 48;

export { FIRST_GROUP_Y, GROUP_GAP } from './groupPlacement';
/** One muted line inside each container card shows the peripheral it came from. */
export const PERIPH_LINE_HEIGHT = 13;

/** Default nicknames assigned by CC, shown with Chinese labels in the editor. */
const GROUP_LABEL_OVERRIDES: Record<string, string> = {
  inventory: "物品槽",
  package: "包裹口",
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
  packageEndpoint: boolean;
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

export interface MachineNodeData {
  periphIds: string[];
  canDetach: boolean;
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
  autoLayout?: AutoLayout;
  groupFolds?: ReadonlyMap<string, boolean>;
  onToggleMachine?: (machineId:string, folded:boolean) => void;
  onToggleGroup?: (groupId: string, collapsed: boolean) => void;
  /** Container currently highlighted as a merge target. */
  dropTargetId?: string | null;
  /** Whether slot chips may start a drag. */
  canWrite?: boolean;
}

/** Card size for a group node; a collapsed node only keeps its header. */
export function groupNodeSize(slotCount: number, collapsed: boolean, fluid = false): { width: number; height: number } {
  const { columns, rows } = slotGridSize(slotCount, fluid);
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

export type PipeData = PipeLabel & PipeFlags & {largeSize:{width:number;height:number};unit: 'item' | 'fluid' | 'package'};

export function factoryToFlow(factory: Factory, options: FlowOptions = {}): { nodes: Node[]; edges: Edge<PipeData>[] } {
  // Only explicit machine and individual group toggles hide grids.
  // Keep the original group nodes and pins even when every grid is hidden.
  const collapsedGroups = new Set<string>();
  const openedMachines = new Set<string>();
  const packageGroups = new Set(Object.values(factory.groups)
    .filter(isPackageGroup)
    .map(group => group.id));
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
      packageEndpoint: packageGroups.has(group.id),
      slots: group.slots,
      collapsed,
      missing: missingGroups.has(group.id),
      ...(machineId ? { machineId } : {}),
      canConnect: Boolean(options.canWrite),
      canDragSlots: Boolean(options.canWrite) && Boolean(machineId) && group.fluid !== true && group.slots.length > 1 && !collapsed,
      dropTarget: options.dropTargetId === group.id,
      ...(options.onToggleGroup ? { onToggle: () => options.onToggleGroup?.(group.id, !collapsed) } : {}),
    };
  };

  const machineNodes: Node[] = [];
  const ownedIds = new Set<string>();
  const groupNodes: Node[] = [];

  for (const machine of Object.values(factory.machines)) {
    const owned = machine.groups
      .map(groupId => factory.groups[groupId])
      .filter((group): group is Group => Boolean(group));

    const slotCount = owned.reduce((sum,g)=>sum+g.slots.length,0);
    for (const group of owned) {
      const manual = options.groupFolds?.get(group.id);
      if (manual) collapsedGroups.add(group.id);
      else if (manual === false || (!group.fluid && group.slots.length > VISIBLE_ITEMS)) openedMachines.add(machine.id);
    }
    const folded = owned.length > 0 && owned.every(g => collapsedGroups.has(g.id));
    // Unplaced groups in mixed machines use two lanes. Never rewrite saved coordinates.
    const mixed=owned.some(g=>g.fluid) && owned.some(g=>!g.fluid);
    const fluidX=mixed ? FRAME_X + SIDE_GAP + Math.max(...owned.filter(g=>!g.fluid)
      .map(g=>groupNodeSize(g.slots.length,collapsedGroups.has(g.id)).width)) : FRAME_X;
    const nextY=[FIRST_GROUP_Y,FIRST_GROUP_Y];
    const occupied: Card[] = [];
    let cursorY = FIRST_GROUP_Y;
    let rightEdge = 200;
    const periphIds = new Set<string>();

    for (const group of owned) {
      ownedIds.add(group.id);
      for (const slot of group.slots) periphIds.add(slot.periphId);
      const collapsed = collapsedGroups.has(group.id);
      const size = groupNodeSize(group.slots.length, collapsed, group.fluid);
      // Keep non-overlapping saved positions. Repair old overlaps only in the
      // projection, in machine group order, without writing during a read.
      const lane=mixed && group.fluid ? 1 : 0;
      const wanted = {x:group.x ?? (lane?fluidX:FRAME_X), y:group.y ?? nextY[lane]!, ...size};
      const {x,y} = occupied.some(b=>overlaps(wanted,b)) ? placeGroup(wanted,occupied) : wanted;
      occupied.push({x,y,...size});
      nextY[lane]=Math.max(nextY[lane]!,y+size.height+GROUP_GAP);
      cursorY = Math.max(cursorY, nextY[lane]!);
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
        width: Math.max(240, rightEdge + FRAME_X),
        height: Math.max(150, cursorY - GROUP_GAP + FRAME_BOTTOM),
        padding: 0, border: "none", background: "transparent",
      },
      data: {
        label: machine.id,
        periphIds: [...periphIds],
        canDetach: Boolean(options.canWrite) && periphIds.size > 1,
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

  arrangeMachines(factory, machineNodes, options.autoLayout);

  // Groups without an owning machine are still rendered so the state stays visible.
  for (const group of Object.values(factory.groups)) {
    if (ownedIds.has(group.id)) continue;
    if (options.groupFolds?.get(group.id)) collapsedGroups.add(group.id);
    const collapsed = collapsedGroups.has(group.id);
    const size = groupNodeSize(group.slots.length, collapsed, group.fluid);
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

  const membership=membershipIndex(factory);
  const edges = Object.values(factory.pipes).map((pipe): Edge<PipeData> => {
    const from = factory.groups[pipe.from];
    const to = factory.groups[pipe.to];
    const missing = !from || !to || missingGroups.has(pipe.from) || missingGroups.has(pipe.to);
    const unit = from?.fluid || to?.fluid ? 'fluid' : packageGroups.has(pipe.from) || packageGroups.has(pipe.to) ? 'package' : 'item';
    const kind = missing ? 'missing' : unit;
    const member=membership.get(pipe.id);
    const paused=member?.group.enabled===false;
    const color = (pipe.enabled === false || paused) && !missing ? '#969696' : { item: "#50a9c5", fluid: "#65b849", package: "#ffcf40", missing: "#f26464" }[kind];
    const detail = pipeLabel(pipe, {fluid:' mB', package:' 包', item:' 件'}[unit]);
    const size={width:member?194:Math.min(188,Math.max(118,detail.heading.length*13+78)),height:member?49:28};
    const compactWidth=Math.min(144,Math.max(62,detail.heading.replace(/^已禁用 · /,'').length*13+30));
    detail.size=size;
    detail.compactSize={width:compactWidth+(member?COMPACT_GROUP_WIDTH:0),height:22};
    return {
      id: pipe.id,
      data: { ...detail, largeSize:{width:Math.max(size.width,210),height:size.height+20}, missing, disabled: pipe.enabled === false, unit },
      ariaLabel: detail.full,
      source: pipe.from,
      target: pipe.to,
      type: "verticalPipe",
      // Body < clickable pipe < group/handles. A wide invisible hit path
      // would consume the narrow strip below an output.
      zIndex: 1,
      interactionWidth: 10,
      className: `pipe-${kind}${paused || pipe.enabled === false ? " pipe-disabled" : ""}`,
      markerEnd: { type: MarkerType.ArrowClosed, color, markerUnits: "userSpaceOnUse", width: 28, height: 28 },
      label: (pipe.enabled === false ? "已禁用 · " : "") + (pipe.nickname
        ? `${pipe.nickname}${pipe.filter ? ` (${pipe.filter})` : ""}`
        : pipe.filter || pipe.mode || "管道"),
      animated: false,
      style: { stroke: color, strokeWidth: 2 },
    };
  });

  const frames=machineNodes.map(n=>openedMachines.has(n.id) ? fitOpenedMachine(n) : n);
  return { nodes: [...frames, ...groupNodes], edges };
}
