// The game-side package as a game ships it: the runtime (src/motion/game/index.js) bundled to one ES module, Babylon
// left to the game, beside a Character's package files; prints each one's size, raw and gzipped, and the clip sets its
// model was trained on with their licences.
// Usage: node scripts/game-package.mjs [<project>/<character>] (the files the dev server last wrote for it)
import { build } from 'vite';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { licenceLine } from '../src/corpus/licences.js';
import { gameModules } from '../exports/runtime/build.mjs';

const at = (p) => fileURLToPath(new URL(p, import.meta.url)), PACKAGES = at('../data/exports/packages/'), OUT = join(PACKAGES, 'runtime');
await build({
  configFile: false, logLevel: 'warn', publicDir: false, plugins: [gameModules], resolve: { alias: [{ find: '@', replacement: at('../src') }] },
  build: { outDir: OUT, emptyOutDir: true, lib: { entry: at('../src/motion/game/index.js'), formats: ['es'], fileName: 'aya-runtime' }, rollupOptions: { external: ['babylonjs', 'babylonjs-loaders'] } },
});
const mb = (n) => `${(n / 1e6).toFixed(2)} MB`, size = (file) => { const b = readFileSync(file); return `${mb(b.length)} (${mb(gzipSync(b).length)} gzipped)`; };
for (const f of readdirSync(OUT)) console.log(`runtime/${f}: ${size(join(OUT, f))}`);
const name = process.argv[2] ?? 'game/default', dir = join(PACKAGES, name), manifest = join(dir, 'manifest.json');
if (existsSync(dir)) for (const f of readdirSync(dir).filter((f) => !f.endsWith('.part'))) console.log(`${name}/${f}: ${size(join(dir, f))}`);
const sets = existsSync(manifest) && JSON.parse(readFileSync(manifest, 'utf8')).sets;
if (sets) console.log(`clip sets: ${licenceLine(Object.keys(sets))}`);
