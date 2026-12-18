import {useLayoutEffect,useMemo,useState} from 'react';
import type {Factory} from '../../../packages/factory-model/src/index';
import type {Hit} from './navigation';
import './workshop.css';

export type Area={id:string;name:string;color:string;members:string[];folded:boolean};
const colors=['#65b8ce','#8cbe64','#e8ab63','#c89ce2','#78a1ef','#ee8880'];
export function cleanAreas(raw:unknown,machines:Factory['machines']):Area[]{
  if(!Array.isArray(raw))return [];
  const taken=new Set<string>(),ids=new Set<string>(),valid=new Set(Object.keys(machines));
  const out:Area[]=[];
  for(const a of raw){
    if(typeof a?.id!=='string'||!/^area:[a-f0-9-]+$/.test(a.id)||ids.has(a.id)||valid.has(a.id)||
      typeof a.name!=='string'||!/^#[0-9a-f]{6}$/i.test(a.color)||!Array.isArray(a.members))continue;
    const members:string[]=[];
    for(const id of a.members)if(valid.has(id)&&!taken.has(id)){members.push(id);taken.add(id)}
    if(members.length){ids.add(a.id);out.push({id:a.id,name:a.name.trim().slice(0,48)||'未命名区域',color:a.color,members,folded:a.folded===true});}
  }
  return out;
}
function readAreas(key:string){
  try{return JSON.parse(localStorage.getItem(key)??'[]') as unknown;}catch{return [];}
}
// Grouping is a local overlay: never inject editor metadata into a CC request.
export function useWorkshops(scope:string,machines:Factory['machines']){
  const key='sigils:areas:v1:'+scope;
  const [state,setState]=useState<{key:string;data:Area[]}>({key:'',data:[]});
  const [unsaved,setUnsaved]=useState(false);
  const areas=useMemo(()=>cleanAreas(state.key===key?state.data:scope?readAreas(key):[],machines),[key,state,machines,scope]);
  useLayoutEffect(()=>{
    if(state.key===key && JSON.stringify(state.data)===JSON.stringify(areas))return;
    setState({key,data:areas});
    if(scope && state.key===key){try{localStorage.setItem(key,JSON.stringify(areas));}catch{setUnsaved(true);}}
  },[key,state,areas,scope]);
  function save(input:Area[]){
    const data=cleanAreas(input,machines);
    setState({key,data});
    if(scope)try{localStorage.setItem(key,JSON.stringify(data));setUnsaved(false);}catch{setUnsaved(true);}
  }
  function assign(ids:string[],to:string){
    const move=new Set(ids);
    save(areas.map(a=>({...a,members:a.id===to?[...a.members,...ids]:a.members.filter(id=>!move.has(id))})));
  }
  function create(members:string[]){
    let n=areas.length+1;
    while(areas.some(a=>a.name==='区域 '+n))n++;
    const a={id:'area:'+crypto.randomUUID(),name:'区域 '+n,color:colors[(n-1)%colors.length]!,members,folded:false};
    save([a,...areas]);return a.id;
  }
  function change(id:string,patch:Partial<Pick<Area,'name'|'color'|'folded'>>){
    save(areas.map(a=>a.id===id?{...a,...patch}:a));
  }
  const hits=useMemo<Hit[]>(()=>areas.map(a=>({kind:'区域',label:a.name,id:a.id,detail:a.members.length+' 台机器 · '+(a.folded?'已折叠':'已展开')})),[areas]);
  return {areas,hits,create,change,assign,save,unsaved};
}
export function AreaInspector({area,work,machines,clear,toggle}:{area:Area;work:ReturnType<typeof useWorkshops>;machines:Factory['machines'];clear:()=>void;toggle:()=>void}){
  const [name,setName]=useState(area.name);
  const apply=()=>{const clean=name.trim()||area.name;setName(clean);if(clean!==area.name)work.change(area.id,{name:clean});};
  return <section className="float-card region-controls"><h2>区域管理 · {area.members.length} 台机器</h2>
    <label className="field-label">区域名称<input className="filter-input" maxLength={48} value={name} onChange={e=>setName(e.target.value)} onBlur={apply}
      onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)e.currentTarget.blur()}} /></label>
    <label className="region-color">区域颜色<input type="color" value={area.color} onChange={e=>work.change(area.id,{color:e.target.value})}/></label>
    <button className="wide-button secondary-button" onClick={toggle}>{area.folded?'展开区域':'折叠区域'}</button>
    <div className="region-members nowheel">{area.members.map(id=><button key={id} title={id} className="link-row" onClick={()=>{work.assign([id],'');if(area.members.length===1)clear();}}>{machines[id]?.nickname||id}<span>移出</span></button>)}</div>
    <button className="wide-button secondary-button" onClick={()=>{work.save(work.areas.filter(a=>a.id!==area.id));clear();}}>解散区域</button>
    <div className="muted">区域保存在本浏览器，解散后保留机器和管道。</div>
  </section>;
}
