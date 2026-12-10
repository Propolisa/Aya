// node exports/equivalence/split.mjs [--packages=hello,...] [--only=scenario,...] [--runs=5] [--reference]: Godot's steady
// frame split into the runtime, the World as the runtime asks it, the atoms' own time in Godot and the crossing between
// (harness/Split.cs), per scenario and as each package's mean, in ms/frame. --reference plays the box levels on the
// reference World as generated, to tell the runtime's cost in Godot from the plain .NET runner's.
import { pathToFileURL, fileURLToPath } from 'node:url';
import { godotLevel, godotScene, godotAsk } from './godot.mjs';
import { LEVELS, SCENARIOS } from './scenarios.js';
import { pickedPackages } from './packages.js';
import { exportScene } from '../scenes/scenes.mjs';

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const runs = +(arg('runs') ?? 5), reference = process.argv.includes('--reference'), only = arg('only')?.split(',');
const sum = (o) => Object.values(o ?? {}).reduce((s, v) => s + v, 0), mean = (rows, f) => rows.reduce((s, r) => s + f(r), 0) / rows.length;
const listed = (o, digits) => Object.entries(o ?? {}).map(([k, v]) => `${k} ${v.toFixed(digits)}`).join(' ');

const means = [];
for (const { name: pkg, dir, scenarios } of pickedPackages()) {
  const base = pathToFileURL(fileURLToPath(new URL(`../../data/exports/packages/${dir}/`, import.meta.url))).href, rows = [];
  for (const name of scenarios.filter((n) => (!only || only.includes(n)) && !(reference && SCENARIOS[n].scene))) {
    const scenario = SCENARIOS[name];
    await (scenario.scene ? godotScene((await exportScene(scenario.scene)).path) : godotLevel(LEVELS[scenario.level]));
    const r = await godotAsk({ op: 'split', package: base, scenario: name, given: scenario, runs, ...(reference && { world: 'reference' }) });
    rows.push(r);
    console.log(`${pkg} ${name}: ${r.ms.toFixed(3)} ms, runtime ${r.runtime.toFixed(3)}, World ${r.asked.toFixed(3)} (${listed(r.atoms, 3)}), gc ${r.gc.toFixed(3)}; calls ${listed(r.calls, 1)}`);
  }
  means.push([pkg, mean(rows, (r) => r.ms), mean(rows, (r) => r.runtime), mean(rows, (r) => r.asked), mean(rows, (r) => sum(r.atoms)), mean(rows, (r) => r.asked - sum(r.atoms))]);
}
console.log(`\nmean ms/frame\n${['package', 'frame', 'runtime', 'World', 'atoms', 'crossing'].join('\t')}`);
for (const [pkg, ...v] of means) console.log([pkg, ...v.map((x) => x.toFixed(3))].join('\t'));
process.exit(0);
