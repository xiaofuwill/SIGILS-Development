import {useLayoutEffect,useRef} from 'react';
import {useStoreApi, type ReactFlowState} from 'reactflow';
import {LIMIT,MAX_ZOOM,MIN_ZOOM} from './board';

export type Camera={x:number;y:number;zoom:number};
export type Bookmark=Camera & {name:string};
export const cameraKey=(scope:string)=>'sigils.camera.v1:'+scope;
export const bookmarksKey=(scope:string)=>'sigils.views.v1:'+scope;

// Store the point under the middle of the screen so a resized window can
// restore the same place. The bounds match the editor's coordinate guard.
export function cameraAt({transform:[tx,ty,zoom],width,height}:Pick<ReactFlowState,'transform'|'width'|'height'>):Camera{
  const limit=(v:number)=>Math.min(LIMIT,Math.max(-LIMIT,v));
  return {x:limit((width/2-tx)/zoom),y:limit((height/2-ty)/zoom),zoom};
}
export function cameraOf(input:unknown):Camera|undefined{
  if(!input||typeof input!=='object')return;
  const {x,y,zoom}=input as Camera;
  if([x,y,zoom].every(Number.isFinite)&&Math.abs(x)<=LIMIT&&Math.abs(y)<=LIMIT&&zoom>=MIN_ZOOM&&zoom<=MAX_ZOOM)return {x,y,zoom};
}
export function readLocal(key:string):unknown{
  try{return JSON.parse(localStorage.getItem(key)??'null');}catch{return null;}
}
export function bookmarksOf(raw:unknown):Bookmark[]{
  const seen=new Set<string>(),list:Bookmark[]=[];
  if(Array.isArray(raw))for(const row of raw){
    const point=cameraOf(row),name=typeof row?.name==='string'?row.name.trim().slice(0,48):'';
    if(!point||!name||seen.has(name))continue;
    seen.add(name);list.push({...point,name});
  }
  return list;
}

// React Flow also moves the viewport during search, fit, and edge panning.
// Observe those here without re-rendering the application on pan or zoom.
export function useViewMemory(scope:string){
  const store=useStoreApi();
  const ready=useRef('');
  useLayoutEffect(()=>{
    ready.current='';
    if(!scope)return;
    let next:Camera|undefined,timer=0;
    function flush(){
      window.clearTimeout(timer);
      if(!next)return;
      try{localStorage.setItem(cameraKey(scope),JSON.stringify(next));}catch{/* Storage may be disabled. */}
      next=undefined;
    }
    const unsubscribe=store.subscribe((state,prev)=>{
      if(ready.current!==scope||state.transform===prev.transform||!state.width||!state.height)return;
      next=cameraAt(state);
      window.clearTimeout(timer);timer=window.setTimeout(flush,200);
    });
    window.addEventListener('pagehide',flush);
    return ()=>{unsubscribe();window.removeEventListener('pagehide',flush);flush();};
  },[store,scope]);
  return ()=>{
    // Ignore the initial fit of offline sample nodes and measurements made
    // before the live graph has replaced them.
    ready.current=scope;
    return scope?cameraOf(readLocal(cameraKey(scope))):undefined;
  };
}
