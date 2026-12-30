// A black box for a Character in a game under development (docs/debug-bridge.md): what went into its runtime over the last
// SECONDS, kept as it plays and given as JSON when asked for, from which replayed() plays the same steps again, to the bit in
// the same runtime. It takes nothing from a game that does not make one, and sends nothing anywhere.
//   const box = blackBox(character); ... box.note('drawn', { hips, camera }); ... save(box.tape())
const SECONDS = 30, EVERY = 5, CALLS = ['teleport', 'launch', 'goTo', 'playClip', 'stopClip'];
export const FORMAT = 'aya-black-box';
const plain = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v, (_, x) => (typeof x === 'number' && (!Number.isFinite(x) || Object.is(x, -0)) ? { $: Object.is(x, -0) ? '-0' : String(x) } : x)))), back = (v) => JSON.parse(JSON.stringify(v), (_, x) => (x && typeof x === 'object' && '$' in x ? Number(x.$) : x));

// a copy of what a step passes about, quick enough to take as the game plays (functions and class instances' methods left out)
const copied = (v) => { if (typeof v === 'function') return undefined; if (v === null || typeof v !== 'object') return v; if (Array.isArray(v) || ArrayBuffer.isView(v)) return Array.from(v, copied); const out = {}; for (const k of Object.keys(v)) out[k] = copied(v[k]); return out; };

/** a box on `character` (game/character.js GameCharacter), which plays on as before */
export function blackBox(character, { seconds = SECONDS } = {}) {
  const parts = [], update = character.update.bind(character), own = {}, worlds = new WeakMap(), given = new Set(); let part = null, asked = null, frame = 0, last = null;
  // (every question a World is asked, whatever a game adds to it, with its answer)
  const taped = (world) => {
    if (!world) return world; if (worlds.has(world)) return worlds.get(world);
    const out = Object.create(world); for (const k in world) if (typeof world[k] === 'function') out[k] = (...args) => { const answer = world[k](...args); if (asked && k !== 'props') asked.push([k, copied(args), copied(answer) ?? null]); return answer; };
    worlds.set(world, out); given.add(world); character.runtime.instead(world, out); return out;
  };
  // (a copy and no more: the game plays on untouched)
  const begin = () => { part = { from: { kept: copied(character.runtime.kept()), at: [...character.at], heading: character.heading, going: plain(character.going) }, time: 0, steps: [], calls: [] }; parts.push(part); while (parts.length > 2 && parts.slice(1).reduce((s, p) => s + p.time, 0) >= seconds) parts.shift(); };
  character.update = (dt, intent = {}, world = null) => {
    if (!part || part.time >= EVERY) begin();
    const now = performance.now(), step = { dt, passed: last === null ? null : now - last, frame, intent: copied(intent), has: world ? Object.keys(taped(world)).filter((q) => q !== 'props') : null, asked: (asked = []) }; last = now;
    try { return update(dt, intent, taped(world)); } finally { asked = null; step.at = [...character.at]; step.heading = character.heading; step.pose = Array.from(character.pose ?? []); step.took = performance.now() - now; part.steps.push(step); part.time += dt; }
  };
  for (const name of CALLS) { own[name] = character[name]; character[name] = (...args) => { part?.calls.push([part.steps.length, name, copied(args)]); return own[name].apply(character, args); }; }
  return {
    // a frame drawn: steps until the next are the next frame's
    drawn() { frame++; },
    // what the game did besides, kept with the last step: what it draws, where its camera stands
    note(name, value) { const step = part?.steps.at(-1); if (step) (step.notes ??= {})[name] = copied(value); },
    tape: () => ({ format: FORMAT, package: { project: character.pkg.manifest?.project ?? '', id: character.pkg.manifest?.id ?? '', version: character.pkg.manifest?.version ?? '' }, data: plain(character.pkg.data), parts: plain(parts) }),
    // off the Character again
    remove() { for (const world of given) character.runtime.instead(worlds.get(world), world); delete character.update; for (const name of CALLS) delete character[name]; },
  };
}

/** a tape played again on `character`, one made from the same package, each part from its own start: every step with how far it
 * now goes from where it went, m, and `odd`, the first question it asked that the tape has no answer to */
export function replayed(tape, character) {
  const out = [], worlds = new Map(); let i = 0, left = null, odd = null;
  // (a World for each the game had, by the questions it takes, its answers the step's: the runtime keeps what it senses by the World)
  const answer = (q) => (...args) => {
    const at = q + JSON.stringify(plain(args));
    if (!left.has(at)) throw Object.assign(new Error('not asked in the game'), { odd: { step: i, asked: q, args } });
    return structuredClone(left.get(at));
  };
  const answering = (has) => { const key = has.join(); if (!worlds.has(key)) worlds.set(key, Object.fromEntries(has.map((q) => [q, answer(q)]))); return worlds.get(key); };
  for (const { from, steps, calls } of back(tape.parts)) {
    character.runtime.resume(from.kept);
    Object.assign(character, { at: [...from.at], heading: from.heading, going: from.going }); odd = null;
    for (i = 0; i < steps.length && !odd; i++) {
      const step = steps[i];
      for (const [, name, args] of calls.filter(([k]) => k === i)) character[name](...args);
      left = new Map(step.asked.map(([q, args, given]) => [q + JSON.stringify(plain(args)), given]));
      // (a question the game was not asked: the two have parted, and this part ends)
      try { character.update(step.dt, step.intent, step.has && answering(step.has)); } catch (e) { if (!e.odd) throw e; odd = e.odd; }
      out.push({ off: Math.hypot(...character.at.map((v, e) => v - step.at[e])), odd, step });
    }
  }
  return out;
}
