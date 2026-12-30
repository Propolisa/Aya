// What the generated C# cannot make plain, by src file, function and line: constructs it cannot generate, shapes it
// could not keep (shape), operations on untyped values (dynamic) and objects it makes (alloc), the last marked when
// their function runs per frame.
// analysis.json keeps the list, without lines, so an edit that moves a file's lines leaves it as it was. A run that finds a site of the shipped runtime (src/) more than the list has fails,
// naming the line and the reason; otherwise it writes the list it found. Sites in exports/ (test levels, scenarios) are
// listed for information only. node exports/codegen/analysis.mjs [--accept[=file,...]] (--accept takes growth; naming
// files takes theirs alone and keeps the list's other files as they were, so one change is accepted beside another's work)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, overlaidHost } from './host.node.mjs';
import { useHost } from './host.js';
import { scriptModules, scriptsOf } from './scripts.js';
import { EXAMPLES, trackedData } from './tracked.mjs';
import { buildProject, emitModule } from './project.mjs';
import { parents } from './ast.mjs';
import { framePath } from './frame-path.mjs';

const LIST = resolve(ROOT, 'exports/codegen/analysis.json');
const FIELDS = ['fn', 'kind', 'reason', 'count', 'frame', 'lines'], STORED = FIELDS.slice(0, -1);
const isFunction = (n) => /Function|ObjectMethod|ClassMethod/.test(n.type);

// ---- naming a function so a site keeps its key when lines move

const keyName = (k) => (k.type === 'Identifier' ? k.name : k.type === 'StringLiteral' || k.type === 'NumericLiteral' ? String(k.value) : '[computed]');
const memberName = (m) => (m.type === 'MemberExpression' && !m.computed ? m.property.name : m.type === 'Identifier' ? m.name : 'λ');

function ownName(fn, parent) {
  if (fn.type === 'Program') return '(module)';
  if (fn.id?.name) return fn.id.name;
  if (fn.key) return keyName(fn.key);
  const p = parent.get(fn);
  if (p?.type === 'VariableDeclarator' && p.id.type === 'Identifier') return p.id.name;
  if (p?.type === 'ObjectProperty' || p?.type === 'ClassProperty') return keyName(p.key);
  if (p?.type === 'AssignmentExpression') return memberName(p.left);
  if (p?.type === 'CallExpression' && p.callee !== fn) return `${memberName(p.callee)} callback`;
  return 'λ';
}

function enclosing(fn, parent) {
  for (let p = parent.get(fn); p; p = parent.get(p)) if (isFunction(p)) return p;
  return null;
}

function labelOf(fn, parent) {
  const names = [];
  for (let f = fn; f; f = enclosing(f, parent)) names.unshift(ownName(f, parent));
  return names.join(' > ');
}

// ---- which functions run per frame

// whether V8 ran this function during frames: a range of its starts between the function's start and its body's
const ranIn = (ranges, fn) => (ranges ?? []).some(([start]) => start >= fn.start && start <= (fn.body?.start ?? fn.start));

// ---- the sites

function sitesOf(mod, project) {
  let sites;
  try { ({ sites } = emitModule(mod, project)); } catch (e) { return [{ fnNode: mod.ast.program, fn: '(module)', kind: 'construct', reason: `module does not generate: ${String(e.message).split('\n')[0]}`, line: 0 }]; }
  const parent = mod.parent ?? parents(mod.ast.program);
  return sites.map((s) => {
    const fn = s.fn ?? mod.ast.program;
    return { fnNode: fn, fn: labelOf(fn, parent), kind: s.kind, reason: s.reason, line: s.node?.loc?.start.line ?? 0 };
  });
}

const keyOf = (s) => `${s.file}|${s.fn}|${s.kind}|${s.reason}`;

