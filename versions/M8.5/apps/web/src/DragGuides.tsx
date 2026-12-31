import {useViewport} from 'reactflow';
import type {Guide,Landing} from './alignment';

export function DragGuides({landing}:{landing:Landing}){
  const {x,y,zoom}=useViewport();
  const {original,box,guides,free}=landing;
  return <svg className="drag-guides" data-free={free||undefined} width="100%" height="100%" aria-hidden="true">
    <g transform={'translate('+x+' '+y+') scale('+zoom+')'}>
      <rect {...original} className="origin-box"/>
      <rect {...box} className="landing-box"/>
      <GuideLines lines={guides} zoom={zoom}/>
    </g>
  </svg>;
}
export function GuideLines({lines,zoom}:{lines:Guide[];zoom:number}){
  return <g className="snap-lines" pointerEvents="none">{lines.map(({a,b,kind,distance},i)=>{
    const x=(a.x+b.x)/2,y=(a.y+b.y)/2;
    return <g key={i} data-guide={kind}>
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y}/>
      {[a,b].map((p,k)=><circle key={k} cx={p.x} cy={p.y} r={2.5/zoom}/>)}
      {distance!==undefined&&distance*zoom>30&&<text x={x} y={y-5/zoom} fontSize={11/zoom} textAnchor="middle">{Math.round(distance)}</text>}
    </g>;
  })}</g>;
}
