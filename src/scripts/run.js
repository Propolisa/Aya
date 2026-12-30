// Scripts running: each Script datablock compiled, checked against its contract and registered under its id, again on
// every edit, and again when a script it imports changes. A version that fails to compile, breaks the contract or throws
// keeps the last good one running, and its error, with its line, is the script's status. Plain JavaScript: the page,
// workers and Node's tests run it alike; imports are resolved here (relative paths among the scripts, and 'aya').
import { compile, exportLine, lineOf, ScriptError } from './compile.js';
import { contracts, onFail, taken } from './contracts.js';
import { makeContext } from './context.js';
import { contractOf, interfaceOf, resolveImport, settingsOf, sourceOf } from './script.js';
import { cycleThrough } from '../core/cycles.js';
import * as aya from './api.js';

const entries = new Map(), listeners = new Set();
let blocks = {};
const notify = (entry) => listeners.forEach((f) => f(entry.id, entry.status));
/** @param {(id: string, status: object) => void} f */
export const onScripts = (f) => (listeners.add(f), () => listeners.delete(f));
// a script's status: { ok, error: { message, line, function, when } | null, running: 'this version' | 'the last good version' | null, contract, differs }
export const scriptStatus = (id) => entries.get(id)?.status ?? null;

// (`where`: the function of the script it was running)
const located = (e, id, where = null) => ({ message: e.message, line: e instanceof ScriptError ? e.line : lineOf(e, id), function: where });
function report(entry, error, when) {
  entry.status = { ok: !error, error: error && { ...error, when }, running: entry.good ? (error ? 'the last good version' : 'this version') : null, contract: entry.contract, differs: !!entry.interface?.differs };
  notify(entry);
}

// a version's exports against its contract: the names it must export and their parameters, then what make returns
function problemOf(contract, script, exports, settings) {
  for (const [name, params] of Object.entries(contract.exports)) {
    const line = exportLine(sourceOf(script), name);
    if (typeof exports[name] !== 'function') return { message: `A ${contract.label.toLowerCase()} script exports function ${name}(${params.join(', ')}); this one ${name in exports ? `exports ${name} as ${typeof exports[name]}` : `does not export ${name}`}`, line };
    if (exports[name].length > params.length) return { message: `${name} takes (${params.join(', ')}); this one takes ${exports[name].length} parameters`, line };
  }
  if (!contract.made) return null;
  const made = exports.make(settings, makeContext(script, settings).ctx), problem = contract.made(made, script);
  return problem && { message: problem, line: exportLine(sourceOf(script), 'make') };
}

// the live side of a registered instance: its context, and what the script's good version made with its settings,
// made again when the good version changes
function instanceOf(entry, settings, scope) {
  const live = makeContext(entry.block, settings, scope);
  let version = null, made = null;
  live.fail = (e, where) => fail(entry, e, where);
  live.made = () => {
    if (entry.good === version) return made;
    version = entry.good; made = null;
    if (version) try { made = version.exports.make?.(settings, live.ctx) ?? null; } catch (e) { live.fail(e, 'make'); return live.made(); }
    return made;
  };
  return live;
}

// an error while it runs: the version before takes over, else nothing runs until the next edit
function fail(entry, e, where) {
  if (!entry.good) return;
  entry.good = entry.good === entry.newest && entry.previous ? entry.previous : null;
  report(entry, located(e, entry.id, where), 'run');
}
onFail(fail);

function unregister(entry) {
  if (entry.registered) contracts[entry.registered.contract].unregister(entry.registered);
  entry.registered = null;
}

// what a script imports: 'aya', or another script's exports by relative path, that one loaded first
function requireFor(entry) {
  return (spec) => {
    if (spec === 'aya') return aya;
    const id = resolveImport(entry.id, spec);
    if (id === null) throw new Error(`${spec}: a script imports 'aya' or another script by a relative path ('./util.js')`);
    if (!blocks[id]) throw new Error(`${spec}: there is no script ${id}`);
    const cycle = cycleThrough(entry.id, (at) => [...(at === entry.id ? [id] : entries.get(at)?.imports ?? [])]);
    if (cycle) throw new Error(`${[entry.id, ...cycle].join(' imports ')}: a script cannot import itself`);
    entry.imports.add(id);
    const dep = entryOf(id);
    if (dep.block !== blocks[id]) load(dep, blocks[id]);
    if (!dep.good) throw new Error(`${spec}: ${id} has no working version`);
    return dep.good.exports;
  };
}

// a source compiled and checked: it becomes the good version, else its problem is kept
function tryVersion(entry, contract, script) {
  entry.tried = sourceOf(script); entry.imports = new Set();
  try {
    const exports = compile(sourceOf(script), script.id, requireFor(entry)), problem = problemOf(contract, script, exports, entry.settings.parse({}));
    if (problem) return problem;
    entry.previous = entry.good; entry.good = entry.newest = { exports };
    return null;
  } catch (e) { return located(e, script.id); }
}

function load(entry, script) {
  const was = entry.block, kind = contractOf(script), contract = contracts[kind], stagesOf = contract.stages?.(), label = contract.label.toLowerCase();
  entry.block = script; entry.interface = interfaceOf(script); entry.settings = settingsOf(entry.interface.inputs);
  if (was && (entry.contract !== kind || was.stage !== script.stage)) entry.good = entry.newest = entry.previous = entry.tried = null;
  entry.contract = kind;
  unregister(entry);
  if (stagesOf && !stagesOf.includes(script.stage)) return report(entry, { message: `A ${label}'s stage is one of ${stagesOf.join(', ')}; this one's is ${script.stage || 'empty'}`, line: null }, 'load');
  if (taken(contract, script)) return report(entry, { message: `A built-in ${label} is named ${script.id}: give the script another id`, line: null }, 'load');
  if (entry.tried !== sourceOf(script) || was?.interface !== script.interface || was?.inputs !== script.inputs || entry.stale) entry.problem = tryVersion(entry, contract, script);
  entry.stale = false; entry.exports = entry.good?.exports;
  contract.register(script, entry); entry.registered = { ...script, contract: kind };
  report(entry, entry.problem, 'load');
}
const entryOf = (id) => {
  if (!entries.has(id)) {
    const entry = { id, block: null, good: null, newest: null, previous: null, tried: null, problem: null, registered: null, status: null, imports: new Set() };
    entry.instance = (settings, scope) => instanceOf(entry, settings, scope);
    entries.set(id, entry);
  }
  return entries.get(id);
};

/** the project's Script datablocks ({ id: block }) running: new and changed ones loaded, and those that import them;
 * removed ones unregistered */
export function syncScripts(all = {}) {
  blocks = all;
  const changed = new Set();
  // (socket types first, so the interfaces using them read them)
  const ordered = Object.entries(all).sort(([, a], [, b]) => (b.contract === 'type') - (a.contract === 'type'));
  for (const [id, block] of ordered) { const entry = entryOf(id); if (entry.block !== block) { load(entry, block); changed.add(id); } }
  for (const [id, entry] of entries) if (!all[id]) { unregister(entry); entries.delete(id); changed.add(id); listeners.forEach((f) => f(id, null)); }
  // (an importer of what changed loads again, and its importers in turn)
  for (let more = true; more;) {
    more = false;
    for (const entry of entries.values()) if (!changed.has(entry.id) && [...entry.imports].some((i) => changed.has(i))) { entry.stale = true; load(entry, entry.block); changed.add(entry.id); more = true; }
  }
}
