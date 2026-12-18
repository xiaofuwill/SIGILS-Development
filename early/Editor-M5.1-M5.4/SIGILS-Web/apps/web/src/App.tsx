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
import { factoryToFlow } from "./factoryToFlow";
import { sampleFactory } from "./sampleFactory";
import { useSigilsConnection } from "./websocket/useSigilsConnection";
import {
  buildGroupDelete, buildMachineDelete, buildNicknameEdit,
  buildPeripheralAdd, buildPeripheralDelete, canConnectGroups,
} from "./factoryActions";
import {
  buildGroupCreate, buildGroupSplit, buildSlotTransfer, buildSlotUpdate,
  findGroupOwner, getAssignedSlotKeys, getMachineSlots, slotKey,
} from "./groupActions";

function MachineNode({ data }: { data: { label: string; groups: number } }) {
  return <div className="machine-node"><div className="machine-title">{data.label}</div><div className="machine-meta">Machine · {data.groups} groups</div></div>;
}
function GroupNode({ data }: { data: { label: string; slots: number; fluid: boolean } }) {
  return <div className="group-node"><Handle type="target" position={Position.Left} /><div className="group-title">{data.label}</div><div className="group-meta">{data.fluid ? "Fluid" : "Item"} group · {data.slots} slot(s)</div><Handle type="source" position={Position.Right} /></div>;
}
const nodeTypes = { machine: MachineNode, group: GroupNode };

const statusLabels: Record<string, string> = {
  offline: "Offline canvas", connecting: "Connecting…", joining: "Joining session…",
  loading: "Loading factory…", connected: "Live · Connected", reconnecting: "Reconnecting…", error: "Connection error",
};

