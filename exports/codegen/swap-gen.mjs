// gen.next copied over gen at once, files gen.next no longer has removed, so a run reading gen never sees it half
// written (a folder in use cannot be renamed on Windows): node exports/codegen/swap-gen.mjs
import { cpSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), next = resolve(here, 'gen.next'), gen = resolve(here, 'gen');
const files = (dir) => (existsSync(dir) ? readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => resolve(e.parentPath, e.name).slice(dir.length)) : []);
const kept = new Set(files(next));
for (const f of files(gen)) if (!kept.has(f)) rmSync(gen + f);
cpSync(next, gen, { recursive: true });
rmSync(next, { recursive: true });
