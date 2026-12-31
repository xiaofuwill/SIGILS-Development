import {useCallback,useLayoutEffect,useState,useSyncExternalStore} from 'react';
import {useStoreApi,type ReactFlowState,type XYPosition} from 'reactflow';
import {zoomTier} from './CanvasDisplay';
import {intersectsRun} from './pipeMarquee';

export type FlowStore=ReturnType<typeof useStoreApi>;
export function largeCanvas(nodes:number,edges:number){return nodes>=200||edges>=80;}

// Only switch slot grids, labels and expanded bundles after the final wheel
// or pinch update on a large canvas. The transform and zoom readout stay live.
function level(z:number){return z>=1.35?'expanded':zoomTier(z);}
export function useZoomLevels(semantic:boolean){
  const store=useStoreApi();
  const [band,setBand]=useState(()=>level(store.getState().transform[2]));
  useLayoutEffect(()=>{
    let timer=0,current=level(store.getState().transform[2]);
    setBand(current);
    const unsubscribe=store.subscribe((s,prev)=>{
      if(s.transform[2]===prev.transform[2])return;
      window.clearTimeout(timer);
      const next=level(s.transform[2]);
      if(next===current)return;
      function commit(){current=next;setBand(next);}
      if(largeCanvas(s.nodeInternals.size,s.edges.length))timer=window.setTimeout(commit,120);
      else commit();
    });
    return ()=>{unsubscribe();window.clearTimeout(timer);};
  },[store]);
  return {tier:!semantic||band==='expanded'?'full' as const:band,expanded:band==='expanded'};
}

// Check the individual legs. A long return can surround the entire viewport
// even though none of the pipe actually passes through it.
export function routeInView(points:XYPosition[],{transform:[tx,ty,k],width,height}:Pick<ReactFlowState,'transform'|'width'|'height'>){
  if(!width||!height||k<=0)return false;
  const view={x:-tx/k,y:-ty/k,width:width/k,height:height/k};
  for(let i=1;i<points.length;i++)if(intersectsRun({a:points[i-1]!,b:points[i]!},view))return true;
  return false;
}
type Size={width:number;height:number};
// Use the label's own box. A callout can be visible while its line is off screen.
export function labelInView(p:XYPosition,size:Size,{transform:[tx,ty,k],width,height}:Pick<ReactFlowState,'transform'|'width'|'height'>){
  if(!width||!height||k<=0)return true;
  const x=p.x*k+tx, y=p.y*k+ty;
  const dx=size.width*k/2+96, dy=size.height*k/2+96;
  return x+dx>=0 && x-dx<=width && y+dy>=0 && y-dy<=height;
}
const noSubscription=()=>()=>{};
function useViewportFlag(store:FlowStore|undefined,snapshot:()=>boolean){
  const listen=useCallback((notify:()=>void)=>store?store.subscribe((s,old)=>{
    if(s.transform!==old.transform||s.width!==old.width||s.height!==old.height)notify();
  }):()=>{},[store]);
  return useSyncExternalStore(store?listen:noSubscription,snapshot,snapshot);
}
export function useRouteMotion(store:FlowStore|undefined,points:XYPosition[],enabled:boolean){
  const snapshot=useCallback(()=>enabled&&(!store||routeInView(points,store.getState())),[store,points,enabled]);
  return useViewportFlag(enabled?store:undefined,snapshot);
}
export function useLabelVisible(store:FlowStore|undefined,p:XYPosition,size:Size|undefined){
  const snapshot=useCallback(()=>!store||!size||labelInView(p,size,store.getState()),[store,p,size]);
  return useViewportFlag(size?store:undefined,snapshot);
}
