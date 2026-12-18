import { useEffect, useMemo, useState } from "react";
import ReactFlow, {
  applyNodeChanges,
  Background,
  Controls,
  Handle,
  MiniMap,
  Position,
  Panel,
  ReactFlowProvider,
  type Connection,
  type Edge,
  type Node,
  type NodeChange,
} from "reactflow";
import { validateFactoryReferences, validateFactoryShape, type Factory } from "../../../packages/factory-model/src/index";
import { FILTER_EXAMPLES } from "../../../packages/filter-syntax/src/index";
import { factoryToFlow, periphColor, type GroupNodeData, type MachineNodeData } from "./factoryToFlow";
import { sampleFactory } from "./sampleFactory";
import { useSigilsConnection } from "./websocket/useSigilsConnection";
import {
  buildGroupDelete, buildMachineDelete, buildNicknameEdit,
  buildPeripheralAdd, buildPeripheralDelete, canConnectGroups,
} from "./factoryActions";
import {
  buildGroupSplit, buildSlotTransfer, buildSlotUpdate,
  findGroupOwner, getAssignedSlotKeys, getMachineSlots, slotKey,
} from "./groupActions";

function MachineNode({ data }: { data: MachineNodeData }) {
  return <div className={`machine-node${data.missing ? " is-missing" : ""}`}>
    <div className="machine-title">{data.label}</div>
    <div className="machine-meta">机器 · {data.groupCount} 个分组</div>
    {data.missing && <div className="node-missing">外设缺失</div>}
  </div>;
}
function GroupNode({ data }: { data: GroupNodeData }) {
  return <div className={`group-node${data.fluid ? " is-fluid" : ""}${data.missing ? " is-missing" : ""}`}>
    <Handle type="target" position={Position.Left} />
    <div className="group-head">
      <span className="group-title" title={data.label}>{data.label}</span>
      <button className="group-fold nodrag" onClick={event => { event.stopPropagation(); data.onToggle?.(); }} title={data.collapsed ? "展开槽位" : "收起槽位"}>
        {data.collapsed ? "▸" : "▾"}
      </button>
    </div>
    {data.collapsed
      ? <div className="group-meta">{data.fluid ? "液体" : "物品"} · {data.slots.length} 个槽位</div>
      : data.slots.length
        ? <div className="group-slots">{data.slots.map((slot, index) => (
          <span key={`${slot.periphId}#${slot.slot ?? "fluid"}-${index}`} className="group-slot" style={{ backgroundColor: periphColor(slot.periphId) }} title={`${slot.periphId} #${slot.slot ?? "液体"}`}>
            {slot.slot ?? "液"}
          </span>
        ))}</div>
        : <div className="group-meta">无槽位</div>}
    {data.missing && <div className="node-missing">外设缺失</div>}
    <Handle type="source" position={Position.Right} />
  </div>;
}
const nodeTypes = { machine: MachineNode, group: GroupNode };

const statusLabels: Record<string, string> = {
  offline: "离线画布", connecting: "正在连接…", joining: "正在加入会话…",
  loading: "正在载入工厂数据…", connected: "在线 · 已连接", reconnecting: "正在重连…", error: "连接出错",
};

