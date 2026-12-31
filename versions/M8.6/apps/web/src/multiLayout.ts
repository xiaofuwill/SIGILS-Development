import { overlaps } from './groupPlacement';
import { GRID, LIMIT } from './board';

type Point = { x: number; y: number };
export type LayoutRect = Point & { id: string; width: number; height: number };
export type LayoutAction = 'left' | 'right' | 'top' | 'bottom' | 'centerX' | 'centerY'
  | 'distributeX' | 'distributeY' | 'grid';
type Extent = readonly [readonly [number,number], readonly [number,number]];
export type LayoutOptions = { extent?: Extent; snap?: boolean; grid?: number; gap?: number; columns?: number; obstacles?: Selection };
type Selection = readonly LayoutRect[];
const board: Extent = [[-LIMIT,-LIMIT],[LIMIT,LIMIT]];

function bounds(rects: Selection) {
  let left=Infinity, top=Infinity, right=-Infinity, bottom=-Infinity;
  for (const r of rects) {
    left=Math.min(left,r.x); top=Math.min(top,r.y);
    right=Math.max(right,r.x+r.width); bottom=Math.max(bottom,r.y+r.height);
  }
  return {left,top,right,bottom};
}

function valid(rects: Selection, options: LayoutOptions) {
  const [[left,top],[right,bottom]]=options.extent ?? board;
  const ids=new Set<string>();
  if (!rects.length || ![left,top,right,bottom].every(Number.isFinite) || left>=right || top>=bottom) return false;
  for (const r of rects) {
    if (!r.id || ids.has(r.id) || ![r.x,r.y,r.width,r.height].every(Number.isFinite) ||
        r.width<=0 || r.height<=0 || r.width>right-left || r.height>bottom-top) return false;
    ids.add(r.id);
  }
  return true;
}

// A rigid move has ONE feasible displacement interval per axis. Never clamp
// individual machines: doing that at an edge silently changes the layout.
function position(rects:Selection, delta:Point, options:LayoutOptions, snapX:boolean, snapY:boolean) {
  const out=new Map<string,Point>();
  const [[x0,y0],[x1,y1]]=options.extent ?? board;
  const {left,top,right,bottom}=bounds(rects);
  if (right-left>x1-x0 || bottom-top>y1-y0) return out;
  const step=options.grid ?? GRID;
  const shift=(origin:number,d:number,lo:number,hi:number,snap:boolean)=>{
    const request=options.snap && snap && Number.isFinite(step) && step>0
      ? Math.round((origin+d)/step)*step-origin : d;
    return Math.max(lo, Math.min(hi,request));
  };
  const dx=shift(left,delta.x,x0-left,x1-right,snapX);
  const dy=shift(top,delta.y,y0-top,y1-bottom,snapY);
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return out;
  for (const r of rects) out.set(r.id,{x:r.x+dx,y:r.y+dy});
  return out;
}

/** Absolute positions for the entire selection; empty map = no feasible batch. */
export function moveMachines(rects:Selection, delta:Point, options:LayoutOptions={}):Map<string,Point> {
  if (!valid(rects,options) || !Number.isFinite(delta.x) || !Number.isFinite(delta.y)) return new Map();
  return position(rects,delta,options,true,true);
}

function distribute(rects:LayoutRect[], horizontal:boolean, options:LayoutOptions) {
  const axis=horizontal?'x':'y', size=horizontal?'width':'height';
  const [[x0,y0],[x1,y1]]=options.extent ?? board;
  const {left,right,top,bottom}=bounds(rects);
  const start=horizontal?left:top, end=horizontal?right:bottom;
  const available=horizontal?x1-x0:y1-y0;
  const sum=rects.reduce((n,r)=>n+r[size],0);
  if (sum>available) return false;
  // Preserve the outer span when possible. Overlapping inputs need extra
  // space, but a tight board may only admit a smaller, still uniform gap.
  const free=end-start-sum;
  const gap=Math.min((available-sum)/(rects.length-1),Math.max(free/(rects.length-1),options.gap ?? 40));
  const ordered=[...rects].sort((a,b)=>a[axis]-b[axis] || (horizontal?a.y-b.y:a.x-b.x));
  let consumed=0;
  ordered.forEach((r,i)=>{
    r[axis]=start+consumed+i*gap;
    consumed+=r[size];
  });
  return true;
}

