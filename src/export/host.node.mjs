// An export's host in Node (scripts/export.mjs): Aya's code for each engine from this checkout, the runtime generated
// here with the project's scripts laid over the sources on disk, the last one kept in data/cache/export-runtime.json
// with what it was made from, and a folder on disk as the sink.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { ROOT } from '../../exports/codegen/host.node.mjs';
import { host, useHost } from '../../exports/codegen/host.js';
import { generateFiles } from '../../exports/codegen/project.mjs';
import { moduleOrder } from '../../exports/codegen/graph.mjs';
import { scriptModules, SCRIPTS } from '../../exports/codegen/scripts.js';
import { engineSources } from './engines.node.mjs';

const CACHE = join(ROOT, 'data/cache/export-runtime.json'), sha1 = (text) => createHash('sha1').update(text).digest('hex');

// the files on disk with the scripts' modules over them, and none of the scripts last written to disk
function withScripts(scripts) {
  const disk = host(), over = Object.fromEntries(Object.entries(scriptModules(scripts)).map(([p, text]) => [resolve(ROOT, p), text]));
  const ours = (file) => relative(ROOT, file).replaceAll('\\', '/').startsWith(`${SCRIPTS}/`);
  useHost({ ...disk, read: (file) => (ours(file) ? over[file] ?? (() => { throw new Error(`no script ${file}`); })() : disk.read(file)), exists: (file) => (ours(file) ? file in over : disk.exists(file)) });
  return () => useHost(disk);
}

let sources = null;
export const nodeHost = {
  sources: async (engine) => (await (sources ??= engineSources()))[engine],
  model: async (file) => new Uint8Array(readFileSync(join(ROOT, 'public/models', file))),
  runtime(scripts, progress) {
    const restore = withScripts(scripts);
    try {
      const key = sha1(moduleOrder().order.map((f) => host().hash(host().read(f))).join()), kept = existsSync(CACHE) && JSON.parse(readFileSync(CACHE, 'utf8'));
      if (kept?.key === key) return kept.made;
      const made = generateFiles(undefined, { lines: false, progress });
      mkdirSync(dirname(CACHE), { recursive: true });
      writeFileSync(CACHE, JSON.stringify({ key, made }));
      return made;
    } finally { restore(); }
  },
};

// a folder on disk
export const diskSink = (root) => ({
  read: async (path, exists = false) => { const file = join(root, path); return existsSync(file) ? (exists || new Uint8Array(readFileSync(file))) : null; },
  write: async (path, bytes) => { const file = join(root, path); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, bytes); },
  remove: async (path) => rmSync(join(root, path), { force: true }),
});
