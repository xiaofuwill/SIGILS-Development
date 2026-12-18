import { useEffect, useRef, type PointerEvent } from 'react';
import { ControlButton, Controls, Panel, useReactFlow, useStore, useViewport, type Node } from 'reactflow';
import { GRID, MAX_ZOOM, MIN_ZOOM, constrainedCenter, type Board } from './board';
import { rectangle } from './groupPlacement';
import './board.css';

type Props={ board:Board; nodes:Node[]; warning:boolean; panels:boolean };
export function BoardView({board,nodes,warning,panels}:Props) {
  const {x,y,zoom}=useViewport();
  const width=useStore(s=>s.width),height=useStore(s=>s.height);
  const {setCenter,fitView}=useReactFlow();
  const [[l,t],[r,b]]=board.extent;
  const mapSize=Math.max(r-l,b-t), left=(l+r-mapSize)/2, top=(t+b-mapSize)/2;
  const originX=(width/2-x)/zoom,originY=(height/2-y)/zoom;
  const pan=useRef<{x:number;y:number}|null>(null);
  const side=board.size/2;
  const viewport={x:-x/zoom,y:-y/zoom,width:width/zoom,height:height/zoom};
  const unit=mapSize/136;
  const step=GRID*zoom;
  const visibleStep=step<3?step*5:step;
  const rail=panels && width>=930 ? Math.max(240,Math.min(290,width*.2))+24 : 0;
  function jump(cx:number,cy:number,k=zoom) {
    setCenter(constrainedCenter(cx,l,r,width,k),constrainedCenter(cy,t,b,height,k),{zoom:k});
  }
  // D3 constrains mouse gestures, but programmatic fits and window resizes
  // can also place the camera outside the board.
  useEffect(()=>{
    if (!width || !height) return;
    const cx=constrainedCenter(originX,l,r,width,zoom),cy=constrainedCenter(originY,t,b,height,zoom);
    if (Math.abs(cx-originX)>0.1 || Math.abs(cy-originY)>0.1) setCenter(cx,cy,{zoom});
  },[width,height,l,r,t,b,zoom,originX,originY,setCenter]);
  function point(e:PointerEvent<SVGSVGElement>) {
    const rect=e.currentTarget.getBoundingClientRect();
    return {x:left+(e.clientX-rect.left)*mapSize/rect.width,y:top+(e.clientY-rect.top)*mapSize/rect.height};
  }
  function showBoard() {
    const k=Math.min(MAX_ZOOM,Math.max(MIN_ZOOM,Math.min((width-2*rail-32)/mapSize,(height-144)/mapSize)));
    jump((l+r)/2,(t+b)/2,k);
  }
  return <>
    <svg className="board-surface" width="100%" height="100%" aria-hidden="true">
      <defs><pattern id="sigils-grid" width={visibleStep} height={visibleStep} patternUnits="userSpaceOnUse" x={x} y={y}>
        <circle cx="1" cy="1" r="0.95" fill={step<3?'#272727':'#393939'} />
      </pattern></defs>
      <rect x={x-side*zoom} y={y-side*zoom} width={board.size*zoom} height={board.size*zoom} fill="#101010"/>
      <rect className={'board-outline'+(warning?' near-limit':'')} x={x-side*zoom} y={y-side*zoom} width={board.size*zoom} height={board.size*zoom} fill="url(#sigils-grid)"/>
    </svg>
    <Controls showFitView={false}>
      <ControlButton title="适配全部机器" aria-label="适配全部机器" onClick={()=>fitView({padding:rail ? 0.85 : 0.23,maxZoom:1.15})}>
        <svg viewBox="0 0 20 20"><path fill="none" stroke="currentColor" strokeWidth="2" d="M2 8V2H8 M12 2H18V8 M18 12V18H12 M8 18H2V12"/></svg>
      </ControlButton>
      <ControlButton title="回到原点" aria-label="回到原点" onClick={()=>jump(0,0)}>
        <svg viewBox="0 0 20 20"><path stroke="currentColor" d="M10 0V5 M10 15V20 M0 10H5 M15 10H20"/><circle cx="10" cy="10" r="6" fill="none" stroke="currentColor" strokeWidth="2"/><circle cx="10" cy="10" r="2"/></svg>
      </ControlButton>
      <ControlButton title="查看完整画板" aria-label="查看完整画板" onClick={showBoard}>
        <svg viewBox="0 0 20 20"><rect x="2" y="2" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2"/><path d="M6 6H11V10H6Z M10 12H15V15H10Z"/></svg>
      </ControlButton>
    </Controls>
    <Panel position="bottom-right" className="react-flow__minimap board-map">
      <svg className="nodrag nopan nowheel" aria-label="画板导航" viewBox={[left,top,mapSize,mapSize].join(' ')}
        onPointerDown={e=>{
          if(e.button!==0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const p=point(e);
          const onView=Math.abs(p.x-originX)<=viewport.width/2 && Math.abs(p.y-originY)<=viewport.height/2;
          pan.current=onView?{x:p.x-originX,y:p.y-originY}:{x:0,y:0};
          if(!onView) jump(p.x,p.y);
        }}
        onPointerMove={e=>{if(pan.current && e.currentTarget.hasPointerCapture(e.pointerId)){const p=point(e);jump(p.x-pan.current.x,p.y-pan.current.y);}}}
        onLostPointerCapture={()=>{pan.current=null;}}>
        <rect x={-side} y={-side} width={board.size} height={board.size} fill="#141414" stroke={warning?'#e1e16e':'#606060'} strokeWidth={unit*2}/>
        <path d={'M -'+side+' 0 H '+side+' M 0 -'+side+' V '+side} stroke="#343434" strokeWidth={unit}/>
        {nodes.filter(n=>!n.parentId).map(n=>{const a=rectangle(n);return <rect key={n.id} x={a.x} y={a.y} width={Math.max(unit*2,a.width)} height={Math.max(unit*2,a.height)} fill={n.data.missing?'#f26464':n.selected?'#e1e16e':'#8bb9c6'} />;})}
        <rect className="map-window" x={Math.max(left+unit,viewport.x)} y={Math.max(top+unit,viewport.y)}
          width={Math.max(unit,Math.min(left+mapSize-unit,viewport.x+viewport.width)-Math.max(left+unit,viewport.x))}
          height={Math.max(unit,Math.min(top+mapSize-unit,viewport.y+viewport.height)-Math.max(top+unit,viewport.y))} fill="#e1e16e13" stroke="#e1e16e" strokeWidth={unit*1.6}/>
      </svg>
      <div title={board.legacy?'旧布局超出画板，保留原坐标供查看':'当前画板尺寸与缩放'}>{board.legacy?'旧图 · ':''}{board.size}×{board.size} <b>{Math.round(zoom*100)}%</b></div>
    </Panel>
  </>;
}
