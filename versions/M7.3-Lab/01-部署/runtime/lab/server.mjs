// lab/server.ts
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { WebSocket, WebSocketServer } from "ws";

// apps/server/src/session-manager.ts
import { randomUUID } from "node:crypto";
function isSigilsSessionCode(value) {
  return typeof value === "string" && /^[A-Z]{4}$/.test(value);
}
var SessionManager = class {
  constructor(options) {
    this.options = options;
  }
  sessions = /* @__PURE__ */ new Map();
  create(sessionId, computerCraft) {
    if (this.sessions.has(sessionId)) return void 0;
    const session2 = {
      id: sessionId,
      ccReconnectToken: randomUUID(),
      computerCraft,
      editorOutbox: []
    };
    this.sessions.set(sessionId, session2);
    this.touch(session2);
    return session2;
  }
  join(sessionId, editor) {
    const session2 = this.sessions.get(sessionId);
    if (!session2 || isOpen(session2.editor)) return void 0;
    session2.editor = editor;
    this.touch(session2);
    return session2;
  }
  rejoin(sessionId, token, computerCraft) {
    const session2 = this.sessions.get(sessionId);
    if (!session2 || session2.ccReconnectToken !== token) return void 0;
    const previous = session2.computerCraft;
    session2.computerCraft = computerCraft;
    if (previous && previous !== computerCraft && isOpen(previous)) previous.close(4001, "Replaced by reconnect");
    if (session2.outboxTimer) clearTimeout(session2.outboxTimer);
    delete session2.outboxTimer;
    this.touch(session2);
    return session2;
  }
  flushOutbox(session2) {
    if (!isOpen(session2.computerCraft)) return;
    while (session2.editorOutbox.length > 0) {
      const next = session2.editorOutbox[0];
      if (!next || !sendJson(session2.computerCraft, next)) break;
      session2.editorOutbox.shift();
    }
  }
  queueForComputer(session2, message) {
    session2.editorOutbox.push(message);
    if (session2.outboxTimer) return;
    session2.outboxTimer = setTimeout(() => {
      delete session2.outboxTimer;
      const queued = session2.editorOutbox.splice(0);
      this.options.onOutboxTimeout?.(session2, queued);
    }, this.options.outboxTimeoutMs);
    session2.outboxTimer.unref?.();
  }
  touch(session2) {
    if (session2.idleTimer) clearTimeout(session2.idleTimer);
    session2.idleTimer = setTimeout(() => this.options.onIdle?.(session2), this.options.idleTimeoutMs);
    session2.idleTimer.unref?.();
  }
  remove(session2) {
    if (session2.idleTimer) clearTimeout(session2.idleTimer);
    if (session2.outboxTimer) clearTimeout(session2.outboxTimer);
    this.sessions.delete(session2.id);
  }
};
function isOpen(socket) {
  return !!socket && socket.readyState === 1;
}
function sendJson(socket, value) {
  if (!isOpen(socket)) return false;
  try {
    socket.send(JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

// packages/protocol/src/index.ts
var FACTORY_UPDATE_REQUEST_TYPES = [
  "PipeAdd",
  "PipeEdit",
  "PipeDel",
  "MachineAdd",
  "MachineEdit",
  "MachineDel",
  "GroupAdd",
  "GroupEdit",
  "GroupDel",
  "PeriphAdd",
  "PeriphDel"
];
var SINGLE_ONLY_REQUEST_TYPES = ["MachineMerge"];
function isSingleOnlyRequestType(value) {
  return typeof value === "string" && SINGLE_ONLY_REQUEST_TYPES.includes(value);
}
function isFactoryUpdateRequestType(value) {
  return typeof value === "string" && FACTORY_UPDATE_REQUEST_TYPES.includes(value);
}
function isMessageEnvelope(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value) && typeof value.type === "string";
}
function hasRequestId(value) {
  return isMessageEnvelope(value) && typeof value.reqId === "string";
}

// lab/server.ts
var host = "127.0.0.1";
var port = process.env.SIGILS_E2E === "1" ? 3198 : 3197;
var code = "LABX";
if (!isSigilsSessionCode(code)) throw new Error("Invalid lab session code");
var server = createServer((req, res) => {
  res.writeHead(
    req.url === "/healthz" || req.url === "/" ? 200 : 404,
    { "content-type": "application/json", "cache-control": "no-store" }
  );
  res.end(JSON.stringify({ ok: res.statusCode === 200, service: "sigils-local-lab", sessionId: code }));
});
var relay = new WebSocketServer({
  server,
  path: "/",
  maxPayload: 1024 * 1024,
  perMessageDeflate: false,
  verifyClient: ({ origin }) => !origin || /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)
});
var manager = new SessionManager({ idleTimeoutMs: 6e5, outboxTimeoutMs: 1e4 });
var controller = spawn(
  "python",
  ["-B", "-X", "utf8", fileURLToPath(new URL("./controller.py", import.meta.url))],
  { stdio: ["pipe", "pipe", "inherit"], windowsHide: true }
);
var pending = [];
var computer = {
  readyState: WebSocket.OPEN,
  send(text) {
    pending.push(session.editor);
    controller.stdin.write(text + "\n");
  }
};
var session = manager.create(code, computer);
var output = createInterface({ input: controller.stdout });
var started = false;
output.on("line", (line) => {
  if (!started && line === "ready") {
    started = true;
    server.listen(port, host, () => console.log("[lab] ws://" + host + ":" + port + "  " + code + "  (Ctrl+C to stop)"));
    return;
  }
  const editor = pending.shift();
  if (editor?.readyState === WebSocket.OPEN) editor.send(line);
});
relay.on("connection", (socket) => {
  socket.on("error", (error) => console.error("[lab] editor:", error.message));
  socket.on("close", () => {
    if (session.editor === socket) delete session.editor;
  });
  socket.on("message", (raw) => {
    const text = raw.toString();
    if (text === "ping") return socket.send("pong");
    let request;
    try {
      request = JSON.parse(text);
    } catch {
      request = null;
    }
    if (!hasRequestId(request) || !request.reqId) {
      return sendJson(socket, {
        type: "ConfirmationResponse",
        respondingTo: "Unknown",
        ok: false,
        error: "UnknownError",
        message: "Expected a request with type and reqId."
      });
    }
    const reply = { type: "ConfirmationResponse", respondingTo: request.type, reqId: request.reqId };
    const fail = (error, message) => sendJson(socket, { ...reply, ok: false, error, message });
    if (request.type === "SessionJoin") {
      if (!("sessionId" in request) || request.sessionId !== code) return fail("SessionIdNotExist", "Unknown lab session");
      if (!manager.join(code, socket)) return fail("SessionHasEditor", "Someone is already editing the factory");
      return sendJson(socket, { ...reply, ok: true });
    }
    if (session.editor !== socket) return fail("SessionIdNotExist", "Join the lab session first");
    if (request.type !== "FactoryGet" && request.type !== "BatchRequest" && !isFactoryUpdateRequestType(request.type) && !isSingleOnlyRequestType(request.type)) {
      return fail("UnknownError", "Only editor operations are supported");
    }
    if (pending.length >= 32) return fail("UnknownError", "Too many pending requests");
    manager.touch(session);
    sendJson(session.computerCraft, request);
  });
});
var stopping = false;
function stop(error) {
  if (stopping) return;
  stopping = true;
  if (error) {
    console.error("[lab]", error.message);
    process.exitCode = 1;
  }
  manager.remove(session);
  for (const client of relay.clients) client.terminate();
  relay.close();
  server.close();
  controller.stdin.end();
}
process.once("SIGINT", () => stop());
process.once("SIGTERM", () => stop());
server.on("error", stop);
relay.on("error", stop);
controller.on("error", stop);
controller.stdin.on("error", stop);
controller.on("exit", () => stop(new Error("Controller stopped; check Python and lupa.lua54.")));
