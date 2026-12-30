// An Ayascript run: compiled whole, then run as one step of the document's history. Any error, fail or budget run out
// undoes every edit it made and every engine property it set; destructive commands (deletes, exports) wait until the
// rest has run. An ephemeral run (a test drive, an A/B test) is undone however it ends, but for what it made to outlast
// it (doc.lasting), and refuses what cannot be undone. Its errors are its own: a script never throws into the app.
import { commands } from '../core/commands.js';
import { compile, namespaces } from './compile.js';
import { builtins } from './builtins.js';
import { shorthands } from './shorthands.js';

const AsyncFunction = (async () => {}).constructor;
const URL = 'ayascript';
const HIDDEN = ['window', 'document', 'globalThis', 'self', 'fetch', 'localStorage', 'sessionStorage', 'indexedDB', 'XMLHttpRequest', 'WebSocket', 'Function'];
const BUDGET = { time: 60, steps: 1e6 };
// the lines a function body is moved down by (its header), measured once
const HEADER = (() => { try { new Function('throw new Error()\n//# sourceURL=ayascript-probe')(); } catch (e) { return +(e.stack.match(/ayascript-probe:(\d+)/)?.[1] ?? 3) - 1; } })();

class Stop extends Error {
  constructor(message, line = null, kept = false) { super(message); this.line = line; this.kept = kept; }
}

// Engine objects a script reaches (native): every property it sets through one is kept, to be put back if it fails.
// What the platform's own classes make (maps, typed arrays, a page's nodes, WebGL's and WebGPU's objects) is handed over
// as it is: their methods run only on themselves, and their state is not properties to put back.
const builtIn = new WeakMap();
const raw = (o) => {
  const made = o.constructor;
  if (typeof made !== 'function' || made === Object || made === Array) return false;
  if (!builtIn.has(made)) builtIn.set(made, /\{\s*\[native code\]\s*\}$/.test(Function.prototype.toString.call(made)));
  return builtIn.get(made);
};
function writesKept() {
  const writes = [], proxies = new WeakMap(), targets = new WeakMap();
  const own = (v) => targets.get(v) ?? v;
  const wrap = (o) => {
    if (o === null || typeof o !== 'object' || raw(o)) return o;
    if (!proxies.has(o)) {
      // (a method runs on the object itself with what it is given, so the engine sees its own objects; what it returns is kept)
      const proxy = new Proxy(o, {
        get: (t, k) => { const v = Reflect.get(t, k); return typeof v === 'function' ? function (...a) { return wrap(Reflect.apply(v, own(this), a.map(own))); } : wrap(v); },
        set: (t, k, v) => { writes.push([t, k, Object.hasOwn(t, k), t[k]]); return Reflect.set(t, k, own(v)); },
      });
      proxies.set(o, proxy); targets.set(proxy, o);
    }
    return proxies.get(o);
  };
  const putBack = () => { for (const [t, k, had, v] of writes.reverse()) { if (had) t[k] = v; else delete t[k]; } };
  return { wrap, putBack };
}

/**
 * Runs an Ayascript against a host: { call(name, input), doc (its begin, end, abandon), frame?(): Promise of the seconds it
 * covers, hold?(on): the host's frames held while the script runs but for those it waits, ephemeral?():
 * called as an ephemeral run starts, giving what to end once it is undone (a take it left recording), state?:
 * { [getter]: () => value } (getScene and the like), native?(value) }. Returns { ok, result, log, error: { message,
 * line, col } | null, errors (compile errors), steps, ms }.
 */
