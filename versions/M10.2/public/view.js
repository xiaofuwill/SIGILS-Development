// Both modes receive only the data needed for the current view.
const $=id=>document.getElementById(id);
const titles={stocks:'物品',fluids:'流体',machines:'机器',pipes:'管道'};
const desc={moving:'运输中',idle:'空闲',empty:'来源为空',blocked:'阻塞',filtered:'过滤',satisfied:'已达目标',reserved:'已预留',waiting:'等待',missing:'离线',disabled:'停用',error:'异常',unknown:'未核实',manual:'需要手动采样',unavailable:'暂不可读',running:'运行正常',audit:'核查中',halt:'已停机',review:'待复核'};
const stateName=k=>Object.hasOwn(desc,k)?desc[k]:desc.unknown;
const number=n=>Number.isSafeInteger(n)&&n>=0?n.toLocaleString('zh-CN'):'—';
export function node(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n}

export function transportText(s){
  if(!s||s.state==='unknown')return '状态未核实';
  if(s.state==='halt'||s.state==='blocked'||s.state==='review')return stateName(s.state)+' · 锁定 '+number(s.count);
  if(s.recovery==='uncertain')return '回执待核实 · 锁定 '+number(s.count);
  if(s.state==='running'&&s.count>0)return (s.recovery==='checking'?'自动恢复中':'局部隔离')+' · 锁定 '+number(s.count);
  return stateName(s.state)+' · 锁定 '+number(s.count);
}
export function mountView(watchGroups,{demo=false}={}){
let graph,groups,sample,stamp=0,tab='stocks',start=0,expired=false;
function clear(resetTab=false){
  if(resetTab)tab='stocks';
  expired=false;stamp=0;graph=groups=sample=null;start=0;$('search').value='';
  for(const id of ['list','totals','health','clock','matches','page','note'])$(id).replaceChildren();
}
function entry(parent,name,value){const d=node('div',null,'entry');d.append(node('span',name),node('strong',value));parent.append(d)}
function render(){
  if(!graph)return;
  const {machines,pipes}=graph;const fluids=graph.groups.filter(g=>g.fluid);const running=pipes.filter(p=>p.enabled).length;
  const status=sample?.safety;$('health').textContent=sample?transportText(status):'等待读取主控状态';
  $('health').className=expired||sample&&(status?.state!=='running'||status?.count!==0)?'warn':'';
  $('clock').textContent=demo?'固定示例数据':stamp?'采样 '+new Date(stamp).toLocaleTimeString('zh-CN',{hour12:false}):expired?'采样已过期':'暂无有效采样';
  $('totals').replaceChildren(...[['机器',machines.length],['容器组',graph.groups.length],['启用管道',running],['流体组',fluids.length]].map(([key,n])=>{
    const d=node('div',key,'metric');d.append(node('strong',number(n)));return d;
  }));
  for(const b of document.querySelectorAll('[data-tab]'))b.setAttribute('aria-pressed',String(b.dataset.tab===tab));
  const stock=tab==='stocks'||tab==='fluids',query=$('search').value.toLowerCase().trim(),size=stock?3:8;
  const data=tab==='machines'?machines:tab==='pipes'?pipes:tab==='fluids'?fluids:graph.groups.filter(g=>!g.fluid);
  const filtered=data.filter(r=>[r.name,r.id,r.from,r.to,groups.get(r.from)?.name,groups.get(r.to)?.name].some(v=>v?.toLowerCase().includes(query)));
  const n=filtered.length;if(start>=n)start=0;const rows=filtered.slice(start,start+size);
  const ids=stock?rows.map(v=>v.id):[];
  watchGroups(ids);
  const list=$('list');list.replaceChildren();$('matches').textContent=n+' 项';
  if(!n)list.append(node('p',query?'没有匹配的结果':'当前工厂没有对应的'+titles[tab],'empty'));
  for(const item of rows){
    const row=node('article',null,'row'),left=node('div'),details=node('div'),title=node('div',null,'item');
    title.append(node('b',item.name));left.append(title);if(item.id!==item.name)left.append(node('p',item.id));
    if(tab==='machines'){
      entry(details,'关联容器组',item.groups.length);details.append(node('p',item.groups.map(id=>groups.get(id)?.name).join(' · ')));
    }else if(tab==='pipes'){
      const route=sample?.routes.find(r=>r.id===item.id);const unit=route?.unit==='fluid'?' mB':route?.unit==='package'?' 包':' 件';
      title.append(node('span',item.enabled?stateName(route?.state):'已停用'));
      left.append(node('p',groups.get(item.from)?.name+' → '+groups.get(item.to)?.name));
      entry(details,'近 60 秒',route?.recent60!=null?number(route.recent60)+unit:'—');entry(details,'累计',route?.total!=null?number(route.total)+unit:'—');
    }else{
      const s=sample?.stocks.find(r=>r.id===item.id),unit=item.fluid?' mB':' 件';title.append(node('span',item.fluid?'流体':'物品'));
      if(!s||s.state!=='ok')details.append(node('p',s?stateName(s.state):'等待采样…'));
      else{
        if(item.fluid&&s.total!=null){entry(details,'储量',number(s.total)+(s.capacity?' / '+number(s.capacity):'')+unit);if(s.capacity){const meter=node('progress');meter.max=s.capacity;meter.value=s.total;meter.setAttribute('aria-label','储量占比');details.append(meter)}}
        if(!s.items.length&&!s.other)details.append(node('p','当前为空'));
        for(const v of s.items)entry(details,v.name,number(v.count)+unit);
        if(s.other)details.append(node('p','还有其他条目未展开'));
      }
    }
    row.append(left,details);list.append(row);
  }
  $('pages').hidden=n<=size;$('prev').disabled=!start;$('next').disabled=start+size>=n;
  $('page').textContent=n?(1+start/size)+' / '+Math.ceil(n/size):'';
  $('note').textContent=demo&&stock?'每页显示 3 个容器组，可按名称或编号搜索。':stock?'每页读取 3 个容器组，单组至多显示 3 种内容。按容器名称或编号搜索。':tab==='pipes'?(demo?'示例管道按物品件数或流体毫桶数统计。':'流体按 mB 统计，计数来自游戏主控。'):'点击库存或流体，按容器编号查找对应内容。';
}
for(const b of document.querySelectorAll('[data-tab]'))b.onclick=()=>{tab=b.dataset.tab;start=0;$('search').value='';render()};
$('search').oninput=()=>{start=0;render()};
for(const [id,delta] of [['prev',-1],['next',1]])$(id).onclick=()=>{start+=delta*(['stocks','fluids'].includes(tab)?3:8);render();document.querySelector('nav').scrollIntoView({block:'nearest'})};
function checkAge(){if(stamp&&Date.now()-stamp>7500){stamp=0;sample=null;expired=true;render()}}
if(!demo){
  setInterval(checkAge,800);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkAge()});
}
return {
  clear,
  snapshot(next){clear();graph=next;groups=new Map(graph.groups.map(g=>[g.id,g]));render()},
  update(next){if(!graph)return false;sample=next;expired=false;stamp=Date.now();render();return true}
};
}
