// Runs the cases through the generated C# and compares with Node: node exports/codegen/fuzz/compare.mjs [cases.json]
// Writes exports/codegen/coverage.json (per module: generated, compiles, equivalent and the max diff, blockers); exits 1
// naming each case whose C# differs from Node
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compare } from './tagged.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), CG = resolve(HERE, '..'), TOL = 1e-9;
const casesPath = resolve(process.argv[2] ?? resolve(CG, 'cases.json')), outPath = resolve(CG, 'results.json');
const exe = resolve(CG, 'test/bin/Release/net10.0/Aya.Codegen.Test.exe');
const t0 = performance.now();
execFileSync(exe, [casesPath, outPath], { stdio: 'inherit', timeout: 600000, env: { ...process.env, DOTNET_ROOT: resolve(CG, '../../.tools/dotnet10'), DOTNET_TC_CallCountingDelayMs: '0' } });
console.log(`C# ran in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
const { cases } = JSON.parse(readFileSync(casesPath, 'utf8')), results = new Map(JSON.parse(readFileSync(outPath, 'utf8')).map((r) => [r.id, r]));
const generatedIn = (dir) => JSON.parse(readFileSync(resolve(CG, dir, 'generated.json'), 'utf8')).map((g) => ({ ...g, dir }));
const generated = [...generatedIn('gen'), ...generatedIn('gen/passes')];
const buildErrors = existsSync(resolve(CG, 'build-errors.txt')) ? readFileSync(resolve(CG, 'build-errors.txt'), 'utf8') : '';

const perModule = new Map();
for (const c of cases) {
  if (c.kind === 'probe') continue;
  const m = perModule.get(c.module) ?? perModule.set(c.module, { cases: 0, passed: 0, maxDiff: 0, failures: [], skipped: 0 }).get(c.module);
  if (c.nodeError && (c.kind !== 'call' || c.nodeError.includes('call stack'))) { m.skipped++; continue; }
  m.cases++;
  const r = results.get(c.id);
  let ok;
  if (!r) ok = { equal: false, where: 'no result' };
  else if (c.nodeError) ok = r.error ? { equal: true, maxDiff: 0 } : { equal: false, where: `Node threw ${c.nodeError.slice(0, 80)}, C# did not` };
  else if (r.error) ok = { equal: false, where: 'C#: ' + r.error.slice(0, 300) };
  else {
    ok = compare(c.expect, r.result, TOL, 'result');
    if (ok.equal && c.kind === 'call') { const a = compare(c.expectArgs, r.args, TOL, 'args'); ok = a.equal ? { equal: true, maxDiff: Math.max(ok.maxDiff, a.maxDiff) } : a; }
  }
  if (ok.equal) { m.passed++; m.maxDiff = Math.max(m.maxDiff, ok.maxDiff); }
  else m.failures.push(`${c.id}: ${ok.where}`);
  if (r?.ms !== undefined && ok.equal) (m.bench ??= {})[c.export] = { node: c.nodeMs, cs: r.ms };
}

const rows = generated.map((g) => {
  const m = perModule.get(g.module), compiles = g.generated && !buildErrors.includes(`\\${g.cls}.cs(`) && !buildErrors.includes(`${g.module.replace(/\//g, "\\")}(`);
  const code = g.generated ? readFileSync(resolve(CG, g.dir, g.cls + '.cs'), 'utf8') : '';
  const dynamic = (code.match(/\bR\.(Get|GetNum|Set|Invoke|Call|New)\(/g) ?? []).length, typed = (code.match(/\b(double|bool|F64|F32|I32) [a-z_]\w* =/g) ?? []).length;
  return {
    module: g.module, generated: g.generated ? 'yes' : 'no', compiles: compiles ? 'yes' : 'no',
    cases: m?.cases ?? 0, passed: m?.passed ?? 0,
    equivalent: !m || m.cases === 0 ? 'untested' : m.passed === m.cases ? 'yes' : m.passed > 0 ? 'partly' : 'no',
    maxDiff: m?.maxDiff ?? null, tolerance: TOL, bench: m?.bench, dynamicOps: dynamic, typedLocals: typed, blockers: g.blockers ?? {}, firstFailures: m?.failures.slice(0, 3) ?? [],
  };
});
writeFileSync(resolve(CG, 'coverage.json'), JSON.stringify({ when: new Date().toISOString(), tolerance: `|a - b| <= ${TOL} * max(1, |a|)`, modules: rows }, null, 1));
console.log(`coverage.json: ${rows.length} modules`);
const failed = [...perModule.values()].flatMap((m) => m.failures);
for (const f of failed) console.log(`MISMATCH ${f.slice(0, 300)}`);
console.log(`${failed.length} cases differ`);
process.exitCode = failed.length ? 1 : 0;