export async function runAyascript(source, host, { label = 'Ayascript', budget = {}, ephemeral = false } = {}) {
  const started = performance.now(), log = [];
  const { code, variables, errors } = compile(source);
  if (errors.length) return { ok: false, errors, error: errors[0], log, steps: 0, ms: 0 };
  const limits = { ...BUDGET, ...budget }, outbox = [], kept = writesKept();
  let steps = 0, deadline = started + limits.time * 1000;
  const tick = () => {
    if (++steps > limits.steps) throw new Stop(`stopped after ${limits.steps} loop steps: raise it with budget steps=…`);
    if ((steps & 1023) === 0 && performance.now() > deadline) throw new Stop(`stopped after ${limits.time} s: raise it with budget 5min`);
  };
  const rt = {
    log: (values) => { log.push(values.map((v) => (typeof v === 'string' ? v : JSON.stringify(v))).join(' ')); },
    exit: () => { throw new Stop('exit', null, true); },
    fail: (message) => { throw new Stop(message); },
    budget: ({ time, steps: most }) => { if (time) { limits.time = time; deadline = started + time * 1000; } if (most) limits.steps = most; },
    // (time as play counts it, frame by frame: with Every Frame sync, the same frames every run)
    async wait({ time, frames, until }) {
      for (let t = 0; t < (time ?? 0) - 1e-9;) t += (await nextFrame()) ?? 1 / 60;
      for (let k = 0; k < (frames ?? 0); k++) await nextFrame();
      while (until && !until()) { tick(); if (performance.now() > deadline) throw new Stop(`still waiting after ${limits.time} s`); await nextFrame(); }
    },
  };
  const nextFrame = () => host.frame?.() ?? new Promise((done) => setTimeout(() => done(1 / 60), 16));
  // a command or a word of the language, run in order: `line` the command line's, for its errors
  const run = async (kind, name, input = {}, line = null) => {
    tick();
    try {
      if (kind === 'builtin') {
        const b = builtins.get(name), parsed = b.input.safeParse(input);
        if (!parsed.success) throw new Error(`${name}: ${parsed.error.issues[0].message}`);
        return await b.run(rt, parsed.data);
      }
      const c = commands.get(name);
      if (!c) throw new Error(`no command ${name}`);
      if (/^ed\.(undo|redo)/.test(name)) throw new Error(`${name} is not for scripts: a script undoes as one step`);
      if (c.effect === 'destructive') {
        if (ephemeral) throw new Error(`${name} cannot be undone, and an ephemeral script leaves the project as it was`);
        outbox.push([name, input, line]); return undefined;
      }
      return await host.call(name, input);
    } catch (e) {
      if (e instanceof Stop) throw e;
      throw new Stop(e.message, line);
    }
  };
  const call = (kind, name) => (input = {}, ...more) => {
    const given = positional(kind, name, input, more);
    return kind === 'shorthand' ? run('command', shorthands.get(name).to, given) : run(kind, name, given);
  };
  const env = {
    __run: run, __tick: tick,
    run: (name, input) => run('command', name, input),
    native: (value) => kept.wrap(value),
    ...Object.fromEntries([...builtins.keys()].map((n) => [n, call('builtin', n)])),
    ...Object.fromEntries([...shorthands.keys()].map((n) => [n, call('shorthand', n)])),
    ...Object.fromEntries(Object.entries(host.state ?? {}).map(([k, get]) => [k, () => kept.wrap(get())])),
  };
  const spaces = Object.fromEntries(Object.entries(namespaces()).map(([ns, names]) => [ns, Object.fromEntries([...names].map((n) => [n, call('command', `${ns}.${n}`)]))]));
  // (a namespace a shorthand shares its name with is both: note("x") and note.add({ id: "x" }))
  for (const [ns, fns] of Object.entries(spaces)) env[ns] = typeof env[ns] === 'function' ? Object.assign(env[ns], fns) : fns;
  env.aya = spaces;
  const params = [...Object.keys(env), ...HIDDEN.filter((h) => !(h in env))];
  const body = `${variables.length ? `let ${variables.join(', ')}; ` : ''}{${code}\n}\n//# sourceURL=${URL}`;
  // (an ephemeral run is undone however it ends, but for what it made to outlast it; so is a failed one)
  const undo = async () => { host.doc.abandon(); kept.putBack(); await ended?.(); };
  const keep = () => (ephemeral ? undo() : host.doc.end(label));
  host.doc.begin({ ephemeral });
  const ended = ephemeral ? host.ephemeral?.() : null;
  host.hold?.(true);
  try {
    const result = await new AsyncFunction(...params, body)(...params.map((p) => env[p]));
    for (const [name, input, line] of outbox) await host.call(name, input).catch((e) => { throw new Stop(e.message, line); });
    await keep();
    return { ok: true, result, log, error: null, errors: [], steps, ms: performance.now() - started };
  } catch (e) {
    if (e instanceof Stop && e.kept) { await keep(); return { ok: true, result: undefined, log, error: null, errors: [], steps, ms: performance.now() - started }; }
    await undo();
    const line = e.line ?? lineOf(e);
    return { ok: false, log, error: { message: e.message, line, col: null }, errors: [], steps, ms: performance.now() - started };
  } finally {
    host.hold?.(false);
  }
}

// a shorthand or word called as a function: its values by position as the command line takes them (fps(30))
function positional(kind, name, input, more) {
  if (input !== null && typeof input === 'object' && !Array.isArray(input) && !more.length) return kind === 'shorthand' ? shorthandInput(name, input) : input;
  const values = [input, ...more], def = kind === 'shorthand' ? shorthands.get(name) : kind === 'builtin' ? builtins.get(name) : commands.get(name);
  if (def.rest) return { [def.rest]: values };
  const fields = def.positional ?? [];
  if (values.length > fields.length) throw new Stop(`${name} takes ${fields.length ? fields.join(', ') : 'an input object'}, not ${values.length} values`);
  const named = Object.fromEntries(values.map((v, k) => [fields[k], v]));
  return kind === 'shorthand' ? shorthandInput(name, named) : named;
}
function shorthandInput(name, values) {
  const s = shorthands.get(name);
  return { ...s.fixed, ...(s.under ? { [s.under]: values } : values) };
}

const lineOf = (e) => { const at = String(e?.stack ?? '').match(new RegExp(`${URL}:(\\d+)`)); return at ? +at[1] - HEADER : null; };
