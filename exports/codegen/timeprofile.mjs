// Where frame time goes, by src function, in the generated C# and in Node over the standard scenarios.
// C#: dotnet-trace CPU samples. A sample's time goes to its innermost generated method: the JS function of its name
// holding the method's first #line (the test's `lines` mode reads them from the PDB), else the innermost one holding it, and is split by the frame on top: generated code, the
// support library (Aya.Js: R.Get, R.Call, boxing, JsArray), native (GC and runtime helpers) or the World (the test
// level, exports/equivalence). Node: --cpu-prof samples, each to its innermost function in src or exports.
// A function is keyed by its file and the line it starts on, so functions starting on one line count as one.
// Inclusive time gives a sample to every function on its stack, once each, so the two JITs' different inlining cancels
// at the caller: the rows by C# minus Node inclusive time compare the same work one to one.
// Caution: some C# samples come back with the stack of the call made just before (the World's queries under
// Body.slide showed as R.ArgsOf's two-item copy, about 13 us/frame, while a Stopwatch gave the copy 0.2), so the World
// column undercounts and a row out of line with its code needs a Stopwatch or bench-fn before it is acted on.
// Over several packages, the tables are the mean of every package's scenarios.
// node exports/codegen/timeprofile.mjs [runs] [--reuse] [--packages=hello,archer]  (needs a build; writes timeprofile.json, prints the top 20)
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { ROOT } from './host.node.mjs';
import { parseModule } from './graph.mjs';
import { assertFresh } from './stale.mjs';
assertFresh(ROOT);
import { walk } from './ast.mjs';
import { packages, plainArgs } from './packages.mjs';

const CG = resolve(ROOT, 'exports/codegen'), [runs = '30'] = plainArgs(), reuse = process.argv.includes('--reuse'), TOP = 20;
const exe = resolve(CG, 'test/bin/Release/net10.0/Aya.Codegen.Test.exe');
const trace = resolve(ROOT, '.tools/dotnet-tools/dotnet-trace.exe'), out = resolve(CG, 'timeprofile');
// (no call-counting delay: hot methods reach tier 1 within the runs, as a game's do over minutes; the package stays
// shared by the runs, as a game loads it once)
const env = { ...process.env, DOTNET_ROOT: resolve(ROOT, '.tools/dotnet10'), DOTNET_TC_CallCountingDelayMs: '0' };
const root = ROOT.replace(/\\/g, '/') + '/';
const rel = (file) => file.replace(/\\/g, '/').replace(root, '');
const isOwn = (file) => /^(src|exports)\//.test(file);
const isWorld = (file) => file.startsWith('exports/equivalence/');

// ---- functions by file and the line they start on
const isFn = (n) => /Function(Declaration|Expression)$|^ArrowFunctionExpression$|^ObjectMethod$|^ClassMethod$/.test(n.type);
const nameOf = (fn, parent) => fn.id?.name ?? fn.key?.name ?? (parent?.type === 'VariableDeclarator' ? parent.id.name : parent?.key?.name ?? parent?.left?.property?.name ?? '(anonymous)');
const files = new Map();
function functionsOf(file) {
  if (!files.has(file)) {
    const fns = [];
    walk(parseModule(resolve(ROOT, file)).program, (n, p) => { if (isFn(n)) fns.push({ name: nameOf(n, p), start: n.loc.start.line, end: n.loc.end.line }); });
    files.set(file, fns);
  }
  return files.get(file);
}
// a C# method's JS function: the innermost holding its first line with its name, else the innermost holding it
function keyOf(file, line, name) {
  const holding = functionsOf(file).filter((f) => f.start <= line && line <= f.end);
  // (a method whose first statement has no #line of its own starts at the line before it: the function of its name next)
  const next = functionsOf(file).find((x) => x.name === name && x.start >= line);
  const f = holding.findLast((x) => x.name === name) ?? next ?? holding.at(-1);
  return f ? keyAt(file, f.start) : `(module) ${file}`;
}
// a JS function by where it starts: the first starting on the line (an arrow inside it counts as it)
function keyAt(file, start) {
  const f = functionsOf(file).find((x) => x.start === start);
  return `${f?.name ?? '(anonymous)'} ${file}:${start}`;
}
// the JS name a C# method carries: a local function's (<outer>g__name|n) or a method's own, none for a lambda
const jsNameOf = (method) => /g__(\w+)\|/.exec(method)?.[1] ?? /\.@?(\w+)$/.exec(method)?.[1] ?? null;

