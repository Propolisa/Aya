// The generated C# against Node on every standard scenario, in the same window: best ms/frame of n runs each, over
// rounds that take turns so a slow spell of the machine falls on both; whether the C# plays as Node does; the bytes .NET
// allocates per frame and the JS objects among them (hotpaths.mjs). Needs a build (build.sh).
// Each run readies its character first (scenario.js ready), so frames are timed steady. A scenario on one of Aya's
// levels plays on its World's answers, recorded in Node first (equivalence/record.mjs), in both runtimes.
// node exports/codegen/measure.mjs [runs] [rounds] [--packages=hello,archer]  (each package, then the mean of them)
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from './host.node.mjs';
import { assertFresh } from './stale.mjs';
assertFresh(ROOT);
import { compare } from '../equivalence/compare.js';
import { packages, plainArgs } from './packages.mjs';
import { SCENARIOS } from '../equivalence/scenarios.js';

const CG = resolve(ROOT, 'exports/codegen'), [runs = '20', rounds = 3] = plainArgs();
const exe = resolve(CG, 'test/bin/Release/net10.0/Aya.Codegen.Test.exe');
// (no call-counting delay: hot methods reach tier 1 within the runs, as a game's do over minutes; the package stays
// shared by the runs, as a game loads it once)
const env = { ...process.env, DOTNET_ROOT: resolve(ROOT, '.tools/dotnet10'), DOTNET_TC_CallCountingDelayMs: '0' };
const run = (file, args) => execFileSync(file, args, { env, encoding: 'utf8', timeout: 600000 });
const best = (out) => +/best ([\d.]+) ms\/frame/.exec(out)[1];
// each scenario's C# frames apart, read when the rounds are done
const csOf = (name) => resolve(CG, `scenario-cs.${name}.json`);
const worldOf = (name) => resolve(CG, `scenario-world.${name}.json`);
// (the time a runner took to make the package's move data before its timed plays, ms)
const prepared = (out) => +/prepare ([\d.]+) ms/.exec(out)[1];
const allocated = (out) => +/alloc (\d+) KB\/frame/.exec(out)[1];
const mean = (rows, k) => rows.reduce((s, r) => s + r[k], 0) / rows.length;
const line = (name, r) => `${name.padEnd(16)} C# ${r.cs.toFixed(3)}  Node ${r.node.toFixed(3)}  x${r.ratio.toFixed(2)}  ${r.kb.toFixed(0)} KB`;

const means = [];
for (const { name: pack, dir: pkg, scenarios } of packages) {
  const rows = [], timed = new Map(scenarios.map((name) => [name, { cs: Infinity, node: Infinity, kb: 0 }])), prepare = { cs: 0, node: 0 };
  const recorded = (name) => (SCENARIOS[name].scene ? [worldOf(name)] : []);
  for (const name of scenarios.filter((n) => SCENARIOS[n].scene)) run(process.execPath, [resolve(ROOT, 'exports/equivalence/record.mjs'), pathToFileURL(pkg).href, name, worldOf(name)]);
  for (let round = 0; round < +rounds; round++) {
    for (const [name, t] of timed) {
      const out = run(exe, ['scenario', pkg, name, csOf(name), runs, ...recorded(name)]);
      const benched = run(process.execPath, [resolve(CG, 'bench-node.mjs'), pathToFileURL(pkg).href, name, runs, ...recorded(name)]);
      t.cs = Math.min(t.cs, best(out)); t.kb = allocated(out); t.node = Math.min(t.node, best(benched));
      prepare.cs = Math.max(prepare.cs, prepared(out)); prepare.node = Math.max(prepare.node, prepared(benched));
    }
  }
  console.log(`${pack} (prepare C# ${prepare.cs.toFixed(0)} ms, Node ${prepare.node.toFixed(0)} ms)`);
  for (const [name, { cs, node, kb }] of timed) {
    run(process.execPath, [resolve(ROOT, 'exports/equivalence/node.mjs'), pathToFileURL(pkg).href, name, resolve(CG, 'scenario-node.json'), ...recorded(name).map((w) => `--world=${w}`)]);
    const same = compare(JSON.parse(readFileSync(resolve(CG, 'scenario-node.json'), 'utf8')), JSON.parse(readFileSync(csOf(name), 'utf8')));
    const row = { name, cs, node, kb, ratio: cs / node };
    rows.push(row);
    console.log(`${line(name, row)}  ${same.equivalent ? 'exact' : 'DIFFERS ' + JSON.stringify(same.first)}`);
  }
  means.push({ pack, cs: mean(rows, 'cs'), node: mean(rows, 'node'), ratio: mean(rows, 'ratio'), kb: mean(rows, 'kb') });
}
for (const m of means) console.log(`${line(`mean ${m.pack}`, m)} allocated by .NET per frame`);
if (means.length > 1) console.log(line('mean', { cs: mean(means, 'cs'), node: mean(means, 'node'), ratio: mean(means, 'ratio'), kb: mean(means, 'kb') }));
const hot = run(process.execPath, [resolve(CG, 'hotpaths.mjs')]).split('\n')[0];
const objects = JSON.parse(readFileSync(resolve(CG, 'hotpaths.json'), 'utf8')).byModule.reduce((n, m) => n + m.objectsPerFrame, 0);
console.log(`${hot}, ${objects} objects`);