// Each column/row reserves the maximum frame size in that track. Try a
// different column count if the square layout is too wide or too tall.
function grid(rects:LayoutRect[], options:LayoutOptions) {
  const [[x0,y0],[x1,y1]]=options.extent ?? board;
  const {left,top}=bounds(rects);
  // A bottom- or center-aligned row has different top coordinates.
  const oneRow=Math.max(...rects.map(r=>r.y)) < Math.min(...rects.map(r=>r.y+r.height));
  const ordered=[...rects].sort((a,b)=>oneRow ? a.x-b.x || a.y-b.y : a.y-b.y || a.x-b.x);
  const preferred=options.columns ?? Math.ceil(Math.sqrt(rects.length));
  if (!Number.isInteger(preferred) || preferred<1) return false;
  const candidates=options.columns===undefined
    ? Array.from({length:rects.length},(_,i)=>i+1).sort((a,b)=>Math.abs(a-preferred)-Math.abs(b-preferred))
    : [Math.min(preferred,rects.length)];
  const gap=options.gap ?? 40, step=options.grid ?? GRID;
  const tracks=(sizes:number[],space:number)=>{
    const sum=sizes.reduce((a,b)=>a+b,0);
    if (sum>space) return null;
    const spacing=Math.min(gap,(space-sum)/Math.max(1,sizes.length-1));
    const offsets=(snap:boolean)=>{
      let cursor=0;
      return sizes.map(n=>{
        const offset=cursor;
        cursor+=n+spacing;
        if (snap) cursor=Math.ceil(cursor/step)*step;
        return offset;
      });
    };
    const pos=offsets(!!options.snap && Number.isFinite(step) && step>0);
    const last=sizes.length-1;
    return pos[last]!+sizes[last]!<=space ? pos : offsets(false);
  };
  for (const cols of candidates) {
    const widths:number[]=[], heights:number[]=[];
    ordered.forEach((r,i)=>{
      const col=i%cols, row=Math.floor(i/cols);
      widths[col]=Math.max(widths[col] ?? 0,r.width);
      heights[row]=Math.max(heights[row] ?? 0,r.height);
    });
    const xs=tracks(widths,x1-x0),ys=tracks(heights,y1-y0);
    if (!xs || !ys) continue;
    ordered.forEach((r,i)=>{r.x=left+xs[i%cols]!;r.y=top+ys[Math.floor(i/cols)]!;});
    return true;
  }
  return false;
}

// Alignment collapses one axis. Retain the other coordinates if already
// separated, otherwise build one track in the ORIGINAL visual order.
function spreadTrack(placed:LayoutRect[], original:Selection, horizontal:boolean, options:LayoutOptions) {
  const axis=horizontal?'x':'y', size=horizontal?'width':'height';
  const [[x0,y0],[x1,y1]]=options.extent ?? board;
  const available=horizontal?x1-x0:y1-y0;
  const sum=placed.reduce((s,r)=>s+r[size],0);
  if(sum>available)return false;
  const gap=Math.min(options.gap ?? 40,(available-sum)/(placed.length-1));
  const secondary=horizontal?'y':'x';
  // Switching a row into a column (or vice versa) should not sort by
  // machine width merely because the previous alignment was right/bottom.
  const singleTrack=Math.max(...original.map(r=>r[axis])) < Math.min(...original.map(r=>r[axis]+r[size]));
  const [first,second]=singleTrack?[secondary,axis] as const:[axis,secondary] as const;
  const order=original.map((_,i)=>i).sort((i,j)=>original[i]![first]-original[j]![first] ||
    original[i]![second]-original[j]![second]);
  const track=order.map(i=>placed[i]!);
  if(track.every((r,i)=>!i || r[axis]>=track[i-1]![axis]+track[i-1]![size]+gap))return true;
  const {left,top,right,bottom}=bounds(original);
  let cursor=((horizontal?left+right:top+bottom)-sum-gap*(track.length-1))/2;
  for(const r of track){r[axis]=cursor;cursor+=r[size]+gap;}
  return true;
}