// ---- C#: dotnet-trace's speedscope, each frame name mapped through the PDB
function csLines() {
  const lines = new Map();
  for (const row of execFileSync(exe, ['lines'], { env, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n')) {
    const [name, file, line] = row.trim().split('\t');
    if (line) lines.set(name, { file: rel(file), line: +line, name: jsNameOf(name) });
  }
  return lines;
}
const methodOf = (frame) => frame.replace(/^[^!]*!/, '').replace(/\(.*$/, '');
const PSEUDO = /^(CPU_TIME|UNMANAGED_CODE_TIME)$/;
// what the leaf of a C# stack is: the generated code, the support library or native code (GC, runtime helpers)
function kindOf(stack, names, mapped, at) {
  if (isWorld(at.file)) return 'world';
  if (names[stack.at(-1)] === 'UNMANAGED_CODE_TIME') return 'native';
  const leaf = stack.findLast((f) => !PSEUDO.test(names[f]));
  return mapped[leaf] ? 'generated' : /!Aya\.Js\./.test(names[leaf]) ? 'support' : 'native';
}
// a profiled run's best ms/frame; with --reuse, the last run's profile and best are read again
function measured(file, run) {
  if (!reuse) writeFileSync(file + '.best', /best ([\d.]+) ms\/frame/.exec(run())[1]);
  return +readFileSync(file + '.best', 'utf8');
}

// each side's samples within play, by function: { best ms/frame, sampled ms, by key { ms, split } }
function profileCs(pkg, pack, name, lines) {
  const file = resolve(out, `cs-${pack}-${name}`), got = { sampled: 0, rows: new Map(), held: new Map() };
  got.best = measured(file, () => execFileSync(trace, ['collect', '--format', 'speedscope', '-o', file + '.nettrace', '--show-child-io', '--', exe, 'scenario', pkg, name, resolve(out, 'cs.json'), runs], { env, encoding: 'utf8', timeout: 1200000 }));
  const p = JSON.parse(readFileSync(file + '.speedscope.json', 'utf8')), names = p.shared.frames.map((f) => f.name);
  const mapped = names.map((n) => lines.get(methodOf(n)) ?? null), keys = new Map();
  const keyOfFrame = (f) => keys.get(f) ?? keys.set(f, keyOf(mapped[f].file, mapped[f].line, mapped[f].name)).get(f);
  const play = new Set(names.flatMap((n, i) => (n.includes('M_exports_equivalence_scenario.play') ? [i] : [])));
  for (const prof of p.profiles.filter((x) => x.type === 'evented')) {
    const stack = [];
    let last = prof.startValue, inPlay = 0;
    const tick = (t) => {
      const d = t - last; last = t;
      const own = inPlay ? stack.findLast((f) => mapped[f]) : undefined;
      if (own === undefined) return;
      const at = mapped[own], kind = kindOf(stack, names, mapped, at);
      add(got, keyOf(at.file, at.line, at.name), kind, d);
      const held = new Set(stack.flatMap((f) => (mapped[f] ? [keyOfFrame(f)] : [])));
      for (const key of held) addIn(got, key, kind, d);
    };
    for (const e of prof.events) {
      tick(e.at);
      if (e.type === 'O') { stack.push(e.frame); if (play.has(e.frame)) inPlay++; } else if (play.has(stack.pop())) inPlay--;
    }
  }
  return got;
}

// Node's samples within play, each to its innermost function of src or exports (its GC samples sit outside any)
function profileNode(pkg, pack, name) {
  const dir = resolve(out, `node-${pack}-${name}`), got = { sampled: 0, rows: new Map(), held: new Map() };
  got.best = measured(dir, () => {
    rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
    return execFileSync(process.execPath, ['--cpu-prof', '--cpu-prof-dir', dir, resolve(CG, 'bench-node.mjs'), pathToFileURL(pkg).href, name, runs], { encoding: 'utf8', timeout: 1200000 });
  });
  const p = JSON.parse(readFileSync(resolve(dir, readdirSync(dir)[0]), 'utf8'));
  const byId = new Map(p.nodes.map((n) => [n.id, n])), parent = new Map();
  for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const fileOf = (n) => (n.callFrame.url.startsWith('file:') ? rel(fileURLToPath(n.callFrame.url)) : '');
  const ownOf = new Map(), heldOf = new Map();
  for (const n of p.nodes) {
    let own = null, play = false;
    const held = new Set();
    for (let x = n; x; x = byId.get(parent.get(x.id))) {
      const f = fileOf(x);
      if (isOwn(f) && !f.startsWith('exports/codegen/')) { own ??= x; held.add(keyAt(f, x.callFrame.lineNumber + 1)); }
      if (f === 'exports/equivalence/scenario.js' && x.callFrame.functionName === 'play') play = true;
    }
    ownOf.set(n.id, play ? own : null); heldOf.set(n.id, held);
  }
  p.samples.forEach((id, i) => {
    const own = ownOf.get(id);
    if (!own) return;
    const file = fileOf(own);
    const kind = isWorld(file) ? 'world' : 'js', ms = (p.timeDeltas[i + 1] ?? 0) / 1000;
    add(got, keyAt(file, own.callFrame.lineNumber + 1), kind, ms);
    for (const key of heldOf.get(id)) addIn(got, key, kind, ms);
  });
  return got;
}

function add(got, key, kind, ms) {
  const r = got.rows.get(key) ?? got.rows.set(key, { ms: 0, split: {} }).get(key);
  r.ms += ms; r.split[kind] = (r.split[kind] ?? 0) + ms; got.sampled += ms;
}
function addIn(got, key, kind, ms) {
  const r = got.held.get(key) ?? got.held.set(key, { ms: 0, split: {} }).get(key);
  r.ms += ms; r.split[kind] = (r.split[kind] ?? 0) + ms;
}

// each scenario's samples scaled to its measured best ms/frame (a profiler slows both runs), then the mean of them
const table = new Map(), inclusive = new Map(), kinds = ['generated', 'support', 'native', 'world'];
function merge(got, side, scenarios) {
  const scale = got.best / got.sampled / scenarios / packages.length;
  for (const [key, r] of got.rows) {
    const row = table.get(key) ?? table.set(key, { key, module: key.split(' ')[1].replace(/:\d+$/, ''), cs: 0, node: 0, split: {} }).get(key);
    row[side] += r.ms * scale;
    if (side === 'cs') for (const [k, v] of Object.entries(r.split)) row.split[k] = (row.split[k] ?? 0) + v * scale;
  }
  for (const [key, r] of got.held) {
    const row = inclusive.get(key) ?? inclusive.set(key, { key, cs: 0, node: 0, split: {} }).get(key);
    row[side] += r.ms * scale;
    if (side === 'cs') for (const [k, v] of Object.entries(r.split)) row.split[k] = (row.split[k] ?? 0) + v * scale;
  }
}
mkdirSync(out, { recursive: true });
const lines = csLines();
for (const { name: pack, dir, scenarios } of packages) {
  for (const name of scenarios) {
    merge(profileCs(dir, pack, name, lines), 'cs', scenarios.length);
    merge(profileNode(dir, pack, name), 'node', scenarios.length);
    console.error(`profiled ${pack} ${name}`);
  }
}
const rows = [...table.values()].sort((a, b) => b.cs - a.cs);
const sum = (xs, f) => xs.reduce((s, x) => s + f(x), 0);
const split = Object.fromEntries(kinds.map((k) => [k, sum(rows, (r) => r.split[k] ?? 0)]));
const modules = new Map();
for (const r of rows) { const m = modules.get(r.module) ?? modules.set(r.module, { key: r.module, cs: 0, node: 0, split: {} }).get(r.module); m.cs += r.cs; m.node += r.node; for (const k of kinds) m.split[k] = (m.split[k] ?? 0) + (r.split[k] ?? 0); }
const byModule = [...modules.values()].sort((a, b) => b.cs - a.cs);
// (only functions both sampled: a C# closure whose frame maps to the function making it has no Node row to meet)
const byGap = [...inclusive.values()].filter((r) => r.cs && r.node).sort((a, b) => b.cs - b.node - (a.cs - a.node));
writeFileSync(resolve(CG, 'timeprofile.json'), JSON.stringify({ when: new Date().toISOString(), runs: +runs, cs: sum(rows, (r) => r.cs), node: sum(rows, (r) => r.node), split, byModule, functions: rows, inclusive: byGap }, null, 1));

const us = (x) => (x * 1000).toFixed(1).padStart(7);
const show = (title, list, n) => {
  console.log(`${title.padEnd(58)}     C#    Node  ratio    gen    sup    nat  world`);
  for (const r of list.slice(0, n)) console.log(`${r.key.slice(0, 58).padEnd(58)}${us(r.cs)}${us(r.node)}${(r.node ? (r.cs / r.node).toFixed(2) : '-').padStart(7)}${kinds.map((k) => us(r.split[k] ?? 0).slice(1)).join('')}`);
};
console.log(`us per frame, mean of the scenarios: C# ${us(sum(rows, (r) => r.cs)).trim()}, Node ${us(sum(rows, (r) => r.node)).trim()}; C# split: ${kinds.map((k) => `${k} ${us(split[k]).trim()}`).join(', ')}`);
console.log('C# rows can carry time sampled in their callees (World queries above all): confirm an odd one with a Stopwatch or bench-fn');
show('function', rows, TOP);
show('module', byModule, 10);
show('inclusive, by C# minus Node', byGap, TOP);
