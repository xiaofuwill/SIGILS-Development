import type { Node, XYPosition } from 'reactflow';

type Point = XYPosition;
export type Box = { left: number; right: number; top: number; bottom: number; header?: boolean; frame?: {group:string; bottom:number} };

// Coordinates are flow units, not pixels on the zoomed screen. Machine bodies
// are transparent routing space; only headers and container cards are solid.
export function pipeObstacles(nodes: Node[]): Box[] {
  const byId = new Map(nodes.map(n => [n.id, n]));
  return nodes.map(n => {
    const parent = n.parentId ? byId.get(n.parentId) : undefined;
    const left = n.position.x + (parent?.position.x ?? 0), top = n.position.y + (parent?.position.y ?? 0);
    const header = n.type === 'machine';
    // Keep the owning frame for outlet clearance without making its interior solid.
    const frame = parent?.type === 'machine' ? {group:n.id, bottom:parent.position.y + Number(parent.style?.height ?? parent.height)} : undefined;
    return { left, top, header, ...(frame && {frame}), right: left + Number(n.style?.width ?? n.width),
      bottom: top + (header ? 38 : Number(n.style?.height ?? n.height)) };
  });
}

export function crosses(a: Point, b: Point, box: Box) {
  return Math.max(a.x,b.x) > box.left && Math.min(a.x,b.x) < box.right &&
    Math.max(a.y,b.y) > box.top && Math.min(a.y,b.y) < box.bottom;
}

export type Segment = { a:Point; b:Point };
type LabelSize = { width:number; height:number };
export type PipeRequest = { id:string; source:string; target:string; start:Point; end:Point; label:string;
  size?:LabelSize; compactSize?:LabelSize };
export type Route = ReturnType<typeof finish>;

// Return no clips for the common case. Subtract each intersected header from
// the route bounds; rectangle differences also work for overlapping headers.
export function visibleRouteRects(points:Point[],boxes:Box[]) {
  const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
  const bounds={left:Math.min(...xs)-24,right:Math.max(...xs)+24,top:Math.min(...ys)-24,bottom:Math.max(...ys)+24};
  let spans:Box[]=[];
  for(const b of boxes){
    if(!b.header||bounds.left>=b.right||bounds.right<=b.left||bounds.bottom<=b.top||bounds.top>=b.bottom)continue;
    const pad={left:b.left-6,right:b.right+6,top:b.top-6,bottom:b.bottom+6};
    if(!points.some((p,i)=>i>0&&crosses(points[i-1]!,p,pad)))continue;
    if(!spans.length)spans=[bounds];
    spans=spans.flatMap(r=>{
      const top=Math.max(r.top,b.top), bottom=Math.min(r.bottom,b.bottom);
      if(top>=bottom||r.right<=b.left||r.left>=b.right)return [r];
      const pieces:Box[]=[];
      if(r.top<top)pieces.push({...r,bottom:top});
      if(r.bottom>bottom)pieces.push({...r,top:bottom});
      if(r.left<b.left)pieces.push({top,bottom,left:r.left,right:b.left});
      if(r.right>b.right)pieces.push({top,bottom,left:b.right,right:r.right});
      return pieces;
    });
    if(!spans.length)return [{x:0,y:0,width:0,height:0}];
  }
  return spans.map(b=>({x:b.left,y:b.top,width:b.right-b.left,height:b.bottom-b.top}));
}
const GAP = 18; // Wider than the 10-unit pointer target, even when highlighted.

export function segments(points:Point[]): Segment[] {
  return points.slice(1).map((b,i)=>({a:points[i]!,b})).filter(({a,b})=>a.x!==b.x || a.y!==b.y);
}

// Penalise shared runs much more than one perpendicular crossing. Pipes that
// share a port may still share the short stem directly at that port.
function congestion(a:Point,b:Point,used:Segment[],reverse?:Set<Segment>,gapSize=GAP) {
  let cost=0;
  const vertical=a.x===b.x;
  for (const segment of used) {
    const {a:c,b:d}=segment;
    const otherVertical=c.x===d.x;
    if (vertical!==otherVertical) {
      const intersects = vertical
        ? (a.x-c.x)*(a.x-d.x)<0 && (c.y-a.y)*(c.y-b.y)<0
        : (c.x-a.x)*(c.x-b.x)<0 && (a.y-c.y)*(a.y-d.y)<0;
      // Two opposite flows look like a junction when they cross. Prefer
      // a clear outer return unless that would cut through a card.
      if (intersects) cost += reverse?.has(segment) ? 1e5 : 36;
      continue;
    }
    const gap=Math.abs(vertical ? a.x-c.x : a.y-c.y);
    if (gap>=gapSize) continue;
    const axis=vertical?'y':'x';
    const overlap=Math.min(Math.max(a[axis],b[axis]),Math.max(c[axis],d[axis])) -
      Math.max(Math.min(a[axis],b[axis]),Math.min(c[axis],d[axis]));
    if (overlap>0) cost+=(gapSize-gap)*(100+overlap);
  }
  return cost;
}

