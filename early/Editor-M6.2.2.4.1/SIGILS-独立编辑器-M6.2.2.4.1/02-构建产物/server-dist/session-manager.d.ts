import type { WebSocket } from "ws";
export type SessionId = string;
export type PeerRole = "CC" | "editor";
/** v4.3 Utils.randomString(4) emits uppercase ASCII letters only. */
export declare function isSigilsSessionCode(value: unknown): value is string;
export interface RelaySession {
    id: SessionId;
    ccReconnectToken: string;
    computerCraft?: WebSocket;
    editor?: WebSocket;
    idleTimer?: ReturnType<typeof setTimeout>;
    outboxTimer?: ReturnType<typeof setTimeout>;
    editorOutbox: Record<string, unknown>[];
}
export interface SessionManagerOptions {
    idleTimeoutMs: number;
    outboxTimeoutMs: number;
    onIdle?: (session: RelaySession) => void;
    onOutboxTimeout?: (session: RelaySession, queued: Record<string, unknown>[]) => void;
}
/** In-memory session registry. The CC computer remains authoritative for Factory data. */
export declare class SessionManager {
    private readonly options;
    readonly sessions: Map<string, RelaySession>;
    constructor(options: SessionManagerOptions);
    create(sessionId: SessionId, computerCraft: WebSocket): RelaySession | undefined;
    join(sessionId: SessionId, editor: WebSocket): RelaySession | undefined;
    rejoin(sessionId: SessionId, token: string, computerCraft: WebSocket): RelaySession | undefined;
    flushOutbox(session: RelaySession): void;
    queueForComputer(session: RelaySession, message: Record<string, unknown>): void;
    touch(session: RelaySession): void;
    remove(session: RelaySession): void;
}
export declare function isOpen(socket: WebSocket | undefined): socket is WebSocket;
export declare function sendJson(socket: WebSocket | undefined, value: unknown): boolean;
