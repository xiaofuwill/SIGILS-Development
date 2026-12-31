import {useCallback,useEffect,useRef} from 'react';
import {useStoreApi,type XYPosition as Point} from 'reactflow';

export function edgeDelta(p:Point,width:number,height:number){
  const speed=(n:number,size:number)=>{
    const band=Math.min(42,size/6);
    if(n<0||n>size||band<=0)return 0;
    const scale=Math.max(0,1-Math.min(n,size-n)/band);
    return Math.sign(size/2-n)*scale*scale*12;
  };
  return {x:speed(p.x,width),y:speed(p.y,height)};
}

// React Flow pans its own node and connection drags. Custom gestures must also
// re-project the held pointer after each pan, even if the mouse stops moving.
export function useEdgePan(){
  const api=useStoreApi(),frame=useRef(0);
  const stop=useCallback(()=>{if(frame.current)cancelAnimationFrame(frame.current);frame.current=0;},[]);
  useEffect(()=>{window.addEventListener('blur',stop);return ()=>{window.removeEventListener('blur',stop);stop();};},[stop]);
  function track(client:Point,afterPan:()=>void){
    stop();
    function tick(){
      frame.current=0;
      const {domNode,panBy}=api.getState();if(!domNode)return;
      const r=domNode.getBoundingClientRect();
      const d=edgeDelta({x:client.x-r.x,y:client.y-r.y},r.width,r.height);
      if(Math.abs(d.x)+Math.abs(d.y)<.1||!panBy(d))return;
      frame.current=requestAnimationFrame(tick);afterPan();
    }
    frame.current=requestAnimationFrame(tick);
  }
  return {track,stop};
}
