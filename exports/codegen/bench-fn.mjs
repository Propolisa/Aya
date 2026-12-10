// One function alone, on the arguments it is given in a real scenario: times it in Node and in the generated C#, and
// checks C#'s results and argument writes against Node's. The function is a top-level function declaration of the
// module (exported or not); calls with a function or an object Node cannot copy among their arguments are skipped.
// node exports/codegen/bench-fn.mjs <src module> <function> [scenario] [calls] [iterations]  (needs a build)
import { register } from 'node:module';
register('./fuzz/shims.mjs', import.meta.url);
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from './host.node.mjs';
import { moduleOrder, rel as relOf } from './graph.mjs';
import { assertFresh } from './stale.mjs';
import { toTagged, fromTagged, compare } from './fuzz/tagged.mjs';

const typed = process.argv.includes('--typed'), [modArg, name, scenario = 'walk-turn-stop', most = '100', iterations = '200'] = process.argv.slice(2).filter((a) => a !== '--typed');
const CG = resolve(ROOT, 'exports/codegen'), file = resolve(ROOT, modArg), url = pathToFileURL(file).href;
const rel = modArg.replace(/\\/g, '/'), cls = 'M_' + rel.replace(/^src\//, '').replace(/\.js$/, '').replace(/[^\w]/g, '_');
// (the C# runs only this module and its imports, so only they must be fresh)
assertFresh(ROOT, moduleOrder(file).order.map(relOf));
const exe = resolve(CG, 'test/bin/Release/net10.0/Aya.Codegen.Test.exe'), pkg = resolve(ROOT, 'data/exports/packages/try-godot/mannequin') + '/';

// record the function's calls: the module rebinds it to a wrapper (a function declaration is a live binding)
const calls = [];
let seen = 0, pick = 1;
const hasFunction = (t) => JSON.stringify(t).includes('"$fn"');
globalThis.__benchWrap = (f) => Object.assign(function (...args) {
  seen++;
  const tagged = toTagged(args);
  if (hasFunction(tagged)) return f.apply(this, args);
  // (a seeded reservoir: calls spread over the whole run)
  if (calls.length < +most) calls.push(tagged);
  else { pick = (pick * 16807) % 2147483647; if (pick % seen < +most) calls[pick % +most] = tagged; }
  return f.apply(this, args);
}, { original: f });
register(`data:text/javascript,${encodeURIComponent(`export async function load(u, c, next) {
  const r = await next(u, c);
  return u === ${JSON.stringify(url)} ? { ...r, source: String(r.source) + '\\n${name} = globalThis.__benchWrap(${name}); globalThis.__benchFn = ${name};' } : r;
}`)}`);

const { installHost } = await import('../runtime/host.js');
installHost((path) => { try { return new Uint8Array(readFileSync(path.replace(/^file:\/\/\/?/, ''))); } catch { return null; } });
const { levelWorld } = await import('../equivalence/level.js');
const { play } = await import('../equivalence/scenario.js');
const { LEVELS, SCENARIOS } = await import('../equivalence/scenarios.js');
const { GameCharacter } = await import('../../src/motion/game/character.js');
const target = await import(url);
const fn = target[name]?.original ?? globalThis.__benchFn?.original ?? null;
play(await GameCharacter.load(pathToFileURL(pkg).href), levelWorld(LEVELS[SCENARIOS[scenario].level]), SCENARIOS[scenario]);
if (!calls.length) throw new Error(`${name}: ${seen} calls, none with arguments that copy`);

// Node: each recorded call's result and argument writes, and its time over fresh copies
const timeNode = (args) => { const copies = Array.from({ length: +iterations }, () => fromTagged(args)), t0 = performance.now(); for (const a of copies) fn(...a); return (performance.now() - t0) / +iterations; };
if (!fn) throw new Error(`${name}: not a top-level function of ${rel}`);
// (each call timed once to warm up first, as the C# harness does)
calls.forEach(timeNode);
const cases = calls.map((args, i) => {
  const a = fromTagged(args), result = fn(...a);
  return { id: `${rel}#${name}@${i}`, module: rel, cls, export: name, kind: 'call', typed, args, expect: toTagged(result), expectArgs: toTagged(a), bench: +iterations, nodeMs: timeNode(args) };
});
const casesPath = resolve(CG, 'bench-fn-cases.json'), outPath = resolve(CG, 'bench-fn-results.json');
writeFileSync(casesPath, JSON.stringify({ cases }));
execFileSync(exe, [casesPath, outPath], { stdio: 'inherit', timeout: 600000, env: { ...process.env, DOTNET_ROOT: resolve(ROOT, '.tools/dotnet10') } });
const results = new Map(JSON.parse(readFileSync(outPath, 'utf8')).map((r) => [r.id, r]));

let node = 0, cs = 0, equal = 0, shown = false;
for (const c of cases) {
  const r = results.get(c.id);
  const same = r && !r.error ? compare(c.expect, r.result, 1e-9, 'result') : { equal: false, where: r?.error ?? 'no result' };
  const args = same.equal ? compare(c.expectArgs, r.args, 1e-9, 'args') : same;
  if (args.equal) equal++;
  else if (!shown) { shown = true; console.log(`${c.id}: ${args.where}`); }
  node += c.nodeMs; cs += r?.ms ?? 0;
}
console.log(`${rel} ${name}: ${seen} calls in ${scenario}, ${cases.length} recorded, ${equal} equal; per call Node ${(1000 * node / cases.length).toFixed(2)} us, C# ${(1000 * cs / cases.length).toFixed(2)} us, x${(cs / node).toFixed(2)}`);
