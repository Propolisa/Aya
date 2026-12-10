// Fuzz cases for every module: node exports/codegen/fuzz/cases.mjs <out.json>
// Each module's exported values are compared as they are; each exported function is called on seeded inputs of the
// first argument shape it accepts in Node (numbers, vectors, quaternions, typed arrays), or on a hand-written spec.
import { register } from 'node:module';
register('./shims.mjs', import.meta.url);
import { writeFileSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { buildProject } from '../project.mjs';
import { PASS_FIXTURES } from '../generate.node.mjs';
import { toTagged, fromTagged } from './tagged.mjs';
import { SPECS } from './specs.mjs';

process.on('unhandledRejection', () => {});
// (Node runs as the exported runtime's host, which has no WebAssembly)
delete globalThis.WebAssembly;
const SEEDS = 12, BENCH = Number(process.env.BENCH ?? 0);
export const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const unitQ = (r) => { const q = [r() - 0.5, r() - 0.5, r() - 0.5, r() - 0.5], l = Math.hypot(...q); return q.map((x) => x / l); };
export const SHAPES = {
  n: (r) => (r() - 0.5) * 4,
  i: (r) => Math.floor(r() * 6),
  v3: (r) => [r() * 2 - 1, r() * 2 - 1, r() * 2 - 1],
  q: (r) => unitQ(r),
  arr: (r) => Array.from({ length: 8 }, () => r() * 2 - 1),
  f3: (r) => Float64Array.from([r() * 2 - 1, r() * 2 - 1, r() * 2 - 1]),
  f4: (r) => Float64Array.from(unitQ(r)),
  m3: (r) => [0, 1, 2].map(() => [r() * 2 - 1, r() * 2 - 1, r() * 2 - 1]),
};
const patterns = (k) => {
  if (k === 0) return [[]];
  const all = (s) => Array(k).fill(s), lead = (a, s) => [a, ...Array(k - 1).fill(s)];
  return [all('n'), all('v3'), all('q'), all('arr'), lead('f4', 'q'), lead('f3', 'v3'), lead('f4', 'n'), lead('f3', 'n'), lead('v3', 'n'), lead('q', 'n'), lead('arr', 'n'), lead('q', 'v3'), lead('m3', 'v3'), all('m3'), all('i')];
};
const accepts = (v) => v !== undefined && !(typeof v === 'number' && Number.isNaN(v)) && typeof v !== 'function';

function tryCall(fn, args) {
  try { const before = JSON.stringify(toTagged(args)); const r = fn(...args); return accepts(r) || JSON.stringify(toTagged(args)) !== before ? { ok: true, r } : { ok: false }; } catch { return { ok: false }; }
}

// the cases, each module's after it is imported, and the classes of the modules imported in turn (`imported`), so the C#
// harness runs their module code in Node's order and registries fill alike
export async function makeCases(order, mods, imported = []) {
  const cases = [];
  for (const f of order) {
    const mod = mods.get(f);
    if (mod.json || !(mod.rel.startsWith('src/') || mod.rel.endsWith('.fixture.js'))) continue;
    let ns;
    imported.push(mod.cls);
    try { ns = await import(pathToFileURL(f).href); } catch (e) { cases.push({ id: `${mod.rel}#load`, module: mod.rel, cls: mod.cls, export: '', args: [], nodeError: String(e) }); continue; }
    const spec = SPECS[mod.rel] ?? {};
    for (const [name, value] of Object.entries(ns)) {
      const id = `${mod.rel}#${name}`;
      if (value?._zod && typeof value.safeParse === 'function') {
        // a schema: compared by what it makes of an empty object (defaults filled, or the issues it finds)
        const r = value.safeParse({});
        cases.push({ id, module: mod.rel, cls: mod.cls, export: name, kind: 'zod', args: [], expect: toTagged({ success: r.success, data: r.data, issues: r.error?.issues.length }) });
        continue;
      }
      if (typeof value !== 'function') {
        const t = toTagged(value);
        if (JSON.stringify(t).length < 200000) cases.push({ id, module: mod.rel, cls: mod.cls, export: name, kind: 'value', args: [], expect: t });
        continue;
      }
      if (/^class\s/.test(Function.prototype.toString.call(value)) || value.constructor.name !== 'Function') continue;
      // (discovery's calls are probe cases, run by C# too and not compared, so what they leave behind is alike)
      const probes = [], make = Object.hasOwn(spec, name) ? spec[name] : discover(value, probes);
      probes.forEach((args, k) => cases.push({ id: `${id}#probe${k}`, module: mod.rel, cls: mod.cls, export: name, kind: 'probe', args }));
      if (!make) continue;
      const r = rng(name.length * 7919 + mod.rel.length);
      for (let s = 0; s < SEEDS; s++) {
        const args = make(r, s), input = toTagged(args);
        let result, error;
        const nodeMs = s === 0 && BENCH ? timeIt(value, input) : undefined;
        try { result = value(...args); } catch (e) { error = String(e.message ?? e); }
        cases.push({ id: `${id}@${s}`, module: mod.rel, cls: mod.cls, export: name, kind: 'call', args: input, expect: error ? undefined : toTagged(result), expectArgs: toTagged(args), nodeError: error, bench: s === 0 ? BENCH : 0, nodeMs });
      }
    }
  }
  return cases;
}
// ms per call on fresh copies of the input, after a warm-up, as the C# harness times it
function timeIt(fn, input) {
  const run = (n) => { const inputs = Array.from({ length: n }, () => fromTagged(input)), t0 = performance.now(); for (const a of inputs) try { fn(...a); } catch {} return (performance.now() - t0) / n; };
  run(Math.min(BENCH, 200));
  return run(BENCH);
}
// the first argument shape the function accepts (runs, returns something or writes its first argument)
function discover(fn, probes) {
  for (const p of patterns(fn.length)) {
    const r = rng(1), args = p.map((s) => SHAPES[s](r));
    probes.push(toTagged(args));
    if (tryCall(fn, args).ok) return (rr) => p.map((s) => SHAPES[s](rr));
  }
  return null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const cases = [], imported = [];
  for (const entry of [undefined, ...PASS_FIXTURES]) {
    const { order, mods } = buildProject(entry);
    cases.push(...await makeCases(order, mods, imported));
  }
  writeFileSync(process.argv[2], JSON.stringify({ cases, imported }));
  console.log(`${cases.length} cases`);
}
