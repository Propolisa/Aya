// What a script must export for each contract, and how it joins that contract's registry as a built-in one does. What
// it registers runs the script's latest good version through `live` (run.js), so an edit applies to what already plays.
import { layerKinds, defineLayer, stages, defineMethod } from '../motion/stages.js';
import { STAGES } from '../motion/stack.js';
import { situations, defineSituation } from '../motion/rules.js';
import { checks, defineCheck } from '../checks/registry.js';
import { defineNode, forgetNode, nodeKinds } from '../motion/nodes.js';
import { defineCustomType, socketTypes } from '../motion/interface.js';

// an error while a script runs, as run.js reports it
let fail = () => {};
export const onFail = (f) => { fail = f; };

const isFunction = (v) => typeof v === 'function';
const describeOf = (script, exports) => (typeof exports?.describe === 'string' ? exports.describe : `Script ${script.name}`);

// a layer kind's run(f): the script's, each frame, on the frame the stack hands it
const layerRun = (live) => (f) => {
  live.layer(f);
  const run = live.made(); if (!run) return;
  try { run(f); } catch (e) { live.fail(e, 'run'); }
};
// a check's value each frame: a number or null, anything else reported
const checkValue = (live) => (frame, prev, world) => {
  live.check(frame, world);
  const value = live.made(); if (!value) return null;
  try {
    const v = value(frame, prev, world);
    if (v === null || v === undefined || Number.isFinite(v)) return v ?? null;
    throw new TypeError(`a check returns a number or null; it returned ${typeof v === 'number' ? v : typeof v}`);
  } catch (e) { live.fail(e, 'check'); return null; }
};

// a stage's built-in methods made with their defaults: the first is what a method script falls back to
const builtins = (stage) => [...stages.get(stage).methods.values()].filter((m) => !m.script).map((m) => m.make(m.settings.parse({})));
// what a frame stage's method makes: the functions every built-in one has
const shapeOf = (stage) => {
  const made = builtins(stage);
  return made.every(isFunction) ? null : Object.keys(made[0]).filter((k) => made.every((m) => isFunction(m?.[k])));
};
// a method object that calls the script's version of each function, the built-in's while the script has none or fails
function methodOf(live, stage) {
  const fallback = builtins(stage)[0], pick = () => live.made() ?? fallback;
  if (isFunction(fallback)) return (...args) => { try { return pick()(...args); } catch (e) { live.fail(e, stage); return fallback(...args); } };
  const out = {};
  for (const [key, value] of Object.entries(fallback)) {
    if (!isFunction(value)) { Object.defineProperty(out, key, { enumerable: true, get: () => (key in pick() ? pick()[key] : value) }); continue; }
    out[key] = (...args) => {
      const m = pick(); if (!isFunction(m[key])) return value(...args);
      try { return m[key](...args); } catch (e) { live.fail(e, key); return value(...args); }
    };
  }
  return out;
}

const MAKE = { make: ['inputs', 'ctx'] };
const returnsFunction = (what) => (made) => (isFunction(made) ? null : `make returns ${what}; it returned ${made === null ? 'null' : typeof made}`);

/** each: exports (name: its parameters), stages (when it has one), made (what make returns: null when right, else the
 *  problem), registered(script) (what has its name now), register(script, entry), unregister(script) */
