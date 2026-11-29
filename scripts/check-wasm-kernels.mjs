#!/usr/bin/env node
// Gate: the generated WebAssembly route of typed chains never changes an
// answer or a meter (rust/src/interpreter/wasm_kernel, LANG.AUTHORITY.FREEDOM).
//
//   node scripts/check-wasm-kernels.mjs [--module <dir>] [--random <count>]
//
// Every program runs on the committed WebAssembly bundle twice, with a step
// limit high enough for a long walk, the route
// switched off (`set_generated_kernels(false)`) and on, and the two
// `agent_compute` envelopes must be identical apart from wall-clock fields.
// The programs are typed `MAP`/`FOLD` and `MAP`/`SCAN` chains: fixed cases at
// the edges of 64 bits and of division by zero, where the analysis must turn
// the function down, short columns walked often enough for the function to
// be compiled, and random chains over random ranges. The
// route is then timed on three chains, so a change that stops it running
// shows as a lost speed-up.

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { pairedBodyMs } from "./bench/paired-timing.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");
const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : fallback;
};
const moduleDir = resolve(flag("--module", join(repoRoot, "src", "wasm", "generated")));
const randomCount = Number(flag("--random", 200));

const wasm = await import(join(moduleDir, "ajisai_core.js"));
await wasm.default({ module_or_path: readFileSync(join(moduleDir, "ajisai_core_bg.wasm")) });

const VOLATILE = /(elapsed|wall|millis|Ms$|duration|timestamp|now)/i;
const stable = (json) => JSON.stringify(JSON.parse(json), (k, v) => (VOLATILE.test(k) ? undefined : v));

const N = 70000; // past the route's threshold of 65 536 elements
const word = (map, fold, seed, out = "int", walk = "FOLD") =>
  `#:contract W [int] -> ${walk === "SCAN" ? `[${out}]` : out}\n[ [ ${map} ] MAP ${seed} [ ${fold} ] ${walk} ] 'W' DEF\n`;

const fixed = [
  [word("'X' BIND X X MUL", "ADD", 0), `1 ${N} RANGE W`],
  [word("'X' BIND X 3 MUL 7 ADD X MUL", "ADD", 5), `-${N} ${N} RANGE W`],
  [word("2 SUB", "SUB", 100), `1 ${N} RANGE W`],
  [word("10 MIN", "MAX", -1000), `-${N} ${N} RANGE W`],
  [word("-4 MUL", "MIN", 0), `1 ${N} RANGE W`],
  [word("1 ADD", "3 MUL ADD", 0), `1 ${N} RANGE W`],
  // At the edge: squares that fit, and one past it that does not.
  [word("'X' BIND X X MUL", "MAX", 0), `3036930499 3037000499 RANGE W`],
  [word("'X' BIND X X MUL", "MAX", 0), `3036930500 3037000500 RANGE W`],
  // A sum past 64 bits, which the written route answers exactly.
  [word("'X' BIND X X MUL", "ADD", 0), `3000000000 3000070000 RANGE W`],
  [word("1 ADD", "MUL", 1), `1 ${N} RANGE [ 0 MUL ] MAP W`],
  [word("2 DIV", "ADD", 0, "rat"), `1 ${N} RANGE W`],
  // SCAN keeps every accumulator.
  [word("'X' BIND X X MUL", "ADD", 0, "int", "SCAN"), `1 ${N} RANGE W`],
  [word("5 DIV FLOOR", "MAX", -9, "int", "SCAN"), `-${N} ${N} RANGE W`],
  // DIV FLOOR by a divisor that cannot be zero, and one that can.
  [word("7 DIV FLOOR 3 MUL", "ADD", 0), `-${N} ${N} RANGE W`],
  [word("'X' BIND 1000000 X DIV FLOOR", "ADD", 0, "rat"), `-${N} ${N} RANGE W`],
  [word("'X' BIND 1000000 X DIV FLOOR", "ADD", 0), `1 ${N} RANGE W`],
  [word("-1 DIV FLOOR", "MAX", 0), `-9223372036854775808 -9223372036854705808 RANGE W`],
  // Short columns: the function is compiled once the walks of a chain pass
  // 65 536 elements, and then runs on any walk of 1 024 or more.
  [word("'X' BIND X 5 MUL 1 SUB", "MIN", 0), `1 2000 RANGE 'V' BIND ${" V W".repeat(40)}`],
  [word("'X' BIND X 5 MUL 1 SUB", "MIN", 0), `1 1500 RANGE W`],
  [word("'X' BIND X 5 MUL 1 SUB", "MIN", 0), `1 500 RANGE W`],
  // Under a step limit the walk stops where the written route stops.
  [word("'X' BIND X X MUL", "ADD", 0), `1 ${N} RANGE W`, 100000],
];

