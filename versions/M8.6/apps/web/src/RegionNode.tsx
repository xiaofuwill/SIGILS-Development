import { useLayoutEffect, type CSSProperties } from 'react';
import { Handle, Position, useUpdateNodeInternals, type NodeProps } from 'reactflow';
import type { RegionNodeData } from './regions';
import './regions.css';

export function RegionNode({id,data}:NodeProps<RegionNodeData>) {
  const {name,color,folded,bounds,machineCount,pipeCount,errorCount}=data;
  const update=useUpdateNodeInternals();
  useLayoutEffect(()=>{ update(id); },[id,folded,update]);
  const style={'--region-color':color, height:folded?'100%':bounds.height} as CSSProperties;
  const action=folded?'展开区域':'折叠区域';
  return <div className="region-node" style={style}>
    {folded && <Handle type="target" position={Position.Top} isConnectable={false} />}
    <div className="region-titlebar">
      <strong className="region-caption" title={name}>{name}</strong>
      {!folded && <span className="region-size">{machineCount} 台</span>}
      <button type="button" className="region-fold nodrag nopan" aria-label={action+' '+name}
        aria-expanded={!folded} title={action} onClick={e=>{e.stopPropagation();data.onToggle?.(id);}}>
        {folded?'展开 ▸':'折叠 ▾'}
      </button>
    </div>
    <div className="region-stats">
      {folded && <span>机器 <b>{machineCount}</b></span>}
      <span>管道 <b>{pipeCount}</b></span>
      <span className={errorCount?'region-fault':''} title="异常管道：缺失、阻塞或运行异常">异常 <b>{errorCount}</b></span>
    </div>
    {folded && <Handle type="source" position={Position.Bottom} isConnectable={false} />}
  </div>;
}
