// The runtime's import graph in leaf-first order, its files read through the host (host.js)
import { parse } from '@babel/parser';
import { host } from './host.js';

const at = (p) => host().path.resolve(host().root, p);
export const ENTRY = 'exports/codegen/entry.js';

export const parseText = (text) => parse(text, { sourceType: 'module', plugins: [] });
export const parseModule = (file) => parseText(host().read(file));

// packages a game build replaces with shims, as exports/runtime/build.mjs aliases them
export const SHIMS = ['vue', 'zod'];

// (a script imports Aya's helpers as 'aya'; a source is never run, its module generated with the runtime; an engine's
// native store kernels evaluate colliders' programs, not the web's host)
const ALIASES = { aya: 'src/scripts/api.js' };
const REPLACED = { 'src/scripts/compile.js': 'exports/runtime/shims/compile.js', 'src/geometry/cloth/sdf-host.js': 'exports/runtime/shims/sdf-host.js' };
// (the SDF core's modules, generated with the runtime as its own are)
const PACKAGES = ['@propolisa/sdf/'];

// (a replaced module resolves to its replacement, whether or not the original is among the sources)
export function resolveImport(from, spec) {
  const { path, exists } = host();
  if (SHIMS.includes(spec)) return at(`exports/runtime/shims/${spec}.js`);
  if (ALIASES[spec]) return at(ALIASES[spec]);
  if (spec.startsWith('@/')) spec = at(`src/${spec.slice(2)}`);
  else if (PACKAGES.some((p) => spec.startsWith(p))) spec = at(`node_modules/${spec}`);
  else if (spec.startsWith('.')) spec = path.resolve(path.dirname(from), spec);
  else return null;
  for (const f of [spec, spec + '.js', spec + '/index.js']) {
    if (REPLACED[rel(f)]) return at(REPLACED[rel(f)]);
    if (exists(f) && /\.(js|json)$/.test(f)) return f;
  }
  return null;
}


export function importsOf(file) {
  if (file.endsWith('.json')) return [];
  const specs = [];
  for (const n of parseModule(file).program.body)
    if ((n.type === 'ImportDeclaration' || n.type === 'ExportAllDeclaration' || n.type === 'ExportNamedDeclaration') && n.source) specs.push(n.source.value);
  return specs;
}

// Post-order walk: every module after its imports (entry: its path from the repository's root, or a file)
export function moduleOrder(entry = ENTRY) {
  entry = at(entry);
  const order = [], seen = new Set(), external = new Set();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const spec of importsOf(file)) {
      const dep = resolveImport(file, spec);
      if (dep) visit(dep); else external.add(spec);
    }
    order.push(file);
  };
  visit(entry);
  return { order, external: [...external] };
}

export const rel = (f) => host().path.relative(host().root, f).replaceAll('\\', '/');
