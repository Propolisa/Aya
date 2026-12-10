// Value-model operations per frame of a scenario, by kind (support/Counts.cs): the harness built with COUNT into
// test/bin-count and run twice, the second run counted. The count does not depend on the machine's load, so it shows a
// step's before and after where timings cannot. With --sites, the JS lines doing the most, from one operation in 17.
// node exports/codegen/count.mjs [scenario] [--sites] [--packages=hello,archer]  (needs gen, build.sh)
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT } from './host.node.mjs';
import { assertFresh } from './stale.mjs';
import { packages, plainArgs } from './packages.mjs';
assertFresh(ROOT);

const sites = process.argv.includes('--sites'), [scenario = 'walk-turn-stop'] = plainArgs();
const CG = resolve(ROOT, 'exports/codegen'), out = resolve(CG, 'test/bin-count');
const env = { ...process.env, DOTNET_ROOT: resolve(ROOT, '.tools/dotnet10'), DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1', AYA_COUNT_SITES: sites ? '1' : '' };
execFileSync(resolve(ROOT, '.tools/dotnet10/dotnet.exe'), ['build', '-c', 'Release', '-p:CountOps=true', '-p:IntermediateOutputPath=obj/count/', '-o', out, '-v', 'q', '-nologo'], { cwd: resolve(CG, 'test'), env, stdio: 'ignore', timeout: 600000 });
const root = ROOT.replace(/\\/g, '/') + '/', files = new Map();
const lineOf = (file, line) => { if (!files.has(file)) files.set(file, readFileSync(resolve(ROOT, file), 'utf8').split('\n')); return files.get(file)[line - 1]?.trim() ?? ''; };
for (const { name, dir } of packages) {
  const text = execFileSync(resolve(out, 'Aya.Codegen.Test.exe'), ['scenario', dir, scenario, resolve(out, 'scenario.json'), '2'], { env, encoding: 'utf8', timeout: 1800000 });
  for (const [, op, n, site] of text.matchAll(/^site (\w+) (\d+) (.*)$/gm)) {
    const at = site.trim().replace(root, ''), [file, line] = at.split(/:(?=\d+$)/);
    console.log(`${n.padStart(6)} ${op.padEnd(6)} ${at}  ${file.endsWith('.js') ? lineOf(file, +line).slice(0, 100) : ''}`);
  }
  console.log(`${name} ${scenario} ${/ops\/frame .*/.exec(text)[0]}`);
}
