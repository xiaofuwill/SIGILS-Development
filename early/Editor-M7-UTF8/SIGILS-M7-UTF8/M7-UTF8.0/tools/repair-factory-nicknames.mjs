#!/usr/bin/env node
/**
 * SIGILS factory.json nickname rescue (M7-UTF8.0).
 *
 * The M7-UTF8.0 audit found that CC:Tweaked's default serializeJSON escaped
 * every UTF-8 byte as \u00XX, and its decoder turned each escape back into the
 * UTF-8 encoding of that code point. One save/load cycle therefore turned
 * "主仓库" (9 bytes) into the 9 characters "ä¸»ä»åº" (18 bytes), and every
 * further cycle doubled it again.
 *
 * This script only rewrites nicknames. It never touches ids, slots, pipes or
 * the factory structure, never writes in place, and reports anything it cannot
 * decode with certainty instead of guessing.
 *
 * Usage:
 *   node repair-factory-nicknames.mjs --input factory.json [--output repaired.json] [--json]
 *
 * Exit codes: 0 = nothing to do or report written, 1 = usage error, 2 = some
 * nicknames need manual attention.
 */
import { readFileSync, writeFileSync } from "node:fs";

const NICKNAME_MAX_CODEPOINTS = 24;
const NICKNAME_MAX_BYTES = 72;
const MAX_PASSES = 6;

function parseArgs(argv) {
  const args = { input: null, output: null, json: false, selfTest: false };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === "--input" || token === "-i") args.input = argv[++index];
    else if (token === "--output" || token === "-o") args.output = argv[++index];
    else if (token === "--json") args.json = true;
    else if (token === "--self-test") args.selfTest = true;
    else if (token === "--help" || token === "-h") args.input = null;
    else if (token.startsWith("-")) throw new Error(`unknown option: ${token}`);
    else args.input = token;
  }
  return args;
}

/** Decode a string as if each code point were one Latin-1 byte, then read it as UTF-8. */
function decodeLatin1AsUtf8(value) {
  const bytes = [];
  for (const character of value) {
    const codePoint = character.codePointAt(0);
    if (codePoint === undefined || codePoint > 0xff) return null;
    bytes.push(codePoint);
  }
  if (bytes.length === 0) return null;
  const buffer = Buffer.from(bytes);
  // A replacement character means the byte sequence is not valid UTF-8, i.e.
  // this damage cannot be undone by re-decoding.
  const decoded = buffer.toString("utf8");
  if (decoded.includes("\uFFFD")) return null;
  return decoded;
}

/** Peel one layer of mojibake; returns null when the value is not mojibake. */
function peelOnce(value) {
  if (value.length === 0) return null;
  const decoded = decodeLatin1AsUtf8(value);
  if (decoded === null || decoded === value) return null;
  // Only accept when the decoded form is valid UTF-8 that re-encodes to the
  // same bytes; otherwise the original bytes were never UTF-8.
  if (Buffer.from(decoded, "utf8").toString("latin1") !== value) return null;
  return decoded;
}

function repair(value) {
  let current = value;
  let passes = 0;
  while (passes < MAX_PASSES) {
    const next = peelOnce(current);
    if (next === null) break;
    current = next;
    passes += 1;
  }
  return { value: current, passes };
}

function describe(value) {
  let codepoints = 0;
  let astral = false;
  for (const character of value) {
    codepoints += 1;
    if ((character.codePointAt(0) ?? 0) > 0xffff) astral = true;
  }
  const bytes = Buffer.byteLength(value, "utf8");
  const problems = [];
  if (astral) problems.push("contains characters above U+FFFF");
  if (codepoints > NICKNAME_MAX_CODEPOINTS) problems.push(`${codepoints} codepoints > ${NICKNAME_MAX_CODEPOINTS}`);
  if (bytes > NICKNAME_MAX_BYTES) problems.push(`${bytes} bytes > ${NICKNAME_MAX_BYTES}`);
  return { codepoints, bytes, problems };
}