// every site, grouped by file, function, kind and reason, with its lines and whether its function runs per frame
// (a function counts as per frame by its label, so two callbacks of one name count alike whether measured or not)
export async function analyse() {
  const ranges = await framePath();
  // (the program with the examples' Scripts, as packages made from them carry, over what scripts/ holds on disk)
  const scripts = [];
  for (const name of EXAMPLES) scripts.push(...scriptsOf(name, await trackedData(name)));
  useHost(overlaidHost(scriptModules(scripts)));
  const { project, mods, order } = buildProject();
  const found = [];
  for (const f of order) {
    const mod = mods.get(f);
    if (mod.ast) for (const s of sitesOf(mod, project)) found.push({ ...s, file: mod.rel, fnKey: `${mod.rel} > ${s.fn}` });
  }
  const measuredFrame = (s) => s.fnNode.type !== 'Program' && ranIn(ranges.get(s.file), s.fnNode);
  const frame = new Set(found.filter(measuredFrame).map((s) => s.fnKey));
  const groups = new Map();
  for (const s of found) {
    const site = { file: s.file, fn: s.fn, kind: s.kind, reason: s.reason };
    const g = groups.get(keyOf(site)) ?? { ...site, count: 0, frame: frame.has(s.fnKey), lines: [] };
    g.count++;
    if (!g.lines.includes(s.line)) g.lines.push(s.line);
    groups.set(keyOf(site), g);
  }
  const sites = [...groups.values()].sort((a, b) => keyOf(a).localeCompare(keyOf(b)));
  return { sites };
}

// ---- the list on disk: sites grouped by file, one site a line as [fn, kind, reason, count, frame]

export function readList() {
  if (!existsSync(LIST)) return null;
  const saved = JSON.parse(readFileSync(LIST, 'utf8'));
  const sites = Object.entries(saved.files).flatMap(([file, rows]) => rows.map((row) => ({ file, ...Object.fromEntries(FIELDS.map((k, i) => [k, row[i]])) })));
  return { sites };
}

function listText({ sites }) {
  const files = new Map();
  for (const s of sites) {
    if (!files.has(s.file)) files.set(s.file, []);
    files.get(s.file).push(JSON.stringify(STORED.map((k) => s[k])));
  }
  const body = [...files].map(([file, rows]) => `  ${JSON.stringify(file)}: [\n    ${rows.join(',\n    ')}\n  ]`).join(',\n');
  return `{\n "files": {\n${body}\n }\n}\n`;
}

// ---- the ratchet

// a site that counts against the list: in the shipped runtime, every construct and dynamic operation, and an
// allocation on the frame path
const counted = (s) => s.file.startsWith('src/') && (s.kind !== 'alloc' || s.frame);

export function grown(before, now) {
  const was = new Map((before?.sites ?? []).filter(counted).map((s) => [keyOf(s), s.count]));
  return now.sites.filter(counted).filter((s) => s.count > (was.get(keyOf(s)) ?? 0)).map((s) => ({ ...s, more: s.count - (was.get(keyOf(s)) ?? 0) }));
}

export function totals(list) {
  const sum = (f) => list.sites.filter(f).reduce((n, s) => n + s.count, 0);
  return { construct: sum((s) => s.kind === 'construct'), shape: sum((s) => s.kind === 'shape'), dynamic: sum((s) => s.kind === 'dynamic'), alloc: sum((s) => s.kind === 'alloc'), frameAlloc: sum((s) => s.kind === 'alloc' && s.frame) };
}

const describe = (s) => `${s.file}:${s.lines.join(',')} ${s.fn}: ${s.kind} ${s.reason} (+${s.more})`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const before = readList(), now = await analyse();
  const more = grown(before, now), t = totals(now);
  console.log(`analysis: ${t.construct} constructs, ${t.shape} shape notes, ${t.dynamic} dynamic, ${t.alloc} allocations (${t.frameAlloc} per frame)`);
  const accept = process.argv.find((a) => a.startsWith('--accept')), named = accept?.split('=')[1]?.split(',').map((p) => p.replace(/\\/g, '/'));
  if (more.length && !accept) {
    console.log(`${more.length} sites grew:\n${more.map(describe).join('\n')}`);
    process.exit(1);
  }
  const ours = (s) => !named || named.includes(s.file), left = more.filter((s) => !ours(s));
  if (left.length) console.log(`${left.length} sites grew in files not named, not taken:\n${left.map(describe).join('\n')}`);
  const sites = named ? [...(before?.sites ?? []).filter((s) => !ours(s)), ...now.sites.filter(ours)].sort((a, b) => keyOf(a).localeCompare(keyOf(b))) : now.sites;
  const text = listText({ ...now, sites });
  if (!existsSync(LIST) || readFileSync(LIST, 'utf8') !== text) { writeFileSync(LIST, text); console.log('analysis.json updated'); }
}
