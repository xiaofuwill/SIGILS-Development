import {createContext,useCallback,useContext,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore,type ReactNode} from 'react';

// A poll replaces whole dictionaries. Subscribe each canvas component only to
// the row it renders, including its removal on expiry or disconnect.
function table<T>(rows:Record<string,T>){
  const listeners=new Map<string,Set<()=>void>>();
  return {
    read:(id:string)=>Object.prototype.hasOwnProperty.call(rows,id)?rows[id]:undefined,
    subscribe(id:string,notify:()=>void){
      const set=listeners.get(id)??new Set<()=>void>();
      listeners.set(id,set);set.add(notify);
      return ()=>{set.delete(notify);if(!set.size)listeners.delete(id);};
    },
    replace(next:Record<string,T>){
      const old=rows;rows=next;
      for(const [id,set] of listeners)if(old[id]!==next[id])for(const notify of set)notify();
    },
  };
}
const equalRow=<T,>(a:T,b:T)=>JSON.stringify(a)===JSON.stringify(b);
export function monitorRows<T>(){
  const Context=createContext(table<T>({}));
  function Provider({value,children}:{value:Record<string,T>;children:ReactNode}){
    const [store]=useState(()=>table(value));
    useLayoutEffect(()=>store.replace(value),[store,value]);
    return <Context.Provider value={store}>{children}</Context.Provider>;
  }
  function useRow(id:string|undefined,equal:(a:T,b:T)=>boolean=equalRow){
    const store=useContext(Context);
    const subscribe=useCallback((fn:()=>void)=>id===undefined?()=>{}:store.subscribe(id,fn),[store,id]);
    const snapshot=useMemo(()=>{
      let last:T|undefined;
      return ()=>{
        const row=id===undefined?undefined:store.read(id);
        if(last!==row&&(row===undefined||last===undefined||!equal(last,row)))last=row;
        return last;
      };
    },[store,id,equal]);
    return useSyncExternalStore(subscribe,snapshot,snapshot);
  }
  return {Provider,useRow};
}

// Keep the canvas contexts stable without closing over an old unsaved draft.
export function useCurrentAction<T extends unknown[]>(action:(...args:T)=>void){
  const latest=useRef(action);
  useLayoutEffect(()=>{latest.current=action;});
  return useCallback((...args:T)=>latest.current(...args),[]);
}
