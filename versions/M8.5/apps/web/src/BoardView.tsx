import { memo,useMemo,useRef,useState,type MouseEvent } from 'react';
import { ControlButton, Controls, Panel, useReactFlow, useStore, useViewport, type Node } from 'reactflow';
import { GRID, MAX_ZOOM, fittedView, workspaceZoom, type Board } from './board';
import {mapFrame,mapMarks,markAt,type Mark} from './mapMarks';
import {Viewpoints} from './BookmarkMenu';
import type {Camera} from './viewpoints';
import './board.css';

const MapLayer=memo(function MapLayer({marks,unit}:{marks:Mark[];unit:number}){
  return <g pointerEvents="none">
    {marks.map(m=>{
      const hue=m.selected?'#ffea63':m.color;
      const w=Math.max(m.width,unit*2),h=Math.max(m.height,unit*2);
      return <rect key={m.id} data-map-id={m.id} data-region={m.area||undefined} data-chosen={m.selected||undefined}
        x={m.x+(m.width-w)/2} y={m.y+(m.height-h)/2} width={w} height={h}
        fill={hue} fillOpacity={m.area&&!m.folded?.17:1} stroke={m.area||m.selected?hue:'#141414'} strokeWidth={unit*(m.selected?1.7:m.area?1:.42)}/>;
    })}
    {marks.filter(m=>m.fault).map(m=><circle key={m.id} data-fault={m.id} cx={m.x+m.width/2} cy={m.y+m.height/2} r={unit*2.6}
      fill="#ff5252" stroke={m.selected?'#ffea63':'#151515'} strokeWidth={unit}/>) }
  </g>;
});

