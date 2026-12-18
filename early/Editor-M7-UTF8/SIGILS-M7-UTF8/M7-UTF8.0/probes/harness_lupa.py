"""Dry-run harness for probes/probe-utf8.lua.

Runs the CC-side probe under Lupa with faithful mocks of CC:Tweaked's
textutils.serializeJSON / unserializeJSON so the probe's own logic can be
validated *before* it is ever executed on the real computer.

The mocks reproduce the two branches of CC:Tweaked 1.120.2 ROM textutils.lua:
  * default            : every byte >= 0x80 -> "\\u00XX"   (Latin-1 per byte)
  * unicode_strings    : every code point    -> "\\uXXXX"  (+ surrogate pairs)
and the ROM decoder, which turns each "\\uXXXX" back into utf8.char(cp).

Result: `probe-dryrun.txt` (expected shape of the real-machine report).
NOT a Cobalt result. Evidence tier: T1.
"""
from __future__ import annotations

import json
import re
import sys

import lupa

PROBE = r"E:\deepseek工作区\1号工作区\SIGILS-M7\M7-UTF8.0\probes\probe-utf8.lua"
OUT = r"E:\deepseek工作区\1号工作区\SIGILS-M7\M7-UTF8.0\evidence\probe-dryrun.txt"

ESCAPE_U = re.compile(r"\\u([0-9a-fA-F]{4})")


def json_escape_string(s: str, unicode_strings: bool) -> str:
    """Mirror ROM serializeJSONString."""
    if not unicode_strings:
        # per-byte Latin-1 semantics
        out = ['"']
        for byte in s.encode("utf-8", "surrogateescape"):
            ch = chr(byte)
            if ch == '"':
                out.append('\\"')
            elif ch == "\\":
                out.append("\\\\")
            elif ord(ch) < 0x20 or ord(ch) >= 0x7F:
                out.append("\\u00%02X" % byte)
            else:
                out.append(ch)
        out.append('"')
        return "".join(out)
    # unicode_strings branch: iterate code points
    out = ['"']
    for ch in s:
        cp = ord(ch)
        if ch == '"':
            out.append('\\"')
        elif ch == "\\":
            out.append("\\\\")
        elif cp < 0x20 or cp >= 0x7F:
            if cp > 0xFFFF:
                hi = 0xD800 + ((cp - 0x10000) >> 10)
                lo = 0xDC00 + ((cp - 0x10000) & 0x3FF)
                out.append("\\u%04X\\u%04X" % (hi, lo))
            else:
                out.append("\\u%04X" % cp)
        else:
            out.append(ch)
    out.append('"')
    return "".join(out)


def lua_bytes_to_pystr(b: bytes) -> str:
    """Lua strings are byte strings; the mock treats them as UTF-8 text."""
    return b.decode("utf-8", errors="surrogateescape")


def pystr_to_lua_bytes(s: str) -> bytes:
    return s.encode("utf-8", errors="surrogateescape")


def serialize(value, unicode_strings: bool) -> str:
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return repr(value)
    if isinstance(value, bytes):
        return json_escape_string(lua_bytes_to_pystr(value), unicode_strings)
    if isinstance(value, str):
        return json_escape_string(value, unicode_strings)
    if isinstance(value, (list, tuple)):
        return "[" + ",".join(serialize(v, unicode_strings) for v in value) + "]"
    # dict-like (lupa table)
    items = []
    for k in value.keys():
        key = lua_bytes_to_pystr(k) if isinstance(k, bytes) else str(k)
        items.append(json_escape_string(key, unicode_strings) + ":" + serialize(value[k], unicode_strings))
    return "{" + ",".join(items) + "}"