function looksLikeMojibake(value) {
  // Mojibake of UTF-8 read as Latin-1 is made of Latin-1 supplement and
  // Latin Extended characters; the original text is not.
  return /[\u00c0-\u00ff]/.test(value) && /[\u0080-\u00ff]/.test(value);
}

const args = parseArgs(process.argv.slice(2));

/** One round of the controller bug: UTF-8 bytes read back as Latin-1 characters. */
function corruptOnce(value) {
  return Array.from(Buffer.from(value, "utf8"), (byte) => String.fromCharCode(byte)).join("");
}

if (args.selfTest) {
  const cases = [
    { input: "主仓库", expect: "主仓库", passes: 0 },
    { input: "主倉庫", expect: "主倉庫", passes: 0 },
    { input: "一号仓库 Warehouse 1", expect: "一号仓库 Warehouse 1", passes: 0 },
    { input: "A_B-01", expect: "A_B-01", passes: 0 },
    { input: corruptOnce("主仓库"), expect: "主仓库", passes: 1 },
    { input: corruptOnce(corruptOnce("主仓库")), expect: "主仓库", passes: 2 },
    { input: corruptOnce("一号仓库 Warehouse 1"), expect: "一号仓库 Warehouse 1", passes: 1 },
  ];
  let failed = 0;
  for (const testCase of cases) {
    const result = repair(testCase.input);
    const good = result.value === testCase.expect && result.passes === testCase.passes;
    if (!good) failed += 1;
    console.log(`${good ? "ok  " : "FAIL"} passes=${result.passes} ${JSON.stringify(testCase.input)} -> ${JSON.stringify(result.value)}`);
  }
  console.log(failed === 0 ? `self-test: ${cases.length}/${cases.length} ok` : `self-test: ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

if (!args.input) {
  console.error("usage: node repair-factory-nicknames.mjs --input factory.json [--output repaired.json] [--json]");
  process.exit(1);
}

const raw = readFileSync(args.input, "utf8");
let factory;
try {
  factory = JSON.parse(raw);
} catch (error) {
  console.error(`input is not valid JSON: ${error.message}`);
  process.exit(1);
}

const report = [];
let unresolved = 0;
let repairedCells = 0;

function visit(container, kind) {
  for (const [id, entry] of Object.entries(container ?? {})) {
    if (!entry || typeof entry !== "object") continue;
    if (typeof entry.nickname !== "string" || entry.nickname.length === 0) continue;
    const before = entry.nickname;
    const { value: after, passes } = repair(before);
    const changed = after !== before;
    const checks = describe(after);
    const suspicious = changed === false && looksLikeMojibake(before);
    if (changed) {
      entry.nickname = after;
      repairedCells += 1;
    }
    if ((suspicious || checks.problems.length > 0) && !changed) unresolved += 1;
    report.push({
      kind,
      id,
      before,
      after,
      passes,
      changed,
      suspicious,
      problems: checks.problems,
      codepoints: checks.codepoints,
      bytes: checks.bytes,
    });
  }
}

visit(factory.machines, "machine");
visit(factory.groups, "group");
visit(factory.pipes, "pipe");

if (args.output) writeFileSync(args.output, `${JSON.stringify(factory, null, 2)}\n`, "utf8");

if (args.json) {
  console.log(JSON.stringify({ repairedCells, unresolved, report }, null, 2));
} else {
  if (report.length === 0) console.log("no nicknames to inspect");
  for (const entry of report) {
    const flag = entry.changed ? "REPAIRED" : entry.suspicious ? "SUSPICIOUS" : "ok";
    console.log(`[${flag}] ${entry.kind} ${entry.id}: ${JSON.stringify(entry.before)} -> ${JSON.stringify(entry.after)}` +
      (entry.passes ? ` (${entry.passes} pass${entry.passes > 1 ? "es" : ""})` : "") +
      (entry.problems.length ? ` ! ${entry.problems.join("; ")}` : ""));
  }
  console.log(`\nrepaired ${repairedCells} nickname(s), ${unresolved} need manual review`);
  if (args.output) console.log(`wrote ${args.output} (original untouched)`);
  else console.log("dry run: pass --output <file> to write the repaired copy");
}

process.exit(unresolved > 0 ? 2 : 0);
