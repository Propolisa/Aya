// A project exported for an engine into a game's project on disk, as File > Export does in the app, from the packages the
// dev server last wrote for it (data/exports/packages/<project>).
// Usage: node scripts/export.mjs <project> --engine=godot|unity|babylon --out=<game project> [--characters=a,b]
//   [--code=<folder>] [--packages=<folder>] [--no-runtime] [--ready=import|play] [--backend=webgl2|webgpu|auto] [--json: progress and the result as JSON lines]
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildExport } from '../src/export/build.js';
import { writeExport } from '../src/export/write.js';
import { nodeHost, diskSink } from '../src/export/host.node.mjs';

const PACKAGES = fileURLToPath(new URL('../data/exports/packages/', import.meta.url));
const args = process.argv.slice(2), flag = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3), [project] = args.filter((a) => !a.startsWith('--'));
const json = args.includes('--json'), say = json ? (o) => console.log(JSON.stringify(o)) : ({ stage, done, total, error, result }) => {
  if (error) console.error(error); else if (result) console.log(`${result.written} written, ${result.removed} removed of ${result.total}${result.warnings.map((w) => `\n${w}`).join('')}`);
  else if (done === total) console.log(`${stage}: ${total}`);
};

// a package as the dev server wrote it: its manifest's files and the manifest
function packageAt(dir, id) {
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  return { id, manifest, files: Object.fromEntries(Object.keys(manifest.files).map((name) => [name, new Uint8Array(readFileSync(join(dir, name)))])) };
}

try {
  const out = flag('out'), from = join(PACKAGES, (project ?? '').replace(':', '-'));
  if (!project || !out) throw new Error('node scripts/export.mjs <project> --engine=godot|unity|babylon --out=<folder>');
  if (!existsSync(from)) throw new Error(`no packages for ${project}: open it in Aya on the dev server, which writes them`);
  const ids = flag('characters')?.split(',').filter(Boolean) ?? readdirSync(from).filter((id) => existsSync(join(from, id, 'manifest.json')));
  const settings = { engine: flag('engine'), characters: ids, code: flag('code') ?? '', packages: flag('packages') ?? '', runtime: !args.includes('--no-runtime'), ready: flag('ready') ?? 'import', backend: flag('backend') ?? 'webgl2' };
  const built = await buildExport({ project, settings, packages: ids.map((id) => packageAt(join(from, id), id)) }, nodeHost, (stage, done, total) => say({ stage, done, total }));
  const result = await writeExport(built, diskSink(resolve(out)), (done, total) => say({ stage: 'Writing', done, total }));
  say({ result: { ...result, warnings: built.warnings } });
} catch (e) { say({ error: e.message }); process.exitCode = 1; }