def rom_decode(text: str) -> bytes:
    """Mirror ROM: each \\uXXXX -> utf8.char(cp); surrogates are illegal."""
    out = bytearray()
    i = 0
    n = len(text)
    in_string = False
    while i < n:
        ch = text[i]
        if ch == '"' and (i == 0 or text[i - 1] != "\\"):
            in_string = not in_string
            out += b'"'
            i += 1
            continue
        if in_string and ch == "\\" and i + 1 < n:
            nxt = text[i + 1]
            if nxt == "u":
                cp = int(text[i + 2 : i + 6], 16)
                if 0xD800 <= cp <= 0xDFFF:
                    raise ValueError("utf8.char: invalid surrogate code point 0x%04X" % cp)
                out += chr(cp).encode("utf-8")
                i += 6
                continue
            if nxt == '"':
                out += b'"'
                i += 2
                continue
            if nxt == "\\":
                out += b"\\"
                i += 2
                continue
            if nxt == "n":
                out += b"\n"
                i += 2
                continue
            out += nxt.encode("utf-8")
            i += 2
            continue
        out += ch.encode("utf-8")
        i += 1
    return bytes(out)


def main() -> None:
    src = open(PROBE, encoding="utf-8").read()
    L = lupa.LuaRuntime(unpack_returned_tuples=True)
    g = L.globals()

    captured: list[str] = []

    def lua_print(*args):
        parts = []
        for a in args:
            if isinstance(a, bytes):
                parts.append(a.decode("utf-8", "backslashreplace"))
            else:
                parts.append(str(a))
        captured.append("\t".join(parts))
        return None

    # ---- textutils mock -------------------------------------------------
    def serialize_json(value, options=None):
        unicode_strings = bool(options) and bool(options["unicode_strings"] if options else False)
        return serialize(value, unicode_strings)

    def unserialize_json(text):
        raw = rom_decode(str(text))
        # rebuild a Lua table from the decoded JSON text
        data = json.loads(raw.decode("utf-8", errors="surrogateescape"))
        return to_lua(L, data)

    textutils = L.table()
    textutils["serializeJSON"] = serialize_json
    textutils["unserializeJSON"] = unserialize_json

    # ---- fs mock (in-memory) -------------------------------------------
    files: dict[str, bytes] = {}

    class Handle:
        def __init__(self, path, mode):
            self.path = path
            self.mode = mode
            self.closed = False
            if mode in ("w", "wb"):
                files[path] = b""

        def write(self, data):
            b = data.encode("utf-8", "surrogateescape") if isinstance(data, str) else bytes(data)
            files[self.path] = files.get(self.path, b"") + b

        def writeLine(self, data):
            self.write((data if isinstance(data, str) else str(data)) + "\n")

        def readAll(self):
            return lua_str(files.get(self.path, b""))

        def close(self):
            self.closed = True

    def fs_open(path, mode=None):
        return Handle(str(path), str(mode or "r"))

    def fs_delete(path):
        files.pop(str(path), None)

    fs = L.table()
    fs["open"] = fs_open
    fs["delete"] = fs_delete
    fs["combine"] = lambda a, b: (str(a).rstrip("/") + "/" + str(b))

    shell = L.table()
    shell["dir"] = lambda: "probe"

    os_t = L.table()
    os_t["version"] = lambda: "Cobalt 1.120.2 (dry-run)"
    os_t["epoch"] = lambda *_: 1763000000000
    os_t["getComputerID"] = lambda: 192

    def lua_str(b: bytes):
        return b.decode("utf-8", "surrogateescape")

    g["print"] = lua_print
    g["textutils"] = textutils
    g["fs"] = fs
    g["shell"] = shell
    g["os"] = os_t
    g["_HOST"] = "ComputerCraft 1.120.2 (dry-run harness)"
    g["_CC_VERSION"] = "CraftOS 1.8"

    loader = L.eval("function(s) return load(s) end")
    fn = loader(src)
    if fn is None:
        print("compile: FAIL")
        sys.exit(1)
    try:
        fn()
    except Exception as exc:  # noqa: BLE001
        captured.append("RUNTIME ERROR: %r" % (exc,))

    report = "\n".join(captured) + "\n"
    with open(OUT, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(report)
    print(report)


def to_lua(L, data):
    if isinstance(data, dict):
        t = L.table()
        for k, v in data.items():
            t[k] = to_lua(L, v)
        return t
    if isinstance(data, list):
        t = L.table()
        for i, v in enumerate(data, start=1):
            t[i] = to_lua(L, v)
        return t
    if isinstance(data, str):
        # Lua strings are byte strings: hand over raw UTF-8 bytes.
        return data.encode("utf-8", "surrogateescape")
    return data


if __name__ == "__main__":
    main()
