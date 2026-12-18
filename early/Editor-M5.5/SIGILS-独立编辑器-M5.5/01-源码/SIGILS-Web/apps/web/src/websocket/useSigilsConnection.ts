import { useCallback, useEffect, useRef, useState } from "react";
import { patch, type Delta } from "jsondiffpatch";
import {
  validateFactoryReferences,
  validateFactoryShape,
  type Factory,
} from "../../../../packages/factory-model/src/index";
import type { ConfirmationResponse } from "../../../../packages/protocol/src/index";
import { isFactoryUpdateRequestType } from "../../../../packages/protocol/src/index";

export type ConnectionStatus = "offline" | "connecting" | "joining" | "loading" | "connected" | "reconnecting" | "error";

type PendingRequest = { type: string; timer: number };
type ConnectionOptions = {
  onFactoryUpdate?: (factory: Factory) => void;
};

const RECONNECT_DELAY_MS = 3000;
const REQUEST_TIMEOUT_MS = 15000;
const HEARTBEAT_INTERVAL_MS = 45000;
const HEARTBEAT_TIMEOUT_MS = 60000;

/** Editor-originated messages that are not factory mutations. */
const EDITOR_MESSAGE_TYPES = new Set(["FactoryGet", "SessionJoin", "SessionClose", "BatchRequest"]);

/**
 * Reject anything the v4.3 controller would silently ignore. A batch item with an
 * unknown type still produces `ok: true`, so a typo must be caught before sending.
 */
function assertSupportedRequest(request: { type: string; [key: string]: unknown }): void {
  if (isFactoryUpdateRequestType(request.type)) return;
  if (!EDITOR_MESSAGE_TYPES.has(request.type)) throw new Error(`不支持的消息类型：${request.type}`);
  if (request.type !== "BatchRequest") return;

  const requests = request.requests;
  if (!Array.isArray(requests) || requests.length === 0) throw new Error("BatchRequest 至少需要包含一个请求。");
  for (const child of requests) {
    const type = (child as { type?: unknown } | null)?.type;
    if (!isFactoryUpdateRequestType(type)) throw new Error(`BatchRequest 包含不支持的类型：${String(type)}`);
  }
}

function newRequestId(): string {
  return crypto.randomUUID();
}

function validateAndFreezeFactory(value: unknown): Factory {
  const shape = validateFactoryShape(value);
  if (shape.length) throw new Error(`Factory 格式错误：${shape.slice(0, 3).map(v => `${v.path}: ${v.message}`).join("；")}`);
  const factory = value as Factory;
  const references = validateFactoryReferences(factory);
  if (references.length) throw new Error(`Factory 引用错误：${references.slice(0, 3).map(v => `${v.path}: ${v.message}`).join("；")}`);
  return factory;
}

function applyDiffs(current: Factory, diffs: unknown): Factory {
  if (!Array.isArray(diffs)) throw new Error("服务端返回的 diff 不是数组");
  let next = structuredClone(current);
  for (const diff of diffs) {
    // jsondiffpatch.patch mutates its left-hand object; always patch a private clone.
    next = patch(next, diff as Delta) as Factory;
    if (!next || typeof next !== "object") throw new Error("应用工厂 diff 后得到无效数据");
  }
  return validateAndFreezeFactory(next);
}

