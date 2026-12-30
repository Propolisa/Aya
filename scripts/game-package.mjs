// The game-side package as a game ships it: the runtime (src/motion/game/index.js) bundled to one ES module with its
// types (exports/api), Babylon left to the game, beside a Character's package files; prints each one's size, raw and gzipped, and the clip sets its
// model was trained on with their licences.
// Usage: node scripts/game-package.mjs [<project>/<character>] (the files the dev server last wrote for it)
import { readdirSync, readFileSync, existsSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { licenceLine } from '../src/corpus/licences.js';
import { bundleGameRuntime } from '../exports/runtime/build.mjs';

const at = (p) => fileURLToPath(new URL(p, import.meta.url)), PACKAGES = at('../data/exports/packages/'), OUT = join(PACKAGES, 'runtime');
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'aya-runtime.js'), await bundleGameRuntime());
// (its types beside it, as an editor finds them for aya-runtime.js)
copyFileSync(at('../exports/api/aya-runtime.d.ts'), join(OUT, 'aya-runtime.d.ts'));
const mb = (n) => `${(n / 1e6).toFixed(2)} MB`, size = (file) => { const b = readFileSync(file); return `${mb(b.length)} (${mb(gzipSync(b).length)} gzipped)`; };
for (const f of readdirSync(OUT)) console.log(`runtime/${f}: ${size(join(OUT, f))}`);
const name = process.argv[2] ?? 'game/default', dir = join(PACKAGES, name), manifest = join(dir, 'manifest.json');
if (existsSync(dir)) for (const f of readdirSync(dir).filter((f) => !f.endsWith('.part'))) console.log(`${name}/${f}: ${size(join(dir, f))}`);
const sets = existsSync(manifest) && JSON.parse(readFileSync(manifest, 'utf8')).sets;
if (sets) console.log(`clip sets: ${licenceLine(Object.keys(sets))}`);
