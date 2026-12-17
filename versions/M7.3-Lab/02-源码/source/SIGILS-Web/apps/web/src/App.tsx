import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent as ReactDragEvent, type MouseEvent as ReactMouseEvent } from "react";
import ReactFlow, {
  applyNodeChanges,
  ConnectionLineType,
  ConnectionMode,
  Handle,
  Position,
  Panel,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeChange,
  type NodeProps,
} from "reactflow";
import { FilterGuide } from './FilterGuide';
import { AUTO_FOLD_SLOTS, factoryToFlow, groupNodeSize, groupDisplayName, slotChipLabel, SLOT_SIZE, type GroupNodeData, type MachineNodeData } from "./factoryToFlow";
import { sampleFactory } from "./sampleFactory";
import { ObjectSearch } from './ObjectSearch';
import { centerOf, endpointNames, machinePosition, pipeName, splitPosition, type Hit } from './navigation';
import './navigation.css';
import { PipeRouting, edgeTypes } from './VerticalPipe';
import { expandFrames, rectangle, FRAME_X, FRAME_BOTTOM } from './groupPlacement';
import { BoardView } from './BoardView';
import { BOARD_MIN, LIMIT, MIN_ZOOM, MAX_ZOOM, boardFor, nearEdge, boundedPosition, fitOpenedMachine, limitDrags } from './board';
const lab = import.meta.env.VITE_SIGILS_LAB === 'true';
import { nicknameError, normalizeNickname } from "./nickname";
import { planGroupRemoval } from "./groupRemoval";
import type { EditorRequest } from "../../../packages/protocol/src/index";
import { useSigilsConnection } from "./websocket/useSigilsConnection";
import {
  buildGroupDelete, buildMachineDelete, buildNicknameEdit,
  buildPeripheralAdd, buildPeripheralDelete, buildPipeDeleteBatch, canConnectGroups,
} from "./factoryActions";
import {
  buildGroupSplit, canMergeGroups, buildGroupMerge,
  findReleasedPeriphs, getFactoryPeriphIds, slotKey,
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

function MachineNode({ data }: { data: MachineNodeData }) {
  return <div className={`machine-node${data.folded ? " folded" : ""}${data.missing ? " is-missing" : ""}${data.dropTarget ? " is-drop-target" : ""}`}>
    {data.folded && <>
      <Handle type="target" position={Position.Top} isConnectable={false} isConnectableStart={false} isConnectableEnd={false} />
      <Handle type="source" position={Position.Bottom} isConnectable={false} isConnectableStart={false} isConnectableEnd={false} />
    </>}
    {(data.slotCount > AUTO_FOLD_SLOTS || data.folded) && <button className="machine-fold nodrag nopan" aria-expanded={!data.folded}
      onClick={e=>{ e.stopPropagation(); data.onToggle?.(); }}>{data.folded ? '展开 ▸' : '收起 ▾'}</button>}
    <div className="machine-title" title={data.label}>{data.label}</div>
    {data.nickname && <div className="machine-meta">别名 · {data.nickname}</div>}
    <div className="machine-meta">外设机器 · {data.groupCount} 个容器</div>
    {data.folded && <div className="fold-summary">{data.slotCount} 槽位 · 已折叠</div>}
    {data.dropTarget && <div className="drop-hint">松开即合并并删除源机器</div>}
    {data.missing && <div className="node-missing">外设缺失</div>}
  </div>;
}
function GroupNode({ id, data }: NodeProps<GroupNodeData>) {
  return <div className={`group-node${data.fluid ? " is-fluid" : ""}${data.missing ? " is-missing" : ""}${data.dropTarget ? " is-drop-target" : ""}`}>
    <Handle type="target" position={Position.Top} isConnectableStart={false} isConnectable={Boolean(data.canConnect)}
      title="输入 · 从其他容器下方接入" aria-label={data.label + ' 顶部输入'} />
    <Handle type="source" position={Position.Bottom} isConnectableEnd={false} isConnectable={Boolean(data.canConnect)}
      title="输出 ▼ · 拖到目标容器顶部方口" aria-label={data.label + ' 底部输出'} />
    <div className="group-head">
      <span className="group-title" title={data.label}>{data.label}</span>
      <button className="group-fold nodrag" onClick={event => { event.stopPropagation(); data.onToggle?.(); }} title={data.collapsed ? "展开槽位" : "收起槽位"}>
        {data.collapsed ? "▸" : "▾"}
      </button>
    </div>
    <div className="group-periph" title={data.periphIds.join(", ")}>{data.periphIds.join(" · ") || "—"}</div>
    {data.dropTarget && <div className="drop-hint">松开即合并到此容器</div>}
    {data.collapsed
      ? <div className="group-meta">{data.fluid ? "液体" : "物品"} · {data.slots.length} 个槽位</div>
      : data.slots.length
        ? <div
          className="group-slots"
          style={{ gridTemplateColumns: `repeat(${Math.min(9, Math.max(1, data.slots.length))}, ${SLOT_SIZE}px)` }}
        >{data.slots.map((slot, index) => (
          <span
            key={`${slot.periphId}#${slot.slot ?? "fluid"}-${index}`}
            className={`group-slot nodrag${data.canDragSlots ? " slot-draggable" : ""}`}
            aria-label={slot.periphId + ' · ' + slotChipLabel(slot, index)}
            title={`${slot.periphId} #${slotChipLabel(slot, index)}${data.canDragSlots ? "（拖到机器框空白处可拆成新容器）" : ""}`}
            draggable={data.canDragSlots === true}
            onDragStart={data.canDragSlots
              ? event => {
                event.stopPropagation();
                event.dataTransfer.setData("application/sigils-slot", JSON.stringify({
                  machineId: data.machineId,
                  groupId: id,
                  slot: { periphId: slot.periphId, slot: slot.slot },
                }));
                event.dataTransfer.effectAllowed = "move";
              }
              : undefined}
          >
            {data.periphIds.length > 1 && <small className="slot-origin">{data.periphIds.indexOf(slot.periphId)+1}</small>}
            {slotChipLabel(slot, index)}
          </span>
        ))}</div>
        : <div className="group-meta">无槽位</div>}
    {data.missing && <div className="node-missing">外设缺失</div>}
  </div>;
}
const nodeTypes = { machine: MachineNode, group: GroupNode };
/** Custom MIME type so slot drags cannot be confused with browser file drags. */
const SLOT_DRAG_TYPE = "application/sigils-slot";

const statusLabels: Record<string, string> = {
  offline: "离线画布", connecting: "正在连接…", joining: "正在加入会话…",
  loading: "正在载入工厂数据…", connected: "在线 · 已连接", reconnecting: "正在重连…", error: "连接出错",
};

function Editor() {
  const [jsonError, setJsonError] = useState("");
  const [sessionInput, setSessionInput] = useState(lab ? 'LABX' : '');
  const [selectedPipeId, setSelectedPipeId] = useState("");
  const [edgeFilter, setEdgeFilter] = useState("");
  const [pipeNicknameDraft, setPipeNicknameDraft] = useState("");
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  const [nicknameDraft, setNicknameDraft] = useState("");
  const [groupMachineId, setGroupMachineId] = useState("");
  const [groupSourceId, setGroupSourceId] = useState("");
  const [groupNicknameDraft, setGroupNicknameDraft] = useState("");
  const [groupSlotKeys, setGroupSlotKeys] = useState<string[]>([]);
  const [showPanels, setShowPanels] = useState(() => window.innerWidth >= 1100);
  const [machineFolds,setMachineFolds] = useState<Map<string,boolean>>(()=>new Map());
  const [boardMinimum,setBoardMinimum] = useState(BOARD_MIN);
  const [collapsedGroups, setCollapsedGroups] = useState<string[]>([]);
  /** Peripherals freed by deleting a container; offered again in 可用外设. */
  const [releasedPeriphs, setReleasedPeriphs] = useState<string[]>([]);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  /** Mirrors dropTargetId for the drag-stop handler: state updates can lag the
   * last onNodeDrag frame, and a missed frame would silently drop the target. */
  const dropTargetRef = useRef<string | null>(null);
  const [confirmation, setConfirmation] = useState<ConfirmationState | null>(null);
  const knownPeriphsRef = useRef<Set<string>>(new Set());
  const dragStartPositionsRef = useRef(new Map<string, { x: number; y: number }>());
  const connection = useSigilsConnection();
  const { getIntersectingNodes, screenToFlowPosition, setCenter, getZoom, fitView } = useReactFlow();
  const canvas = useRef<HTMLDivElement>(null);
  const [located, setLocated] = useState('');
  const [dragging, setDragging] = useState('');
  const [targetChoice, setTargetChoice] = useState('');
  const pendingFocus = useRef<{reqId:string; id:string; peripheral:boolean} | null>(null);
  const bootConnect = useRef(connection.connect);
  useEffect(() => {
    if (!lab) return;
    const timer = window.setTimeout(() => bootConnect.current('LABX'), 0);
    return () => window.clearTimeout(timer);
  }, []);
  const activeFactory = connection.factory ?? sampleFactory;
  const toggleMachine = useCallback((id:string,folded:boolean)=>{
    setMachineFolds(old=>new Map(old).set(id,folded));
    setLocated(id); setSelectedNodeIds([id]); setSelectedPipeId('');
  },[]);
  // Manual choices are scoped to this factory, not to a transient snapshot.
  useEffect(()=>{
    setMachineFolds(new Map()); setCollapsedGroups([]); setBoardMinimum(BOARD_MIN);
  },[connection.sessionCode]);
  useEffect(()=>{
    setMachineFolds(old=>{
      if (![...old.keys()].some(id=>!activeFactory.machines[id])) return old;
      return new Map([...old].filter(([id])=>!!activeFactory.machines[id]));
    });
  },[activeFactory]);
  const isLive = connection.status === "connected";
  // 已经有一个写入在等待确认，或工厂状态不可信时，一律不允许再写。
  const waiting = connection.mutationPending;
  const canWrite = isLive && !waiting && !connection.stale && !connection.syncing && !confirmation?.submitting && !confirmation?.mergeOutcomeUnknown;
  // 快照请求是只读的，即使进入 error / stale 也要允许用户主动重新同步。
  const canResync = ["connected", "error", "loading"].includes(connection.status);
  const flow = useMemo(() => factoryToFlow(activeFactory, {
    machineFolds, onToggleMachine:toggleMachine,
    collapsedGroups: new Set(collapsedGroups),
    onToggleGroup: groupId => setCollapsedGroups(previous => previous.includes(groupId) ? previous.filter(id => id !== groupId) : [...previous, groupId]),
    dropTargetId,
    canWrite,
  }), [activeFactory, collapsedGroups, dropTargetId, canWrite, machineFolds, toggleMachine]);
  const [nodes, setNodes] = useState<Node[]>(flow.nodes);
  const [edges, setEdges] = useState<Edge[]>(flow.edges);

  const selectedPipe = selectedPipeId ? activeFactory.pipes[selectedPipeId] : undefined;
  const selectedNodeId = selectedNodeIds.length === 1 ? selectedNodeIds[0] : "";
  const selectedMachine = selectedNodeId ? activeFactory.machines[selectedNodeId] : undefined;
  const machineView: MachineNodeData | undefined = selectedMachine ? nodes.find(n=>n.id===selectedNodeId)?.data : undefined;
  const selectedGroup = selectedNodeId ? activeFactory.groups[selectedNodeId] : undefined;
  const selectedNodeKind = selectedMachine ? "machine" : selectedGroup ? "group" : undefined;
  const selectedMachinePeriphs = selectedMachine
    ? [...new Set(selectedMachine.groups.flatMap(groupId => activeFactory.groups[groupId]?.slots.map(slot => slot.periphId) ?? []))]
    : [];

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
  const relatedGroups = new Set(selectedMachine?.groups ?? (selectedGroup ? [selectedGroup.id] : []));
  const related = Object.values(activeFactory.pipes).filter(p => relatedGroups.has(p.from) || relatedGroups.has(p.to));
  const visibleNodes = useMemo(() => {
    const view = limitDrags(expandFrames(nodes));
    return view.map(node => node.id === located ? { ...node, className: ((node.className ?? '') + ' is-located').trim() } : node);
  }, [nodes, located]);
  const board = useMemo(()=>boardFor(visibleNodes,boardMinimum),[visibleNodes,boardMinimum]);
  const edgeWarning = visibleNodes.some(n=>!n.parentId && nearEdge(rectangle(n),board.size));
  useEffect(()=>{
    if (board.size>boardMinimum && !dragging) setBoardMinimum(board.size);
  },[board.size,boardMinimum,dragging]);
  const visibleEdges = useMemo(() => edges.map(edge => edge.id === located || edge.id === selectedPipeId || edge.source === selectedMachine?.id || edge.target === selectedMachine?.id || relatedGroups.has(edge.source) || relatedGroups.has(edge.target)
    ? { ...edge, className: (edge.className ?? '') + ' is-located' } : edge), [edges, located, selectedPipeId, selectedMachine, selectedGroup]);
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
        const display = local && old.data.folded !== node.data.folded
          ? fitOpenedMachine(projected) : projected;
        return { ...display, ...(sameSize ? {width:old.width,height:old.height} : {}), selected: node.id === selectedNodeId };
      });
    });
    setEdges(flow.edges.map(edge => ({ ...edge, selected: edge.id === selectedPipeId })));
    if (selectedPipeId && !activeFactory.pipes[selectedPipeId]) setSelectedPipeId('');
    if (selectedNodeId && !activeFactory.groups[selectedNodeId] && !activeFactory.machines[selectedNodeId]) setSelectedNodeIds([]);
  }, [flow, activeFactory, selectedNodeId, selectedPipeId, isLive, waiting]);

  useEffect(() => {
    setLocated(''); setTargetChoice(''); setSelectedNodeIds([]); setSelectedPipeId('');
    pendingFocus.current = null;
    if (!isLive) return;
    const timer = window.setTimeout(() => fitView({ padding: window.innerWidth >= 1100 ? 0.85 : 0.23, maxZoom: 1.15 }), 90);
    return () => window.clearTimeout(timer);
  }, [isLive, connection.sessionCode]);

  function viewportCenter() {
    const rect = canvas.current!.getBoundingClientRect();
    return screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  }
  function focusObject(id: string, list = nodes, created = false) {
    const pipe = activeFactory.pipes[id];
    const resolve = (key:string) => list.find(n=>n.id===key) ?? list.find(n=>n.type==='machine' && n.data.folded && activeFactory.machines[n.id]?.groups.includes(key));
    const node = resolve(pipe?.from ?? id);
    if (!node) return;
    const a = centerOf(node, list);
    const other = pipe && resolve(pipe.to);
    const b = other ? centerOf(other, list) : a;
    const zoom = created ? getZoom() : Math.min(1.15, Math.max(0.1, (window.innerWidth - (showPanels ? 620 : 60)) / (Math.abs(b.x-a.x)+300)), (window.innerHeight-120)/(Math.abs(b.y-a.y)+190));
    setCenter((a.x+b.x)/2, (a.y+b.y)/2, { zoom: Math.max(MIN_ZOOM,zoom), duration: created ? 0 : 180 });
    setLocated(pipe ? id : node.id);
    if (window.innerWidth < 1000) setShowPanels(false);
  }
  function locate(hit: Hit) {
    if (dragging) return;
    focusObject(hit.id);
    // A search must not discard unsaved inspector drafts.
    if (nicknameDraft !== (selectedMachine?.nickname ?? selectedGroup?.nickname ?? '') ||
        (selectedPipe && (pipeNicknameDraft !== (selectedPipe.nickname ?? '') || edgeFilter !== (selectedPipe.filter ?? '')))) return;
    if (hit.kind === '管道') selectPipe(hit.id);
    else { setSelectedNodeIds([hit.id]); setSelectedPipeId(''); setTargetChoice(''); }
  }
  function selectPipe(id: string) {
    setSelectedPipeId(id); setSelectedNodeIds([]);
    setEdgeFilter(activeFactory.pipes[id]?.filter ?? ''); setPipeNicknameDraft(activeFactory.pipes[id]?.nickname ?? '');
  }
  useEffect(() => {
    const intent = pendingFocus.current;
    if (!intent) return;
    const result = connection.requestResults[intent.reqId];
    if (!result) return;
    if (!result.ok) { pendingFocus.current = null; return; }
    const group = intent.peripheral ? Object.values(activeFactory.groups).find(g => g.slots.some(s => s.periphId === intent.id)) : activeFactory.groups[intent.id];
    const groupId = group?.id ?? intent.id;
    const target = flow.nodes.find(n=>n.id===groupId)?.id ?? flow.nodes.find(n=>n.type==='machine' && n.data.folded && activeFactory.machines[n.id]?.groups.includes(groupId))?.id;
    if (!target) return;
    pendingFocus.current = null;
    focusObject(target, flow.nodes, true);
    setSelectedNodeIds([target]); setSelectedPipeId(''); setTargetChoice('');
  }, [connection.requestResults, activeFactory, flow]);

  useEffect(() => {
    setNicknameDraft(selectedMachine?.nickname ?? selectedGroup?.nickname ?? "");
  }, [selectedNodeId, selectedMachine?.nickname, selectedGroup?.nickname]);

  const createMachine = groupMachineId ? activeFactory.machines[groupMachineId] : undefined;
  const sourceFolded = createMachine && nodes.find(n=>n.id===groupMachineId)?.data.folded;
  const createSource = groupSourceId ? activeFactory.groups[groupSourceId] : undefined;
  // The Factory snapshot carries no inventory capacity, so only slots that an
  // existing group already references can be confirmed. There is deliberately no
  // "unassigned slots" source until CC exposes a capacity API.
  const createCandidates = createSource ? createSource.slots : [];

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

  function toggleKey(key: string, current: string[], update: (next: string[]) => void) {
    update(current.includes(key) ? current.filter(value => value !== key) : [...current, key]);
  }

  function splitGroup() {
    if (!canWrite || !createSource) return;
    const nickname = normalizeNickname(groupNicknameDraft);
    const nicknameProblem = nicknameError(nickname);
    if (nicknameProblem) {
      setJsonError(nicknameProblem);
      return;
    }
    const slots = createCandidates.filter(slot => groupSlotKeys.includes(slotKey(slot)));
    try {
      const parent = nodes.find(n => n.id === groupMachineId);
      if (!parent || !createMachine?.groups.includes(createSource.id)) throw new Error('来源机器已变化，请重新选择。');
      const position = splitPosition(viewportCenter(), parent, nodes, slots.length);
      submitSplit(buildGroupSplit(activeFactory, createSource.id, slots, nickname, undefined, position));
      setGroupSlotKeys([]);
      setGroupNicknameDraft("");
      setJsonError("");
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "拆分分组失败");
    }
  }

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
    if (!parent || parent.data.folded) throw new Error('请先展开来源机器再拆分。');
    const size=groupNodeSize(add.group.slots.length,false);
    if (parent.position.x+(add.group.x??0)+size.width+FRAME_X>LIMIT || parent.position.y+(add.group.y??0)+size.height+FRAME_BOTTOM>LIMIT) {
      throw new Error('已到画板上限，请把来源机器向内移动后再拆分。');
    }
    pendingFocus.current = { reqId: connection.sendRequest(batch), id: add.group.id, peripheral: false };
    setCollapsedGroups(prev => prev.filter(id => id !== add.group.id));
  }

  // No modal: only the in-flight request and its evidence remain in state.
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
    const base = { title:'删除', summary:'', details:[], confirmLabel:'', sourceId:selectedNodeId };
    try {
      if (selectedMachine) submitAction({ ...base, kind:'machine-delete' }, buildMachineDelete(activeFactory, selectedNodeId));
      else if (removal?.kind === 'empty') submitAction({ ...base, kind:'group-delete' }, buildGroupDelete(selectedNodeId));
      else if (removal?.kind === 'merge' && mergeInto) submitAction({ ...base, kind:'group-merge', targetId:mergeInto.id }, buildGroupMerge(activeFactory, selectedNodeId, mergeInto.id));
      else setJsonError(removal?.kind === 'blocked' ? removal.reason : '容器或目标已变化。');
    } catch (error) { setJsonError(error instanceof Error ? error.message : '删除失败'); }
  }
  function addAvailablePeripheral(periphId: string) {
    if (!canWrite) return;
    try {
      const center = viewportCenter();
      // Slot counts are unknown before PeriphAdd. Refine the view, never send a second write.
      const reqId = connection.sendRequest(buildPeripheralAdd(periphId, boundedPosition(machinePosition(center, nodes), 320, 250)));
      pendingFocus.current = {reqId, id:periphId, peripheral:true};
      setJsonError('');
    } catch (error) { setJsonError(error instanceof Error ? error.message : '添加外设失败'); }
  }
  function removeMissingPeripheral(periphId: string) {
    if (!canWrite || !activeFactory.missing[periphId]) return;
    try {
      submitAction({kind:'peripheral-delete', title:'移除外设', summary:'', details:[], confirmLabel:'', periphId}, buildPeripheralDelete(periphId));
    } catch (error) { setJsonError(error instanceof Error ? error.message : '移除外设失败'); }
  }

  function exportConfig() {
    const blob = new Blob([JSON.stringify(activeFactory, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "factory.json";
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
        pipe: { id: crypto.randomUUID(), from: connectionLine.source, to: connectionLine.target, filter: "" },
      });
      setJsonError("");
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "PipeAdd 发送失败");
    }
  }

  function deleteEdges(deleted: Edge[]) {
    if (!canWrite || deleted.length === 0) return;
    try {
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

  /**
   * Container merge follows the upstream editor: the dragged object is the whole
   * container frame, and the source frame is deleted after its slots move into
   * the target frame. Both edits travel in one BatchRequest.
   */
  /**
   * Container merge goes straight to CC: the drag itself is the intent, and the
   * labels of the two cards already say what will happen. Machine merges keep a
   * dialog because they delete a whole machine.
   */
  function mergeContainerInto(sourceId: string, targetId: string): boolean {
    if (!canWrite) return false;
    const check = canMergeGroups(activeFactory, sourceId, targetId);
    if (!check.ok) {
      setJsonError(check.reason);
      return false;
    }
    try {
      connection.sendRequest(buildGroupMerge(activeFactory, sourceId, targetId));
      setJsonError("");
      return true;
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "容器合并失败");
      return false;
    }
  }

  /** A machine merge needs both machines to exist and the source to own groups. */
  function canMergeMachines(sourceId: string, targetId: string): boolean {
    if (sourceId === targetId) return false;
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
    if (dropTargetRef.current !== resolved) {
      dropTargetRef.current = resolved;
      setDropTargetId(resolved);
    }
  }

  function handleNodeDragStart(_: ReactMouseEvent, node: Node) {
    setDragging(node.id); setLocated('');
    dragStartPositionsRef.current.set(node.id, { ...node.position });
  }

  function handleNodeDragStop(event: ReactMouseEvent, node: Node) {
    setDragging('');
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
    persistNodePosition(node);
  }

  /**
   * Slot drag follows the upstream editor: dropping a slot onto its own machine
   * frame splits that single slot into a new container of the same machine.
   * Dropping outside that machine frame is rejected before anything is sent.
   */
  function handleSlotDrop(event: ReactDragEvent<HTMLDivElement>) {
    const raw = event.dataTransfer.getData(SLOT_DRAG_TYPE);
    if (!raw) return;
    event.preventDefault();
    if (!canWrite) return;

    let payload: { machineId?: unknown; groupId?: unknown; slot?: { periphId?: unknown; slot?: unknown } };
    try {
      payload = JSON.parse(raw) as typeof payload;
    } catch {
      setJsonError("槽位拖动数据无效。");
      return;
    }
    const { machineId, groupId, slot } = payload;
    if (typeof machineId !== "string" || typeof groupId !== "string" || !slot) return;
    if (typeof slot.periphId !== "string" || typeof slot.slot !== "number") {
      setJsonError("槽位拖动数据无效。");
      return;
    }

    const point = screenToFlowPosition({ x: event.clientX, y: event.clientY });
    const hits = getIntersectingNodes({ x: point.x, y: point.y, width: 1, height: 1 });
    const machineNode = hits.find(node => node.type === "machine" && node.id === machineId);
    if (!machineNode) {
      setJsonError("槽位只能拖回同一个机器框内，不能跨机器移动。");
      return;
    }

    const source = activeFactory.groups[groupId];
    if (!source || !activeFactory.machines[machineId]?.groups.includes(groupId)) {
      setJsonError('来源容器归属已变化，请重新选择。');
      return;
    }
    const position = splitPosition(point, machineNode, nodes, 1, true);
    try {
      submitSplit(buildGroupSplit(
        activeFactory,
        groupId,
        [{ periphId: slot.periphId, slot: slot.slot }],
        source?.nickname,
        undefined,
        position,
      ));
      setJsonError("");
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "槽位拖动失败");
    }
  }

  function handleCanvasDragOver(event: ReactDragEvent<HTMLDivElement>) {
    if (event.dataTransfer.types.includes(SLOT_DRAG_TYPE)) event.preventDefault();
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
      const edits: { nickname?: string; filter?: string } = {};
      const hasNicknameProperty = Object.prototype.hasOwnProperty.call(selectedPipe, "nickname");
      if (nickname !== (selectedPipe.nickname ?? "") || (nickname === "" && hasNicknameProperty)) edits.nickname = nickname;
      if (edgeFilter !== (selectedPipe.filter ?? "")) edits.filter = edgeFilter;
      if (Object.keys(edits).length === 0) return;
      connection.sendRequest({ type: "PipeEdit", pipeId: selectedPipe.id, edits });
      setJsonError("");
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "PipeEdit 发送失败");
    }
  }

  function deleteSelectedPipe() {
    if (!canWrite || !selectedPipe) return;
    try {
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
  const dragNote = dragTarget ? dragging + ' → ' + (dragTarget.nickname || dragTarget.id) + (activeFactory.machines[dragging] ? ' · 松开合并并删除源机器' : ' · 松开立即合并容器') : (canWrite ? '无合并目标 · 松开保存位置' : '离线移动 · 不写入');
  const issue = jsonError || confirmation?.error || connection.error;
  const note = dragging ? dragNote : issue || (waiting ? '正在写入 · 等待控制器回执' : '');

  const busy = ["connecting", "joining", "loading", "reconnecting"].includes(connection.status);
  const canConnect = !isLive && !busy && /^[A-Z]{4}$/.test(sessionInput);

  return <div className="canvas-app" ref={canvas}>
    <PipeRouting>
    <ReactFlow
      nodes={visibleNodes}
      edges={visibleEdges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      elevateNodesOnSelect={false}
      elevateEdgesOnSelect={false}
      connectionMode={ConnectionMode.Strict}
      connectionLineType={ConnectionLineType.Step}
      isValidConnection={({source,target}) => !!(canWrite && source && target && canConnectGroups(activeFactory,source,target))}
      onNodesChange={(changes: NodeChange[]) => setNodes(current => applyNodeChanges(changes, current))}
      onConnect={connectNodes}
      onEdgesDelete={deleteEdges}
      onNodeDrag={handleNodeDrag}
      onNodeDragStart={handleNodeDragStart}
      onNodeDragStop={handleNodeDragStop}
      onDrop={handleSlotDrop}
      onDragOver={handleCanvasDragOver}
      onNodeClick={(_, node) => { setLocated(''); setTargetChoice(''); setSelectedNodeIds([node.id]); setSelectedPipeId(''); }}
      onEdgeClick={(_, edge) => { setLocated(''); selectPipe(edge.id); }}
      onPaneClick={() => { setLocated(''); setSelectedNodeIds([]); setSelectedPipeId(''); }}
      fitView
      fitViewOptions={{ padding: showPanels ? 0.85 : 0.23, maxZoom: 1.15 }}
      minZoom={MIN_ZOOM} maxZoom={MAX_ZOOM} translateExtent={board.extent}
      nodesDraggable={!isLive || canWrite}
      nodesConnectable={canWrite}
      edgesUpdatable={false}
      deleteKeyCode={canWrite ? ["Delete", "Backspace"] : null}
    >
      <BoardView board={board} nodes={visibleNodes} warning={edgeWarning} panels={showPanels} />
      {!connection.stale && (isLive || connection.status === 'offline') && <Panel position="top-center" className="tools">
        {!dragging && <ObjectSearch key={connection.sessionCode + connection.status} factory={activeFactory} locate={locate} locked={!!dragging} />}
        {note && <div role="status" className={'operation-note' + (issue ? ' issue' : '')}>{note}</div>}
      </Panel>}

      <Panel position="top-left" className="float-panel">
        {showPanels && <div className="float-col">
          <section className="float-card">
            <div className="brand">SIGILS <span className="lab-label">{lab ? 'M7.3 / 虚拟工厂' : 'M7.3 / 独立编辑器'}</span></div>
            <div className="status-row"><span className={`status-dot ${isLive ? "online" : ""}`} />{statusLabels[connection.status]}</div>
            {!lab && <><label className="field-label">服务端地址</label>
            <input className="filter-input" value={connection.endpoint} onChange={e => connection.setEndpoint(e.target.value)} disabled={connection.status !== "offline" && connection.status !== "error"} spellCheck={false} />
            </>}<label className="field-label" htmlFor="session-code">{lab ? '本地会话' : '会话码'}</label>
            <form className="connect-row" onSubmit={event => {
              event.preventDefault();
              if (canConnect) connection.connect(sessionInput);
            }}>
              <input id="session-code" className="filter-input session-input" value={sessionInput}
                onChange={e => setSessionInput(e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4))}
                onKeyDown={e => { if (e.key === 'Enter' && e.repeat) e.preventDefault(); }}
                placeholder="ABCD" maxLength={4} disabled={isLive || busy} readOnly={lab} enterKeyHint="go" />
              <button type="submit" disabled={!canConnect}>连接</button>
            </form>
            {(isLive || busy) && <button className="wide-button secondary-button" onClick={connection.disconnect}>断开连接</button>}
            {canResync && <button className="wide-button secondary-button" onClick={resyncFactory} disabled={connection.syncing}>{connection.syncing ? "正在同步工厂…" : "重新同步工厂"}</button>}
            {connection.error && <p className="error">{connection.error}</p>}
            {connection.notice && <p className="notice">{lab ? connection.notice.replace('游戏端','虚拟端') : connection.notice}</p>}
            <div className="top-actions">
              <button onClick={exportConfig}>导出</button>
            </div>
          </section>

          {missingPeriphs.length > 0 && <details className="float-card" open>
            <summary>缺失外设</summary>
            <div className="peripheral-list">{missingPeriphs.map(periphId => (
              <div className="peripheral-row" key={periphId}>
                <code>{periphId}</code>
                <button className="danger-button" onClick={() => removeMissingPeripheral(periphId)} disabled={!canWrite}>移除</button>
              </div>
            ))}</div>
          </details>}

          {availablePeriphs.length > 0 && <details className="float-card" open>
            <summary>可用外设</summary>
            <div className="peripheral-list">{availablePeriphs.map(periphId => (
              <div className="peripheral-row" key={periphId}>
                <code>{periphId}</code>
                {releasedPeriphs.includes(periphId) && !activeFactory.available[periphId] && <span className="muted">已释放</span>}
                <button onClick={() => addAvailablePeripheral(periphId)} disabled={!canWrite}>添加</button>
              </div>
            ))}</div>
          </details>}
        </div>}
      </Panel>

      <Panel position="top-right" className="float-panel">
        {showPanels && <div className="float-col">
          {(selectedNodeKind || selectedPipe) && <details className="float-card" open key={selectedPipe ? 'pipe:'+selectedPipe.id : 'node:'+selectedNodeId}>
            <summary>检视面板</summary>
            {selectedNodeKind && selectedNodeId ? <>
              <div className="muted">{selectedNodeKind === "machine" ? "机器" : "容器"} · {selectedNodeId}</div>
              {selectedNodeKind === "machine" && <>
                {machineView && (machineView.slotCount>AUTO_FOLD_SLOTS || machineView.folded) && <button className="wide-button secondary-button" onClick={()=>toggleMachine(selectedNodeId,!machineView.folded)}>{machineView.folded?'展开机器':'收起机器'}</button>}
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
              <div className="relations">管道 · {selectedPipe.mode || '默认模式'} · {selectedPipe.filter || '无过滤条件'}
                {[selectedPipe.from,selectedPipe.to].map((id,i) => <button className="link-row" key={i} title={'容器 ID：' + id} onClick={() => focusObject(id)}>{i ? '定位目标' : '定位来源'} · {endpointLabels.get(id) ?? id}</button>)}
              </div>
              <label className="field-label">管道名称</label>
              <input className="filter-input" value={pipeNicknameDraft} onChange={e => setPipeNicknameDraft(e.target.value)} disabled={!isLive} placeholder="可选，例如 主输入" />
              <label htmlFor="pipe-filter" className="field-label">过滤表达式</label>
              <input id="pipe-filter" className="filter-input" value={edgeFilter} onChange={e => setEdgeFilter(e.target.value)} disabled={!isLive} placeholder="留空则全部放行" />
              <button className="wide-button" onClick={saveSelectedPipeFilter} disabled={!canWrite}>保存管道设置</button>
              <button className="wide-button danger-button" onClick={deleteSelectedPipe} disabled={!canWrite}>删除管道</button>
              <FilterGuide key={selectedPipe.id} disabled={!canWrite} onApply={setEdgeFilter} />
            </> : null}
            {jsonError && <p className="error">{jsonError}</p>}
            {waiting && <p className="notice">等待游戏端确认；确认前不会再次发送写请求。</p>}
          </details>}

          <details className="float-card">
            <summary>拆分分组</summary>
            <label className="field-label">机器</label>
            <select className="filter-input" value={groupMachineId} onChange={e => { setGroupMachineId(e.target.value); setGroupSourceId(""); setGroupSlotKeys([]); }}>
              <option value="">选择机器</option>
              {Object.values(activeFactory.machines).map(machine => <option key={machine.id} value={machine.id}>{machine.nickname || machine.id}</option>)}
            </select>
            {sourceFolded && <button className="wide-button secondary-button" onClick={()=>toggleMachine(groupMachineId,false)}>展开机器以拆分槽位</button>}
            {createMachine && !sourceFolded && <>
              <label className="field-label">来源分组</label>
              <select className="filter-input" value={groupSourceId} onChange={e => { setGroupSourceId(e.target.value); setGroupSlotKeys([]); }}>
                <option value="">选择来源分组</option>
                {createMachine.groups.map(id => <option key={id} value={id}>{activeFactory.groups[id] ? groupDisplayName(activeFactory.groups[id]) : id}</option>)}
              </select>
              {createSource && <>
                {/* One click selects every slot that came from the same peripheral,
                    which is how a merged container is split back apart. */}
                <div className="periph-picks">
                  <span className="field-label">按外设</span>
                  {[...new Set(createCandidates.map(slot => slot.periphId))].map(periphId => {
                    const keys = createCandidates.filter(slot => slot.periphId === periphId).map(slotKey);
                    const selected = keys.length > 0 && keys.every(key => groupSlotKeys.includes(key));
                    return <button
                      key={periphId}
                      className={`pick-chip${selected ? " on" : ""}`}
                      title={periphId}
                      onClick={() => setGroupSlotKeys(selected
                        ? groupSlotKeys.filter(key => !keys.includes(key))
                        : [...new Set([...groupSlotKeys, ...keys])])}
                    >{periphId} · {keys.length}</button>;
                  })}
                </div>
                <div className="peripheral-list">{createCandidates.map(slot => {
                  const key = slotKey(slot);
                  return <label className="peripheral-row" key={key}>
                    <input type="checkbox" checked={groupSlotKeys.includes(key)} onChange={() => toggleKey(key, groupSlotKeys, setGroupSlotKeys)} />
                    <code>{key}</code>
                  </label>;
                })}</div>
                <label className="field-label">昵称</label>
                <input className="filter-input" value={groupNicknameDraft} onChange={e => setGroupNicknameDraft(e.target.value)} placeholder="可选" />
                <button className="wide-button" onClick={splitGroup} disabled={!canWrite || groupSlotKeys.length === 0}>拆分分组</button>
              </>}
            </>}
          </details>
        </div>}
      </Panel>

      <Panel position="bottom-left" className="float-footer">
        <span>{connection.stale ? "数据不可信 · 写入已冻结，请重新同步工厂" : isLive ? "在线 · 单次执行" : "离线画布 · 输入会话码后编辑游戏端工厂"}</span>
        <b>{Object.keys(activeFactory.machines).length}</b> 个机器
        <b>{Object.keys(activeFactory.groups).length}</b> 个容器
        <b>{Object.keys(activeFactory.pipes).length}</b> 条管道
        <button className="panel-toggle" onClick={() => setShowPanels(value => !value)}>{showPanels ? "隐藏面板" : "显示面板"}</button>
      </Panel>

      {connection.stale && <Panel position="top-center" className="status-banner stale-banner">
        <span className="stale-title">工厂状态不可信</span>
        <span>{connection.staleReason || "本地数据可能与游戏端不一致"}；已冻结全部写入，请重新同步完整快照。</span>
        <button className="stale-resync" onClick={resyncFactory} disabled={!canResync || connection.syncing}>{connection.syncing ? "正在同步…" : "重新同步工厂"}</button>
      </Panel>}

      {!connection.stale && connection.status !== "connected" && connection.status !== "offline" && <Panel position="top-center" className="status-banner">
        <span className={`status-dot ${isLive ? "online" : ""}`} />
        {statusLabels[connection.status]}
        {connection.error ? ` — ${connection.error}` : ""}
      </Panel>}
    </ReactFlow>
    </PipeRouting>
    {confirmation?.mergeOutcomeUnknown && !connection.stale && <div className="manual-review"><span>上次合并结果未知 · 请核对最新快照</span><button disabled={!isLive || connection.syncing} onClick={() => setConfirmation(null)}>结束人工核对</button></div>}
  </div>;
}

export default function App() { return <ReactFlowProvider><Editor /></ReactFlowProvider>; }
