import type { LayoutAction } from './multiLayout';
import './multiLayout.css';

export interface MultiToolbarProps {
  count: number;
  onLayout: (action:LayoutAction)=>void;
  onCreateArea: ()=>void;
  onCancel: ()=>void;
  snap: boolean;
  onSnapChange: (value:boolean)=>void;
  disabled?: boolean;
}

const align: [LayoutAction,string][]=[
  ['left','左对齐'],['centerX','水平居中'],['right','右对齐'],
  ['top','顶对齐'],['centerY','垂直居中'],['bottom','底对齐'],
];
const arrange: [LayoutAction,string][]=[
  ['distributeX','横向均分'],['distributeY','纵向均分'],['grid','网格排列'],
];

export function MultiToolbar({ count, onLayout, onCreateArea, onCancel, snap, onSnapChange, disabled }:MultiToolbarProps) {
  if (count<2) return null;
  function command([action,label]:[LayoutAction,string]) {
    return <button type="button" key={action} data-action={action} disabled={disabled}
      onClick={()=>onLayout(action)} title={label}>{label}</button>;
  }
  return <div role="group" aria-label="多选机器工具栏" className="multi-toolbar nodrag nopan nowheel"
    onPointerDown={e=>e.stopPropagation()} onMouseDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()}>
    <strong className="multi-count" aria-live="polite">已选择 {count} 台机器</strong>
    <div className="multi-commands">{align.map(command)}{arrange.map(command)}</div>
    <button type="button" className="multi-snap" aria-pressed={snap} onClick={()=>onSnapChange(!snap)}
      title="将整组锚点吸附至 20 格网点">吸附{snap?'开':'关'}</button>
    <button type="button" className="multi-area" disabled={disabled} onClick={onCreateArea}>创建区域</button>
    <button type="button" className="multi-cancel" title="取消选择 (Esc)" onClick={onCancel}>取消选择</button>
  </div>;
}
