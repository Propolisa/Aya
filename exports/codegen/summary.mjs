// Prints coverage.json as a summary: node exports/codegen/summary.mjs [--all]
import { readFileSync } from 'node:fs';
const { modules } = JSON.parse(readFileSync(new URL('./coverage.json', import.meta.url), 'utf8'));
const count = (f) => modules.filter(f).length, src = modules.filter((m) => m.module.startsWith('src/'));
console.log(`modules ${modules.length}: generated ${count((m) => m.generated === 'yes')}, compile ${count((m) => m.compiles === 'yes')}, equivalent ${count((m) => m.equivalent === 'yes')}, partly ${count((m) => m.equivalent === 'partly')}, not ${count((m) => m.equivalent === 'no')}, untested ${count((m) => m.equivalent === 'untested')}`);
const blockers = {};
for (const m of modules) for (const [k, n] of Object.entries(m.blockers)) (blockers[k] ??= { uses: 0, modules: 0 }), (blockers[k].uses += n), blockers[k].modules++;
console.log('blocking constructs:', Object.entries(blockers).sort((a, b) => b[1].modules - a[1].modules).map(([k, v]) => `${k} (${v.modules} modules, ${v.uses} uses)`).join('; '));
if (process.argv.includes('--all')) for (const m of src) console.log(`${m.equivalent.padEnd(9)} ${String(m.passed).padStart(4)}/${String(m.cases).padEnd(4)} ${m.maxDiff === null ? '' : m.maxDiff.toExponential(1).padEnd(8)} ${m.module}  ${m.firstFailures[0]?.slice(0, 160) ?? ''}`);
if (process.argv.includes('--bench')) {
  const rows = modules.flatMap((m) => Object.entries(m.bench ?? {}).filter(([, b]) => b.node > 0 && b.cs > 0).map(([f, b]) => ({ f: m.module + '#' + f, ...b, r: b.cs / b.node })));
  for (const b of rows.sort((a, c) => c.node - a.node).slice(0, 40)) console.log(`${(b.node * 1e3).toFixed(2).padStart(9)} us node ${(b.cs * 1e3).toFixed(2).padStart(9)} us C#  x${b.r.toFixed(2).padEnd(6)} ${b.f}`);
  console.log(`${rows.length} functions benched, C# / Node geometric mean x${Math.exp(rows.reduce((s, b) => s + Math.log(b.r), 0) / rows.length).toFixed(2)}, C# faster in ${rows.filter((b) => b.r < 1).length}`);
}
