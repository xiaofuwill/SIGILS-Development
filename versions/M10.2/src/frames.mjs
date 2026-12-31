// SIGILS M9 V2 frame codec. Pinned input 32672eee93ea9313a0c8b8a629b8eba342835ac3a8edc66fb92e7a5656fdc930
// Shared by editor, relay and offline laboratory. A stream owns at most one
// unfinished message. WebSocket is ordered: any gap, duplicate or interleaving
// invalidates this connection rather than guessing whether to replay an edit.
export const FRAME = 48 * 1024, CHUNK = 24000, MAX = 2 * 1024 * 1024;
const utf8 = new TextEncoder();
function check(ok) {
    if (!ok)
        throw new Error('V2 分片无效、超限或顺序错误');
}
function sum(bytes) {
    let a = 1, b = 0;
    for (const byte of bytes) {
        a = (a + byte) % 65521;
        b = (b + a) % 65521;
    }
    return b * 65536 + a;
}
const hex = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
let seq = 0;
export function* frames(text) {
    const data = utf8.encode(text);
    check(data.length <= MAX);
    if (data.length <= FRAME) {
        yield text;
        return;
    }
    const id = Date.now().toString(36) + '-' + (++seq);
    const { reqId = '' } = JSON.parse(text);
    check(typeof reqId === 'string' && /^[ -~]{0,96}$/.test(reqId));
    const n = Math.ceil(data.length / CHUNK), checksum = sum(data);
    for (let i = 0; i < n; i++) {
        const payload = Array.from(data.subarray(i * CHUNK, (i + 1) * CHUNK), b => hex[b]).join('');
        const part = JSON.stringify({ v: 2, type: 'V2Part', id, reqId, i, n, total: data.length, checksum, payload });
        check(utf8.encode(part).length <= FRAME);
        yield part;
    }
}
export class Receiver {
    expire;
    partial;
    completed = new Set();
    constructor(expire) {
        this.expire = expire;
    }
    clear() {
        if (this.partial)
            clearTimeout(this.partial.timer);
        this.partial = undefined;
    }
    read(text) {
        try {
            check(text.length <= FRAME && utf8.encode(text).length <= FRAME);
            const p = JSON.parse(text);
            if (p?.type !== 'V2Part') {
                check(!this.partial);
                return text;
            }
            const { v, id, reqId, i, n, total, checksum, payload } = p;
            check(v === 2 && typeof id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id) && !this.completed.has(id));
            check(typeof reqId === 'string' && /^[ -~]{0,96}$/.test(reqId));
            check(Number.isInteger(total) && total > FRAME && total <= MAX && n === Math.ceil(total / CHUNK));
            check(Number.isInteger(i) && i >= 0 && i < n && Number.isInteger(checksum));
            check(typeof payload === 'string' && payload.length === 2 * Math.min(CHUNK, total - i * CHUNK) && /^[0-9a-f]+$/.test(payload));
            const key = JSON.stringify([id, reqId, n, total, checksum]);
            if (!this.partial) {
                check(i === 0);
                this.partial = { key, offset: 0, data: new Uint8Array(total), timer: setTimeout(() => { this.clear(); this.expire(); }, 10000) };
            }
            const stream = this.partial;
            check(stream.key === key && stream.offset === i * CHUNK);
            for (let j = 0; j < payload.length; j += 2)
                stream.data[stream.offset++] = parseInt(payload.slice(j, j + 2), 16);
            if (i + 1 < n)
                return;
            check(stream.offset === total && sum(stream.data) === checksum);
            const full = new TextDecoder('utf-8', { fatal: true }).decode(stream.data);
            const msg = JSON.parse(full);
            check(msg?.v === 2 && msg.type !== 'V2Part' && (msg.reqId ?? '') === reqId);
            this.clear();
            this.completed.add(id);
            if (this.completed.size > 128)
                this.completed.delete(this.completed.keys().next().value);
            return full;
        }
        catch (e) {
            this.clear();
            throw e;
        }
    }
}