export const contracts = {
  node: {
    label: 'Node', exports: { step: ['ctx', 'inputs', 'state'] },
    registered: (s) => nodeKinds.get(s.id),
    // (each step runs the good version now, so an edit applies to what already plays)
    register: (s, entry) => {
      const face = entry.interface;
      defineNode({ kind: s.id, label: face.label ?? s.name, describe: face.describe ?? describeOf(s, entry.exports), script: s.id, interface: face, category: face.category,
        impl: { js: (ctx, inputs, state) => entry.good?.exports.step(ctx, inputs, state) }, fail: (e) => fail(entry, e, 'step') });
    },
    unregister: (s) => forgetNode(s.id),
  },
  module: { label: 'Module', exports: {}, registered: () => null, register: () => {}, unregister: () => {} },
  type: {
    label: 'Socket Type', exports: {}, registered: (s) => socketTypes.get(s.id),
    register: (s) => defineCustomType({ type: s.id, label: s.name, ...s.socketType, script: s.id }),
    unregister: (s) => socketTypes.delete(s.id),
  },
  layer: {
    label: 'Layer', exports: MAKE, stages: () => Object.keys(STAGES),
    made: returnsFunction('a function run(f), called each frame'),
    registered: (s) => layerKinds.get(s.id),
    register: (s, entry) => defineLayer({ kind: s.id, stage: s.stage, script: s.id, describe: describeOf(s, entry.exports), settings: entry.settings,
      make: (settings) => layerRun(entry.instance(settings)) }),
    unregister: (s) => layerKinds.delete(s.id),
  },
  method: {
    label: 'Stage Method', exports: MAKE, stages: () => [...stages.values()].filter((st) => st.when === 'frame').map((st) => st.name),
    made: (made, s) => {
      const shape = shapeOf(s.stage);
      if (!shape) return isFunction(made) ? null : `make returns a function, as the ${s.stage} stage's methods do`;
      const missing = shape.filter((k) => !isFunction(made?.[k]));
      return missing.length ? `make returns an object with ${shape.join(', ')}, as the ${s.stage} stage's methods do; it lacks ${missing.join(', ')}` : null;
    },
    registered: (s) => stages.get(s.stage)?.methods.get(s.id),
    register: (s, entry) => defineMethod(s.stage, { name: s.id, script: s.id, describe: describeOf(s, entry.exports), settings: entry.settings,
      make: (settings) => methodOf(entry.instance(settings), s.stage) }),
    unregister: (s) => stages.get(s.stage)?.methods.delete(s.id),
  },
  check: {
    label: 'Check', exports: MAKE,
    made: returnsFunction('a function (frame, prev, world) giving a number or null'),
    registered: (s) => checks.get(s.id),
    // (read, summary and score as the Gym and the Timeline take a check: its largest value over a run is its score)
    register: (s, entry) => {
      const { unit = '', limit, group = 'Scripts' } = entry.exports ?? {};
      const make = (settings, scope) => checkValue(entry.instance(settings, scope));
      defineCheck({ id: s.id, script: s.id, gym: true, label: s.name, describe: describeOf(s, entry.exports), unit, limit, group, settings: entry.settings, make,
        read: (settings) => { const value = make(settings); return (f, p, w) => { const v = value(f, p, w); return v === null ? null : { value: v }; }; },
        summary: (readings) => ({ peak: readings.reduce((most, r) => (r && (most === null || r.value > most) ? r.value : most), null) }),
        score: { label: `${s.name} peak`, unit, of: (summary) => summary.peak },
        problems: (summary) => (limit !== undefined && summary.peak > limit ? [`${s.name} ${summary.peak.toFixed(2)} ${unit} over ${limit}`] : []) });
    },
    unregister: (s) => checks.delete(s.id),
  },
  situation: {
    label: 'Rule Situation', exports: { find: ['s', 'rule', 'ctx'], cost: ['move', 's', 'found', 'ctx'] },
    registered: (s) => situations.get(s.id),
    register: (s, entry) => {
      const live = entry.instance(entry.settings.parse({})), call = (name, fallback, ...args) => {
        const m = entry.good?.exports; if (!m) return fallback;
        try { return m[name](...args, live.ctx); } catch (e) { live.fail(e, name); return fallback; }
      };
      defineSituation({ kind: s.id, script: s.id, label: s.name, describe: describeOf(s, entry.exports), aims: !!entry.exports?.aims,
        find: (st, rule) => call('find', null, st, rule) ?? null, cost: (move, st, found) => +call('cost', Infinity, move, st, found) });
    },
    unregister: (s) => situations.delete(s.id),
  },
};
// true when something else, a built-in, has the script's name in its contract's registry
export const taken = (contract, script) => { const there = contract.registered(script); return !!there && there.script !== script.id; };
