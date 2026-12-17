import { frames } from './frames.js';
import { randomUUID } from "node:crypto";
/** v4.3 Utils.randomString(4) emits uppercase ASCII letters only. */
export function isSigilsSessionCode(value) {
    return typeof value === "string" && /^[A-Z]{4}$/.test(value);
}
/** In-memory session registry. The CC computer remains authoritative for Factory data. */
export class SessionManager {
    options;
    sessions = new Map();
    constructor(options) {
        this.options = options;
    }
    create(sessionId, computerCraft) {
        if (this.sessions.has(sessionId))
            return undefined;
        const session = {
            id: sessionId,
            ccReconnectToken: randomUUID(),
            computerCraft,
            editorOutbox: [],
        };
        this.sessions.set(sessionId, session);
        this.touch(session);
        return session;
    }
    join(sessionId, editor) {
        const session = this.sessions.get(sessionId);
        if (!session || isOpen(session.editor))
            return undefined;
        session.editor = editor;
        this.touch(session);
        return session;
    }
    rejoin(sessionId, token, computerCraft) {
        const session = this.sessions.get(sessionId);
        if (!session || session.ccReconnectToken !== token)
            return undefined;
        const previous = session.computerCraft;
        session.computerCraft = computerCraft;
        if (previous && previous !== computerCraft && isOpen(previous))
            previous.close(4001, "Replaced by reconnect");
        if (session.outboxTimer)
            clearTimeout(session.outboxTimer);
        delete session.outboxTimer;
        this.touch(session);
        return session;
    }
    flushOutbox(session) {
        if (!isOpen(session.computerCraft))
            return;
        // FIFO is intentional: dependent BatchRequest/edit operations must retain order.
        while (session.editorOutbox.length > 0) {
            const next = session.editorOutbox[0];
            if (!next || !sendJson(session.computerCraft, next))
                break;
            session.editorOutbox.shift();
        }
    }
    queueForComputer(session, message) {
        session.editorOutbox.push(message);
        if (session.outboxTimer)
            return;
        session.outboxTimer = setTimeout(() => {
            delete session.outboxTimer;
            const queued = session.editorOutbox.splice(0);
            this.options.onOutboxTimeout?.(session, queued);
        }, this.options.outboxTimeoutMs);
        session.outboxTimer.unref?.();
    }
    touch(session) {
        if (session.idleTimer)
            clearTimeout(session.idleTimer);
        session.idleTimer = setTimeout(() => this.options.onIdle?.(session), this.options.idleTimeoutMs);
        session.idleTimer.unref?.();
    }
    remove(session) {
        if (session.idleTimer)
            clearTimeout(session.idleTimer);
        if (session.outboxTimer)
            clearTimeout(session.outboxTimer);
        this.sessions.delete(session.id);
    }
}
export function isOpen(socket) {
    return !!socket && socket.readyState === 1;
}
export function sendJson(socket, value) {
    if (!isOpen(socket))
        return false;
    try {
        for (const frame of frames(JSON.stringify(value)))
            socket.send(frame);
        return true;
    }
    catch {
        return false;
    }
}
//# sourceMappingURL=session-manager.js.map