type Props={ scope:string; go:(point:Camera)=>void; faults:ReadonlySet<string>; board:Board; nodes:Node[]; panels:boolean; picking:boolean; togglePick?:()=>void };
export function BoardView({board,nodes,panels,picking,togglePick,scope,go,faults}:Props) {
  const {x,y,zoom}=useViewport();
  const width=useStore(s=>s.width),height=useStore(s=>s.height);
  const {setCenter}=useReactFlow();
  const [[l,t],[r,b]]=board.extent;
  const [whole,setWhole]=useState(false),[hover,setHover]=useState('');
  const marks=useMemo(()=>mapMarks(nodes,faults),[nodes,faults]);
  const {left,top,size:mapSize}=useMemo(()=>mapFrame(board,marks,whole),[board,marks,whole]);
  const originX=(width/2-x)/zoom,originY=(height/2-y)/zoom;
  const pan=useRef<{x:number;y:number}|null>(null);
  const {width:bw,height:bh}=board;
  const scale=workspaceZoom(board);
  const viewport={x:-x/zoom,y:-y/zoom,width:width/zoom,height:height/zoom};
  const unit=mapSize/136;
  const step=GRID*zoom;
  const visibleStep=step<12?step*2**Math.ceil(Math.log2(12/step)):step;
  const rail=panels && width>=930 ? Math.max(240,Math.min(290,width*.2))+24 : 0;
  function jump(cx:number,cy:number,k=zoom) {
    setCenter(Math.max(l,Math.min(r,cx)),Math.max(t,Math.min(b,cy)),{zoom:k});
  }
  function showMachines(){
    const fit=fittedView(nodes,width,height,panels);
    if(fit)jump(fit.x,fit.y,fit.zoom);
  }
  function point(e:MouseEvent<SVGSVGElement>) {
    const rect=e.currentTarget.getBoundingClientRect();
    return {x:left+(e.clientX-rect.left)*mapSize/rect.width,y:top+(e.clientY-rect.top)*mapSize/rect.height};
  }
  function showBoard() {
    const k=Math.min(MAX_ZOOM,Math.max(scale,Math.min((width-2*rail-32)/bw,(height-144)/bh)));
    jump((l+r)/2,(t+b)/2,k);
  }
  return <>
    <svg className="board-surface" width="100%" height="100%" aria-hidden="true">
      <defs><pattern id="sigils-grid" width={visibleStep} height={visibleStep} patternUnits="userSpaceOnUse" x={x} y={y}>
        <circle cx="1" cy="1" r={zoom<.2?.8:.95} fill="#888f94" opacity={Math.min(.40,.12+zoom*.27)} />
      </pattern></defs>
      <rect x={x+l*zoom} y={y+t*zoom} width={bw*zoom} height={bh*zoom} fill="#101010"/>
      <rect className="board-outline" x={x+l*zoom} y={y+t*zoom} width={bw*zoom} height={bh*zoom} fill="url(#sigils-grid)"/>
    </svg>
    <Controls showFitView={false}>
      <ControlButton title="适配全部机器" aria-label="适配全部机器" onClick={showMachines}>
        <svg viewBox="0 0 20 20"><path fill="none" stroke="currentColor" strokeWidth="2" d="M2 8V2H8 M12 2H18V8 M18 12V18H12 M8 18H2V12"/></svg>
      </ControlButton>
      <ControlButton title="回到原点" aria-label="回到原点" onClick={()=>jump(0,0)}>
        <svg viewBox="0 0 20 20"><path stroke="currentColor" d="M10 0V5 M10 15V20 M0 10H5 M15 10H20"/><circle cx="10" cy="10" r="6" fill="none" stroke="currentColor" strokeWidth="2"/><circle cx="10" cy="10" r="2"/></svg>
      </ControlButton>
      <ControlButton title="查看完整画板" aria-label="查看完整画板" onClick={showBoard}>
        <svg viewBox="0 0 20 20"><rect x="2" y="2" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2"/><path d="M6 6H11V10H6Z M10 12H15V15H10Z"/></svg>
      </ControlButton>
      {togglePick && <ControlButton aria-label={picking?'取消框选':'框选机器'} aria-pressed={picking}
        title={picking?'在空白处拖框，或点击机器增减选择；Esc 取消':'框选机器 · 单次使用（也可按住 Ctrl）'} onClick={togglePick}>
        <svg viewBox="0 0 20 20"><rect x="2" y="2" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="4 2"/><path d="M9 9v8l2-2 2 4 2-1-2-4h3Z"/></svg>
      </ControlButton>}
      {scope&&<Viewpoints key={scope} scope={scope} go={go}/>}
    </Controls>
    <Panel position="bottom-right" className="react-flow__minimap board-map">
      <svg className="nodrag nopan nowheel" aria-label="画板导航" viewBox={[left,top,mapSize,mapSize].join(' ')}
        onDoubleClick={e=>{
          e.stopPropagation();e.preventDefault();
          const p=point(e),mark=markAt(marks,p,unit*2);
          const k=Math.min(MAX_ZOOM,Math.max(mark&&!mark.area?1:.4,zoom*2));
          if(mark)jump(mark.x+mark.width/2,mark.y+mark.height/2,k);else jump(p.x,p.y,k);
        }}
        onPointerLeave={()=>setHover('')}
        onPointerDown={e=>{
          if(e.button!==0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const p=point(e);
          const onView=Math.abs(p.x-originX)<=viewport.width/2 && Math.abs(p.y-originY)<=viewport.height/2;
          pan.current=onView?{x:p.x-originX,y:p.y-originY}:{x:0,y:0};
          if(!onView) jump(p.x,p.y);
        }}
        onPointerMove={e=>{
          const p=point(e);
          if(pan.current&&e.currentTarget.hasPointerCapture(e.pointerId)){setHover('');jump(p.x-pan.current.x,p.y-pan.current.y);return;}
          const mark=markAt(marks,p,unit*2);
          setHover(mark?mark.name+(mark.fault?' · 异常':''):'');
        }}
        onLostPointerCapture={()=>{pan.current=null;}}>
        <rect x={l} y={t} width={bw} height={bh} fill="#141414" stroke="#606060" strokeWidth={unit*2}/>
        <path d={'M '+l+' 0 H '+r+' M 0 '+t+' V '+b} stroke="#343434" strokeWidth={unit}/>
        <MapLayer marks={marks} unit={unit}/>
        <rect className="map-window" x={Math.min(left+mapSize-unit*2,Math.max(left+unit,viewport.x))} y={Math.min(top+mapSize-unit*2,Math.max(top+unit,viewport.y))}
          width={Math.max(unit,Math.min(left+mapSize-unit,viewport.x+viewport.width)-Math.max(left+unit,viewport.x))}
          height={Math.max(unit,Math.min(top+mapSize-unit,viewport.y+viewport.height)-Math.max(top+unit,viewport.y))} fill="#e1e16e13" stroke="#e1e16e" strokeWidth={unit*1.6}/>
      </svg>
      {hover&&<output className="map-tooltip">{hover}</output>}
      <div title={`动态画板 · X ${l} 至 ${r} · Y ${t} 至 ${b}` }><button className="map-extent" type="button" title={whole?'聚焦机器分布':'切换至完整画板 '+bw+'×'+bh} onClick={()=>{setHover('');setWhole(v=>!v);}}>{whole?'整板':'机器'} ⇄</button><b>{zoom>=.1 ? Math.floor(zoom*100) : Number((zoom*100).toFixed(zoom<.01?2:1))}%</b></div>
    </Panel>
  </>;
}
