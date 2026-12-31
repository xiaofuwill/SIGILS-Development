import type { Node } from 'reactflow';
import type { Factory } from '../../../packages/factory-model/src/index';
import { groupDisplayName, groupNodeSize } from './factoryToFlow';
import { VISIBLE_ITEMS } from './slotGrid';
import { FIRST_GROUP_Y, FRAME_BOTTOM, FRAME_X, placeGroup, rectangle } from './groupPlacement';

type Point = { x: number; y: number };
export function centerOf(node: Node, nodes: Node[]): Point {
  const parent = node.parentId ? nodes.find(n => n.id === node.parentId) : undefined;
  return {
    x: (parent?.position.x ?? 0) + node.position.x + Number(node.style?.width ?? node.width ?? 0) / 2,
    y: (parent?.position.y ?? 0) + node.position.y + Number(node.style?.height ?? node.height ?? 0) / 2,
  };
}

// The available space is the full card, not just the cursor or first slot.
export function splitPosition(center: Point, parent: Node, nodes: Node[], count: number, dragged = false): Point {
  const size = groupNodeSize(count, false);
  const frame = rectangle(parent);
  const x = center.x - frame.x - size.width / 2, y = center.y - frame.y - size.height / 2;
  const children = nodes.filter(n => n.parentId === parent.id).map(n => ({...rectangle(n),
    ...groupNodeSize(n.data.slots.length, false, n.data.fluid)}));
  const neighbours = nodes.filter(n => n.type === 'machine' && n.id !== parent.id).map(rectangle);
  // An offscreen panel action must not stretch the frame all the way to the camera.
  const usePoint = dragged || (x >= 0 && y >= 0 && x+size.width <= frame.width && y+size.height <= frame.height);
  return placeGroup({x:usePoint ? x : 16, y:usePoint ? y : frame.height, ...size},children,frame,neighbours);
}

// PeriphAdd has no capacity metadata. Reserve the largest projected item grid.
const grid = groupNodeSize(VISIBLE_ITEMS + 1, false);
export const NEW_MACHINE_WIDTH = grid.width + 2 * FRAME_X;
export const NEW_MACHINE_HEIGHT = FIRST_GROUP_Y + grid.height + FRAME_BOTTOM;
export function machinePosition(center: Point, nodes: Node[]): Point {
  const left = Math.round(center.x - 120), top = Math.round(center.y - 90);
  const machines = nodes.filter(n => n.type === 'machine');
  const free = (x: number, y: number) => machines.every(n =>
    x + NEW_MACHINE_WIDTH + 20 <= n.position.x || x >= n.position.x + Number(n.style?.width ?? n.width ?? 300) + 20 ||
    y + NEW_MACHINE_HEIGHT + 20 <= n.position.y || y >= n.position.y + Number(n.style?.height ?? n.height ?? 220) + 20);
  if (free(left, top)) return {x:left, y:top};
  const candidates = machines.flatMap(n => [
    {x: n.position.x - NEW_MACHINE_WIDTH - 20, y: top}, {x: n.position.x + Number(n.style?.width ?? 300) + 20, y:top},
    {x:left,y:n.position.y - NEW_MACHINE_HEIGHT - 20}, {x:left,y:n.position.y + Number(n.style?.height ?? 220) + 20},
  ]);
  const distance = (p:Point) => Math.hypot(p.x-left, p.y-top);
  return candidates.sort((a,b) => distance(a)-distance(b)).find(p => free(p.x,p.y))!;
}

// Group IDs are opaque and can retain an old peripheral prefix after a
// transfer. Resolve current ownership from the snapshot, never by splitting ID.
export function endpointNames(factory: Factory): Map<string,string> {
  const names = new Map<string,string>();
  for (const m of Object.values(factory.machines)) {
    const counts = new Map<string,number>();
    const labels = m.groups.map(id => {
      const group = factory.groups[id];
      const name = group?.nickname?.trim() ? groupDisplayName(group) : group?.fluid ? '液体槽' : '物品槽';
      counts.set(name, (counts.get(name) ?? 0) + 1);
      return name;
    });
    m.groups.forEach((id,i) => {
      const name = labels[i]!;
      const suffix = counts.get(name)! > 1 ? ' #' + (i+1) : '';
      names.set(id, (m.nickname?.trim() || m.id) + ' / ' + name + suffix);
    });
  }
  return names;
}

export function pipeName(pipe: { nickname?: string; mode?: string }) {
  return pipe.nickname?.trim() || (pipe.mode === 'container' ? '按容器管道' : '管道');
}

export type Hit = { id: string; kind: '机器' | '容器' | '管道' | '外设' | '区域' | '分配组'; label: string; detail: string };
export function searchIndex(factory: Factory): Hit[] {
  const rows: Hit[] = [];
  const owners = new Map<string, string>();
  for (const m of Object.values(factory.machines)) {
    rows.push({ id: m.id, kind: '机器', label: m.nickname || m.id, detail: m.id });
    for (const id of m.groups) owners.set(id, m.id);
  }
  for (const g of Object.values(factory.groups)) {
    const label = groupDisplayName(g), owner = owners.get(g.id) ?? '未归属';
    rows.push({ id: g.id, kind: '容器', label, detail: g.id + ' · ' + owner });
    for (const p of new Set(g.slots.map(slot => slot.periphId))) {
      rows.push({ id: g.id, kind: '外设', label: p, detail: (factory.missing[p] ? '缺失 · ' : '') + owner + ' / ' + label + ' · ' + g.id });
    }
  }
  const names = endpointNames(factory);
  for (const p of Object.values(factory.pipes)) rows.push({
    id: p.id, kind: '管道', label: pipeName(p),
    detail: (names.get(p.from) ?? p.from) + ' → ' + (names.get(p.to) ?? p.to),
  });
  for(const [id,d] of Object.entries(factory.distributions??{}))rows.push({id,kind:'分配组',label:d.name,detail:d.members.length+' 条管道 · '+(d.enabled?'启用':'暂停')});
  return rows;
}