// A random chain: a map body of a few ops over X and small constants, a fold
// of ADD, SUB, MIN or MAX, and a range whose magnitude varies widely.
let state = 0x2545f491;
const rand = (n) => {
  state = (Math.imul(state, 1103515245) + 12345) >>> 0;
  return state % n;
};
function randomCase() {
  const ops = [];
  let depth = 1;
  ops.push("X");
  for (let k = 0, len = 1 + rand(6); k < len || depth > 1; k++) {
    if (depth < 2 || (rand(2) === 0 && k < len)) {
      ops.push(rand(3) === 0 ? "X" : String(rand(41) - 20));
      depth++;
    } else {
      ops.push(["ADD", "SUB", "MUL", "MIN", "MAX"][rand(5)]);
      depth--;
    }
  }
  const fold = ["ADD", "SUB", "MIN", "MAX", "ADD"][rand(5)];
  const walk = rand(4) === 0 ? "SCAN" : "FOLD";
  if (rand(5) === 0) ops.push(String((rand(2) ? 1 : -1) * (1 + rand(9))), "DIV", "FLOOR");
  const magnitude = [10, 1000, 100000, 1e7, 1e9, 3e9, 4e12][rand(7)];
  const start = rand(2) === 0 ? -Math.floor(magnitude) : Math.floor(magnitude / 2);
  return [word(`'X' BIND ${ops.join(" ")}`, fold, rand(100) - 50, "int", walk), `${start} ${start + N} RANGE W`];
}

const cases = [...fixed];
for (let k = 0; k < randomCount; k++) cases.push(randomCase());

let mismatches = 0;
let taken = 0;
for (const [def, run, limit] of cases) {
  const source = def + run;
  const answers = [];
  for (const on of [false, true]) {
    wasm.set_generated_kernels(on);
    const before = wasm.generated_kernel_runs();
    answers.push(stable(await wasm.agent_compute(source, limit ?? 10_000_000)));
    if (on && wasm.generated_kernel_runs() > before) taken++;
  }
  if (answers[0] !== answers[1]) {
    mismatches++;
    if (mismatches <= 5) {
      console.error(`MISMATCH: ${source}\n  off: ${answers[0].slice(0, 300)}\n  on:  ${answers[1].slice(0, 300)}`);
    }
  }
}
wasm.set_generated_kernels(true);
console.log(`[wasm-kernels] ${cases.length} programs answer alike with the generated route off and on; ${mismatches} differ. The route ran on ${taken}.`);
if (taken === 0) {
  console.error("[wasm-kernels] the generated route ran on no program, so nothing was compared");
  mismatches++;
}

if (!args.includes("--no-timing")) {
  for (const [name, map] of [
    ["X X MUL", "'X' BIND X X MUL"],
    ["(3X+7)X", "'X' BIND X 3 MUL 7 ADD X MUL"],
    ["8 ops", "'X' BIND X 3 MUL 7 ADD X MUL 5 SUB 2 MUL X ADD 11 SUB"],
  ]) {
    const setup = word(map, "ADD", 0) + "1 1000000 RANGE 'V' BIND";
    const ms = [];
    for (const on of [false, true]) {
      wasm.set_generated_kernels(on);
      ms.push((await pairedBodyMs((s) => wasm.bench_execute(s), setup, " V W", 11)).ms);
    }
    console.log(`[wasm-kernels] 1M ${name}: ${ms[0].toFixed(2)} ms off, ${ms[1].toFixed(2)} ms on (x${(ms[0] / ms[1]).toFixed(1)})`);
  }
  wasm.set_generated_kernels(true);
}
process.exit(mismatches === 0 ? 0 : 1);
