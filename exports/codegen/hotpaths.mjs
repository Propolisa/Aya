// The objects the generated runtime makes each frame, by module and JS line, over the standard scenarios:
// node exports/codegen/hotpaths.mjs [scenario...]  (writes hotpaths.json, prints the heaviest)
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT } from './host.node.mjs';

const CG = dirname(fileURLToPath(import.meta.url)), exe = resolve(CG, 'test/bin/Release/net10.0/Aya.Codegen.Test.exe');
const pkg = resolve(ROOT, 'data/exports/packages/try-godot/mannequin') + '/';
const scenarios = process.argv.length > 2 ? process.argv.slice(2) : ['walk-turn-stop', 'jump', 'jump-onto-block', 'attack', 'run-at-ledge'];
const out = resolve(CG, 'allocs.json'), root = ROOT.replace(/\\/g, '/') + '/';
const env = { ...process.env, DOTNET_ROOT: resolve(ROOT, '.tools/dotnet10'), AYA_ALLOCS: out };

const sites = new Map(), files = new Map();
const lineOf = (file, line) => { if (!files.has(file)) files.set(file, readFileSync(resolve(ROOT, file), 'utf8').split('\n')); return files.get(file)[line - 1]?.trim() ?? ''; };
for (const name of scenarios) {
  execFileSync(exe, ['scenario', pkg, name, resolve(CG, 'scenario-cs.json'), '2'], { env, stdio: 'ignore', timeout: 300000 });
  for (const s of JSON.parse(readFileSync(out, 'utf8')).sites) {
    const site = s.site.replace(root, ''), key = site + ' ' + s.kind, row = sites.get(key) ?? { site, kind: s.kind, perFrame: 0, bytesPerFrame: 0 };
    row.perFrame += s.perFrame / scenarios.length;
    row.bytesPerFrame += s.bytesPerFrame / scenarios.length;
    sites.set(key, row);
  }
}

// a site that makes less than one object in ten frames is set-up (a table made once), not per-frame garbage
const all = [...sites.values()], once = all.filter((r) => r.perFrame < 0.1).map((r) => ({ site: r.site, kind: r.kind, bytes: Math.round(r.bytesPerFrame * 120) }));
const rows = all.filter((r) => r.perFrame >= 0.1).sort((a, b) => b.bytesPerFrame - a.bytesPerFrame).map((r) => {
  const [file, line] = r.site.split(/:(?=\d+$)/);
  return { ...r, perFrame: +r.perFrame.toFixed(2), bytesPerFrame: Math.round(r.bytesPerFrame), code: file.endsWith('.js') ? lineOf(file, +line).slice(0, 160) : '' };
});
const modules = new Map();
for (const r of rows) {
  const m = r.site.split(':')[0], x = modules.get(m) ?? { module: m, objectsPerFrame: 0, bytesPerFrame: 0 };
  x.objectsPerFrame += r.perFrame; x.bytesPerFrame += r.bytesPerFrame;
  modules.set(m, x);
}
const byModule = [...modules.values()].sort((a, b) => b.bytesPerFrame - a.bytesPerFrame).map((m) => ({ ...m, objectsPerFrame: Math.round(m.objectsPerFrame) }));
const total = rows.reduce((s, r) => s + r.bytesPerFrame, 0);
writeFileSync(resolve(CG, 'hotpaths.json'), JSON.stringify({ when: new Date().toISOString(), scenarios, note: 'mean per frame over the scenarios; bytes estimated from each JS object kind and size on a 64-bit runtime; a line may be off by a few where the JIT inlined a callee', bytesPerFrame: total, byModule, sites: rows, setUp: once }, null, 1));

const kb = (b) => String(Math.round(b / 1024)).padStart(5) + ' KB';
console.log(`JS objects made per frame, mean over ${scenarios.join(', ')}: ${Math.round(total / 1024)} KB`);
for (const m of byModule.slice(0, 12)) console.log(`${kb(m.bytesPerFrame)} ${String(m.objectsPerFrame).padStart(5)} objects  ${m.module}`);
console.log('');
for (const r of rows.slice(0, 20)) console.log(`${kb(r.bytesPerFrame)} ${String(Math.round(r.perFrame)).padStart(5)} ${r.kind.padEnd(11)} ${r.site}  ${r.code.slice(0, 90)}`);