// Prefer half the travelled distance, including vertical runs.
export function finish(points: Point[]) {
  const lengths = points.slice(1).map((p,i) => Math.hypot(p.x-points[i]!.x,p.y-points[i]!.y));
  const length = lengths.reduce((sum,n) => sum+n,0);
  function at(distance:number) {
    let remaining = distance;
    for (const [i,span] of lengths.entries()) {
      if (!span) continue;
      if (remaining <= span) {
        const a = points[i]!, b = points[i+1]!;
        return { x:a.x+(b.x-a.x)*remaining/span, y:a.y+(b.y-a.y)*remaining/span };
      }
      remaining -= span;
    }
    return points.at(-1)!;
  }
  return {points, label:at(length/2), compact:false, at, length, path:points.map(({x,y},i) => (i ? 'L' : 'M') + x + ',' + y).join(' ')};
}

// Prefer a simple Z when travelling down. For returns, try the centre lane
// and both sides of nearby obstacles. Saved layouts can overlap, so keep the
// endpoints fixed and minimise crossings if no clear lane exists.
export function pipeRoute(start: Point, end: Point, boxes: Box[], used:Segment[] = [], reverse?:Set<Segment>, spacing=GAP, avoid=true) {
  const GAP=spacing;
  // Preserve real pin centres. A few units of drag or measurement drift
  // shouldn't turn a clear vertical run into a detour around the machine title.
  const dx = Math.abs(start.x-end.x), dy = end.y-start.y;
  if (dy > 0 && (spacing===18 || !dx) && dx <= Math.min(12, dy * 0.15) &&
      !boxes.some(b => !b.header && crosses(start,end,b)) &&
      // Ordinary crossings get bridges. Their count alone should not cause a detour.
      congestion(start,end,used.filter(s=>dx!==0 || s.a.x===s.b.x || reverse?.has(s)),reverse,spacing)<100) return finish([start,end]);
  const middle = (start.x + end.x) / 2;
  const lanes = new Set([middle]);
  if (used.length) {
    // Try offsets on both sides before resorting to a long outer detour.
    for (const offset of [GAP, -GAP, 2*GAP, -2*GAP, 3*GAP, -3*GAP]) lanes.add(middle+offset);
  }
  lanes.add(start.x); lanes.add(end.x);
  let down = 14, up = 14;
  for (const b of boxes) {
    if (b.left <= start.x && start.x <= b.right && b.top > start.y) down = Math.min(down, (b.top-start.y)/2);
    if (b.left <= end.x && end.x <= b.right && b.bottom < end.y) up = Math.min(up, (end.y-b.bottom)/2);
  }
  if (end.y > start.y && end.y - start.y < down+up) down = up = (end.y-start.y)/2;
  const out = {x:start.x, y:start.y+down}, into = {x:end.x, y:end.y-up};
  const top = Math.min(out.y, into.y), bottom = Math.max(out.y, into.y);
  for (const box of boxes) {
    if (box.top > bottom || box.bottom < top) continue;
    lanes.add(box.left-GAP); lanes.add(box.right+GAP);
  }
  let best = Infinity, points: Point[] = [];
  function consider(via: Point[]) {
    const path = [start, ...via, end];
    let score = spacing===18 ? 0 : 14*via.length;
    for (let i=1; i<path.length; ++i) {
      const a = path[i-1]!, b = path[i]!;
      score += Math.abs(b.x-a.x) + Math.abs(b.y-a.y);
      if (score >= best) return;
      for (const box of boxes) {
        if (crosses(a,b,box)) {
          // A target title can cover the final access corridor. Keep this run
          // underneath the title, but never travel along a title horizontally.
          const access=box.header && a.x===end.x && b.x===end.x && b.y<=end.y && end.y-box.bottom<65;
          if(!access || spacing===18) score += avoid ? 1e8 : 0;
        }
        // A return lane just outside the card can coincide with its parent
        // border. Keep the long riser clear of that frame as well.
        if (reverse && box.header && a.x===b.x && a.y>b.y && a.y>box.top && b.y<box.bottom+GAP &&
            Math.min(Math.abs(a.x-box.left),Math.abs(a.x-box.right))<GAP-1) score+=100;
      }
      score += congestion(a,b,used,reverse,spacing);
    }
    if (score < best) { best = score; points = path; }
  }
  if (out.y <= into.y) {
    const y = (out.y + into.y) / 2;
    consider([{x:start.x,y},{x:end.x,y}]);
    if (used.length) for (const offset of [GAP,-GAP,2*GAP,-2*GAP]) {
      const row=y+offset;
      if (row>=out.y && row<=into.y) consider([{x:start.x,y:row},{x:end.x,y:row}]);
    }
  }
  for (const x of lanes) {
    if (out.y > into.y && (Math.abs(x-start.x)<8 || Math.abs(x-end.x)<8)) continue;
    consider([out, {x,y:out.y}, {x,y:into.y}, into]);
    if (best <= dx+Math.abs(dy)+1e-6) break;
  }
  if (!points.length) {
    const x = Math.max(start.x,end.x)+40;
    consider([out,{x,y:out.y},{x,y:into.y},into]);
  }
  return finish(points);
}

