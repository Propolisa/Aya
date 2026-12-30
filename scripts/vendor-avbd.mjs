// Vendors the body store from the babylon-avbd fork in one step: regenerates every target there (WGSL, GLSL, C#) from
// its kernels, copies src/native/store into src/geometry/cloth/avbd and names the commit in NOTICE.
// node scripts/vendor-avbd.mjs [fork folder, default ../ext/babylon-avbd]
import { execFileSync } from 'node:child_process';
import { readdirSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const here = resolve(import.meta.dirname, '..');
const fork = resolve(process.argv[2] ?? join(here, '../ext/babylon-avbd'));
const from = join(fork, 'src/native/store'), to = join(here, 'src/geometry/cloth/avbd');
execFileSync(process.execPath, ['scripts/build-store-wgsl.mjs'], { cwd: fork, stdio: 'inherit' });
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: fork, encoding: 'utf8' }).trim();
const dirty = execFileSync('git', ['diff', '--name-only', 'HEAD', '--', 'src/native/store', 'scripts/build-store-wgsl.mjs'], { cwd: fork, encoding: 'utf8' }).trim();
if (dirty) throw new Error(`the fork's store has changes not committed:\n${dirty}`);
const files = readdirSync(from).filter((f) => f.endsWith('.js'));
for (const f of files) copyFileSync(join(from, f), join(to, f));
for (const f of readdirSync(to)) if (f.endsWith('.js') && !files.includes(f)) console.warn(`not in the fork's store any more: ${f}`);
const notice = join(to, 'NOTICE');
writeFileSync(notice, readFileSync(notice, 'utf8').replace(/commit [0-9a-f]{40}/, `commit ${commit}`));
console.log(`vendored ${files.length} files from ${commit.slice(0, 7)}`);
