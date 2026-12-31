import { CanvasMode, DisplayMenu, isProblem, useDisplay, useHighlights, useTracePointer } from './CanvasDisplay';
import {useZoomLevels} from './canvasPerformance';
import {ReconnectPorts} from './ReconnectPorts';
import {reconnectBatch,type Ends} from './pipeReconnect';
import { PeripheralBrowser } from './PeripheralBrowser';
import { RouteHint } from './RouteHint';
const preview = import.meta.env.VITE_SIGILS_PREVIEW === 'true';
const stress = preview && new URLSearchParams(location.search).has('stress');
const atlas = preview && (stress || new URLSearchParams(location.search).has('atlas'));
const mergeDemo = preview && !atlas && new URLSearchParams(location.search).has('merge');
import { DistributionInspector, PipeActions, LeaveDistribution, useDistributionWorkspace } from './DistributionWorkspace';
import { DistributionList } from './DistributionMonitor';
import { configKey } from './distributionCanvas';
import { distributionFailure } from './distributionEdit';
import { LabPanel } from './LabPanel';
import { DistributionRows, DistributionTags } from './VerticalPipe';
import {useCurrentAction} from './monitorRows';
import {Members,PathTools,useWiring,Wiring} from './Wiring';
const wireDemo=preview&&!atlas&&!mergeDemo&&new URLSearchParams(location.search).has('wires');
import type { Distribution } from '../../../packages/factory-model/src/index';
import { incomingRegion, joinPosition, sameRegion } from './regionDrop';
import { projectRegions } from './regions';
import { RegionNode } from './RegionNode';
import {DragGuides} from './DragGuides';
import {machineScene,machineLanding,type Scene,type Landing} from './alignment';
import type {PipeHit} from './pipeMarquee';
import { useCanvasGesture } from './canvasGesture';
import { useWorkshops, AreaInspector } from './workshops';
import { layoutBatch, toggleId, machinesInBox } from './selection';
import { layoutMachines, moveMachines, type LayoutAction } from './multiLayout';
import { MultiToolbar } from './MultiToolbar';
import { encodeFactory } from '../../../packages/factory-model/src/slotCodec';
import { autoPositions, layoutMemory } from './autoLayout';
import { createContext, useContext, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent as ReactDragEvent, type MouseEvent as ReactMouseEvent } from "react";
import ReactFlow, {
  applyNodeChanges,
  ConnectionLineType,
  ConnectionMode,
  Handle,
  Position,
  Panel,
  ReactFlowProvider,
  useReactFlow, useStore, type ReactFlowState,
  type Connection,
  type Edge,
  type Node,
  type NodeChange,
  type NodeProps,
} from "reactflow";
import { FilterGuide } from './FilterGuide';
import { SlotDrag, slotGridSize, tailDescription, VISIBLE_ITEMS } from './slotGrid';
import { factoryToFlow, groupNodeSize, groupDisplayName, periphColor, slotChipLabel, SLOT_SIZE, type GroupNodeData, type MachineNodeData } from './factoryToFlow';
import { buildMachineDetach } from './machineDetach';
import { placeDetached } from './detachPlacement';
import { pipeDraft, pipeModeNames } from './pipeSettings';
import { PipeModeFields, RecipeStatus } from './PipeModeFields';
import { RuleMode } from './RuleMode';
import { ruleKey } from './distributionItems';
import { ruleEdits } from './ruleConversion';
import { ItemRulesEditor, rulesProblem } from './ItemRulesEditor';
import { DeviceMonitor } from './DeviceMonitor';
import { ItemMonitor } from './ItemMonitor';
import { ConfirmDialog } from './components/ConfirmDialog';
import { PipeClipboard, usePipeClipboard } from './PipeClipboard.jsx';
import { PipePolicy } from './PipePolicy';
import { isNumberedItemGroup, recipeGroupError, type Pipe } from '../../../packages/factory-model/src/index';
import type { Factory as AtlasFactory } from "../../../packages/factory-model/src/index";
import { ObjectSearch } from './ObjectSearch';
import { centerOf, endpointNames, machinePosition, NEW_MACHINE_WIDTH, NEW_MACHINE_HEIGHT, pipeName, splitPosition, type Hit } from './navigation';
import './navigation.css';
import { PipeRouting, edgeTypes } from './VerticalPipe';
import { useMonitor } from './monitor';
import { SafetyCenter } from './SafetyCenter';
import { StockDetail, StockMode, Stocks, StockSummary, useStockIds } from './StockSummary';
import { PipeSamples, PipeStats, units } from './PipeStats';
import { expandFrames, rectangle, FRAME_X, FRAME_BOTTOM } from './groupPlacement';
import { BoardView } from './BoardView';
import {useViewMemory,type Camera} from './viewpoints';
import {faultOwners} from './mapMarks';
import { INITIAL_BOARD, GRID, LIMIT, MIN_ZOOM, MAX_ZOOM, boardFor, growBoard, fittedView, workspaceZoom, boundedPosition, fitOpenedMachine, limitDrags } from './board';
const lab = import.meta.env.VITE_SIGILS_LAB === 'true';
import { nicknameError, normalizeNickname } from "./nickname";
import { planGroupRemoval } from "./groupRemoval";
import { deletionWarning, groupMergeWarning } from './groupMergeWarning';
import type { EditorRequest } from "../../../packages/protocol/src/index";
import { useSigilsConnection } from "./websocket/useSigilsConnection";
import {
  buildGroupDelete, buildMachineDelete, buildNicknameEdit,
  buildPeripheralAdd, buildPeripheralDelete, buildPipeDeleteBatch, canConnectGroups,
} from "./factoryActions";
import {
  buildGroupSplit, buildSlotTransfer, canMergeGroups, buildGroupMerge,
  findReleasedPeriphs, getFactoryPeriphIds,
} from "./groupActions";
import { cloneFactory } from "./mergeReconcile";
import { machineMergePreview } from "./machineMergePreview";
import type { ConfirmationState } from './confirmation';
import { useMachineMergeVerification } from "./useMachineMergeVerification";

/**
 * Upstream starts the drop box at the pointer and extends it 50 flow units down
 * (`boxToRect({x, x2: x + .1, y, y2: y + 50})`) so the machine title bar, which
 * lives outside the container nodes, still counts as a drop area. A 1x1 box at
 * the pointer misses by a few pixels; this keeps the upstream geometry.
 */
const DROP_BOX_WIDTH = 0.1;
const DROP_BOX_HEIGHT = 50;

/** Distance from a flow-space point to the centre of a node. */
function nodeDistance(node: Node, x: number, y: number): number {
  const width = node.width ?? 200;
  const height = node.height ?? 150;
  const originX = node.positionAbsolute?.x ?? node.position.x;
  const originY = node.positionAbsolute?.y ?? node.position.y;
  return Math.hypot(originX + width / 2 - x, originY + height / 2 - y);
}

// Keep the distinguishing number visible even when the device name is clipped.
function DeviceName({name}: {name:string}) {
  const suffix = name.match(/_\d+$/)?.[0] ?? '';
  return <span className="device-name" title={name}>
    <span>{name.slice(0, name.length - suffix.length)}</span>{suffix}
  </span>;
}

function MachineNode({ data }: { data: MachineNodeData }) {
  const {tier,display}=useContext(CanvasMode);
  const compact=tier!=='full';
  const device=data.periphIds[0]??data.label;
  const title=data.nickname || (data.periphIds.length===1 ? device : data.label);
  return <div className={`machine-node${data.missing ? " is-missing" : ""}${data.dropTarget ? " is-drop-target" : ""}`}>
    {data.groupCount > 0 && <button className="machine-fold nodrag nopan" aria-expanded={!data.folded}
      onClick={e=>{ e.stopPropagation(); data.onToggle?.(); }}>{data.folded ? '展开 ▸' : '收起 ▾'}</button>}
    <div className="machine-title" title={title}>{(compact || display.pixel) && !data.nickname && data.periphIds.length===1
      ? <DeviceName name={compact ? device.replace(/^[^:]+:/,'') : device} /> : title}</div>
    {data.periphIds.length > 1 ? <div className="machine-parts nodrag nopan nowheel">
      {data.periphIds.map(id => <span key={id} className="machine-part" data-peripheral={id}
        style={{ borderColor: periphColor(id) }} title={id + ' · 拖到画布空白处拆成独立机器'}
        draggable={data.canDetach} onDragStart={event => {
          if (!data.canDetach) { event.preventDefault(); return; }
          event.stopPropagation();
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData(PART_DRAG_TYPE, JSON.stringify({ machineId: data.label, periphId: id }));
        }}>{compact?id.replace(/^[^:]+:/, ''):id}</span>)}
    </div> : <div className="machine-meta">{compact && !data.nickname ? null : <><DeviceName name={compact?device.replace(/^[^:]+:/,''):device} /> · </>}{data.groupCount} 个容器</div>}
    {data.dropTarget && <div className="drop-hint">松开即合并并删除源机器</div>}
    {data.missing && <div className="node-missing">外设缺失</div>}
  </div>;
}
const SlotDragContext = createContext<SlotDrag | null>(null);
// Keep group shells, handles and the fixed grid geometry mounted for routing.
// Stock readings are useful even at overview scale. Omit them only off screen.
const measureFull = new URLSearchParams(location.search).get('timing') === '1' &&
  new URLSearchParams(location.search).get('fullSlots') === '1';
function GroupNode({ id, data }: NodeProps<GroupNodeData>) {
  const {tier}=useContext(CanvasMode);
  const stock = useContext(StockMode) && !data.collapsed;
  const detailed = useStore(useCallback((s: ReactFlowState) => {
    if (measureFull) return true;
    if (!stock && tier!=='full' && tier!=='compact') return false;
    if (s.nodeInternals.size < 200) return true;
    const [tx,ty,z]=s.transform;
    const n=s.nodeInternals.get(id), p=n?.positionAbsolute;
    if (!p || !n.width || !n.height) return true;
    const x=p.x*z+tx,y=p.y*z+ty;
    return x < s.width+80 && y < s.height+80 && x+n.width*z > -80 && y+n.height*z > -80;
  },[id,tier,stock]));
  const drag = useContext(SlotDragContext);
  const tail = useMemo(() => !detailed || stock || data.fluid || data.collapsed ? null : tailDescription(data.slots),
    [detailed, stock, data.fluid, data.collapsed, data.slots]);
  const visible = tail ? data.slots.slice(0, VISIBLE_ITEMS) : data.slots;
  const hint = data.canDragSlots ? '（拖到同机器空白处拆分，拖到其他物品容器移入）' : '';
  function dragProps(index: number) {
    return {
      draggable: data.canDragSlots === true,
      onDragStart(event: ReactDragEvent<HTMLSpanElement>) {
        event.stopPropagation();
        if (!data.canDragSlots || !data.machineId || !drag || !event.isTrusted) { event.preventDefault(); return; }
        event.dataTransfer.setData(SLOT_DRAG_TYPE, drag.start(data.machineId, id, data.slots, index));
        event.dataTransfer.effectAllowed = 'move';
      },
      onDragEnd: () => drag?.cancel(),
    };
  }
  return <div className={`group-node${stock ? " is-stock" : ""}${data.fluid ? " is-fluid" : data.packageEndpoint ? " is-package" : ""}${data.missing ? " is-missing" : ""}${data.dropTarget ? " is-drop-target" : ""}`}>
    <Handle type="target" position={Position.Top} isConnectableStart={false} isConnectable={Boolean(data.canConnect)}
      title="输入 · 从其他容器下方接入" aria-label={data.label + ' 顶部输入'} />
    <Handle type="source" position={Position.Bottom} isConnectableEnd={false} isConnectable={Boolean(data.canConnect)}
      title="输出 ▼ · 拖到目标容器顶部方口，新管道默认停用" aria-label={data.label + ' 底部输出'} />
    <div className="group-head">
      <span className="group-title" title={data.label}>{data.label}</span>
      <button className="group-fold nodrag" aria-expanded={!data.collapsed} onClick={event => { event.stopPropagation(); data.onToggle?.(); }} title={stock ? "收起容器" : data.collapsed ? "展开槽位" : "收起槽位"}>
        {data.collapsed ? "▸" : "▾"}
      </button>
    </div>
    {!stock && <div className="group-periph" title={data.periphIds.join(", ")}>{data.periphIds.join(" · ") || "—"}</div>}
    {data.dropTarget && <div className="drop-hint">松开即合并到此容器</div>}
    {data.collapsed
      ? <div className="group-meta">{data.fluid ? "液体" : "物品"} · {data.slots.length} 个槽位</div>
      : stock ? detailed && <StockSummary id={id} missing={data.missing} />
      : !detailed ? <div className="group-meta" title="放大至 40% 查看槽位">{data.slots.length} 格 · 放大编辑</div>
      : data.slots.length
        ? <div className="group-slots"
            style={{ gridTemplateColumns: 'repeat(' + slotGridSize(data.slots.length, data.fluid).columns + ', ' + SLOT_SIZE + 'px)' }}>
          {visible.map((slot, index) => (
            <span key={slot.periphId + '#' + slot.slot + '-' + index}
              className={'group-slot nodrag' + (data.canDragSlots ? ' slot-draggable' : '') +
                (data.periphIds.length===1 && slotChipLabel(slot,index).length<=2 ? ' short-slot' : '')}
              style={data.periphIds.length > 1 ? { borderBottom: '3px solid ' + periphColor(slot.periphId) } : undefined}
              aria-label={slot.periphId + ' · ' + slotChipLabel(slot, index)}
              title={slot.periphId + ' #' + slotChipLabel(slot, index) + hint}
              {...dragProps(index)}>
              {data.periphIds.length > 1 && <small className="slot-origin">{data.periphIds.indexOf(slot.periphId)+1}</small>}
              {slotChipLabel(slot, index)}
            </span>
          ))}
          {tail && <span className={'group-slot slot-aggregate nodrag' + (data.canDragSlots ? ' slot-draggable' : '')}
            aria-label={tail.title} title={tail.title + hint} {...dragProps(VISIBLE_ITEMS)}>{tail.label}</span>}
        </div>
        : <div className="group-meta">无槽位</div>}
    {data.missing && !stock && <div className="node-missing">外设缺失</div>}
  </div>;
}
const nodeTypes = { machine: MachineNode, group: GroupNode, region: RegionNode };
/** Custom MIME type so slot drags cannot be confused with browser file drags. */
const SLOT_DRAG_TYPE = "application/sigils-slot";
const PART_DRAG_TYPE = 'application/sigils-peripheral';

