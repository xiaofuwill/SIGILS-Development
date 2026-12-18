import type { Node, XYPosition } from 'reactflow';
import type { Factory } from '../../../packages/factory-model/src/index';
import { rectangle } from './groupPlacement';

export type AutoLayout = ReadonlyMap<string, XYPosition>;

// Use committed projection coordinates only. React Flow's live nodes may still
// contain a drag preview, a merge hover, or a subsequently rejected edit.
export function autoPositions(factory: Factory, nodes: Node[]): AutoLayout {
  const positions = new Map<string, XYPosition>();
  for (const n of nodes) {
    const m = factory.machines[n.id];
    if (n.type === 'machine' && m && m.x == null && m.y == null) {
      positions.set(n.id, { ...n.position });
    }
  }
  return positions;
}

// A fresh machine gets a place only once. Committing one MachineEdit must
// neither compact the old grid nor move its origin below the dragged machine.
export function arrangeMachines(factory: Factory, nodes: Node[], previous?: AutoLayout) {
  const fresh: Node[] = [];
  let rowY = 0;
  for (const node of nodes) {
    const m = factory.machines[node.id]!;
    if (m.x == null && m.y == null) {
      const anchor = previous?.get(node.id);
      if (!anchor) { fresh.push(node); continue; }
      node.position = { ...anchor };
    }
    const box = rectangle(node);
    rowY = Math.max(rowY, box.y + box.height + 48);
  }
  fresh.sort((a,b) => a.id.localeCompare(b.id));
  const columns = Math.ceil(Math.sqrt(fresh.length));
  let rowX = 0, rowHeight = 0;
  fresh.forEach((node, index) => {
    if (index && index % columns === 0) {
      rowY += rowHeight + 48;
      rowX = rowHeight = 0;
    }
    node.position = { x:rowX, y:rowY };
    rowX += Number(node.style?.width) + 48;
    rowHeight = Math.max(rowHeight, Number(node.style?.height));
  });
}

// Keep the latest layout for this tab only. No session token, inventory,
// nicknames, or CC writes are needed. Storage may be disabled by the browser.
const storageKey = 'sigils:automatic-positions:v1';
export function layoutMemory(scope: string) {
  let positions: AutoLayout = new Map();
  let last = '';
  if (scope) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null');
      if (saved?.scope === scope && Array.isArray(saved.entries)) {
        const map = new Map<string, XYPosition>();
        for (const [id, p] of saved.entries) {
          if (typeof id === 'string' && Number.isFinite(p?.x) && Number.isFinite(p?.y)) map.set(id, {x:p.x,y:p.y});
        }
        positions = map;
      }
    } catch { /* unavailable or invalid storage: start with a clean grid */ }
  }
  return {
    get positions() { return positions; },
    commit(next: AutoLayout) {
      positions = next;
      if (!scope) return;
      try {
        const value = JSON.stringify({scope,entries:[...next]});
        if (value !== last) sessionStorage.setItem(storageKey, value);
        last = value;
      } catch { /* keep the in-memory anchors */ }
    },
  };
}
