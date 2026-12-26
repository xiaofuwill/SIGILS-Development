import { useEffect, useRef, useState, type MouseEvent as Mouse } from 'react';
import type { XYPosition as Point } from 'reactflow';
import type { Card } from './groupPlacement';

type Preview = Map<string,Point>;
type Drag = { preview: (delta:Point)=>Preview; commit:(positions:Preview)=>void };
type Gesture = { box:(box:Card)=>void } | Drag;
function bounds(a:Point,b:Point):Card {
  return {x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(a.x-b.x),height:Math.abs(a.y-b.y)};
}
// React Flow's native selection also selects child groups and edges. Capture just
// the two editor gestures; ordinary pans, pin connections and slot DnD stay native.
export function useCanvasGesture(toFlow:(point:Point)=>Point, revision:unknown) {
  const [box,setBox]=useState<Card>();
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
      if ('box' in action) setBox(bounds(origin,p));
      else {
        const end=toFlow(p);
        setPreview(action.preview({x:end.x-anchor.x,y:end.y-anchor.y}));
      }
    }
    function swallow(event:MouseEvent) {event.stopPropagation();event.preventDefault();}
    function cleanup(){
      window.removeEventListener('mousemove',move,true);
      window.removeEventListener('mouseup',stop,true);
      window.removeEventListener('blur',cleanup);
      window.removeEventListener('keydown',escape,true);
      cancel.current=null;
      setBox(undefined);setPreview(undefined);
    }
    function escape(e:KeyboardEvent){if(e.key==='Escape')cleanup();}
    function stop(event:MouseEvent) {
      cleanup();
      if (!moved) return; // leave a plain click to the normal selection handler
      window.addEventListener('click',swallow,true);
      window.setTimeout(()=>window.removeEventListener('click',swallow,true),0);
      const end=toFlow({x:event.clientX,y:event.clientY});
      if ('box' in action) action.box(bounds(anchor,end));
      else action.commit(action.preview({x:end.x-anchor.x,y:end.y-anchor.y}));
    }
    cancel.current=cleanup;
    window.addEventListener('mousemove',move,true);
    window.addEventListener('mouseup',stop,true);
    window.addEventListener('blur',cleanup);
    window.addEventListener('keydown',escape,true);
  }
  return {start,box,preview};
}