export function useSigilsConnection(options: ConnectionOptions = {}) {
  const [status, setStatus] = useState<ConnectionStatus>("offline");
  const [factory, setFactory] = useState<Factory | null>(null);
  const factoryRef = useRef<Factory | null>(null);
  const [sessionCode, setSessionCode] = useState("");
  const [endpoint, setEndpoint] = useState(import.meta.env.VITE_SIGILS_WS_URL || "ws://localhost:3000");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingCount, setPendingCount] = useState(0);
  const socketRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | undefined>(undefined);
  const heartbeatTimerRef = useRef<number | undefined>(undefined);
  const heartbeatDeadlineRef = useRef<number | undefined>(undefined);
  const shouldReconnectRef = useRef(false);
  const generationRef = useRef(0);
  const pendingRef = useRef(new Map<string, PendingRequest>());
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const clearPending = useCallback((message: string) => {
    for (const pending of pendingRef.current.values()) {
      window.clearTimeout(pending.timer);
    }
    if (pendingRef.current.size) setNotice(message);
    pendingRef.current.clear();
    setPendingCount(0);
  }, []);

  const stopTimers = useCallback(() => {
    if (reconnectTimerRef.current !== undefined) window.clearTimeout(reconnectTimerRef.current);
    if (heartbeatTimerRef.current !== undefined) window.clearInterval(heartbeatTimerRef.current);
    if (heartbeatDeadlineRef.current !== undefined) window.clearTimeout(heartbeatDeadlineRef.current);
    reconnectTimerRef.current = undefined;
    heartbeatTimerRef.current = undefined;
    heartbeatDeadlineRef.current = undefined;
  }, []);

  const sendRaw = useCallback((message: { type: string; reqId: string; [key: string]: unknown }) => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) throw new Error("当前没有可用的 WebSocket 连接");
    socket.send(JSON.stringify(message));
  }, []);

  const sendRequest = useCallback(<T extends { type: string }>(request: T) => {
    assertSupportedRequest(request as { type: string; [key: string]: unknown });
    const reqId = newRequestId();
    const message = { ...request, reqId };
    const timer = window.setTimeout(() => {
      pendingRef.current.delete(reqId);
      setPendingCount(pendingRef.current.size);
      const message = `${request.type} 请求超时，结果未知；请点击「重新同步工厂」确认当前状态。`;
      setNotice(message);
      if (request.type === "FactoryGet" || request.type === "SessionJoin") {
        setStatus("error");
        setError(message);
      }
    }, REQUEST_TIMEOUT_MS);
    pendingRef.current.set(reqId, { type: request.type, timer });
    setPendingCount(pendingRef.current.size);
    try {
      sendRaw(message as { type: string; reqId: string; [key: string]: unknown });
    } catch (sendError) {
      window.clearTimeout(timer);
      pendingRef.current.delete(reqId);
      setPendingCount(pendingRef.current.size);
      throw sendError;
    }
    return reqId;
  }, [sendRaw]);

  const applyIncomingDiff = useCallback((diffs: unknown) => {
    const current = factoryRef.current;
    if (!current) {
      setError("收到工厂变更时尚未加载初始工厂快照，已忽略该变更。请重新连接。");
      return;
    }
    try {
      const next = applyDiffs(current, diffs);
      factoryRef.current = next;
      setFactory(next);
      optionsRef.current.onFactoryUpdate?.(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "无法应用工厂变更");
    }
  }, []);

  const handleMessage = useCallback((raw: unknown, socket: WebSocket) => {
    if (socket !== socketRef.current) return;
    if (raw === "pong") {
      if (heartbeatDeadlineRef.current !== undefined) window.clearTimeout(heartbeatDeadlineRef.current);
      heartbeatDeadlineRef.current = undefined;
      return;
    }
    if (typeof raw !== "string") return;

    let message: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || typeof (parsed as Record<string, unknown>).type !== "string") {
        throw new Error("消息格式无效");
      }
      message = parsed as Record<string, unknown>;
    } catch (cause) {
      setError(cause instanceof Error ? `收到无效消息：${cause.message}` : "收到无效消息");
      return;
    }

    if (message.type === "ConfirmationResponse") {
      const response = message as unknown as ConfirmationResponse & Record<string, unknown>;
      if (response.reqId) {
        const pending = pendingRef.current.get(response.reqId);
        if (pending) {
          window.clearTimeout(pending.timer);
          pendingRef.current.delete(response.reqId);
          setPendingCount(pendingRef.current.size);
        }
      }
      if (!response.ok) {
        const detail = `${String(response.message || "请求失败")}${response.error ? ` (${String(response.error)})` : ""}`;
        if (response.respondingTo === "SessionJoin") {
          shouldReconnectRef.current = false;
          setStatus("error");
          setError(`加入会话失败：${detail}`);
          socket.close(4009, "Session join failed");
          return;
        }
        setNotice(`${String(response.respondingTo)}：${detail}`);
        return;
      }
      if (response.respondingTo === "SessionJoin") {
        setStatus("loading");
        setError("");
        try {
          sendRequest({ type: "FactoryGet" });
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : "无法请求工厂数据");
        }
        return;
      }
      if (response.respondingTo === "FactoryGet") {
        try {
          const next = validateAndFreezeFactory(message.factory);
          factoryRef.current = next;
          setFactory(next);
          optionsRef.current.onFactoryUpdate?.(next);
          setStatus("connected");
          setError("");
          setNotice("已同步游戏端工厂数据");
        } catch (cause) {
          setStatus("error");
          setError(cause instanceof Error ? cause.message : "工厂数据校验失败");
        }
        return;
      }
      if (Array.isArray(message.diff)) applyIncomingDiff(message.diff);
      return;
    }

    if (message.type === "CcUpdatedFactory") {
      applyIncomingDiff(message.diff);
      return;
    }
    if (message.type === "IdleTimeout") {
      shouldReconnectRef.current = false;
      setStatus("offline");
      setError(`游戏端因空闲关闭会话：${String(message.message || "Idle timeout")}`);
      socket.close();
      return;
    }
    if (message.type === "SessionClose") {
      shouldReconnectRef.current = false;
      setStatus("offline");
      setError("游戏端已主动关闭编辑会话。");
      socket.close();
    }
  }, [applyIncomingDiff, sendRequest]);

  const openSocket = useCallback((generation: number, code: string, isReconnect = false) => {
    if (generation !== generationRef.current || !shouldReconnectRef.current) return;
    setStatus(isReconnect ? "reconnecting" : "connecting");
    setError("");
    let socket: WebSocket;
    try {
      socket = new WebSocket(endpoint);
    } catch (cause) {
      setStatus("error");
      setError(cause instanceof Error ? cause.message : "无法创建 WebSocket");
      return;
    }
    socketRef.current = socket;

    socket.addEventListener("open", () => {
      if (socket !== socketRef.current) return;
      setStatus("joining");
      setError("");
      heartbeatTimerRef.current = window.setInterval(() => {
        if (socket.readyState !== WebSocket.OPEN) return;
        if (heartbeatDeadlineRef.current !== undefined) {
          socket.close(4008, "Heartbeat timeout");
          return;
        }
        socket.send("ping");
        heartbeatDeadlineRef.current = window.setTimeout(() => {
          socket.close(4008, "Heartbeat timeout");
        }, HEARTBEAT_TIMEOUT_MS);
      }, HEARTBEAT_INTERVAL_MS);
      try {
        sendRequest({ type: "SessionJoin", sessionId: code });
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "发送 SessionJoin 失败");
        socket.close();
      }
    });
    socket.addEventListener("message", event => handleMessage(event.data, socket));
    socket.addEventListener("error", () => {
      if (socket === socketRef.current) setError("WebSocket 连接发生错误；将尝试重新连接。");
    });
    socket.addEventListener("close", () => {
      if (socket !== socketRef.current) return;
      stopTimers();
      socketRef.current = null;
      clearPending("连接中断，未确认的请求不会自动重发；重新连接后会重新读取工厂快照。");
      if (shouldReconnectRef.current) {
        setStatus("reconnecting");
        reconnectTimerRef.current = window.setTimeout(() => openSocket(generation, code, true), RECONNECT_DELAY_MS);
      } else {
        setStatus("offline");
      }
    });
  }, [endpoint, sendRaw, sendRequest, handleMessage, stopTimers, clearPending]);

  const connect = useCallback((code: string) => {
    const normalized = code.trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(normalized)) {
      setError("Session Code 必须是 SIGILS 生成的四位大写英文字母。");
      setStatus("error");
      return;
    }
    if (!/^wss?:\/\//i.test(endpoint)) {
      setError("服务器地址必须以 ws:// 或 wss:// 开头。");
      setStatus("error");
      return;
    }
    if (socketRef.current) socketRef.current.close(1000, "Switch session");
    stopTimers();
    generationRef.current += 1;
    shouldReconnectRef.current = true;
    setSessionCode(normalized);
    factoryRef.current = null;
    setFactory(null);
    setError("");
    setNotice("");
    // Pass the normalized code explicitly; React state updates are asynchronous.
    window.setTimeout(() => openSocket(generationRef.current, normalized), 0);
  }, [endpoint, openSocket, stopTimers]);

  const disconnect = useCallback(() => {
    shouldReconnectRef.current = false;
    generationRef.current += 1;
    stopTimers();
    clearPending("已主动断开连接。");
    const socket = socketRef.current;
    socketRef.current = null;
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close(1000, "Editor disconnected");
    setStatus("offline");
  }, [stopTimers, clearPending]);

  useEffect(() => () => {
    shouldReconnectRef.current = false;
    generationRef.current += 1;
    stopTimers();
    const socket = socketRef.current;
    socketRef.current = null;
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close(1000, "Component unmounted");
    for (const pending of pendingRef.current.values()) window.clearTimeout(pending.timer);
    pendingRef.current.clear();
  }, [stopTimers]);

  return { status, factory, sessionCode, endpoint, setEndpoint, error, notice, pendingCount, connect, disconnect, sendRequest };
}
