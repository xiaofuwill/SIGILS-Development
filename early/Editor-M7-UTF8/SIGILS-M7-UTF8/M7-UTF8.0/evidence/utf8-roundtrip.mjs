// Mirrors the exact algorithms of CC:Tweaked 1.120.2
// data/computercraft/lua/rom/apis/textutils.lua:
//   serializeJSONString  (lines 411-450 of the extracted ROM file)
//   parse_string         (lines 567-605, \u branch at line 586-589)
// Purpose: quantify the byte-level damage of a default (no unicode_strings)
// save/load cycle. This is an algorithm simulation (T1), NOT a Cobalt run.
//
// Usage: node utf8-roundtrip.mjs

const MAP = {
  0x22: '\\"', 0x5c: '\\\\', 0x08: '\\b', 0x0c: '\\f',
  0x0a: '\\n', 0x0d: '\\r', 0x09: '\\t',
};
for (let i = 0; i <= 0x1f; i++) if (!(i in MAP)) MAP[i] = '\\u00' + i.toString(16).toUpperCase().padStart(2, '0');

// serializeJSONString(s, options) -- options absent => byte-wise escaping
function encodeDefault(buf) {
  let out = '"';
  for (const b of buf) {
    if (b in MAP) out += MAP[b];
    else if (b >= 0x7f) out += '\\u00' + b.toString(16).toUpperCase().padStart(2, '0');
    else out += String.fromCharCode(b);
  }
  return out + '"';
}

// serializeJSONString(s, {unicode_strings = true})
function encodeUnicode(buf) {
  const s = buf.toString('utf8');
  let out = '"';
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp > 0xffff) {
      const v = cp - 0x10000;
      const hi = ((v >> 10) & 0x3ff) + 0xd800;
      const lo = (v & 0x3ff) + 0xdc00;
      out += '\\u' + hi.toString(16).toUpperCase().padStart(4, '0') +
             '\\u' + lo.toString(16).toUpperCase().padStart(4, '0');
    } else if (cp <= 0x5c && (cp in MAP)) out += MAP[cp];
    else if (cp < 0x20 || cp >= 0x7f) out += '\\u' + cp.toString(16).toUpperCase().padStart(4, '0');
    else out += ch;
  }
  return out + '"';
}

// parse_string -> \uXXXX becomes utf8.char(codepoint) = UTF-8 bytes of that codepoint
function decode(quoted) {
  const body = quoted.slice(1, -1);
  const out = [];
  for (let i = 0; i < body.length; i++) {
    if (body[i] === '\\' && body[i + 1] === 'u') {
      const cp = parseInt(body.slice(i + 2, i + 6), 16);
      i += 5;
      // Cobalt utf8.char(cp) for a surrogate yields an invalid sequence; mark it.
      if (cp >= 0xd800 && cp <= 0xdfff) out.push(...Buffer.from([0xff, 0xfd])); // placeholder marker
      else out.push(...Buffer.from(String.fromCodePoint(cp), 'utf8'));
    } else out.push(body.charCodeAt(i));
  }
  return Buffer.from(out);
}

const samples = [
  ['简体中文', '主仓库'],
  ['繁体中文', '主倉庫'],
  ['中英混合', '一号仓库 Warehouse 1'],
  ['数字混合', '仓库 A-01'],
  ['中文标点', '仓库「东区」'],
  ['ASCII 回归', 'A_B-01'],
  ['长文本(64字)', '仓'.repeat(64)],
  ['Emoji 探索项', '仓库📦'],
];

const hex = b => b.toString('hex').toUpperCase().replace(/(..)/g, '$1 ').trim();
const show = b => { const s = b.toString('utf8'); return s.length > 40 ? s.slice(0, 40) + '…' : s; };

console.log('sample            | orig bytes | default JSON escape (first 48 chars)                        | after save->load | bytes | unicode_strings JSON (first 34)      | unicode round-trip');
console.log('------------------+------------+---------------------------------------------------------------+------------------+-------+--------------------------------------+-------------------');
for (const [label, text] of samples) {
  const orig = Buffer.from(text, 'utf8');
  const escD = encodeDefault(orig);
  const backD = decode(escD);
  const escU = encodeUnicode(orig);
  const backU = decode(escU);
  console.log([
    label.padEnd(17),
    String(orig.length).padStart(10),
    escD.length > 60 ? escD.slice(0, 60).padEnd(61) : escD.padEnd(61),
    show(backD).padEnd(16),
    String(backD.length).padStart(5),
    (escU.length > 36 ? escU.slice(0, 36) : escU).padEnd(36),
    backU.equals(orig) ? 'IDENTICAL' : 'BROKEN',
  ].join(' | '));
}

console.log('\n--- detail: 主仓库 ---');
const t = Buffer.from('主仓库', 'utf8');
const d1 = decode(encodeDefault(t));
console.log('original  :', hex(t), '=', '主仓库');
console.log('default   :', encodeDefault(t));
console.log('after load:', hex(d1), '=', d1.toString('utf8'));
const d2 = decode(encodeDefault(d1));
console.log('2nd cycle :', hex(d2), '=', d2.toString('utf8'), `(${d2.length} bytes)`);
const d3 = decode(encodeDefault(d2));
console.log('3rd cycle :', d3.length, 'bytes ->', d3.toString('utf8').slice(0, 24) + '…');

console.log('\n--- detail: emoji 仓库📦 with unicode_strings ---');
const e = Buffer.from('仓库📦', 'utf8');
const eEsc = encodeUnicode(e);
console.log('escape    :', eEsc);
console.log('decoded   :', eEsc.includes('\\uD83D') ? 'surrogate pair emitted; Cobalt utf8.char(0xD83D) is out of range -> round-trip UNPROVEN (needs T3 probe)' : 'n/a');