function labelBox(p:Point,text:string,size?:LabelSize):Box {
  if (size) {
    const x=size.width/2+4, y=size.height/2+3;
    return {left:p.x-x,right:p.x+x,top:p.y-y,bottom:p.y+y};
  }
  // Match the 11px monospace label and its 7px padding, plus clearance.
  const half=11+Array.from(text).reduce((w,c)=>w+(c.charCodeAt(0)<128 ? 7 : 12),0)/2;
  return {left:p.x-half,right:p.x+half,top:p.y-14,bottom:p.y+14};
}

// Plan once per layout, independent of selection, insertion and SVG paint order.
// Reserve direct downward runs first, then route returns against the full set.
export function planPipes(requests:PipeRequest[],boxes:Box[]) {
  const ordered=requests.slice().sort((a,b)=>
    Number(a.start.y>=a.end.y)-Number(b.start.y>=b.end.y) || a.id.localeCompare(b.id));
  const routes=new Map<string,Route>();
  const used:Segment[]=[];
  const runs=new Map<string,Segment[]>();
  const directions=new Map<string,Segment[]>();
  for (const {id,source,target,start,end} of ordered) {
    const opposite=directions.get(JSON.stringify([target,source]));
    const route=pipeRoute(start,end,boxes,used,opposite ? new Set(opposite) : undefined);
    const parts=segments(route.points);
    const key=JSON.stringify([source,target]);
    directions.set(key,[...(directions.get(key)??[]),...parts]);
    routes.set(id,route); runs.set(id,parts); used.push(...parts);
  }
  // A later pipe may cross an earlier midpoint. Place names only after all
  // strokes are known, nearest to centre first, without changing pin geometry.
  const labels:Box[]=[];
  for (const {id,label,size,compactSize} of ordered) {
    const route=routes.get(id)!;
    const mid=route.length/2;
    let best=Infinity;
    const otherRuns=[...runs].filter(([other])=>other!==id);
    // Prefer a three-row card. On a short link, a single row keeps both
    // pins usable. Never reroute the actual pipe just to make the text fit.
    for (const compact of [false,true]) {
      if (compact && (!compactSize || best<10)) break;
      const dimensions=compact ? compactSize : size;
      for (let step=0; step<=Math.min(160,Math.ceil(mid/4)); step++) {
        const offset=Math.ceil(step/2)*Math.max(8,(mid-16)/80)*(step%2 ? -1 : 1);
        if (step && Math.abs(offset)>mid-16) break;
        const p=route.at(mid+offset), box=labelBox(p,label,dimensions);
        const overlaps=(b:Box)=>box.left<b.right && b.left<box.right && box.top<b.bottom && b.top<box.bottom;
        const cost=(labels.some(overlaps)?100:0) + (boxes.some(overlaps)?10:0) +
          (otherRuns.some(([,parts])=>parts.some(({a,b})=>crosses(a,b,box)))?1:0);
        if (cost<best) {best=cost;route.label=p;route.compact=compact;}
        if (!cost) break;
      }
    }
    labels.push(labelBox(route.label,label,route.compact ? compactSize : size));
  }
  return routes;
}