// Keep alignment and spacing intact. Slide the whole result along a free
// axis, never displace an unselected machine, and reject impossible batches.
function avoidFixed(placed:LayoutRect[], options:LayoutOptions, horizontalFirst:boolean) {
  const fixed=options.obstacles ?? [];
  if(!fixed.length || !placed.some(r=>fixed.some(b=>overlaps(r,b))))return true;
  const [[x0,y0],[x1,y1]]=options.extent ?? board;
  const {left,top,right,bottom}=bounds(placed);
  const gap=options.gap ?? 40;
  const step=options.snap && (options.grid ?? GRID)>0 ? options.grid ?? GRID : 0;
  for(const horizontal of [horizontalFirst,!horizontalFirst]){
    const axis=horizontal?'x':'y', size=horizontal?'width':'height';
    const cross=horizontal?'y':'x', span=horizontal?'height':'width';
    const min=horizontal?x0-left:y0-top, max=horizontal?x1-right:y1-bottom;
    const intervals:[number,number][]=[];
    for(const r of placed)for(const b of fixed){
      if(r[cross]>=b[cross]+b[span] || b[cross]>=r[cross]+r[span])continue;
      intervals.push([b[axis]-r[axis]-r[size]-gap,b[axis]+b[size]-r[axis]+gap]);
    }
    let lo=0,hi=0;
    for(const [start,end] of intervals.sort((a,b)=>a[0]-b[0]))if(start<hi && end>hi)hi=step?Math.ceil(end/step)*step:end;
    for(const [start,end] of intervals.sort((a,b)=>b[1]-a[1]))if(start<lo && end>lo)lo=step?Math.floor(start/step)*step:start;
    const shift=[hi,lo].filter(v=>v>=min && v<=max).sort((a,b)=>Math.abs(a)-Math.abs(b))[0];
    if(shift!==undefined){for(const r of placed)r[axis]+=shift;return true;}
  }
  return false;
}

/** CenterX aligns x-centers; centerY aligns y-centers. Distances use outer edges. */
export function layoutMachines(rects:Selection, action:LayoutAction, options:LayoutOptions={}):Map<string,Point> {
  const gap=options.gap ?? 40;
  if (rects.length<2 || !valid(rects,options) || !Number.isFinite(gap) || gap<0) return new Map();
  const placed=rects.map(r=>({...r}));
  const {left,top,right,bottom}=bounds(placed);
  if (action==='grid') {
    if (!grid(placed,options)) return new Map();
  } else if (action==='distributeX' || action==='distributeY') {
    if (!distribute(placed,action==='distributeX',options)) return new Map();
  } else {
    for (const r of placed) {
      switch (action) {
        case 'left': r.x=left; break;
        case 'right': r.x=right-r.width; break;
        case 'top': r.y=top; break;
        case 'bottom': r.y=bottom-r.height; break;
        case 'centerX': r.x=(left+right-r.width)/2; break;
        case 'centerY': r.y=(top+bottom-r.height)/2; break;
        default: return new Map();
      }
    }
    if(!spreadTrack(placed,rects,['top','bottom','centerY'].includes(action),options))return new Map();
  }
  const output=position(placed,{x:0,y:0},options,
    ['left','right','centerX','distributeX','grid'].includes(action),
    ['top','bottom','centerY','distributeY','grid'].includes(action));
  if(!output.size || !options.obstacles?.length)return output;
  for(const r of placed)Object.assign(r,output.get(r.id));
  if(!avoidFixed(placed,options,['top','bottom','centerY','distributeY'].includes(action)))return new Map();
  return new Map(placed.map(({id,x,y})=>[id,{x,y}]));
}
