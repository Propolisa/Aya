// node exports/coverage.mjs: what each engine covers. The atomic units by engine (atoms.js), the runtime's modules as
// the generator covers them (codegen/coverage.json) and the last equivalence run's ms/frame per scenario and engine.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ATOMS, ENGINES } from './atoms.js';

const at = (p) => fileURLToPath(new URL(p, import.meta.url)), read = (p) => existsSync(at(p)) && JSON.parse(readFileSync(at(p), 'utf8'));
const MARK = { done: 'done', partial: 'part', todo: '-' }, pad = (s, n) => String(s).padEnd(n);

console.log(`atomic units      ${ENGINES.map((e) => pad(e, 9)).join('')}`);
for (const [id, atom] of Object.entries(ATOMS)) {
  console.log(`${pad(id, 18)}${ENGINES.map((e) => pad(MARK[atom.engines[e]?.status] ?? 'n/a', 9)).join('')}${Object.values(atom.engines).flatMap((x) => x.known ?? []).map((k) => ` known: ${k.id}`).filter((v, i, a) => a.indexOf(v) === i).join('')}`);
}
const done = (e) => Object.values(ATOMS).filter((a) => a.engines[e]?.status === 'done').length;
console.log(`done of ${Object.keys(ATOMS).length}: ${ENGINES.map((e) => `${e} ${done(e)}`).join(', ')}`);

const modules = read('./codegen/coverage.json');
if (modules) {
  const rows = Array.isArray(modules) ? modules : modules.modules ?? [];
  const count = (k) => rows.filter((m) => m[k] === true || m[k] === 'yes').length;
  console.log(`\nruntime modules generated ${count('generated')}, compiling ${count('compiles')}, equivalent ${count('equivalent')} of ${rows.length}`);
}
const timings = read('../data/exports/equivalence/timings.json');
if (timings?.means) {
  console.log(`\nmean ms/frame by package (${timings.at})`);
  for (const [name, t] of Object.entries(timings.means)) console.log(`${pad(name, 18)}${Object.entries(t).map(([e, ms]) => `${e} ${ms.toFixed(3)}`).join('  ')}`);
}