const statusLabels: Record<string, string> = {
  offline: "离线画布", connecting: "正在连接…", joining: "正在加入会话…",
  loading: "正在载入工厂数据…", connected: "在线 · 已连接", reconnecting: "正在重连…", error: "连接出错",
};

function savedPipeKey(p?:Pipe){
  if(!p)return '';
  return JSON.stringify([p.id,p.from,p.to,p.nickname??'',p.filter??'',pipeDraft(p),p.stockItem??'',ruleKey(p.itemRules)]);
}

function Editor() {
  const [slotDrag] = useState(() => new SlotDrag());
  const [jsonError, setJsonError] = useState("");
  const [sessionInput, setSessionInput] = useState(lab ? 'LABX' : '');
  const [pipeIds,setPipeIds]=useState<string[]>([]);
  const selectedPipeId=pipeIds.length===1 ? pipeIds[0]! : '';
  const setSelectedPipeId=useCallback((id:string)=>setPipeIds(id?[id]:[]),[]);
  const snap = true;
  const scene=useRef<Scene>();
  const [landing,setLanding]=useState<Landing>();
  const [edgeFilter, setEdgeFilter] = useState("");
  const [pipeNicknameDraft, setPipeNicknameDraft] = useState("");
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  const [nicknameDraft, setNicknameDraft] = useState("");
  const [transport, setTransport] = useState(() => pipeDraft());
  const [rules,setRules]=useState<Pipe['itemRules']>();
  const [basePipe,setBasePipe]=useState<Pipe>();
  const [baseMembership,setBaseMembership]=useState('');
  const [tab,setTab]=useState<'basic'|'rules'|'monitor'>('basic');
  const pipeMonitor=tab==='monitor';
  const displayOptions=useDisplay();
  const {display}=displayOptions;
  const {tier,expanded}=useZoomLevels(display.semantic);
  const trace=useTracePointer();
  const [mobileSide,setMobileSide]=useState<'left'|'right'|'closed'>('left');
  const [arranging,setArranging]=useState(false);
  const [narrow,setNarrow]=useState(()=>window.innerWidth<=929);
  useEffect(()=>{
    const resize=()=>setNarrow(window.innerWidth<=929);
    window.addEventListener('resize',resize);return ()=>window.removeEventListener('resize',resize);
  },[]);
  const [groupItem,setGroupItem]=useState<string>();
  const [pendingPipe,setPendingPipe]=useState<{id:string;req:string;ends?:Ends}>();
  const [rewire,setRewire]=useState<Ends>();
  const [leavePipe,setLeavePipe]=useState<{accept:()=>void}>();
  const [draftVersion,setDraftVersion]=useState(0);
  const [savedNotice,setSavedNotice]=useState('');
  // Show the original connection panel on phones, including after keyboard resize.
  const [showPanels, setShowPanels] = useState(() => preview || window.innerWidth >= 1100 || (!lab && window.innerWidth <= 929));
  const [groupFolds,setGroupFolds] = useState<Map<string,boolean>>(()=>new Map());
  const [workspace,setWorkspace] = useState({scope:'',board:INITIAL_BOARD});
  /** Peripherals freed by deleting a container; offered again in 可用外设. */
  const [releasedPeriphs, setReleasedPeriphs] = useState<string[]>([]);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  /** Mirrors dropTargetId for the drag-stop handler: state updates can lag the
   * last onNodeDrag frame, and a missed frame would silently drop the target. */
  const dropTargetRef = useRef<string | null>(null);
  const [confirmation, setConfirmation] = useState<ConfirmationState | null>(null);
  const [pendingDelete,setPendingDelete]=useState<{
    scope:string;factory:AtlasFactory;action:ConfirmationState;request:EditorRequest;
    warning:NonNullable<ReturnType<typeof deletionWarning>>;
  }>();
  const [pendingGroupMerge, setPendingGroupMerge] = useState<{
    sourceId: string; targetId: string; factory: AtlasFactory; scope: string;
    warning: NonNullable<ReturnType<typeof groupMergeWarning>>;
  }>();
  const knownPeriphsRef = useRef<Set<string>>(new Set());
  const dragStartPositionsRef = useRef(new Map<string, { x: number; y: number }>());
  const connection = useSigilsConnection();
  useEffect(()=>{
    if(!preview)return;
    const timer=window.setTimeout(()=>connection.connect(stress?'LOAD':atlas?'PLAN':mergeDemo?'JOIN':wireDemo?'WIRE':'DEMO'),0);
    return ()=>window.clearTimeout(timer);
  },[]);
  const { getNodes, getIntersectingNodes, screenToFlowPosition, setCenter, getZoom } = useReactFlow();
  const canvas = useRef<HTMLDivElement>(null);
  const [located, setLocated] = useState('');
  const [dragging, setDragging] = useState('');
  const [pickOnce,setPickOnce]=useState(false);
  const [targetChoice, setTargetChoice] = useState('');
  const pendingFocus = useRef<{reqId:string; id:string; peripheral:boolean} | null>(null);
  const bootConnect = useRef(connection.connect);
  useEffect(() => {
    if (!lab) return;
    const timer = window.setTimeout(() => bootConnect.current('LABX'), 0);
    return () => window.clearTimeout(timer);
  }, []);
  const emptyFactory = useMemo<AtlasFactory>(() => ({machines:{}, groups:{}, pipes:{}, distributions:{}, available:{}, missing:{}}), []);
  const activeFactory = connection.factory ?? emptyFactory;
  const connectionStart=useStore(s=>s.connectionNodeId);
  const connectingGroup=connectionStart?activeFactory.groups[connectionStart]:undefined;
  const distributionOpen=useRef(false);
  const distributionLab=lab && !!activeFactory.machines['create:item_vault_82'];
  const toggleMachine = useCallback((id:string,folded:boolean)=>{
    const ids = activeFactory.machines[id]?.groups ?? [];
    setGroupFolds(old=>{
      const next = new Map(old);
      for (const groupId of ids) next.set(groupId,folded);
      return next;
    });
    if(!distributionOpen.current){setLocated(id);setSelectedNodeIds([id]);setSelectedPipeId('');}
  },[activeFactory]);
  // Manual choices are scoped to this factory, not to a transient snapshot.
  useEffect(()=>{
    setGroupFolds(new Map());
  },[connection.endpoint,connection.sessionCode]);
  useEffect(()=>{
    setGroupFolds(old=>{
      if (![...old.keys()].some(id=>!activeFactory.groups[id])) return old;
      return new Map([...old].filter(([id])=>!!activeFactory.groups[id]));
    });
  },[activeFactory]);
  const isLive = connection.status === "connected";
  const [stockMode, setStockMode] = useState(false);
  const stockIds = useStockIds(stockMode && isLive && !connection.stale);

  // 已经有一个写入在等待确认，或工厂状态不可信时，一律不允许再写。
  const waiting = connection.mutationPending;
  const canWrite = isLive && !waiting && !connection.stale && !connection.syncing && !confirmation?.submitting && !confirmation?.mergeOutcomeUnknown;
  // 快照请求是只读的，即使进入 error / stale 也要允许用户主动重新同步。
  const canResync = ["connected", "error", "loading"].includes(connection.status);
  // Sample nodes during login must never replace the live factory's anchors.
  const scope = connection.factory && connection.sessionCode
    ? JSON.stringify([connection.endpoint, connection.sessionCode]) : '';
  // A confirmation only authorizes the exact snapshot and session shown.
  const deleteChanged=pendingDelete && (pendingDelete.factory!==activeFactory || pendingDelete.scope!==scope);
  const mergeChanged = pendingGroupMerge &&
    (pendingGroupMerge.factory !== activeFactory || pendingGroupMerge.scope !== scope);
  const dist=useDistributionWorkspace(activeFactory,connection,canWrite,scope);
  const selectedPipe = selectedPipeId ? activeFactory.pipes[selectedPipeId] : undefined;
  const draftEnds=rewire?.id===selectedPipeId ? rewire : undefined;
  const membership=dist.members.get(selectedPipeId);
  const membershipKey=membership?JSON.stringify([membership.id,configKey(membership.group)]):'';
  const previewPipe=selectedPipe && draftEnds ? {...selectedPipe,...draftEnds} : selectedPipe;
  const selectedGroupEnabled = selectedPipe && dist.members.get(selectedPipe.id)?.group.enabled;
  const groupId=dist.session?.id;
  const [deviceOffset,setDeviceOffset]=useState<number>();
  useLayoutEffect(()=>setDeviceOffset(undefined),[scope,selectedPipeId,pipeMonitor]);
  useLayoutEffect(()=>setGroupItem(undefined),[scope,groupId]);
  const selectedItem=groupItem && dist.current?.itemOrder?.includes(groupItem)?groupItem:undefined;
  const inspecting=showPanels && !dist.list;
  const selector=!inspecting ? undefined : dist.session
    ? dist.monitor && groupId && dist.current?.itemOrder ? {itemDistributionId:groupId,...(selectedItem?{distributionItemId:selectedItem}:{})} : undefined
    : pipeMonitor && selectedPipe && deviceOffset !== undefined ? {devicePipeId:selectedPipe.id,deviceOffset}
    : pipeMonitor && selectedPipe?.itemRules ? {itemPipeId:selectedPipe.id} : undefined;
  const sourceId=inspecting&&!dist.session&&!pipeMonitor&&rules&&previewPipe?.from;
  const { pipes, groups, refresh, distributions, itemDetails, distributionDetails, devices, safety } = useMonitor(connection,
    [...stockIds,...(inspecting?dist.stockIds:[]),...(sourceId?[sourceId]:[])], connection.factory,selector);
  const sourceSample=sourceId?groups[sourceId]:undefined;
  const suggestions=sourceSample?.items.map(item=>item.name)??[];
  const stocks = useMemo(() => ({ groups, refresh }), [groups, refresh]);
  useLayoutEffect(() => { slotDrag.cancel(); }, [slotDrag, scope, canWrite, activeFactory]);
  const work=useWorkshops(scope,activeFactory.machines);
  const restoreView=useViewMemory(isLive?scope:'');
  function goToView({x,y,zoom}:Camera){
    setWorkspace(current=>({scope,board:growBoard(current.scope===scope?current.board:INITIAL_BOARD,{x,y,width:0,height:0})}));
    setCenter(x,y,{zoom});
  }
  const pendingView=useRef<{scope:string;reqId:string;ids:string[]}|null>(null);
  const joining=useRef<{scope:string;reqId:string;machine:string;area:string}|null>(null);
  useLayoutEffect(()=>{
    const pending=joining.current;
    if(!pending)return;
    if(pending.scope!==scope || !isLive || connection.stale){joining.current=null;return;}
    const reply=connection.requestResults[pending.reqId];
    if(!reply)return;
    joining.current=null;
    if(reply.ok && work.areas.some(a=>a.id===pending.area) && activeFactory.machines[pending.machine]){
      const target=work.areas.find(a=>a.id===pending.area)!;
      work.assign([pending.machine],pending.area);
      if(!target.folded)revealMachines([...target.members,pending.machine],flow.nodes);
      selectRegion(pending.area);
    }
  },[scope,isLive,connection.stale,connection.requestResults,work.areas,activeFactory]);
  const gesture=useCanvasGesture(screenToFlowPosition,activeFactory);
  const pipeHit=useRef<PipeHit|null>(null);
  const layout = useMemo(() => layoutMemory(scope), [scope]);
  const flow = useMemo(() => factoryToFlow(activeFactory, {
    autoLayout: layout.positions,
    groupFolds, onToggleMachine:toggleMachine,
    onToggleGroup: (id, collapsed) => setGroupFolds(old=>new Map(old).set(id,collapsed)),
    dropTargetId,
    canWrite,
  }), [activeFactory, dropTargetId, canWrite, groupFolds, toggleMachine, layout]);
  useLayoutEffect(() => {
    layout.commit(autoPositions(activeFactory, flow.nodes));
  }, [layout, activeFactory, flow.nodes]);
  const [nodes, setNodes] = useState<Node[]>(flow.nodes);
  const [edges, setEdges] = useState<Edge[]>(flow.edges);

  const clip=usePipeClipboard({factory:activeFactory,selectedIds:pipeIds,canWrite,editingRules:!!rules,samples:pipes,scope,requestResults:connection.requestResults,enabled:transport.enabled,sendRequest:connection.sendRequest,
    onPaste:({filter,transport,itemRules})=>{
      setEdgeFilter(filter);setTransport(transport);setRules(itemRules);setDraftVersion(v=>v+1);
      setSavedNotice('');setJsonError('');
    }});
  const selectedDetail = selectedPipe ? flow.edges.find(e => e.id === selectedPipeId)?.data : undefined;
  const itemRoute = selectedDetail?.unit === 'item' && (pipes[selectedPipeId]?.unit ?? 'item') === 'item';
  useLayoutEffect(()=>setTab('basic'),[selectedPipeId,scope]);
  const numberedRoute = useMemo(() => !!previewPipe && itemRoute &&
    isNumberedItemGroup(activeFactory.groups[previewPipe.from]) && isNumberedItemGroup(activeFactory.groups[previewPipe.to]),
    [activeFactory.groups, previewPipe, itemRoute]);
  const containerBlocked = !numberedRoute ? '按容器仅支持普通编号物品槽。'
    : dist.members.has(selectedPipeId) ? '分配组成员不能使用按容器模式。'
    : rules ? '使用按容器模式前，请先转为单物品。' : '';
  const settingsDirty=basePipe?.id===selectedPipeId&&(
    ruleKey(rules)!==ruleKey(basePipe.itemRules)||pipeNicknameDraft!==(basePipe.nickname??'')||
    edgeFilter!==(basePipe.filter??'')||JSON.stringify(transport)!==JSON.stringify(pipeDraft(basePipe)));
  const pipeDirty=settingsDirty||!!draftEnds;
  const protectPipe=pipeDirty;
  const orphaned=protectPipe&&!selectedPipe;
  const conflict=protectPipe&&(baseMembership!==membershipKey||savedPipeKey(basePipe)!==savedPipeKey(selectedPipe)||
    !!draftEnds&&(!activeFactory.groups[draftEnds.from]||!activeFactory.groups[draftEnds.to]));
  distributionOpen.current=!!dist.session||protectPipe;
  const selectedNodeId = selectedNodeIds.length === 1 ? selectedNodeIds[0] ?? "" : "";
  const selectedArea=work.areas.find(a=>a.id===selectedNodeId);
  const selectedMachine = selectedNodeId ? activeFactory.machines[selectedNodeId] : undefined;
  const machineView: MachineNodeData | undefined = selectedMachine ? nodes.find(n=>n.id===selectedNodeId)?.data : undefined;
  const selectedGroup = selectedNodeId ? activeFactory.groups[selectedNodeId] : undefined;
  const selectedNodeKind = selectedMachine ? "machine" : selectedGroup ? "group" : undefined;
  const selectedMachinePeriphs = machineView?.periphIds ?? [];

  const handleConfirmationResolved = useCallback((completed: ConfirmationState) => {
    setConfirmation(null);
    if (completed.kind === "machine-delete" || completed.kind === "group-delete" ||
        completed.kind === "group-merge" || completed.kind === "machine-merge") {
      setSelectedNodeIds([]);
    }
    setJsonError("");
  }, []);

  // The request/verification state machine is a production hook so a real
  // hook/App/fake-WebSocket test exercises the same wiring (AUD-01/AUD-03).
  useMachineMergeVerification({
    connection,
    confirmation,
    setConfirmation,
    onMergeResolved: handleConfirmationResolved,
  });

  const removal = useMemo(() => selectedGroup ? planGroupRemoval(activeFactory, selectedGroup.id) : null, [activeFactory, selectedGroup]);
  const mergeInto = removal?.kind === 'merge' ? (removal.targets.find(g => g.id === targetChoice) ?? removal.targets[0]) : undefined;
  const endpointLabels = useMemo(() => endpointNames(activeFactory), [activeFactory]);
  const relatedGroups = useMemo(()=>new Set(selectedMachine?.groups ?? (selectedGroup ? [selectedGroup.id] : [])),[selectedMachine,selectedGroup]);
  const related = useMemo(()=>relatedGroups.size?Object.values(activeFactory.pipes).filter(p => relatedGroups.has(p.from) || relatedGroups.has(p.to)):[],[relatedGroups,activeFactory.pipes]);
  const frames=useMemo(()=>limitDrags(expandFrames(nodes)),[nodes]);
  const projected=useMemo(()=>{
    const ids=new Set(selectedNodeIds);
    return frames.map(n=>{
      const position=gesture.preview?.get(n.id)??n.position;
      // CSS selection only. React Flow's native group drag would also move
      // unrelated selected children when the user starts a slot/container drag.
      const className=[n.className,ids.has(n.id)&&'selected',(n.id===located||dist.endpoints.has(n.id))&&'is-located'].filter(Boolean).join(' ');
      return {...n,position,selected:false,className,draggable:(!narrow || arranging) && n.draggable!==false && (!isLive || canWrite)};
    });
  },[frames,selectedNodeIds,gesture.preview,located,isLive,canWrite,dist.endpoints,narrow,arranging]);
  const machineIds=selectedNodeIds.filter(id=>!!activeFactory.machines[id]);

  const pickedPipes=useMemo(()=>new Set(pipeIds),[pipeIds]);
  const markedEdges = useMemo(() => edges.map(edge => {
    const selected = pickedPipes.has(edge.id)||dist.groupPipeIds.has(edge.id);
    const related = edge.id === located || relatedGroups.has(edge.source) || relatedGroups.has(edge.target);
    const ends=draftEnds?.id===edge.id?{source:draftEnds.from,target:draftEnds.to}:{};
    return { ...edge, ...ends, selected, className: (edge.className ?? '') + (selected ? ' is-active-pipe' : related ? ' is-located' : '') };
  }), [edges, located, pickedPipes, relatedGroups,dist.groupPipeIds,draftEnds]);
  // Changes in age, throughput and stock counts do not alter flow geometry.
  const issueIds=useMemo(()=>JSON.stringify(edges.filter(e=>isProblem(pipes[e.id],e.data?.missing)).map(e=>e.id)),[edges,pipes]);
  const issues=useMemo(()=>new Set<string>(JSON.parse(issueIds)),[issueIds]);
  const onRegionToggle=useCurrentAction(toggleRegion);
  const {nodes:visibleNodes,edges:visibleEdges}=useMemo(()=>projectRegions(projected,markedEdges,work.areas,{
    selectedId:selectedNodeId,dropId:dropTargetId,onToggle:onRegionToggle,issues,draggable:false,
  }),[projected,markedEdges,work.areas,selectedNodeId,issues,dropTargetId,onRegionToggle]);
  const focus=dragging?'':trace.focus;
  const wiring=useWiring(scope,pipeIds,useCurrentAction(choosePipes));
  const view=wiring.options.view;
  const wireValue=useMemo(()=>({...wiring,reconnecting:draftEnds?.id}),[wiring,draftEnds?.id]);
  const canvasMode=useMemo(()=>({display,tier:view==='拓扑'?'blocks' as const:tier,focus}),[display,tier,view,focus]);
  const openTag=useCurrentAction((id:string)=>openDistribution(id));
  const tagValue=useMemo(()=>({factory:activeFactory,members:dist.members,open:openTag}),[activeFactory,dist.members,openTag]);
  const traceTarget=view==='追踪'?(selectedPipeId||selectedNodeId||focus):focus;
  const shown=useHighlights(visibleNodes,visibleEdges,traceTarget,display,issues,wiring.options);
  const allowReconnect=view==='编辑' && canWrite && !pendingPipe && !conflict && !dist.session && !leavePipe && !confirmation &&
    !dragging && !pipeMonitor && (tier==='compact'||tier==='full') && !!previewPipe &&
    shown.lines.some(e=>e.id===previewPipe.id&&e.source===previewPipe.from&&e.target===previewPipe.to);
  function changeEnds(ends:Ends){
    if(!allowReconnect || !selectedPipe || selectedPipe.id!==ends.id)return;
    setRewire(ends.from===selectedPipe.from&&ends.to===selectedPipe.to?undefined:ends);
    setSavedNotice('');setJsonError('');wiring.open(undefined);
    setShowPanels(true);setMobileSide('right');
  }
  const memberNames=useMemo(()=>new Map(Object.values(activeFactory.pipes).map(p=>[p.id,pipeName(p)+' · '+(endpointLabels.get(p.from)??p.from)+' → '+(endpointLabels.get(p.to)??p.to)])),[activeFactory,endpointLabels]);
  const problemEdges=useMemo(()=>edges.filter(e=>issues.has(e.id)),[edges,issues]);
  const mapFaults=useMemo(()=>faultOwners(flow.nodes,flow.edges,issues),[flow,issues]);
  const inspectingObject=!!(selectedNodeKind||selectedArea||pipeIds.length||dist.session);
  useLayoutEffect(()=>{
    if(inspectingObject){setMobileSide('right');setShowPanels(true);}
    else setMobileSide(isLive?'closed':'left');
  },[isLive,inspectingObject,selectedNodeId,selectedPipeId,dist.session?.id]);
  const retained=workspace.scope===scope ? workspace.board : INITIAL_BOARD;
  const board=useMemo(()=>boardFor(visibleNodes,retained),[visibleNodes,retained]);
  useLayoutEffect(()=>{
    if(workspace.scope!==scope || retained!==board) setWorkspace({scope,board:scope?board:INITIAL_BOARD});
  },[scope,workspace.scope,retained,board]);
  // Only a real pan may add blank workspace. Fitting or zooming out must not
  // grow the board and move the target of the next fit.
  const panWorkspace=useCallback((event:MouseEvent|TouchEvent,view:{x:number;y:number;zoom:number})=>{
    const el=canvas.current;
    if(!scope || !el || !event || !['mousemove','pointermove','touchmove'].includes(event.type))return;
    if('touches' in event && event.touches.length!==1)return;
    const {x,y,zoom}=view;
    const next=growBoard(board,{x:(el.clientWidth/2-x)/zoom,y:(el.clientHeight/2-y)/zoom,width:0,height:0});
    if(next!==board)setWorkspace({scope,board:next});
  },[board,scope]);
  const lastFactory = useRef(activeFactory);
  useEffect(() => {
    const changed = lastFactory.current !== activeFactory;
    lastFactory.current = activeFactory;
    setNodes(current => {
      const previous = new Map(current.map(node => [node.id, node]));
      return flow.nodes.map(node => {
        const old = previous.get(node.id);
        const sameSize = old && old.style?.width === node.style?.width && old.style?.height === node.style?.height;
        const local = !changed && old && (!isLive || old.dragging || waiting);
        const projected = local ? {...node,position:old.position} : node;
        const display = local && node.type === 'machine' && !sameSize
          ? fitOpenedMachine(projected) : projected;
        return { ...display, ...(sameSize ? {width:old.width,height:old.height} : {}), selected: node.id === selectedNodeId };
      });
    });
    setEdges(flow.edges);
    // A resync may remove the selected pipe. Keep its draft available until the user releases it.
    if(!protectPipe&&!pendingPipe)setPipeIds(ids=>ids.some(id=>!activeFactory.pipes[id])?ids.filter(id=>!!activeFactory.pipes[id]):ids);
    setSelectedNodeIds(ids=>{
      const keep=ids.filter(id=>activeFactory.groups[id]||activeFactory.machines[id]||work.areas.some(a=>a.id===id));
      return keep.length===ids.length?ids:keep;
    });
  }, [flow, activeFactory, selectedNodeId, selectedPipeId, isLive, waiting]);

  useEffect(()=>{
    setLeavePipe(undefined);setPendingPipe(undefined);
    setLocated(''); setTargetChoice(''); setSelectedNodeIds([]); setSelectedPipeId('');
  },[scope]);
  useEffect(() => {
    pendingFocus.current = null;
    setPickOnce(false);
    if (!isLive || !connection.factory) return;
    // Fit only after React Flow has replaced the offline sample and measured
    // the full live graph. A fixed delay can leave large workshops off-screen.
    const expected=projectRegions(flow.nodes,flow.edges,work.areas).nodes;
    const ids=new Set(expected.map(node=>node.id));
    let task=0, attempts=0;
    const fit=()=>{
      const current=getNodes();
      if((current.length!==ids.size || current.some(n=>!ids.has(n.id)||!n.width || !n.height)) && ++attempts<80){
        task=requestAnimationFrame(fit);return;
      }
      const saved=restoreView();
      if(saved){goToView(saved);return;}
      // The nine-machine fixture is taller than a workshop. Fit it inside the
      // usable canvas, reserving the existing inspector rails and footer.
      if((distributionLab || (preview && !atlas && window.innerWidth>=930)) && canvas.current){
        const boxes=current.filter(n=>!n.parentId).map(rectangle);
        const left=Math.min(...boxes.map(b=>b.x)),right=Math.max(...boxes.map(b=>b.x+b.width));
        const top=Math.min(...boxes.map(b=>b.y))-32,bottom=Math.max(...boxes.map(b=>b.y+b.height));
        const {clientWidth:w,clientHeight:h}=canvas.current;
        const multiLab=Object.values(activeFactory.pipes).some(p=>p.itemRules);
        // The A route can bend to the left of the source: allow for the tag as well as the node.
        const rail=showPanels?Math.min(290,Math.max(240,w*.2))+(multiLab?68:28):20;
        const rightRail=preview?Math.min(rail,165):showPanels&&multiLab?430:rail;
        const zoom=Math.min(1.1,(w-rail-rightRail)/(right-left),(h-150)/(bottom-top));
        if(zoom>MIN_ZOOM && Number.isFinite(zoom)){
          setCenter((left+right)/2+(rightRail-rail)/(2*zoom),(top+bottom)/2-14/zoom,{zoom});return;
        }
      }
      const el=canvas.current;
      if(!el)return;
      const view=fittedView(current,el.clientWidth,el.clientHeight,showPanels);
      if(view)setCenter(view.x,view.y,{zoom:view.zoom});
    };
    task=requestAnimationFrame(()=>{task=requestAnimationFrame(fit);});
    return ()=>cancelAnimationFrame(task);
  }, [isLive, scope, !!connection.factory]);

  function leaveInspector(next:()=>void){
    if(pendingPipe)return;
    if(protectPipe){setLeavePipe({accept:()=>{setLeavePipe(undefined);next();}});return;}
    dist.leave(next);
  }
  function clearSelection(){leaveInspector(clearObjects);}
  function clearObjects(){
    setLocated('');setMobileSide('closed');setSelectedNodeIds([]);setSelectedPipeId('');setTargetChoice('');setJsonError('');
  }
  function selectNodes(ids:string[]){leaveInspector(()=>{clearObjects();setSelectedNodeIds(ids);});}
  function selectRegion(id:string){selectNodes([id]);setShowPanels(true);}
  function toggleRegion(id:string){
    const area=work.areas.find(a=>a.id===id);if(!area)return;
    work.change(id,{folded:!area.folded});selectNodes([id]);
  }
  function createRegion(){
    if(machineIds.length<2)return;
    selectRegion(work.create(machineIds));
  }
  function rects(ids:string[]){
    const picked=new Set(ids);
    return frames.filter(n=>n.type==='machine'&&picked.has(n.id)).map(n=>({id:n.id,...rectangle(n)}));
  }
  // Only zoom out when the committed layout would be clipped by a panel,
  // the multi toolbar or the viewport. Ordinary drags never move the camera.
  function revealMachines(ids:string[],list:Node[],inspectorWidth=0){
    const picked=new Set(ids), boxes=list.filter(n=>n.type==='machine' && picked.has(n.id)).map(rectangle);
    if(!boxes.length || !canvas.current)return;
    const left=Math.min(...boxes.map(b=>b.x))-24, right=Math.max(...boxes.map(b=>b.x+b.width))+24;
    const top=Math.min(...boxes.map(b=>b.y))-60, bottom=Math.max(...boxes.map(b=>b.y+b.height))+24;
    const view=canvas.current.getBoundingClientRect();
    const side=(showPanels||inspectorWidth) && view.width>1000?Math.min(Math.max(318,inspectorWidth),view.width*.34):24;
    const margin=Math.min(155,view.height*.25);
    const a=screenToFlowPosition({x:view.left+side,y:view.top+margin});
    const b=screenToFlowPosition({x:view.right-side,y:view.bottom-58});
    if(left>=a.x && right<=b.x && top>=a.y && bottom<=b.y)return;
    const zoom=Math.max(MIN_ZOOM,Math.min(getZoom(),(view.width-side*2)/(right-left),(view.height-margin-58)/(bottom-top)));
    setCenter((left+right)/2,(top+bottom)/2-(margin-58)/(2*zoom),{zoom,duration:140});
  }
  useEffect(()=>{
    const pending=pendingView.current;
    if(!pending)return;
    if(pending.scope!==scope || !isLive || connection.stale){pendingView.current=null;return;}
    const result=connection.requestResults[pending.reqId];
    if(!result)return;
    pendingView.current=null;
    if(result.ok)revealMachines(pending.ids,flow.nodes);
  },[scope,isLive,connection.stale,connection.requestResults,flow]);
  function saveLayout(positions:Map<string,{x:number;y:number}>,reveal=false){
    if(!canWrite)return;
    try{
      if(!positions.size)throw new Error('画板空间不足，请减少选择或调整布局。');
      const batch=layoutBatch(frames,positions);
      setJsonError('');
      if(batch){
        const reqId=connection.sendRequest(batch);
        if(reveal)pendingView.current={scope,reqId,ids:[...positions.keys()]};
      }else if(reveal)revealMachines([...positions.keys()],frames);
    }catch(e){setJsonError(e instanceof Error?e.message:'无法保存布局');}
  }
  function arrange(action:LayoutAction){
    const selected=new Set(machineIds);
    const obstacles=frames.filter(n=>n.type==='machine'&&!selected.has(n.id)).map(n=>({id:n.id,...rectangle(n)}));
    const gap=work.areas.some(a=>a.members.some(id=>selected.has(id)))?88:40;
    saveLayout(layoutMachines(rects(machineIds),action,{snap,obstacles,gap}),true);
  }
  function captureCanvas(e:ReactMouseEvent){
    if(e.button!==0 || dragging || !(e.target instanceof Element))return;
    const el=e.target;
    if(el.classList.contains('react-flow__pane') && e.altKey && !e.ctrlKey && !pickOnce && pipeHit.current){
      const hit=pipeHit.current;
      gesture.start(e,{
        pipeCount:box=>hit(box,pipeIds).length,
        box:box=>{
          const ids=hit(box,pipeIds);
          if(ids.length===pipeIds.length)return;
          wiring.open(undefined);choosePipes(ids);
        },
      });return;
    }
    if(el.classList.contains('react-flow__pane') && (e.ctrlKey || pickOnce)){
      setPickOnce(false);
      gesture.start(e,{box:box=>selectNodes(machinesInBox(visibleNodes,box,machineIds))});return;
    }
    if(el.closest('button,.react-flow__handle,input,select,textarea,.machine-part'))return;
    const wrapper=el.closest<HTMLElement>('.react-flow__node');
    const id=wrapper?.dataset.id;if(!id)return;
    if(e.ctrlKey || pickOnce){e.stopPropagation();return;}
    const area=work.areas.find(a=>a.id===id);
    if(area&&!el.closest('.region-titlebar'))return;
    const ids=area?.members??(machineIds.length>1 && machineIds.includes(id)?machineIds:[]);
    if(!ids.length || !canWrite)return;
    const boxes=rects(ids);
    const picked=machineScene(visibleNodes,visibleEdges,ids);
    gesture.start(e,{preview:(delta,free)=>{
      if(!picked)return moveMachines(boxes,delta,{snap:!free});
      const result=machineLanding(picked,delta,getZoom(),free);
      setLanding(result);
      return moveMachines(boxes,{x:result.box.x-result.original.x,y:result.box.y-result.original.y});
    },commit:saveLayout,finish:()=>setLanding(undefined)});
  }
  // React Flow passes click handlers to every node and edge. Their identity must
  // stay stable across drag frames, while actions see the latest selection.
  const onNodeClick=useCurrentAction(nodeClick);
  const onEdgeClick=useCurrentAction(edgeClick);
  const onNodesChange=useCallback((changes:NodeChange[])=>{
    const next=changes.filter(c=>c.type!=='select');
    if(next.length)setNodes(current=>applyNodeChanges(next,current));
  },[]);
  function nodeClick(e:ReactMouseEvent,n:Node){
    if(work.areas.some(a=>a.id===n.id)){selectRegion(n.id);return;}
    const id=n.parentId??n.id;
    if((e.ctrlKey || pickOnce) && activeFactory.machines[id]){
      setPickOnce(false);selectNodes(toggleId(machineIds,id));
    }
    else selectNodes([n.id]);
  }
  function choosePipes(ids:string[]){
    if(ids.length===1&&ids[0]===selectedPipeId&&protectPipe)return;
    leaveInspector(()=>{
      clearObjects();
      if(ids.length===1)selectPipe(ids[0]!);else setPipeIds(ids);
    });
  }
  function edgeClick(e:ReactMouseEvent,edge:Edge){
    choosePipes(e.ctrlKey?toggleId(pipeIds,edge.id):[edge.id]);
  }
  function startDistribution(d:Distribution){
    clearObjects();setShowPanels(true);dist.open('dist:'+crypto.randomUUID(),d,true);
  }
  function openDistribution(id:string,stats=false){
    const d=activeFactory.distributions?.[id];if(!d)return;
    if(dist.session?.id===id){setShowPanels(true);dist.setMonitor(stats);return;}
    if(protectPipe){setJsonError('请先保存或放弃管道草稿。');return;}
    if((selectedPipe && (pipeNicknameDraft!==(selectedPipe.nickname??'') || edgeFilter!==(selectedPipe.filter??'') ||
        JSON.stringify(transport)!==JSON.stringify(pipeDraft(selectedPipe)))) || clip.changed ||
        nicknameDraft!==(selectedMachine?.nickname??selectedGroup?.nickname??'')){
      setJsonError('请先保存或放弃检视面板的草稿。');return;
    }
    dist.leave(()=>{
      const ids=new Set(d.members.flatMap(m=>{const p=activeFactory.pipes[m.pipeId];return p?[p.from,p.to]:[];}));
      const owners=frames.filter(n=>ids.has(n.id)).map(n=>n.parentId??n.id);
      if(work.areas.some(a=>a.folded&&a.members.some(m=>owners.includes(m))))
        work.save(work.areas.map(a=>a.members.some(m=>owners.includes(m))?{...a,folded:false}:a));
      clearObjects();setShowPanels(true);dist.open(id,d,false,stats);
      revealMachines(owners,frames,414);
    });
  }
  useEffect(()=>{
    function key(event:KeyboardEvent){
      if(event.defaultPrevented||document.querySelector('[aria-modal="true"]')||event.isComposing||event.altKey||event.metaKey||dragging)return;
      if((event.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable]'))return;
      if(event.key==='Escape'){if(pickOnce){setPickOnce(false);return;}if(dist.list)dist.setList(false);else clearSelection();return;}
      if(!event.ctrlKey)return;
      if(!pipeMonitor && pipeIds.length && ['c','v'].includes(event.key.toLowerCase())){
        event.preventDefault();if(!event.repeat){if(event.key.toLowerCase()==='c')clip.copy();else clip.paste();}return;
      }
      if(event.key.toLowerCase()==='a'){
        event.preventDefault();selectNodes(visibleNodes.filter(n=>n.type==='machine').map(n=>n.id));
      }
    }
    window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);
  });

  function viewportCenter() {
    const rect = canvas.current!.getBoundingClientRect();
    return screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  }
  function focusObject(id: string, list = nodes, created = false) {
    const pipe = activeFactory.pipes[id];
    const resolve = (key:string) => list.find(n=>n.id===key);
    const node = resolve(pipe?.from ?? id);
    if (!node) return;
    const a = centerOf(node, list);
    const other = pipe && resolve(pipe.to);
    const b = other ? centerOf(other, list) : a;
    const zoom = created ? getZoom() : Math.min(1.15, Math.max(MIN_ZOOM, (window.innerWidth - (showPanels && window.innerWidth>929 ? 620 : 60)) / (Math.abs(b.x-a.x)+300)), (window.innerHeight-120)/(Math.abs(b.y-a.y)+190));
    setCenter((a.x+b.x)/2, (a.y+b.y)/2, { zoom: Math.max(MIN_ZOOM,zoom), duration: created ? 0 : 180 });
    setLocated(pipe ? id : node.id);
    if (window.innerWidth <= 929) setMobileSide('closed');
  }
  function locate(hit: Hit) {
    if (dragging) return;
    if(hit.kind==='分配组'){openDistribution(hit.id);return;}
    if(dist.session){dist.leave(()=>{clearObjects();locateObject(hit);});return;}
    locateObject(hit);
  }
  function locateObject(hit:Hit){
    if(hit.kind==='区域'){
      const n=visibleNodes.find(n=>n.id===hit.id);
      if(n){const box=n.data.folded?rectangle(n):n.data.bounds??rectangle(n);
        const zoom=Math.max(MIN_ZOOM,Math.min(1.15,(window.innerWidth-100)/box.width,(window.innerHeight-200)/box.height));
        setCenter(box.x+box.width/2,box.y+box.height/2,{zoom,duration:180});}
      selectRegion(hit.id);return;
    }
    const related=activeFactory.pipes[hit.id];
    const targets=related?[related.from,related.to]:[hit.id];
    const parents=nodes.filter(n=>targets.includes(n.id)).map(n=>n.parentId??n.id);
    if(work.areas.some(a=>a.folded&&a.members.some(id=>parents.includes(id))))
      work.save(work.areas.map(a=>a.members.some(id=>parents.includes(id))?{...a,folded:false}:a));
    focusObject(hit.id);
    // A search must not discard unsaved inspector drafts.
    if (protectPipe || nicknameDraft !== (selectedMachine?.nickname ?? selectedGroup?.nickname ?? '') ||
        (selectedPipe && (pipeNicknameDraft !== (selectedPipe.nickname ?? '') || edgeFilter !== (selectedPipe.filter ?? '') ||
          JSON.stringify(transport) !== JSON.stringify(pipeDraft(selectedPipe))))) return;
    if (hit.kind === '管道') selectPipe(hit.id);
    else { setSelectedNodeIds([hit.id]); setSelectedPipeId(''); setTargetChoice(''); }
  }
  function selectPipe(id: string) {
    clip.resetDraft();
    setSelectedPipeId(id); setSelectedNodeIds([]);
    resetPipe(activeFactory.pipes[id]);
  }
  useEffect(() => {
    const intent = pendingFocus.current;
    if (!intent) return;
    const result = connection.requestResults[intent.reqId];
    if (!result) return;
    if (!result.ok) { pendingFocus.current = null; return; }
    const group = intent.peripheral ? Object.values(activeFactory.groups).find(g => g.slots.some(s => s.periphId === intent.id)) : activeFactory.groups[intent.id];
    const groupId = group?.id ?? intent.id;
    const target = flow.nodes.find(n=>n.id===groupId)?.id;
    if (!target) return;
    pendingFocus.current = null;
    if(protectPipe)return;
    focusObject(target, flow.nodes, true);
    setSelectedNodeIds([target]); setSelectedPipeId(''); setTargetChoice('');
  }, [connection.requestResults, activeFactory, flow]);

  useEffect(() => {
    setNicknameDraft(selectedMachine?.nickname ?? selectedGroup?.nickname ?? "");
  }, [selectedNodeId, selectedMachine?.nickname, selectedGroup?.nickname]);

  useEffect(()=>{
    if(!protectPipe)return;
    const guard=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',guard);
    return ()=>window.removeEventListener('beforeunload',guard);
  },[protectPipe]);
  function resetPipe(pipe?:Pipe){
    setBaseMembership(membershipKey);setRewire(undefined);setBasePipe(pipe);setRules(pipe?.itemRules);setTransport(pipeDraft(pipe));
    setPipeNicknameDraft(pipe?.nickname??'');setEdgeFilter(pipe?.filter??'');
    setDraftVersion(v=>v+1);setSavedNotice('');setJsonError('');
  }
  useLayoutEffect(()=>{
    resetPipe(selectedPipe);
  },[scope,selectedPipeId]);
  // Do not use snapshot identity: coordinate diffs and resync can replace all records.
  const pipeKey=savedPipeKey(selectedPipe);
  useEffect(()=>{
    if(!protectPipe&&!pendingPipe&&(savedPipeKey(basePipe)!==pipeKey||baseMembership!==membershipKey))resetPipe(selectedPipe);
  },[pipeKey,membershipKey,protectPipe,pendingPipe]);
  const pipeReply=pendingPipe&&connection.requestResults[pendingPipe.req];
  useEffect(()=>{
    if(!pendingPipe||!pipeReply)return;
    setPendingPipe(undefined);
    if(pendingPipe.id!==selectedPipeId)return;
    if(!pipeReply.ok){setJsonError(pipeReply.timedOut||pipeReply.aborted?'结果未知，请重新同步并核对配置。':pipeReply.message||'保存失败，已保留草稿。');return;}
    if(pendingPipe.ends){
      if(!selectedPipe||selectedPipe.from!==pendingPipe.ends.from||selectedPipe.to!==pendingPipe.ends.to){
        setJsonError('回执端点与改接请求不符，请重新同步并核对。');return;
      }
      if(wiring.lines.has(selectedPipe.id))wiring.update(selectedPipe.id);
    }
    resetPipe(selectedPipe);clip.resetDraft();setSavedNotice(pendingPipe.ends?'管道已改接':'管道设置已保存');
  },[pipeReply,pendingPipe]);
  useEffect(()=>{
    if(!savedNotice)return;
    const timer=window.setTimeout(()=>setSavedNotice(''),3600);return ()=>window.clearTimeout(timer);
  },[savedNotice]);

  /**
   * Peripherals referenced by a container that no longer exists are offered
   * again in 可用外设. The detection runs on authoritative Factory updates only,
   * so a rejected delete never releases anything.
   */
  useEffect(() => {
    if (!isLive) {
      knownPeriphsRef.current = new Set();
      setReleasedPeriphs([]);
      return;
    }
    const current = getFactoryPeriphIds(activeFactory);
    const released = findReleasedPeriphs(knownPeriphsRef.current, activeFactory);
    // PeriphDel clears the missing flag and slots in the same update. Only
    // previously present peripherals can become newly available on deletion.
    knownPeriphsRef.current = new Set([...current].filter(id => !activeFactory.missing[id]));
    setReleasedPeriphs(previous => [
      ...new Set([...previous.filter(periphId => !current.has(periphId) && !activeFactory.missing[periphId]), ...released]),
    ]);
  }, [activeFactory, isLive, connection.sessionCode]);

  const missingPeriphs = Object.keys(activeFactory.missing).filter(id => activeFactory.missing[id]);
  const availablePeriphs = useMemo(() => {
    const represented = getFactoryPeriphIds(activeFactory);
    const ids = new Set<string>([...Object.keys(activeFactory.available).filter(id => activeFactory.available[id]), ...releasedPeriphs]);
    return [...ids].filter(periphId => !represented.has(periphId) && !activeFactory.missing[periphId]);
  }, [activeFactory, releasedPeriphs]);



  function resyncFactory() {
    if (!canResync || connection.syncing) return;
    try {
      connection.sendRequest({ type: "FactoryGet" });
      setJsonError("");
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "重新同步失败");
    }
  }

  function saveSelectedNickname() {
    if (!canWrite || !selectedNodeKind || !selectedNodeId) return;
    const nickname = normalizeNickname(nicknameDraft);
    const nicknameProblem = nicknameError(nickname);
    if (nicknameProblem) {
      setJsonError(nicknameProblem);
      return;
    }
    try {
      connection.sendRequest(buildNicknameEdit(activeFactory, selectedNodeKind, selectedNodeId, nickname));
      setJsonError("");
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "名称更新失败");
    }
  }

  function submitSplit(batch: ReturnType<typeof buildGroupSplit>) {
    const add = batch.requests.find(r => r.type === 'GroupAdd');
    if (!add || add.type !== 'GroupAdd') throw new Error('未找到新容器。');
    const parent=nodes.find(n=>n.id===add.machineId);
    if (!parent) throw new Error('找不到来源机器。');
    const size=groupNodeSize(add.group.slots.length,false);
    if (parent.position.x+(add.group.x??0)+size.width+FRAME_X>LIMIT || parent.position.y+(add.group.y??0)+size.height+FRAME_BOTTOM>LIMIT) {
      throw new Error('已到画板上限，请把来源机器向内移动后再拆分。');
    }
    pendingFocus.current = { reqId: connection.sendRequest(batch), id: add.group.id, peripheral: false };
  }

  // Only a cascade needs confirmation. Bind its request to the displayed snapshot.
  function requestDeletion(kind:'machine-delete'|'group-delete'|'peripheral-delete',id:string,request:EditorRequest){
    const warning=deletionWarning(activeFactory,kind,id,endpointLabels);
    const action:ConfirmationState={kind,title:'删除',summary:'',details:[],confirmLabel:'',
      ...(kind==='peripheral-delete'?{periphId:id}:{sourceId:id})};
    if(warning)setPendingDelete({scope,factory:activeFactory,action,request,warning});
    else submitAction(action,request);
  }
  function acceptDeletion(){
    if(!pendingDelete||deleteChanged||!canWrite)return;
    setPendingDelete(undefined);
    try{submitAction(pendingDelete.action,pendingDelete.request);}
    catch(error){setJsonError(error instanceof Error?error.message:'删除失败');}
  }

  function submitAction(current: ConfirmationState, request: EditorRequest) {
    if (!canWrite) return;
    const beforeFactory = cloneFactory(activeFactory);
    const reqId = connection.sendRequest(request);
    setConfirmation({ ...current, reqId, submitting: true,
      beforeFactory: current.kind === 'machine-merge' ? beforeFactory : undefined,
      mergeRequest: current.kind === 'machine-merge' && current.sourceId && current.targetId
        ? { sourceMachineId: current.sourceId, targetMachineId: current.targetId } : undefined });
    setJsonError('');
  }
  function mergeMachines(sourceId: string, targetId: string) {
    try {
      const preview = machineMergePreview(activeFactory, sourceId, targetId);
      submitAction({ kind: 'machine-merge', title:'合并机器', confirmLabel:'', sourceId, targetId, ...preview },
        { type: 'MachineMerge', reqId: '', sourceMachineId: sourceId, targetMachineId: targetId });
    } catch (error) { setJsonError(error instanceof Error ? error.message : '机器合并失败'); }
  }
  function deleteSelectedNode() {
    if (!canWrite || !selectedNodeId) return;
    try {
      if (selectedMachine) requestDeletion('machine-delete',selectedNodeId,buildMachineDelete(activeFactory, selectedNodeId));
      else if (removal?.kind === 'empty') requestDeletion('group-delete',selectedNodeId,buildGroupDelete(selectedNodeId));
      else if (removal?.kind === 'merge' && mergeInto) mergeContainerInto(selectedNodeId, mergeInto.id);
      else setJsonError(removal?.kind === 'blocked' ? removal.reason : '容器或目标已变化。');
    } catch (error) { setJsonError(error instanceof Error ? error.message : '删除失败'); }
  }
  function addAvailablePeripheral(periphId: string) {
    if (!canWrite) return;
    try {
      const center = viewportCenter();
      // Slot counts are unknown before PeriphAdd. Refine the view, never send a second write.
      const reqId = connection.sendRequest(buildPeripheralAdd(periphId, boundedPosition(machinePosition(center, nodes), NEW_MACHINE_WIDTH, NEW_MACHINE_HEIGHT)));
      pendingFocus.current = {reqId, id:periphId, peripheral:true};
      setJsonError('');
    } catch (error) { setJsonError(error instanceof Error ? error.message : '添加外设失败'); }
  }
  function removeMissingPeripheral(periphId: string) {
    if (!canWrite || !activeFactory.missing[periphId]) return;
    try {
      requestDeletion('peripheral-delete',periphId,buildPeripheralDelete(periphId));
    } catch (error) { setJsonError(error instanceof Error ? error.message : '移除外设失败'); }
  }

  function exportConfig() {
    const documentV2 = encodeFactory(activeFactory);
    const blob = new Blob([JSON.stringify(documentV2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "factory-v2.json";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function connectNodes(connectionLine: Connection) {
    if (!canWrite || !connectionLine.source || !connectionLine.target) return;
    if (!activeFactory.groups[connectionLine.source] || !activeFactory.groups[connectionLine.target]) {
      setJsonError("Pipe 只能连接两个 Group，不能连接 Machine。");
      return;
    }
    if (!canConnectGroups(activeFactory, connectionLine.source, connectionLine.target)) {
      setJsonError("不能连接 Item Group 与 Fluid Group；两端类型必须一致。");
      return;
    }
    try {
      connection.sendRequest({
        type: "PipeAdd",
        pipe: { id: crypto.randomUUID(), from: connectionLine.source, to: connectionLine.target, filter: "", enabled: false },
      });
      setJsonError("");
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "PipeAdd 发送失败");
    }
  }

  function deleteEdges(deleted: Edge[]) {
    if (!canWrite || deleted.length !== 1 || !selectedPipeId || deleted[0]?.id!==selectedPipeId) return;
    try {
      if(!confirmMemberDelete(selectedPipeId))return;
      connection.sendRequest(buildPipeDeleteBatch(deleted.map(edge => edge.id)));
      if (selectedPipeId && deleted.some(edge => edge.id === selectedPipeId)) {
        setSelectedPipeId("");
        setEdgeFilter("");
        setPipeNicknameDraft("");
      }
      setJsonError("");
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "PipeDel 发送失败");
    }
  }

  function persistNodePosition(node: Node) {
    if (!canWrite) return;
    try {
      if (node.type === "machine") {
        connection.sendRequest({ type: "MachineEdit", machineId: node.id, edits: { x: node.position.x, y: node.position.y } });
      } else if (node.type === "group") {
        connection.sendRequest({ type: "GroupEdit", groupId: node.id, edits: { x: node.position.x, y: node.position.y } });
      }
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "位置更新发送失败");
    }
  }

  function mergeContainerInto(sourceId: string, targetId: string) {
    if (!canWrite || pendingGroupMerge) return;
    const check = canMergeGroups(activeFactory, sourceId, targetId);
    if (!check.ok) { setJsonError(check.reason); return; }
    const warning = groupMergeWarning(activeFactory, sourceId, targetId);
    if (warning) setPendingGroupMerge({ sourceId, targetId, factory: activeFactory, scope, warning });
    else submitGroupMerge(sourceId, targetId);
  }

  function submitGroupMerge(sourceId: string, targetId: string) {
    if (!canWrite || mergeChanged) return;
    setPendingGroupMerge(undefined);
    try {
      submitAction({ kind:'group-merge', title:'合并容器', summary:'', details:[], confirmLabel:'', sourceId, targetId },
        buildGroupMerge(activeFactory, sourceId, targetId));
    } catch (error) { setJsonError(error instanceof Error ? error.message : '容器合并失败'); }
  }

  /** A machine merge needs both machines to exist and the source to own groups. */
  function canMergeMachines(sourceId: string, targetId: string): boolean {
    if (sourceId === targetId || !sameRegion(work.areas,sourceId,targetId)) return false;
    const source = activeFactory.machines[sourceId];
    const target = activeFactory.machines[targetId];
    if (!source || !target) return false;
    return source.groups.some(groupId => Boolean(activeFactory.groups[groupId]));
  }

  /**
   * Resolve the merge target for a pointer position. Shared by the drag handler
   * (highlight) and the stop handler (decision) so the highlight can never
   * disagree with the request that is actually sent.
   */
  function resolveDropTarget(node: Node, clientX: number, clientY: number): string | null {
    if (!canWrite || (node.type !== "group" && node.type !== "machine")) return null;
    const point = screenToFlowPosition({ x: clientX, y: clientY });
    if(node.type==='machine'){
      const incoming=incomingRegion(visibleNodes,node.id,point);
      if(incoming)return incoming.id;
    }
    const hits = getIntersectingNodes({ x: point.x, y: point.y, width: DROP_BOX_WIDTH, height: DROP_BOX_HEIGHT });
    const compatible = hits.filter(candidate => {
      if (candidate.id === node.id || candidate.type !== node.type) return false;
      return node.type === "group"
        ? canMergeGroups(activeFactory, node.id, candidate.id).ok
        : canMergeMachines(node.id, candidate.id);
    });
    if (compatible.length === 0) return null;
    // Several overlapping cards are normal while zoomed out; pick by distance so
    // the choice never depends on the order React Flow returns nodes in.
    return compatible.reduce((best, candidate) =>
      nodeDistance(candidate, point.x, point.y) < nodeDistance(best, point.x, point.y) ? candidate : best).id;
  }

  function handleNodeDrag(event: ReactMouseEvent, node: Node) {
    const resolved = resolveDropTarget(node, event.clientX, event.clientY);
    if(scene.current)setLanding(resolved?undefined:machineLanding(scene.current,{
      x:node.position.x-scene.current.original.x,y:node.position.y-scene.current.original.y,
    },getZoom(),event.altKey));
    if (dropTargetRef.current !== resolved) {
      dropTargetRef.current = resolved;
      setDropTargetId(resolved);
    }
  }

  function handleNodeDragStart(_: ReactMouseEvent, node: Node) {
    setDragging(node.id); setLocated('');
    const initial=visibleNodes.find(n=>n.id===node.id)?.position??node.position;
    dragStartPositionsRef.current.set(node.id,{...initial});
    scene.current=node.type==='machine'?machineScene(visibleNodes,visibleEdges,[node.id]):undefined;
  }

  function handleNodeDragStop(event: ReactMouseEvent, node: Node) {
    setDragging('');
    const snapshot=scene.current;scene.current=undefined;setLanding(undefined);
    // A viewport pan or a late pointer move can invalidate the last highlight.
    // Resolve at release; never merge with a previously hovered machine.
    const targetId = resolveDropTarget(node, event.clientX, event.clientY);
    dropTargetRef.current = null;
    setDropTargetId(null);
    const originalPosition = dragStartPositionsRef.current.get(node.id);
    dragStartPositionsRef.current.delete(node.id);
    // React Flow also fires drag-stop for a click. Never interpret a stationary
    // pointer as a move or a merge, even when another frame is underneath.
    if (originalPosition && Math.hypot(node.position.x - originalPosition.x, node.position.y - originalPosition.y) < 0.001) return;
    if (node.type === "machine" && targetId && node.id !== targetId) {
      // Restore the drag preview; only the server response changes the factory.
      if (originalPosition) {
        setNodes(current => current.map(item => item.id === node.id ? { ...item, position: originalPosition } : item));
      }
      const area=work.areas.find(a=>a.id===targetId);
      if(area){
        const edits=joinPosition(rectangle(node),node.id,area,frames,snap&&!event.altKey);
        if(!edits){setJsonError('区域周围没有可用空位，请先腾出空间。');return;}
        try{
          const reqId=connection.sendRequest({type:'MachineEdit',machineId:node.id,edits});
          joining.current={scope,reqId,machine:node.id,area:area.id};
          setJsonError('');
        }catch(error){setJsonError(error instanceof Error?error.message:'加入区域失败。');}
        return;
      }
      mergeMachines(node.id, targetId);
      return;
    }
    if (node.type === "group" && targetId && node.id !== targetId) {
      // A rejected merge must not leave a speculative position.
      if (originalPosition) {
        setNodes(current => current.map(item => item.id === node.id ? { ...item, position: originalPosition } : item));
      }
      mergeContainerInto(node.id, targetId);
      return;
    }
    if (node.type !== 'machine' && node.type !== 'group') return;
    // Snap on release, never quantize the pointer or the merge hit test.
    const {width,height} = rectangle(node);
    const grid=snapshot?machineLanding(snapshot,{
      x:node.position.x-snapshot.original.x,y:node.position.y-snapshot.original.y,
    },getZoom(),event.altKey).box:event.altKey?node.position:
      {x:Math.round(node.position.x/GRID)*GRID, y:Math.round(node.position.y/GRID)*GRID};
    const extent = node.parentId && frames.find(n=>n.id===node.id)?.extent;
    const position = Array.isArray(extent) ? {
      x:Math.max(extent[0][0],Math.min(grid.x,extent[1][0])),
      y:Math.max(extent[0][1],Math.min(grid.y,extent[1][1])),
    } : boundedPosition(grid,width,height);
    setNodes(current=>current.map(item=>item.id===node.id ? {...item,position,dragging:false} : item));
    if (position.x!==originalPosition?.x || position.y!==originalPosition?.y) persistNodePosition({...node,position});
  }

  // Resolve the visible DOM target at release. An invalid card drop must never
  // fall through to the machine underneath and silently create a new group.
  function handleCanvasDrop(event: ReactDragEvent<HTMLDivElement>) {
    const part = event.dataTransfer.getData(PART_DRAG_TYPE);
    if (part) {
      event.preventDefault();
      if (!canWrite || (event.target as Element).closest('.react-flow__panel')) return;
      try {
        const { machineId, periphId } = JSON.parse(part);
        if (typeof machineId !== 'string' || typeof periphId !== 'string') throw new Error('外设标签无效。');
        const point = screenToFlowPosition({ x: event.clientX, y: event.clientY });
        if (frames.some(node => {
          if (node.parentId) return false;
          const r = rectangle(node);
          return point.x >= r.x && point.x <= r.x+r.width && point.y >= r.y && point.y <= r.y+r.height;
        })) { setJsonError('请把外设标签拖到机器框外的空白画布。'); return; }
        const batch = buildMachineDetach(activeFactory, machineId, periphId, point);
        const created = placeDetached(batch, point, frames);
        connection.sendRequest(batch);
        setLocated(created);
        if(!protectPipe){setSelectedNodeIds([]); setSelectedPipeId(''); setJsonError('');}
      } catch (error) { setJsonError(error instanceof Error ? error.message : '拆出外设失败。'); }
      return;
    }
    const raw = event.dataTransfer.getData(SLOT_DRAG_TYPE);
    if (!raw) return;
    event.preventDefault();
    if (!canWrite || !event.isTrusted) { slotDrag.cancel(); return; }
    try {
      const { machineId, group, slots } = slotDrag.take(raw, activeFactory);
      const target = (event.target as Element).closest<HTMLElement>('.react-flow__node');
      const targetId = target?.dataset.id;
      if (!target || !targetId || targetId === group.id) return;
      if (target.classList.contains('react-flow__node-group')) {
        connection.sendRequest(buildSlotTransfer(activeFactory, group.id, targetId, slots));
      } else {
        const machine = visibleNodes.find(n => n.id === targetId && n.type === 'machine');
        if (!machine || machine.id !== machineId) throw new Error('槽位只能拖回同一个机器框内，不能跨机器移动。');
        const point = screenToFlowPosition({ x: event.clientX, y: event.clientY });
        const position = splitPosition(point, machine, visibleNodes, slots.length, true);
        submitSplit(buildGroupSplit(activeFactory, group.id, slots, group.nickname, undefined, position));
      }
      setJsonError('');
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : '槽位拖动失败');
    }
  }

  function handleCanvasDragOver(event: ReactDragEvent<HTMLDivElement>) {
    if (event.dataTransfer.types.some(type => type === SLOT_DRAG_TYPE || type === PART_DRAG_TYPE)) {
      event.preventDefault(); event.dataTransfer.dropEffect = 'move';
    }
  }

  const transportNumbers = useRef<HTMLDivElement>(null);
  function refillNumber(field: 'priority' | 'limit', input: HTMLInputElement) {
    // A partial minus sign or exponent is badInput, not a cleared field.
    if (!input.value && !input.validity.badInput) {
      setTransport(previous => ({ ...previous, [field]: '0' }));
    }
  }

  function saveSelectedPipeFilter() {
    if (!canWrite || !selectedPipe) return;
    try {
      const nickname = normalizeNickname(pipeNicknameDraft);
      const nicknameProblem = nicknameError(nickname);
      if (nicknameProblem) {
        setJsonError(nicknameProblem);
        return;
      }
      if (Array.from(transportNumbers.current?.querySelectorAll('input') ?? []).some(input => input.validity.badInput)) {
        setJsonError('请填写完整的整数，或清空后使用 0。');
        return;
      }
      if(conflict)throw Error('已保存配置发生变化，请放弃草稿后重新核对。');
      const problem=rules && rulesProblem(rules);
      if(problem)throw Error(problem);
      if (transport.mode === 'container' && containerBlocked) throw Error(containerBlocked);
      const edits=ruleEdits(selectedPipe,transport,itemRoute,rules,edgeFilter);
      if (edits.priority !== undefined && selectedPipe.itemRules && dist.members.has(selectedPipe.id))
        throw new Error('多物品分配组成员优先级必须一致，不能单独修改。');
      setTransport({ ...transport, priority: transport.priority || '0', limit: transport.limit || '0' });
      setJsonError('');
      const hasNicknameProperty = Object.prototype.hasOwnProperty.call(selectedPipe, "nickname");
      if (nickname !== (selectedPipe.nickname ?? "") || (nickname === "" && hasNicknameProperty)) edits.nickname = nickname;
      if (!rules && edgeFilter !== (selectedPipe.filter ?? "")) edits.filter = edgeFilter;
      if (!draftEnds && Object.keys(edits).length === 0) return;
      if (transport.mode === 'container' && transport.recipeId) {
        const {itemRules: _legacyRules, ...selectedWithoutRules} = selectedPipe;
        const {itemRules: _changedRules, ...ordinaryEdits} = edits;
        const issue=recipeGroupError({...activeFactory.pipes,[selectedPipe.id]:{...selectedWithoutRules,...ordinaryEdits}});
        if (issue) throw Error(issue.message);
      }
      const req=connection.sendRequest(draftEnds ? reconnectBatch(activeFactory,draftEnds,settingsDirty?edits:{})
        : { type: "PipeEdit", pipeId: selectedPipe.id, edits });
      setPendingPipe({id:selectedPipe.id,req,...(draftEnds?{ends:draftEnds}:{})});
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "PipeEdit 发送失败");
    }
  }

  function confirmMemberDelete(id:string){
    const link=dist.members.get(id);
    return !link || link.group.members.length>2 || window.confirm('删除该管道将使「'+link.group.name+'」不足两条成员，分配组将自动解散。其他管道不会删除，原启用管道将独立运行。确认删除？');
  }
  function deleteSelectedPipe() {
    if (!canWrite || !selectedPipe) return;
    try {
      if(!confirmMemberDelete(selectedPipe.id))return;
      connection.sendRequest({ type: "PipeDel", pipeId: selectedPipe.id });
      setSelectedPipeId("");
      setEdgeFilter("");
      setPipeNicknameDraft("");
      setJsonError("");
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "PipeDel 发送失败");
    }
  }

  const dragTarget = dropTargetId ? activeFactory.machines[dropTargetId] ?? activeFactory.groups[dropTargetId] : null;
  const joinTarget=work.areas.find(a=>a.id===dropTargetId);
  const dragNote = joinTarget ? '松开加入「'+joinTarget.name+'」 · 保留独立机器，不合并容器' : dragTarget ? dragging + ' → ' + (dragTarget.nickname || dragTarget.id) + (activeFactory.machines[dragging] ? ' · 松开合并并删除源机器' : ' · 松开立即合并容器') : (canWrite ? '无合并目标 · 松开保存位置' : '离线移动 · 不写入');
  const issue = jsonError || confirmation?.error || connection.error;
  const connectionNotice = /^(?:Distribution(?:Add|Edit|Del)：|BatchRequest：.*(?:分配组|dist:|distribution))/i.test(connection.notice)
    ? distributionFailure(connection.notice,activeFactory) : connection.notice;
  const alignNote=landing?.free?'自由移动 · 已暂停吸附':landing?.guides.some(g=>g.kind==='port')?'端口对齐 · Alt 自由移动':
    landing?.guides.some(g=>g.kind==='gap')?'等距排列 · Alt 自由移动':landing?.guides.length?'机器对齐 · Alt 自由移动':'';
  const note = dragging ? (dropTargetId ? dragNote : alignNote||dragNote) : issue || (waiting ? '正在写入 · 等待控制器回执' : dist.dirty ? '' : dist.notice);

  // An error may leave a joined socket alive. Resync uses that socket, not a new target.
  const targetLocked = connection.status !== "offline";
  const canChangeTarget = !targetLocked && !protectPipe && !dist.dirty;
  const canResume = (protectPipe||dist.dirty) && !!scope && ['offline','error'].includes(connection.status);
  const canConnect = canChangeTarget && /^[A-Z]{4}$/.test(sessionInput);

  const hidden=(Object.keys(display) as (keyof typeof display)[]).filter(key=>!display[key]).map(key=>'hide-'+key).join(' ');
  return <div className={'canvas-app m85 '+hidden+(pickOnce?' pick-once':'')+(arranging?' arranging':'')}
    data-tier={view==='拓扑'?'blocks':tier} data-view={view} data-side={mobileSide} data-connect={connectingGroup?(connectingGroup.fluid?'fluid':'item'):undefined} {...trace.handlers} ref={canvas} onMouseDownCapture={captureCanvas}>
    <Wiring.Provider value={wireValue}>
    <CanvasMode.Provider value={canvasMode}>
    {gesture.box && <div className={'selection-marquee'+(gesture.box.count!==undefined?' pipe-marquee':'')} style={{left:gesture.box.x,top:gesture.box.y,width:gesture.box.width,height:gesture.box.height}}>
      {gesture.box.count!==undefined&&<span role="status">管道 · {gesture.box.count} 条</span>}
    </div>}
    <StockMode.Provider value={stockMode}>
    <Stocks.Provider value={stocks}>
    <PipeSamples.Provider value={pipes}>
    <SlotDragContext.Provider value={slotDrag}>
    <DistributionRows.Provider value={distributions}>
    <DistributionTags.Provider value={tagValue}>
    <PipeRouting hitRef={pipeHit} expanded={expanded} preview={!!dragging || !!gesture.preview}>
    <ReactFlow
      nodes={shown.nodes}
      edges={shown.lines}
      zoomOnPinch panOnDrag autoPanOnNodeDrag autoPanOnConnect nodeDragThreshold={5}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      elevateNodesOnSelect={false}
      elevateEdgesOnSelect={false}
      connectionMode={ConnectionMode.Strict}
      connectionLineType={ConnectionLineType.Step}
      isValidConnection={({source,target}) => !!(canWrite && source && target && canConnectGroups(activeFactory,source,target))}
      onNodesChange={onNodesChange}
      onConnect={connectNodes}
      onEdgesDelete={deleteEdges}
      onNodeDrag={handleNodeDrag}
      onNodeDragStart={handleNodeDragStart}
      onNodeDragStop={handleNodeDragStop}
      onDrop={handleCanvasDrop}
      onDragOver={handleCanvasDragOver}
      elementsSelectable={false} selectionKeyCode={null} multiSelectionKeyCode={null} disableKeyboardA11y
      onNodeClick={onNodeClick} onEdgeClick={onEdgeClick} onPaneClick={()=>{wiring.open(undefined);clearSelection();}}
      fitView
      fitViewOptions={{ padding: showPanels ? 0.85 : 0.23, maxZoom: 1.15 }}
      minZoom={workspaceZoom(board)} maxZoom={MAX_ZOOM} onMove={panWorkspace}
      nodesDraggable={(!narrow || arranging) && (!isLive || canWrite)}
      nodesConnectable={canWrite && (!narrow || arranging)}
      edgesUpdatable={false}
      deleteKeyCode={canWrite && !protectPipe && pipeIds.length===1 ? ["Delete", "Backspace"] : null}
    >
      {allowReconnect && previewPipe && <ReconnectPorts key={previewPipe.id}
        factory={activeFactory} pipe={previewPipe} namesById={endpointLabels} change={changeEnds}/>}
      {landing && (dragging||gesture.preview) && <DragGuides landing={landing}/>}
      <MultiToolbar count={machineIds.length} onLayout={arrange} onCreateArea={createRegion} onCancel={clearSelection} disabled={!canWrite}/>
      <BoardView board={board} nodes={visibleNodes} panels={showPanels} picking={pickOnce} scope={isLive?scope:''} go={goToView} faults={mapFaults}
        {...(isLive && !protectPipe && !dist.session && !pendingPipe && !dragging ? {togglePick:()=>setPickOnce(v=>!v)} : {})} />
      {!connection.stale && (isLive || connection.status === 'offline') && <Panel position="top-center" className="tools">
        <div className="search-line">
        {!dragging && <ObjectSearch key={connection.sessionCode + connection.status} areas={work.hits} factory={activeFactory} locate={locate} locked={!!dragging}
          {...(canWrite && !pendingPipe && !pipeDirty && !clip.changed && !dist.session && !pipeMonitor
            ? {selection:{ids:pipeIds,toggle:(id:string)=>choosePipes(toggleId(pipeIds,id))}} : {})} />}
        <DisplayMenu {...displayOptions}/>
        </div>
        {work.unsaved && <div className="operation-note issue">浏览器存储不可用，区域仅在本次打开时保留。</div>}
        {note && <div role="status" className={'operation-note' + (issue ? ' issue' : '')}>{note}</div>}
      </Panel>}

      <Panel position="top-left" className="float-panel">
        {showPanels && <div className="float-col">
          <section className="float-card">
            <div className="brand">SIGILS <span className="lab-label">{preview?'M8.6 / 本地预览':lab?'虚拟工厂':'M8.6 / 本地联调'}</span></div>
            <details className="connection-info" open={!isLive}>
              <summary><span className={isLive?'status-dot online':'status-dot'} />{preview&&isLive?(stress?'压力测试 · 500 台':atlas?'Atlas 拓扑副本':mergeDemo?'合并演示':wireDemo?'布线演示':'样例工厂'):statusLabels[connection.status]} <span>{preview?'切换场景':'连接设置'}</span></summary>
              {preview && <p className="muted">模拟数据，切换后重置编辑。<br/>{(atlas||mergeDemo||wireDemo)&&<a href="/">样例工厂</a>} {!wireDemo&&<a href="/?wires">布线演示</a>} {(!atlas||stress)&&<a href="/?atlas">Atlas 拓扑副本</a>} {!stress&&<a href="/?stress">500 台测试</a>} {!mergeDemo&&<a href="/?merge">合并演示</a>}</p>}
              <div hidden={preview}>
            {!lab && <><label className="field-label" htmlFor="server-endpoint">服务端地址</label>
            <input id="server-endpoint" className="filter-input" inputMode="url" autoCapitalize="none" autoCorrect="off" value={connection.endpoint} onChange={e => { if (canChangeTarget) connection.setEndpoint(e.target.value); }} disabled={!canChangeTarget} spellCheck={false} />
            </>}<label className="field-label" htmlFor="session-code">{lab ? '本地会话' : '会话码'}</label>
            <form className="connect-row" onSubmit={event => {
              event.preventDefault();
              if (canConnect) connection.connect(sessionInput);
            }}>
              <input id="session-code" className="filter-input session-input" value={sessionInput}
                autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
                onChange={e => { if (canChangeTarget && !lab) setSessionInput(e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4)); }}
                onKeyDown={e => { if (e.key === 'Enter' && e.repeat) e.preventDefault(); }}
                placeholder="ABCD" maxLength={4} disabled={!canChangeTarget} readOnly={lab} enterKeyHint="go" />
              <button type="submit" disabled={!canConnect}>连接</button>
            </form>
            {canResume && <button className="wide-button" onClick={()=>connection.connect(connection.sessionCode,true)}>重连原会话并保留草稿</button>}
            {targetLocked && <button className="wide-button secondary-button" onClick={connection.disconnect} disabled={protectPipe||dist.dirty||waiting} title={protectPipe||dist.dirty?'请先保存或放弃草稿':undefined}>断开连接</button>}
            {canResync && <button className="wide-button secondary-button" onClick={resyncFactory} disabled={connection.syncing}>{connection.syncing ? "正在同步工厂…" : "重新同步工厂"}</button>}
              </div>
            </details>
            {connection.error && <p className="error">{connection.error}</p>}
            {preview && isLive && <p className="muted">离线模拟 · 刷新后重置编辑　<a href="/?merge">{mergeDemo?'重置演示':'合并演示 ↗'}</a></p>}
            {!preview && connectionNotice && connectionNotice !== connection.error && <p className="notice">{lab ? connectionNotice.replace('游戏端','虚拟端') : connectionNotice}</p>}
            <div className="top-actions">
              <button onClick={exportConfig}>导出</button>
            </div>
          </section>

          {mergeDemo && isLive && <section className="float-card merge-guide">
            <h2>拖动合并</h2>
            <strong>01　合并机器</strong>
            <p>把上排一台机器的黄色标题拖到另一台外框内。物品槽和液体槽会分别合并。</p>
            <strong>02　合并容器</strong>
            <p>把下方「备用槽」的灰色标题拖到「主槽」上，合成 18 格。</p>
            {narrow&&<p>请先收起外设栏，再点底部「移动机器」。</p>}
            <div role="status">{Object.keys(activeFactory.machines).length} 台机器 · {Object.keys(activeFactory.groups).length} 个容器</div>
          </section>}
          {lab && isLive && <div className="dist-lab"><LabPanel endpoint={connection.endpoint} canWrite={canWrite&&!dist.dirty&&!pipeDirty} onReset={()=>window.location.reload()}/></div>}
          {missingPeriphs.length > 0 && <details className="float-card missing-list" open>
            <summary>缺失外设 · {missingPeriphs.length}</summary>
            <div className="peripheral-list">{missingPeriphs.map(periphId => (
              <div className="peripheral-row" key={periphId}>
                <code>{periphId}</code>
                <button className="danger-button" onClick={() => removeMissingPeripheral(periphId)} disabled={!canWrite}>移除</button>
              </div>
            ))}</div>
          </details>}

          {problemEdges.length>0 && <details className="float-card problem-list">
            <summary>异常管道 · {problemEdges.length}</summary>
            <div className="peripheral-list">{problemEdges.map(e=>{
              const p=activeFactory.pipes[e.id];if(!p)return null;
              const state=e.data?.missing?'缺失':pipes[e.id]?.feedResult==='unknown'?'回执不明':pipes[e.id]?.state==='blocked'?'阻塞':pipes[e.id]?.state==='missing'?'缺失':'异常';
              return <button className="link-row" key={e.id} onClick={()=>locate({id:e.id,kind:'管道',label:pipeName(p),detail:''})}>
                <b>{state}</b> · {pipeName(p)}<br/>{endpointLabels.get(p.from)??p.from} → {endpointLabels.get(p.to)??p.to}</button>;
            })}</div>
          </details>}
          {availablePeriphs.length > 0 && <PeripheralBrowser ids={availablePeriphs} canWrite={canWrite} add={addAvailablePeripheral}
            released={releasedPeriphs.filter(id=>!activeFactory.available[id])}/>} 
        </div>}
      </Panel>

      <Panel position="top-right" className="float-panel">
        {dist.session && <div className="float-col dist-col" style={showPanels?undefined:{display:'none'}}>
          <DistributionInspector ws={dist} stocks={groups} samples={distributions} {...(distributionDetails ? {detail:distributionDetails} : {})}
            {...(selectedItem ? {selectedItem} : {})} onItem={setGroupItem} stale={!isLive||connection.stale}/>
        </div>}
        {showPanels && !dist.session && <div className={selectedPipe?'float-col pipe-col':'float-col'} key={selectedPipeId}>
          {orphaned && <section className="float-card lost-pipe" role="alert">
            <h2>原管道已不存在</h2>
            <p>新快照中没有这条管道。草稿仍在本页，可复制留存，无法写回。</p>
            <textarea aria-label="管道草稿副本" readOnly rows={8} onFocus={e=>e.target.select()}
              value={JSON.stringify({nickname:pipeNicknameDraft,from:draftEnds?.from??basePipe?.from,to:draftEnds?.to??basePipe?.to,filter:edgeFilter,transport,rules},null,2)}/>
            <button className="secondary-button wide-button" onClick={clearSelection}>放弃草稿</button>
          </section>}
          {selectedPipe && <section className="float-card rule-top">
            <header><strong title={selectedPipe.id}>{pipeName(selectedPipe)}</strong><span className={savedNotice&&!pipeDirty?'save-flash':''}>{!isLive||connection.stale?'旧快照':pipeDirty?'未保存':savedNotice||'已生效'}</span>
              <button className="secondary-button" aria-label="关闭管道检查器" onClick={clearSelection}>×</button></header>
            <div className="dist-tabs">
              <button id="pipe-config" aria-pressed={tab==='basic'} onClick={()=>setTab('basic')}>基础{pipeDirty?' *':''}</button>
              <button id="pipe-rules" aria-pressed={tab==='rules'} onClick={()=>setTab('rules')}>规则</button>
              <button id="pipe-monitor" aria-pressed={pipeMonitor} onClick={()=>setTab('monitor')}>监控</button>
            </div>
            {draftEnds?<div className="port-help changed">待改接 · {endpointLabels.get(draftEnds.from)??draftEnds.from} → {endpointLabels.get(draftEnds.to)??draftEnds.to}
              {wiring.lines.has(draftEnds.id)&&' · 保存后重新自动布线'}</div>
              :allowReconnect&&<div className="port-help">拖动黄框换口 · 底部 ▼ 出口，顶部 □ 入口</div>}
          </section>}
          {selectedPipe && tab==='basic' && !draftEnds && <PathTools id={selectedPipe.id} source={selectedPipe.from} target={selectedPipe.to}/>}
          {selectedArea && <AreaInspector key={selectedArea.id} area={selectedArea} work={work} machines={activeFactory.machines} clear={clearSelection} toggle={()=>toggleRegion(selectedArea.id)}/>}
          {pipeIds.length>1 && <div className="float-card pipe-count"><strong>已选 {pipeIds.length} 条管道</strong><button type="button" onClick={clearSelection}>清空选择</button></div>}
          {pipeIds.length>0 && <PipeActions ws={dist} ids={pipeIds} allowChange={!clip.changed} start={startDistribution} select={openDistribution} omit={id=>choosePipes(toggleId(pipeIds,id))}/>}
          {!orphaned && pipeIds.length>0 && (!selectedPipe||tab==='rules') && <div className="float-card clipboard-card"><PipeClipboard clipboard={clip}/></div>}
          {selectedPipe && itemRoute && pipeMonitor && <section className="float-card">
            <div className="muted">已生效配置{pipeDirty?' · 不含未保存的草稿':''}</div>
            {selectedPipe.mode === 'container' && <div>按容器 · 每容器 {selectedPipe.perContainerLimit} 件/轮 · {selectedPipe.rotate === false ? '固定起点' : '轮换起点'} · 整管 {selectedPipe.limit || '不限'}</div>}
            {selectedPipe.skipOffline && <div className="muted">{selectedPipe.reserve || selectedPipe.refillBelow ? '保留或补货生效，严格检查目标' : '跳过已知离线目标'}</div>}
            {selectedPipe.recipeId && <><div>{selectedPipe.stockItem} · 最小份数 {selectedPipe.recipeRatio}</div>
              <RecipeStatus pipes={activeFactory.pipes} id={selectedPipe.id} recipeId={selectedPipe.recipeId} enabled={selectedPipe.enabled!==false}/></>}
            <DeviceMonitor {...(devices ? {page:devices} : {})} {...(deviceOffset !== undefined ? {offset:deviceOffset} : {})} select={setDeviceOffset} stale={!isLive||connection.stale}/>
            {deviceOffset === undefined && selectedPipe.itemRules && <ItemMonitor pipe={selectedPipe} {...(itemDetails ? {detail:itemDetails} : {})} stale={!isLive||connection.stale}/>}
          </section>}
          {selectedPipe && pipeMonitor && <PipeStats id={selectedPipe.id} flags={selectedDetail} {...(selectedGroupEnabled !== undefined ? {groupEnabled:selectedGroupEnabled} : {})} />}
          {(selectedNodeKind || selectedPipe) && <details className="float-card" hidden={!!selectedPipe&&pipeMonitor} open key={selectedPipe ? 'pipe:'+selectedPipe.id : 'node:'+selectedNodeId}>
            <summary hidden={!!selectedPipe}>检视面板</summary>
            {selectedNodeKind && selectedNodeId ? <>
              <div className="muted object-id">{selectedNodeKind === "machine" ? "机器" : "容器"} · {selectedNodeId}</div>
              {selectedGroup&&stockMode&&isLive&&!connection.stale&&<StockDetail sample={groups[selectedNodeId]}/>}
              {selectedNodeKind === "machine" && <>
                {machineView && machineView.groupCount > 0 && <button className="wide-button secondary-button" onClick={()=>toggleMachine(selectedNodeId,!machineView.folded)}>{machineView.folded?'展开机器':'收起机器'}</button>}
                {work.areas.length>0 && <label className="field-label">所属区域<select className="filter-input" value={work.areas.find(a=>a.members.includes(selectedNodeId))?.id??''} onChange={e=>{work.assign([selectedNodeId],e.target.value);clearSelection();}}><option value="">未分组</option>{work.areas.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>}
                <label className="field-label">外设 ID</label>
                <div className="periph-id-list">
                  {selectedMachinePeriphs.length
                    ? selectedMachinePeriphs.map(periphId => <code key={periphId}>{periphId}</code>)
                    : <span className="muted">没有槽位引用外设</span>}
                </div>
              </>}
              <label className="field-label">昵称</label>
              <input className="filter-input" value={nicknameDraft} onChange={e => setNicknameDraft(e.target.value)} disabled={!isLive} placeholder="留空则显示 ID" />
              <button className="wide-button" onClick={saveSelectedNickname} disabled={!canWrite || nicknameDraft.trim() === (selectedMachine?.nickname ?? selectedGroup?.nickname ?? "")}>保存昵称</button>
              <div className="relations">{selectedGroup ? (selectedGroup.fluid ? '液体' : '物品') + ' · ' + selectedGroup.slots.length + ' 槽' : selectedMachine?.groups.length + ' 个容器'} · 关联管道 {related.length}
                {related.map(p => <button className="link-row" key={p.id} title={p.from + ' → ' + p.to} onClick={() => locate({id:p.id, kind:'管道',label:'',detail:''})}>{pipeName(p)}<br/>{endpointLabels.get(p.from) ?? p.from} → {endpointLabels.get(p.to) ?? p.to}</button>)}
              </div>
              {mergeInto && removal?.kind === 'merge' && <><label className="field-label">删除时将槽位并入</label><select className="filter-input" value={mergeInto.id} onChange={e => setTargetChoice(e.target.value)}>{removal.targets.map(g => <option key={g.id} value={g.id}>{groupDisplayName(g)} · {g.id}</option>)}</select></>}
              {removal?.kind === 'blocked' && <p className="muted">{removal.reason}</p>}
              <button className="wide-button danger-button" onClick={deleteSelectedNode} disabled={!canWrite || removal?.kind === 'blocked'}>{mergeInto ? '合并并删除源容器' : selectedMachine ? '删除机器' : '删除容器'}</button>
            </> : selectedPipe ? <>
              <div hidden={tab!=='basic'}>
              <label className="field-label">管道名称</label>
              <input className="filter-input" value={pipeNicknameDraft} onChange={e => setPipeNicknameDraft(e.target.value)} disabled={!canWrite} placeholder="可选，例如 主输入" />
              <div className="relations">管道 · {pipeModeNames[transport.mode]} · {rules?'多物品':edgeFilter || '无过滤条件'}
                {[(draftEnds??selectedPipe).from,(draftEnds??selectedPipe).to].map((id,i) => <button className="link-row" key={i} title={'容器 ID：' + id} onClick={() => focusObject(id)}>{i ? '定位目标' : '定位来源'} · {endpointLabels.get(id) ?? id}</button>)}
              </div>
              <div className="transport-controls">
                <label className="transport-toggle"><input type="checkbox" aria-label="启用管道" checked={transport.enabled}
                  disabled={!canWrite} onChange={e => setTransport({ ...transport, enabled:e.target.checked })} />启用管道</label>
                <PipeModeFields stockPolicy={transport.policy.refillEnabled||transport.policy.reserveEnabled} draft={transport} disabled={!canWrite} blocked={containerBlocked}
                  onChange={next => {setTransport({...transport,...next});setJsonError('');}} />
                {transport.recipeId && <RecipeStatus pipes={activeFactory.pipes} id={selectedPipe.id} recipeId={transport.recipeId} enabled={transport.enabled}/>}
                <div className="transport-numbers" ref={transportNumbers}>
                  <label className="field-label">运输优先级<input className="filter-input" type="number" min={-1000} max={1000} step={1}
                    value={transport.priority} disabled={!canWrite || (!!selectedPipe.itemRules && dist.members.has(selectedPipe.id))} onBlur={e => refillNumber('priority', e.currentTarget)}
                    onChange={e => setTransport({ ...transport, priority:e.target.value })} /></label>
                  <label className="field-label">{transport.mode === 'container' ? '整管数量上限' : '单次数量上限'}<input className="filter-input" type="number" min={0} max={2147483647} step={1}
                    value={transport.limit} disabled={!canWrite} onBlur={e => refillNumber('limit', e.currentTarget)}
                    onChange={e => setTransport({ ...transport, limit:e.target.value })} /></label>
                </div>
                <div className="muted">数值大优先 · 每轮上限（{units[pipes[selectedPipe.id]?.unit ?? selectedDetail?.unit ?? 'item']}），0 不限</div>
              </div>
              </div>
              <div hidden={tab!=='rules'}>
              {itemRoute && <RuleMode key={draftVersion} {...(rules ? {rules} : {})} policy={transport.policy}
                grouped={dist.members.has(selectedPipe.id)} disabled={!canWrite || transport.mode === 'container'}
                apply={({rows,policy,filter,pause})=>{
                  setRules(rows);setTransport(t=>({...t,enabled:pause?false:t.enabled,policy}));setEdgeFilter(filter);setJsonError('');
                }}/>}
              {rules && itemRoute && <>
                <div className="rule-source"><span>{suggestions.length?'来源库存建议 · '+suggestions.length+' 种':'可直接输入英文注册 ID'}</span>
                  <button className="secondary-button" disabled={!isLive||connection.stale} onClick={()=>refresh((draftEnds??selectedPipe).from)}>读取来源建议</button></div>
                <ItemRulesEditor key={draftVersion} rules={rules} onChange={next=>{setRules(next);setJsonError('');}}
                  suggestions={suggestions} grouped={dist.members.has(selectedPipe.id)} disabled={!canWrite}/>
              </>}
              <PipePolicy recipe={!!transport.recipeId} ruleCount={rules?.length ?? 0} draft={transport.policy} disabled={!canWrite} itemRoute={itemRoute}
                onChange={policy => setTransport(previous => ({ ...previous, policy,
                  skipOffline: previous.skipOffline && !policy.reserveEnabled && !policy.refillEnabled }))} />
              {rules && selectedPipe.itemRules && selectedPipe.filter && edgeFilter && <div className="muted">旧配置仍有过滤限制，保存时将清除。</div>}
              {!rules && <><label htmlFor="pipe-filter" className="field-label">过滤表达式</label>
              <input id="pipe-filter" className="filter-input" value={edgeFilter} onChange={e => setEdgeFilter(e.target.value)} disabled={!canWrite || !!transport.recipeId && !edgeFilter} placeholder="留空则全部放行" />
              {itemRoute && !transport.recipeId && !edgeFilter.trim() && !transport.policy.refillEnabled && !transport.policy.reserveEnabled &&
                <div role="note" className="notice">未限制物品种类。运输间隔和数量上限不筛选物品，启用后也可能运走原料。只运成品请先设置过滤表达式。</div>}
              {!transport.recipeId && <FilterGuide key={selectedPipe.id} disabled={!canWrite} onApply={setEdgeFilter} />}</>}
              </div>
              {conflict&&<div className="error" role="alert">管道、端点或分配组已变化。请先核对草稿，再放弃并重新编辑。</div>}

            </> : null}
            {jsonError && <p className="error">{jsonError}</p>}
            {waiting && <p className="notice">等待游戏端确认；确认前不会再次发送写请求。</p>}
          </details>}
          {selectedPipe&&!pipeMonitor&&
              <div className="rule-save rule-actions">
                <button id="pipe-save" className="wide-button" onClick={saveSelectedPipeFilter} disabled={!canWrite||!!pendingPipe||conflict}>{draftEnds?'保存改接':'保存管道设置'}</button>
                <button id="pipe-discard" className="secondary-button" disabled={!!pendingPipe||!pipeDirty&&!clip.changed} onClick={()=>{clip.resetDraft();resetPipe(selectedPipe);}}>放弃草稿</button>
                <button id="pipe-delete" className="danger-button" onClick={deleteSelectedPipe} disabled={!canWrite||protectPipe||!!pendingPipe}>删除管道</button>
              </div>}

        </div>}
      </Panel>

      <Panel position="bottom-left" className="float-footer">
        {preview?<span className="simulation">M8.6 · {stress?'500 台测试':atlas?'拓扑副本':mergeDemo?'合并演示':wireDemo?'布线演示':'模拟工厂'}</span>:isLive && !connection.stale ? <SafetyCenter safety={safety}/> :
          <span>{connection.stale ? "数据不可信 · 写入已冻结，请重新同步工厂" : "离线画布 · 输入会话码后编辑游戏端工厂"}</span>}
        <span className="totals">
        <b>{Object.keys(activeFactory.machines).length}</b> 台机器
        <b>{Object.keys(activeFactory.groups).length}</b> 个容器
        <b>{Object.keys(activeFactory.pipes).length}</b> 条管道</span>
        <button className="phone-only" onClick={()=>{setShowPanels(true);setMobileSide(mobileSide==='left'?'closed':'left');}}>外设</button>
        {inspectingObject&&<button className="phone-only" onClick={()=>{setShowPanels(true);setMobileSide(mobileSide==='right'?'closed':'right');}}>检视</button>}
        <button className="phone-only" aria-pressed={arranging} onClick={()=>setArranging(v=>!v)}>{arranging?'结束移动':'移动机器'}</button>
        {isLive && <button id="dist-list" className="dist-toggle secondary-button" aria-haspopup="dialog"
          onClick={()=>dist.setList(true)}>分配监控 · {Object.keys(activeFactory.distributions??{}).length}</button>}
        <button className="stock-toggle secondary-button" aria-pressed={stockMode} title="在库存摘要与编辑槽位之间切换"
          onClick={() => setStockMode(value => !value)}>{stockMode ? '编辑槽位' : '库存摘要'}</button>
        <button className="panel-toggle" onClick={() => setShowPanels(value => !value)}>{showPanels ? "隐藏面板" : "显示面板"}</button>
      </Panel>

      {connection.stale && <Panel position="top-center" className="status-banner stale-banner">
        <span className="stale-title">工厂状态不可信</span>
        <span>{connection.staleReason || "本地数据可能与游戏端不一致"} 写入已冻结，请核对最新快照。</span>
        <button className="stale-resync" onClick={resyncFactory} disabled={!canResync || connection.syncing}>{connection.syncing ? "正在同步…" : "重新同步工厂"}</button>
      </Panel>}

      {!connection.stale && connection.status !== "connected" && connection.status !== "offline" && <Panel position="top-center" className="status-banner">
        <span className={`status-dot ${isLive ? "online" : ""}`} />
        {statusLabels[connection.status]}
        {connection.error ? ` — ${connection.error}` : ""}
      </Panel>}
    </ReactFlow>
    <Members names={memberNames}/>
    </PipeRouting>
    </DistributionTags.Provider>
    </DistributionRows.Provider>
    </SlotDragContext.Provider>
    </PipeSamples.Provider>
    </Stocks.Provider>
    </StockMode.Provider>
    {focus && <RouteHint id={focus} factory={activeFactory} samples={pipes} names={endpointLabels} />}
    </CanvasMode.Provider>
    </Wiring.Provider>
    {dist.list && <DistributionList factory={activeFactory} samples={distributions} onSelect={id=>openDistribution(id,true)} onClose={()=>dist.setList(false)}/>}
    {pendingDelete && <ConfirmDialog {...pendingDelete.warning} confirmLabel="确认删除" submitting={false} error=""
      disabledReason={deleteChanged?'工厂数据已变化，请取消后重新检查。':!canWrite?'当前无法写入，请检查连接。':null}
      onAccept={acceptDeletion} onCancel={()=>setPendingDelete(undefined)}/>}
    {pendingGroupMerge && <ConfirmDialog {...pendingGroupMerge.warning}
      confirmLabel="确认合并并删除管道" submitting={false} error=""
      disabledReason={mergeChanged ? '工厂数据已变化，请取消后重新合并。' : !canWrite ? '当前无法写入，请取消后重新检查连接。' : null}
      onAccept={() => submitGroupMerge(pendingGroupMerge.sourceId, pendingGroupMerge.targetId)}
      onCancel={() => setPendingGroupMerge(undefined)}/>}
    {leavePipe&&<ConfirmDialog title="放弃管道草稿？" summary="尚未保存的规则和管道设置将丢失。" details={[]}
      confirmLabel="放弃并离开" disabledReason={null} submitting={false} error="" onAccept={leavePipe.accept} onCancel={()=>setLeavePipe(undefined)}/>}
    <LeaveDistribution ws={dist}/>
    {confirmation?.mergeOutcomeUnknown && !connection.stale && <div className="manual-review"><span>上次合并结果未知 · 请核对最新快照</span><button disabled={!isLive || connection.syncing} onClick={() => setConfirmation(null)}>结束人工核对</button></div>}
  </div>;
}

export default function App() { return <ReactFlowProvider><Editor /></ReactFlowProvider>; }
