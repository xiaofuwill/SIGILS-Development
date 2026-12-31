import { useEffect, useRef, useState, type MouseEvent as Mouse } from 'react';
import type { XYPosition as Point } from 'reactflow';
import {useEdgePan} from './edgePan';
import type { Card } from './groupPlacement';

type Preview = Map<string,Point>;
type Drag = { preview: (delta:Point,free:boolean)=>Preview; commit:(positions:Preview)=>void; finish:()=>void };
type Gesture = { box:(box:Card)=>void; pipeCount?:(box:Card)=>number } | Drag;
function bounds(a:Point,b:Point):Card {
  return {x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(a.x-b.x),height:Math.abs(a.y-b.y)};
}
// React Flow's native selection also selects child groups and edges. Capture just
// the two editor gestures; ordinary pans, pin connections and slot DnD stay native.
export function useCanvasGesture(toFlow:(point:Point)=>Point, revision:unknown) {
  const pan=useEdgePan();
  const [box,setBox]=useState<Card & {count?:number}>();
  const [preview,setPreview]=useState<Preview>();
  const cancel=useRef<null|(()=>void)>(null);
  useEffect(()=>()=>cancel.current?.(),[revision]);
  function start(e:Mouse,action:Gesture) {
    e.stopPropagation(); e.preventDefault();
    cancel.current?.();
    const origin={x:e.clientX,y:e.clientY}, anchor=toFlow(origin);
    let moved=false;
    function move(event:MouseEvent) {
      const p={x:event.clientX,y:event.clientY};
      if (!moved && Math.hypot(p.x-origin.x,p.y-origin.y)<3) return;
      moved=true;
      if ('box' in action) setBox({...bounds(origin,p),...(action.pipeCount?{count:action.pipeCount(bounds(anchor,toFlow(p)))}:{})});
      else {
        function update(){
          const end=toFlow(p);
          if('preview' in action)setPreview(action.preview({x:end.x-anchor.x,y:end.y-anchor.y},event.altKey));
        }
        update();pan.track(p,update);
      }
    }
    // Cancelling a drag before mouseup still produces a click on the pane.
    // Ignore that synthetic click, but never swallow the next physical press.
    function blockReleaseClick(){
      function release(){
        window.removeEventListener('click',swallow,true);
        window.removeEventListener('mousedown',release,true);
      }
      function swallow(event:MouseEvent) {
        if(!event.detail)return;
        event.stopPropagation();event.preventDefault();release();
      }
      window.addEventListener('click',swallow,true);
      window.addEventListener('mousedown',release,true);
    }
    function cleanup(){
      if(moved)blockReleaseClick();
      pan.stop();if('finish' in action)action.finish();
      window.removeEventListener('mousemove',move,true);
      window.removeEventListener('mouseup',stop,true);
      window.removeEventListener('blur',cleanup);
      window.removeEventListener('keydown',escape,true);
      cancel.current=null;
      setBox(undefined);setPreview(undefined);
    }
    function escape(e:KeyboardEvent){if(e.key==='Escape'){e.preventDefault();e.stopPropagation();cleanup();}}
    function stop(event:MouseEvent) {
      if (!moved){cleanup();return;} // leave a plain click to the normal selection handler
      const end=toFlow({x:event.clientX,y:event.clientY});
      if ('box' in action) action.box(bounds(anchor,end));
      else action.commit(action.preview({x:end.x-anchor.x,y:end.y-anchor.y},event.altKey));
      cleanup();
    }
    cancel.current=cleanup;
    window.addEventListener('mousemove',move,true);
    window.addEventListener('mouseup',stop,true);
    window.addEventListener('blur',cleanup);
    window.addEventListener('keydown',escape,true);
  }
  return {start,box,preview};
}
