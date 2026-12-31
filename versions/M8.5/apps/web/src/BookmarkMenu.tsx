import {useEffect,useRef,useState} from 'react';
import {ControlButton,Panel,useStoreApi} from 'reactflow';
import {bookmarksKey,bookmarksOf,cameraAt,readLocal,type Bookmark,type Camera} from './viewpoints';

export function Viewpoints({scope,go}:{scope:string;go:(point:Camera)=>void}){
  const store=useStoreApi(), key=bookmarksKey(scope);
  const [views,setViews]=useState(()=>bookmarksOf(readLocal(key)));
  const [open,setOpen]=useState(false),[name,setName]=useState(''),[temporary,setTemporary]=useState(false);
  const [editing,setEditing]=useState<string>(),[removing,setRemoving]=useState<string>();
  const field=useRef<HTMLInputElement>(null);
  const title=name.trim(),duplicate=views.some(v=>v.name===title&&v.name!==editing);
  function clear(){setName('');setEditing(undefined);setRemoving(undefined);}
  function close(){clear();setOpen(false);}
  useEffect(()=>{
    if(!open)return;
    function outside(e:PointerEvent){if(!(e.target as Element)?.closest('.viewpoint-menu,.viewpoint-toggle'))close();}
    window.addEventListener('pointerdown',outside,true);
    return ()=>window.removeEventListener('pointerdown',outside,true);
  },[open]);
  function save(rows:Bookmark[]){
    setViews(rows);clear();
    try{localStorage.setItem(key,JSON.stringify(rows));setTemporary(false);}catch{setTemporary(true);}
  }
  function add(){
    if(!title||duplicate)return;
    save(editing?views.map(row=>row.name===editing?{...row,name:title}:row):[...views,{name:title,...cameraAt(store.getState())}]);
  }
  return <>
    <ControlButton className="viewpoint-toggle" title="工厂视角书签" aria-label="工厂视角书签" aria-expanded={open}
      onClick={()=>open?close():setOpen(true)}>
      <svg viewBox="0 0 20 20"><path d="M4 2H16V18L10 14L4 18Z" stroke="currentColor" fill="none" strokeWidth="2"/></svg>
    </ControlButton>
    {open&&<Panel position="bottom-left" className="viewpoint-menu nodrag nopan nowheel float-card">
      <header><b>视角书签</b><button type="button" onClick={close} aria-label="关闭书签">×</button></header>
      <form onSubmit={e=>{e.preventDefault();add();}}>
        <input ref={field} value={name} maxLength={48} aria-label="书签名称" placeholder="例如　原料仓" onChange={e=>setName(e.target.value)}/>
        <button disabled={!title||duplicate} type="submit">{editing?'保存名称':'保存当前视角'}</button>
        {editing&&<button type="button" onClick={clear}>取消</button>}
      </form>
      <small>{duplicate?'已有同名书签':temporary?'存储不可用，本次页面有效':'自动记住上次位置和缩放 · 仅本机'}</small>
      {views.map(row=><section key={row.name}>
        <button type="button" className="viewpoint-jump" title={row.name} onClick={()=>{go(row);close();}}>
          <span>{row.name}</span><small>{+(100*row.zoom).toFixed(2)}%</small>
        </button>
        {removing===row.name?<>
          <button type="button" onClick={clear}>取消</button>
          <button type="button" className="remove" onClick={()=>save(views.filter(v=>v!==row))}>确认删除</button>
        </>:<>
          <button type="button" onClick={()=>{setName(row.name);setEditing(row.name);setRemoving(undefined);field.current?.select();}}>改名</button>
          <button type="button" onClick={()=>{clear();setRemoving(row.name);}}>删除</button>
        </>}
      </section>)}
    </Panel>}
  </>;
}