function Editor() {
  const [localFactory, setLocalFactory] = useState<Factory>(sampleFactory);
  const [jsonError, setJsonError] = useState("");
  const [sessionInput, setSessionInput] = useState("");
  const [selectedPipeId, setSelectedPipeId] = useState("");
  const [edgeFilter, setEdgeFilter] = useState("");
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  const [nicknameDraft, setNicknameDraft] = useState("");
  const [groupMachineId, setGroupMachineId] = useState("");
  const [groupSourceId, setGroupSourceId] = useState("");
  const [groupNicknameDraft, setGroupNicknameDraft] = useState("");
  const [groupSlotKeys, setGroupSlotKeys] = useState<string[]>([]);
  const [slotDraftKeys, setSlotDraftKeys] = useState<string[]>([]);
  const [slotTargetId, setSlotTargetId] = useState("");
  const [showPanels, setShowPanels] = useState(() => window.innerWidth >= 1100);
  const [collapsedGroups, setCollapsedGroups] = useState<string[]>([]);
  const connection = useSigilsConnection();
  const activeFactory = connection.factory ?? localFactory;
  const flow = useMemo(() => factoryToFlow(activeFactory, {
    collapsedGroups: new Set(collapsedGroups),
    onToggleGroup: groupId => setCollapsedGroups(previous => previous.includes(groupId) ? previous.filter(id => id !== groupId) : [...previous, groupId]),
  }), [activeFactory, collapsedGroups]);
  const [nodes, setNodes] = useState<Node[]>(flow.nodes);
  const [edges, setEdges] = useState<Edge[]>(flow.edges);

  const selectedPipe = selectedPipeId ? activeFactory.pipes[selectedPipeId] : undefined;
  const selectedNodeId = selectedNodeIds.length === 1 ? selectedNodeIds[0] : "";
  const selectedMachine = selectedNodeId ? activeFactory.machines[selectedNodeId] : undefined;
  const selectedGroup = selectedNodeId ? activeFactory.groups[selectedNodeId] : undefined;
  const selectedNodeKind = selectedMachine ? "machine" : selectedGroup ? "group" : undefined;
  const selectedNodeLabel = selectedMachine ? (selectedMachine.nickname || selectedMachine.id) : selectedGroup ? (selectedGroup.nickname || selectedGroup.id) : "";
  const isLive = connection.status === "connected";
  // One in-flight mutation is enough; further clicks would duplicate the write.
  const waiting = connection.pendingCount > 0;
  const canWrite = isLive && !waiting;

  // React Flow nodes are rebuilt whenever the Factory changes, which drops the
  // selection flags. Keep the local drag positions and re-apply the selection so
  // the inspector panel survives well after the mouse button is released.
  useEffect(() => {
    setNodes(current => {
      const positions = new Map(current.map(node => [node.id, node.position]));
      return flow.nodes.map(node => ({
        ...node,
        position: positions.get(node.id) ?? node.position,
        selected: node.id === selectedNodeId,
      }));
    });
    setEdges(flow.edges.map(edge => ({ ...edge, selected: edge.id === selectedPipeId })));
    if (selectedPipeId && !activeFactory.pipes[selectedPipeId]) setSelectedPipeId("");
  }, [flow, activeFactory, selectedNodeId, selectedPipeId]);

  useEffect(() => {
    setNicknameDraft(selectedMachine?.nickname ?? selectedGroup?.nickname ?? "");
  }, [selectedNodeId, selectedMachine?.nickname, selectedGroup?.nickname]);

  const selectedGroupMachineId = selectedGroup ? findGroupOwner(activeFactory, selectedGroup.id) : undefined;
  const selectedGroupMachineSlots = selectedGroupMachineId ? getMachineSlots(activeFactory, selectedGroupMachineId) : [];
  const selectedGroupAssignedElsewhere = selectedGroupMachineId
    ? getAssignedSlotKeys(activeFactory, selectedGroupMachineId, selectedGroup?.id)
    : new Set<string>();
  const selectedGroupSiblings = selectedGroupMachineId
    ? (activeFactory.machines[selectedGroupMachineId]?.groups ?? []).filter(id => id !== selectedGroup?.id)
    : [];
  const createMachine = groupMachineId ? activeFactory.machines[groupMachineId] : undefined;
  const createSource = groupSourceId ? activeFactory.groups[groupSourceId] : undefined;
  // The Factory snapshot carries no inventory capacity, so only slots that an
  // existing group already references can be confirmed. There is deliberately no
  // "unassigned slots" source until CC exposes a capacity API.
  const createCandidates = createSource ? createSource.slots : [];

  useEffect(() => {
    setSlotDraftKeys(selectedGroup ? selectedGroup.slots.map(slotKey) : []);
    setSlotTargetId("");
  }, [selectedNodeId]);

  function toggleKey(key: string, current: string[], update: (next: string[]) => void) {
    update(current.includes(key) ? current.filter(value => value !== key) : [...current, key]);
  }

  function splitGroup() {
    if (!isLive || !createSource) return;
    const slots = createCandidates.filter(slot => groupSlotKeys.includes(slotKey(slot)));
    try {
      connection.sendRequest(buildGroupSplit(activeFactory, createSource.id, slots, groupNicknameDraft));
      setGroupSlotKeys([]);
      setGroupNicknameDraft("");
      setJsonError("");
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "拆分分组失败");
    }
  }

  function saveSelectedGroupSlots() {
    if (!isLive || !selectedGroup) return;
    const slots = selectedGroupMachineSlots.filter(slot => slotDraftKeys.includes(slotKey(slot)));
    try {
      connection.sendRequest(buildSlotUpdate(activeFactory, selectedGroup.id, slots));
      setJsonError("");
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "更新槽位失败");
    }
  }

  function moveSelectedGroupSlots() {
    if (!isLive || !selectedGroup || !slotTargetId) return;
    const moving = selectedGroup.slots.filter(slot => slotDraftKeys.includes(slotKey(slot)));
    try {
      connection.sendRequest(buildSlotTransfer(activeFactory, selectedGroup.id, slotTargetId, moving));
      setJsonError("");
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "移动槽位失败");
    }
  }


  function resyncFactory() {
    if (!isLive) return;
    try {
      connection.sendRequest({ type: "FactoryGet" });
      setJsonError("");
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "重新同步失败");
    }
  }

  function saveSelectedNickname() {
    if (!isLive || !selectedNodeKind || !selectedNodeId) return;
    try {
      connection.sendRequest(buildNicknameEdit(activeFactory, selectedNodeKind, selectedNodeId, nicknameDraft.trim()));
      setJsonError("");
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "名称更新失败");
    }
  }

  function pipesTouching(groupIds: string[]): number {
    const ids = new Set(groupIds);
    return Object.values(activeFactory.pipes).filter(pipe => ids.has(pipe.from) || ids.has(pipe.to)).length;
  }

  function deleteSelectedNode() {
    if (!isLive || !selectedNodeKind || !selectedNodeId) return;
    const label = selectedNodeLabel || selectedNodeId;

    let prompt: string;
    if (selectedNodeKind === "machine") {
      const machine = activeFactory.machines[selectedNodeId];
      const groups = machine?.groups ?? [];
      prompt = `删除机器「${label}」：会级联删除 ${groups.length} 个分组、${pipesTouching(groups)} 条关联管道。删除后由游戏端处理，无法在编辑器内撤销。继续？`;
    } else {
      const ownerId = findGroupOwner(activeFactory, selectedNodeId);
      const owner = ownerId ? activeFactory.machines[ownerId] : undefined;
      const removesMachine = owner ? owner.groups.length === 1 : false;
      prompt = `删除分组「${label}」：会级联删除 ${pipesTouching([selectedNodeId])} 条关联管道${removesMachine ? `，并删除机器「${owner?.nickname || owner?.id}」` : ""}。继续？`;
    }

    if (!window.confirm(prompt)) return;
    try {
      const request = selectedNodeKind === "machine"
        ? buildMachineDelete(activeFactory, selectedNodeId)
        : buildGroupDelete(selectedNodeId);
      connection.sendRequest(request);
      setSelectedNodeIds([]);
      setJsonError("");
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "删除请求失败");
    }
  }

  function addAvailablePeripheral(periphId: string, index: number) {
    if (!isLive) return;
    try {
      connection.sendRequest(buildPeripheralAdd(periphId, { x: 40 + (index % 3) * 60, y: 80 + Math.floor(index / 3) * 60 }));
      setJsonError("");
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "添加外设失败");
    }
  }

  function removeMissingPeripheral(periphId: string) {
    if (!isLive) return;
    const affected = Object.values(activeFactory.groups).filter(group => group.slots.some(slot => slot.periphId === periphId));
    const slotCount = affected.reduce((total, group) => total + group.slots.filter(slot => slot.periphId === periphId).length, 0);
    const emptied = affected.filter(group => group.slots.every(slot => slot.periphId === periphId)).map(group => group.id);
    const prompt = `移除外设「${periphId}」：会清除 ${slotCount} 个槽位${emptied.length ? `，并删除 ${emptied.length} 个分组、${pipesTouching(emptied)} 条关联管道` : ""}。继续？`;
    if (!window.confirm(prompt)) return;
    try {
      connection.sendRequest(buildPeripheralDelete(periphId));
      setJsonError("");
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "移除外设失败");
    }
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

  async function importConfig(file?: File) {
    if (!file) return;
    if (isLive) { setJsonError("实时连接期间禁止本地导入覆盖画布；请先断开连接。"); return; }
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("JSON root must be an object");
      const shapeIssues = validateFactoryShape(parsed);
      if (shapeIssues.length) throw new Error(shapeIssues.slice(0, 3).map(issue => `${issue.path}: ${issue.message}`).join("; "));
      const candidate = parsed as Factory;
      const referenceIssues = validateFactoryReferences(candidate);
      if (referenceIssues.length) throw new Error(referenceIssues.slice(0, 3).map(issue => `${issue.path}: ${issue.message}`).join("; "));
      setLocalFactory(candidate);
      setJsonError("");
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "Invalid factory JSON");
    }
  }

  function connectNodes(connectionLine: Connection) {
    if (!isLive || !connectionLine.source || !connectionLine.target) return;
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
    if (!isLive) return;
    for (const edge of deleted) {
      try { connection.sendRequest({ type: "PipeDel", pipeId: edge.id }); }
      catch (error) { setJsonError(error instanceof Error ? error.message : "PipeDel 发送失败"); }
    }
  }

  function persistNodePosition(node: Node) {
    if (!isLive) return;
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

  function saveSelectedPipeFilter() {
    if (!isLive || !selectedPipe) return;
    try {
      connection.sendRequest({ type: "PipeEdit", pipeId: selectedPipe.id, edits: { filter: edgeFilter } });
      setJsonError("");
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "PipeEdit 发送失败");
    }
  }

  const busy = ["connecting", "joining", "loading", "reconnecting"].includes(connection.status);

  return <div className="canvas-app">
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      onNodesChange={(changes: NodeChange[]) => setNodes(current => applyNodeChanges(changes, current))}
      onConnect={connectNodes}
      onEdgesDelete={deleteEdges}
      onNodeDragStop={(_, node) => persistNodePosition(node)}
      onNodeClick={(_, node) => { setSelectedNodeIds([node.id]); setSelectedPipeId(""); }}
      onEdgeClick={(_, edge) => { setSelectedPipeId(edge.id); setSelectedNodeIds([]); setEdgeFilter(activeFactory.pipes[edge.id]?.filter ?? ""); }}
      onPaneClick={() => { setSelectedNodeIds([]); setSelectedPipeId(""); }}
      fitView
      fitViewOptions={{ padding: 0.25 }}
      nodesDraggable
      nodesConnectable={isLive}
      edgesUpdatable={false}
      deleteKeyCode={isLive ? "Delete" : null}
    >
      <Background gap={22} size={1} />
      <MiniMap pannable zoomable />
      <Controls />

      <Panel position="top-left" className="float-panel">
        {showPanels && <div className="float-col">
          <section className="float-card">
            <div className="brand">SIGILS <span>独立编辑器</span></div>
            <div className="status-row"><span className={`status-dot ${isLive ? "online" : ""}`} />{statusLabels[connection.status]}</div>
            <label className="field-label">服务端地址</label>
            <input className="filter-input" value={connection.endpoint} onChange={e => connection.setEndpoint(e.target.value)} disabled={connection.status !== "offline" && connection.status !== "error"} spellCheck={false} />
            <label className="field-label">会话码</label>
            <div className="connect-row">
              <input className="filter-input session-input" value={sessionInput} onChange={e => setSessionInput(e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4))} placeholder="ABCD" maxLength={4} disabled={isLive || busy} />
              <button onClick={() => connection.connect(sessionInput)} disabled={isLive || busy || sessionInput.length !== 4}>连接</button>
            </div>
            {(isLive || busy) && <button className="wide-button secondary-button" onClick={connection.disconnect}>断开连接</button>}
            {isLive && <button className="wide-button secondary-button" onClick={resyncFactory}>重新同步工厂</button>}
            {connection.error && <p className="error">{connection.error}</p>}
            {connection.notice && <p className="notice">{connection.notice}</p>}
            <div className="top-actions">
              <label className="file-button">导入<input type="file" accept="application/json,.json" disabled={isLive} onChange={e => void importConfig(e.target.files?.[0])} /></label>
              <button onClick={exportConfig}>导出</button>
            </div>
            <p className="muted">游戏端按 E 生成四位会话码；断开或重启后浏览器会自动重连并重新拉取快照。</p>
          </section>

          <details className="float-card" open>
            <summary>缺失外设</summary>
            {Object.keys(activeFactory.missing).length ? <div className="peripheral-list">{Object.keys(activeFactory.missing).map(periphId => <div className="peripheral-row" key={periphId}><code>{periphId}</code><button className="danger-button" onClick={() => removeMissingPeripheral(periphId)} disabled={!canWrite}>移除</button></div>)}</div> : <p className="muted">没有缺失外设。</p>}
          </details>

          <details className="float-card">
            <summary>可用外设</summary>
            {Object.keys(activeFactory.available).length ? <div className="peripheral-list">{Object.keys(activeFactory.available).map((periphId, index) => <div className="peripheral-row" key={periphId}><code>{periphId}</code><button onClick={() => addAvailablePeripheral(periphId, index)} disabled={!canWrite}>添加为机器</button></div>)}</div> : <p className="muted">没有可添加的外设。</p>}
          </details>
        </div>}
      </Panel>

      <Panel position="top-right" className="float-panel">
        {showPanels && <div className="float-col">
          <details className="float-card" open>
            <summary>检视面板</summary>
            {selectedNodeKind && selectedNodeId ? <>
              <div className="muted">{selectedNodeKind === "machine" ? "机器" : "分组"} · {selectedNodeId}</div>
              <label className="field-label">昵称</label>
              <input className="filter-input" value={nicknameDraft} onChange={e => setNicknameDraft(e.target.value)} disabled={!isLive} placeholder="留空则显示 ID" />
              <button className="wide-button" onClick={saveSelectedNickname} disabled={!canWrite || nicknameDraft.trim() === (selectedMachine?.nickname ?? selectedGroup?.nickname ?? "")}>保存昵称</button>
              <button className="wide-button danger-button" onClick={deleteSelectedNode} disabled={!canWrite}>删除{selectedNodeKind === "machine" ? "机器" : "分组"}</button>
            </> : selectedPipe ? <>
              <div className="muted">管道 · {selectedPipe.from} → {selectedPipe.to}</div>
              <label className="field-label">物品过滤表达式</label>
              <input className="filter-input" value={edgeFilter} onChange={e => setEdgeFilter(e.target.value)} disabled={!isLive} placeholder="例如 #warehouse" />
              <button className="wide-button" onClick={saveSelectedPipeFilter} disabled={!canWrite}>保存过滤到游戏端</button>
              <div className="examples">{FILTER_EXAMPLES.slice(0, 3).map(item => <button className="example" key={item.expression} onClick={() => setEdgeFilter(item.expression)}><code>{item.expression}</code><span>{item.meaning}</span></button>)}</div>
            </> : <p className="muted">点击画布中的机器、分组或管道即可编辑；选中会一直保留，不需要按住鼠标。</p>}
            {jsonError && <p className="error">{jsonError}</p>}
            {waiting && <p className="notice">等待游戏端确认；确认前不会再次发送写请求。</p>}
          </details>

          <details className="float-card">
            <summary>分组槽位</summary>
            {selectedGroup && selectedGroupMachineId ? (selectedGroup.fluid ? <p className="muted">液体分组的槽位由游戏端维护，不能手工编辑。</p> : <>
              <div className="muted">{selectedGroup.id}</div>
              <div className="peripheral-list">{selectedGroupMachineSlots.map(slot => {
                const key = slotKey(slot);
                const ownedElsewhere = selectedGroupAssignedElsewhere.has(key);
                return <label className="peripheral-row" key={key}>
                  <input type="checkbox" checked={slotDraftKeys.includes(key)} disabled={!isLive || ownedElsewhere} onChange={() => toggleKey(key, slotDraftKeys, setSlotDraftKeys)} />
                  <code>{key}</code>
                  {ownedElsewhere && <span className="muted">属于其他分组</span>}
                </label>;
              })}</div>
              <button className="wide-button" onClick={saveSelectedGroupSlots} disabled={!canWrite || slotDraftKeys.length === 0}>保存槽位</button>
              <label className="field-label">将勾选槽位移动到</label>
              <select className="filter-input" value={slotTargetId} onChange={e => setSlotTargetId(e.target.value)} disabled={!isLive}>
                <option value="">选择目标分组</option>
                {selectedGroupSiblings.map(id => <option key={id} value={id}>{activeFactory.groups[id]?.nickname || id}</option>)}
              </select>
              <button className="wide-button secondary-button" onClick={moveSelectedGroupSlots} disabled={!canWrite || !slotTargetId}>移动槽位</button>
            </>) : <p className="muted">选中一个分组可调整槽位组合；暂不支持跨机器迁移。</p>}
          </details>

          <details className="float-card">
            <summary>拆分分组</summary>
            <label className="field-label">机器</label>
            <select className="filter-input" value={groupMachineId} onChange={e => { setGroupMachineId(e.target.value); setGroupSourceId(""); setGroupSlotKeys([]); }}>
              <option value="">选择机器</option>
              {Object.values(activeFactory.machines).map(machine => <option key={machine.id} value={machine.id}>{machine.nickname || machine.id}</option>)}
            </select>
            {createMachine && <>
              <label className="field-label">来源分组</label>
              <select className="filter-input" value={groupSourceId} onChange={e => { setGroupSourceId(e.target.value); setGroupSlotKeys([]); }}>
                <option value="">选择来源分组</option>
                {createMachine.groups.map(id => <option key={id} value={id}>{activeFactory.groups[id]?.nickname || id}</option>)}
              </select>
              {createSource && <>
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
            <p className="muted">游戏端快照不含库存总容量，无法确认「未分配槽位」；只能从现有分组拆出。源分组必须至少保留一个槽位。拆分需要在线会话。</p>
          </details>
        </div>}
      </Panel>

      <Panel position="bottom-left" className="float-footer">
        <span>{isLive ? "在线 · 修改需游戏端确认后才会显示" : "离线画布 · 输入会话码后编辑游戏端工厂"}</span>
        <b>{Object.keys(activeFactory.machines).length}</b> 个机器
        <b>{Object.keys(activeFactory.groups).length}</b> 个分组
        <b>{Object.keys(activeFactory.pipes).length}</b> 条管道
        <button className="panel-toggle" onClick={() => setShowPanels(value => !value)}>{showPanels ? "隐藏面板" : "显示面板"}</button>
      </Panel>

      {connection.status !== "connected" && connection.status !== "offline" && <Panel position="top-center" className="status-banner">
        <span className={`status-dot ${isLive ? "online" : ""}`} />
        {statusLabels[connection.status]}
        {connection.error ? ` — ${connection.error}` : ""}
      </Panel>}
    </ReactFlow>
  </div>;
}

export default function App() { return <ReactFlowProvider><Editor /></ReactFlowProvider>; }