function Editor() {
  const [localFactory, setLocalFactory] = useState<Factory>(sampleFactory);
  const [jsonError, setJsonError] = useState("");
  const [selectedFilter, setSelectedFilter] = useState("#warehouse");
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
  const connection = useSigilsConnection();
  const activeFactory = connection.factory ?? localFactory;
  const flow = useMemo(() => factoryToFlow(activeFactory), [activeFactory]);
  const [nodes, setNodes] = useState<Node[]>(flow.nodes);
  const [edges, setEdges] = useState<Edge[]>(flow.edges);

  useEffect(() => {
    setNodes(flow.nodes);
    setEdges(flow.edges);
    if (selectedPipeId && !activeFactory.pipes[selectedPipeId]) setSelectedPipeId("");
  }, [flow, activeFactory, selectedPipeId]);

  const selectedPipe = selectedPipeId ? activeFactory.pipes[selectedPipeId] : undefined;
  const selectedNodeId = selectedNodeIds.length === 1 ? selectedNodeIds[0] : "";
  const selectedMachine = selectedNodeId ? activeFactory.machines[selectedNodeId] : undefined;
  const selectedGroup = selectedNodeId ? activeFactory.groups[selectedNodeId] : undefined;
  const selectedNodeKind = selectedMachine ? "machine" : selectedGroup ? "group" : undefined;
  const selectedNodeLabel = selectedMachine ? (selectedMachine.nickname || selectedMachine.id) : selectedGroup ? (selectedGroup.nickname || selectedGroup.id) : "";
  const isLive = connection.status === "connected";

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
  const createAssignedSlots = createMachine ? getAssignedSlotKeys(activeFactory, createMachine.id) : new Set<string>();
  const createCandidates = !createMachine
    ? []
    : createSource
      ? createSource.slots
      : getMachineSlots(activeFactory, createMachine.id).filter(slot => !createAssignedSlots.has(slotKey(slot)));

  useEffect(() => {
    setSlotDraftKeys(selectedGroup ? selectedGroup.slots.map(slotKey) : []);
    setSlotTargetId("");
  }, [selectedNodeId]);

  function toggleKey(key: string, current: string[], update: (next: string[]) => void) {
    update(current.includes(key) ? current.filter(value => value !== key) : [...current, key]);
  }

  function splitOrCreateGroup() {
    if (!isLive || !createMachine) return;
    const slots = createCandidates.filter(slot => groupSlotKeys.includes(slotKey(slot)));
    try {
      connection.sendRequest(
        createSource
          ? buildGroupSplit(activeFactory, createSource.id, slots, groupNicknameDraft)
          : buildGroupCreate(activeFactory, createMachine.id, slots, groupNicknameDraft),
      );
      setGroupSlotKeys([]);
      setGroupNicknameDraft("");
      setJsonError("");
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "创建 Group 失败");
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


  function saveSelectedNickname() {
    if (!isLive || !selectedNodeKind || !selectedNodeId) return;
    try {
      connection.sendRequest(buildNicknameEdit(activeFactory, selectedNodeKind, selectedNodeId, nicknameDraft.trim()));
      setJsonError("");
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "名称更新失败");
    }
  }

  function deleteSelectedNode() {
    if (!isLive || !selectedNodeKind || !selectedNodeId) return;
    const label = selectedNodeLabel || selectedNodeId;
    const prompt = selectedNodeKind === "machine"
      ? `确定删除 Machine「${label}」及其全部 Groups 和关联 Pipes？此操作会发送批量删除请求。`
      : `确定删除 Group「${label}」及其关联 Pipes？若它是所属 Machine 的最后一个 Group，该 Machine 也会被删除。`;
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
    if (!window.confirm(`从工厂配置中移除缺失外设「${periphId}」及其占用的 Slots？`)) return;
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

  return <div className="app-shell">
    <header className="topbar">
      <div><div className="brand">SIGILS <span>INDEPENDENT EDITOR</span></div><div className="subbrand">Live session editor · M5</div></div>
      <div className="top-actions"><label className="file-button">Import config<input type="file" accept="application/json,.json" disabled={isLive} onChange={e => void importConfig(e.target.files?.[0])} /></label><button onClick={exportConfig}>Export factory.json</button></div>
    </header>
    <main className="workspace">
      <section className="canvas-wrap">
        <div className="canvas-heading"><strong>Factory layout</strong><span>Machine → Group · Pipe connects Groups</span></div>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={(changes: NodeChange[]) => setNodes(current => applyNodeChanges(changes, current))}
          onConnect={connectNodes}
          onEdgesDelete={deleteEdges}
          onNodeDragStop={(_, node) => persistNodePosition(node)}
          onSelectionChange={({ nodes: selected }) => setSelectedNodeIds(selected.map(node => node.id))}
          onEdgeClick={(_, edge) => { setSelectedPipeId(edge.id); setEdgeFilter(activeFactory.pipes[edge.id]?.filter ?? ""); }}
          fitView
          fitViewOptions={{ padding: 0.2 }}
          nodesDraggable
          nodesConnectable={isLive}
          edgesUpdatable={false}
          deleteKeyCode={isLive ? "Delete" : null}
        >
          <Background gap={22} size={1} /><MiniMap pannable zoomable /><Controls />
          <Panel position="bottom-right"><span className="canvas-note">{isLive ? "Live edits are sent to CC and applied after confirmation." : "Offline canvas · connect with a Session Code to edit the game."}</span></Panel>
        </ReactFlow>
      </section>
      <aside className="sidebar">
        <section className="panel"><h2>Connection</h2>
          <div className="status-row"><span className={`status-dot ${isLive ? "online" : ""}`} />{statusLabels[connection.status]}</div>
          <label className="field-label">WebSocket endpoint</label>
          <input className="filter-input" value={connection.endpoint} onChange={e => connection.setEndpoint(e.target.value)} disabled={connection.status !== "offline" && connection.status !== "error"} spellCheck={false} />
          <label className="field-label">Session Code</label>
          <div className="connect-row"><input className="filter-input session-input" value={sessionInput} onChange={e => setSessionInput(e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4))} placeholder="ABCD" maxLength={4} disabled={isLive || ["connecting", "joining", "loading", "reconnecting"].includes(connection.status)} /><button onClick={() => connection.connect(sessionInput)} disabled={isLive || ["connecting", "joining", "loading", "reconnecting"].includes(connection.status) || sessionInput.length !== 4}>Connect</button></div>
          {(isLive || ["connecting", "joining", "loading", "reconnecting"].includes(connection.status)) && <button className="wide-button secondary-button" onClick={connection.disconnect}>Disconnect</button>}
          {connection.error && <p className="error">{connection.error}</p>}
          {connection.notice && <p className="notice">{connection.notice}</p>}
          <p className="muted">在游戏端按 E 开启编辑会话后，输入终端显示的四位大写字母。生产环境请使用 HTTPS 页面连接 WSS 地址。</p>
        </section>
        <section className="panel"><h2>Selected Machine / Group</h2>
          {selectedNodeKind && selectedNodeId ? <>
            <div className="muted">{selectedNodeKind === "machine" ? "Machine" : "Group"} · {selectedNodeId}</div>
            <label className="field-label">Nickname</label>
            <input className="filter-input" value={nicknameDraft} onChange={e => setNicknameDraft(e.target.value)} disabled={!isLive} placeholder="留空则显示 ID" />
            <button className="wide-button" onClick={saveSelectedNickname} disabled={!isLive || nicknameDraft.trim() === (selectedMachine?.nickname ?? selectedGroup?.nickname ?? "")}>Save nickname</button>
            <button className="wide-button danger-button" onClick={deleteSelectedNode} disabled={!isLive}>Delete {selectedNodeKind}</button>
          </> : <p className="muted">在画布中单选一个 Machine 或 Group，即可修改名称或删除。删除操作会由游戏端处理关联关系。</p>}
          {selectedNodeIds.length > 1 && <p className="muted">当前选中了 {selectedNodeIds.length} 个节点；请单选以编辑。</p>}
        </section>
        <section className="panel"><h2>Group slots</h2>
          {selectedGroup && selectedGroupMachineId ? (selectedGroup.fluid ? <p className="muted">流体 Group 的槽位由游戏端维护，不能手工编辑。</p> : <>
            <div className="muted">{selectedGroup.id}</div>
            <div className="peripheral-list">{selectedGroupMachineSlots.map(slot => {
              const key = slotKey(slot);
              const ownedElsewhere = selectedGroupAssignedElsewhere.has(key);
              return <label className="peripheral-row" key={key}>
                <input type="checkbox" checked={slotDraftKeys.includes(key)} disabled={!isLive || ownedElsewhere} onChange={() => toggleKey(key, slotDraftKeys, setSlotDraftKeys)} />
                <code>{key}</code>
                {ownedElsewhere && <span className="muted">其他 Group</span>}
              </label>;
            })}</div>
            <button className="wide-button" onClick={saveSelectedGroupSlots} disabled={!isLive || slotDraftKeys.length === 0}>Save slot list</button>
            <label className="field-label">Move checked slots to</label>
            <select className="filter-input" value={slotTargetId} onChange={e => setSlotTargetId(e.target.value)} disabled={!isLive}>
              <option value="">选择目标 Group</option>
              {selectedGroupSiblings.map(id => <option key={id} value={id}>{activeFactory.groups[id]?.nickname || id}</option>)}
            </select>
            <button className="wide-button secondary-button" onClick={moveSelectedGroupSlots} disabled={!isLive || !slotTargetId}>Move slots</button>
          </>) : <p className="muted">单选一个 Group 可调整它的槽位组合。跨 Machine 的迁移没有原子协议，因此不提供。</p>}
        </section>
        <section className="panel"><h2>Create Group</h2>
          <label className="field-label">Machine</label>
          <select className="filter-input" value={groupMachineId} onChange={e => { setGroupMachineId(e.target.value); setGroupSourceId(""); setGroupSlotKeys([]); }} disabled={!isLive}>
            <option value="">选择 Machine</option>
            {Object.values(activeFactory.machines).map(machine => <option key={machine.id} value={machine.id}>{machine.nickname || machine.id}</option>)}
          </select>
          {createMachine && <>
            <label className="field-label">Slot source</label>
            <select className="filter-input" value={groupSourceId} onChange={e => { setGroupSourceId(e.target.value); setGroupSlotKeys([]); }} disabled={!isLive}>
              <option value="">未分配的槽位</option>
              {createMachine.groups.map(id => <option key={id} value={id}>{activeFactory.groups[id]?.nickname || id}</option>)}
            </select>
            <div className="peripheral-list">{createCandidates.map(slot => {
              const key = slotKey(slot);
              return <label className="peripheral-row" key={key}>
                <input type="checkbox" checked={groupSlotKeys.includes(key)} disabled={!isLive} onChange={() => toggleKey(key, groupSlotKeys, setGroupSlotKeys)} />
                <code>{key}</code>
              </label>;
            })}</div>
            {createCandidates.length === 0 && <p className="muted">没有可用的槽位。</p>}
            <label className="field-label">Nickname</label>
            <input className="filter-input" value={groupNicknameDraft} onChange={e => setGroupNicknameDraft(e.target.value)} placeholder="可选" disabled={!isLive} />
            <button className="wide-button" onClick={splitOrCreateGroup} disabled={!isLive || groupSlotKeys.length === 0}>{groupSourceId ? "Split from Group" : "Create Group"}</button>
          </>}
          <p className="muted">拆分时源 Group 必须保留至少一个槽位；一次操作只包含一个 BatchRequest。</p>
        </section>
        <section className="panel"><h2>Available peripherals</h2>
          {Object.keys(activeFactory.available).length ? <div className="peripheral-list">{Object.keys(activeFactory.available).map((periphId, index) => <div className="peripheral-row" key={periphId}><code>{periphId}</code><button onClick={() => addAvailablePeripheral(periphId, index)} disabled={!isLive}>Add as Machine</button></div>)}</div> : <p className="muted">没有可添加的外设。连接在线会话后，游戏端发现的新外设会显示在这里。</p>}
        </section>
        <section className="panel"><h2>Missing peripherals</h2>
          {Object.keys(activeFactory.missing).length ? <div className="peripheral-list">{Object.keys(activeFactory.missing).map(periphId => <div className="peripheral-row" key={periphId}><code>{periphId}</code><button className="danger-button" onClick={() => removeMissingPeripheral(periphId)} disabled={!isLive}>Remove</button></div>)}</div> : <p className="muted">没有缺失外设。</p>}
        </section>
        <section className="panel"><h2>Selected Pipe</h2>
          {selectedPipe ? <><div className="muted">{selectedPipe.from} → {selectedPipe.to}</div><label className="field-label">Create / item filter</label><input className="filter-input" value={edgeFilter} onChange={e => setEdgeFilter(e.target.value)} disabled={!isLive} placeholder="e.g. #warehouse" /><button className="wide-button" onClick={saveSelectedPipeFilter} disabled={!isLive}>Save filter to game</button></> : <p className="muted">点击画布中的 Pipe 连线以编辑过滤表达式。实时连接后可保存到游戏端。</p>}
        </section>
        <section className="panel"><h2>Create filter helper</h2><p className="muted">Syntax reference only. The game-side v4.3 filter remains authoritative.</p><input className="filter-input" value={selectedFilter} onChange={e => setSelectedFilter(e.target.value)} aria-label="Filter expression" /><div className="filter-preview">Expression preserved exactly: <code>{selectedFilter || "(empty)"}</code></div><div className="examples">{FILTER_EXAMPLES.slice(0, 5).map(item => <button className="example" key={item.expression} onClick={() => setSelectedFilter(item.expression)}><code>{item.expression}</code><span>{item.meaning}</span></button>)}</div></section>
        <section className="panel"><h2>Config</h2><p className="muted">{isLive ? "当前数据来自游戏端；导入已禁用，避免本地快照覆盖在线状态。导出可保存当前快照。" : "离线模式下可在浏览器本地导入 / 导出 factory.json。"}</p>{jsonError && <p className="error">{jsonError}</p>}<div className="config-counts"><div><b>{Object.keys(activeFactory.machines).length}</b><span>Machines</span></div><div><b>{Object.keys(activeFactory.groups).length}</b><span>Groups</span></div><div><b>{Object.keys(activeFactory.pipes).length}</b><span>Pipes</span></div></div></section>
      </aside>
    </main>
  </div>;
}

export default function App() { return <ReactFlowProvider><Editor /></ReactFlowProvider>; }
