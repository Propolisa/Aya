// A Character's modes: other Characters it goes on as while something holds (in deep water a swimmer, in the air a glider, on a word
// from the game a rider), one body that several runtimes move, one at a time. The one that takes it over starts from where the body is,
// how it lies and how it goes, and what is left of the pose before decays on a spring (inertialization), so neither the pose nor its
// speed jumps. What they are and what they wait for is data (characters.js Mode).
import { qconj, qexp, qlog, qmul } from '../corpus/analysis.js';
import { holding } from './layers/state-machine.js';
import { springTo } from './spring.js';

// (a pose before is as good as gone after BLEND of its half-lives, and let go of after KEPT)
const BLEND = 5, KEPT = 10;
// (a place to rehearse in: ground far under, water over it)
const STAGE = { ground: () => -4, markup: () => [{ at: [0, 1, 0], tags: ['water'], name: '', centre: [0, 1, 0], size: [0, 0, 0], yaw: 0 }] }, REHEARSED = 24;
const turnAt = (pose, j) => [pose[4 * j + 3], pose[4 * j], pose[4 * j + 1], pose[4 * j + 2]];
const joints = (pose) => Array.from({ length: pose.length / 4 }, (_, j) => j);
// (how far each joint of one pose is turned from another's)
const between = (from, to) => joints(from).map((j) => qlog(qmul(turnAt(from, j), qconj(turnAt(to, j)))));

/** `own`, a Character (runtime.js), and its `modes` [{ name, character, when, until, enters, leaves }], Characters on the same skeleton, as one: the
 * first mode all of whose `when` hold is gone over to, and left once all its `until` do */
export function several(own, modes) {
  // (each gone through once as it is made, so the frame that first goes over to it is as quick as any)
  for (const { character } of modes) { const { at, heading } = character.standing(); character.enter({ at: [0, 0, 0], heading: 0, velocity: [0, 0, 1] }); for (let k = 0; k < REHEARSED; k++) character.update(1 / 60, { intent: { velocity: [0, 1] }, world: STAGE }); character.place([at[0], at[2]], heading); }
  let now = null, shown = null, left = null;
  const at = () => now?.character ?? own, all = [own, ...modes.map((m) => m.character)];
  // the mode called for now, the first first; the one it is in kept till it is to be left
  function called() {
    const holds = holding(at().senses()), every = (conditions) => conditions.length > 0 && conditions.every(holds);
    for (const m of modes) if (m === now ? !every(m.until) : every(m.when)) return m;
    return null;
  }
  function goOver() {
    const to = shown ? called() : now; if (to === now) return;
    const { at: [x, , z], heading } = at().standing(), { pose } = shown, blend = to ? to.enters : now.leaves; now = to;
    at().enter({ at: [x, shown.y, z], heading, velocity: shown.velocity, turn: pose && qmul(qexp([0, heading, 0]), turnAt(pose, 0)) });
    left = pose && blend > 0 ? { half: blend / BLEND, t: 0, turns: null, rise: null, before: null } : null;
  }
  // what is left of the pose and the height shown before laid over the new one's
  function eased(pose, y, dt) {
    if (!left) return { pose, y };
    const spin = left.before && between(pose, left.before.pose), rising = left.before && (y - left.before.y) / dt;
    if (!left.turns) { left.turns = between(shown.pose, pose).map((v, j) => v.map((a, k) => [a, shown.spin?.[j][k] ?? 0])); left.rise = [shown.y - y, shown.velocity[1]]; }
    // (its speed told from the new one's as soon as that is known)
    else if (left.t < 1.5 * dt) { left.turns.forEach((v, j) => v.forEach((xv, k) => { xv[1] -= spin[j][k] / dt; })); left.rise[1] -= rising; }
    left.before = { pose, y }; left.t += dt; left.turns.forEach((v) => v.forEach((xv) => springTo(xv, 0, left.half, dt))); springTo(left.rise, 0, left.half, dt);
    const out = new Float32Array(pose.length), up = y + left.rise[0];
    for (const j of joints(pose)) { const [w, a, b, c] = qmul(qexp(left.turns[j].map(([v]) => v)), turnAt(pose, j)); out.set([a, b, c, w], 4 * j); }
    if (left.t > KEPT * left.half) left = null;
    return { pose: out, y: up };
  }
  const each = (does) => (...given) => { for (const c of all) c[does](...given); }, one = (does) => (...given) => at()[does](...given);
  return {
    ...Object.fromEntries(Object.keys(own).map((does) => [does, one(does)])),
    update(dt, input = {}) {
      goOver();
      const frame = at().update(dt, input), { pose, y } = eased(frame.pose, at().standing().at[1], dt), [dx, dy, dz] = frame.root.delta, rise = shown ? y - shown.y : dy;
      shown = { pose, y, velocity: [dx / dt, shown ? rise / dt : 0, dz / dt], spin: shown?.pose && between(pose, shown.pose).map((v) => v.map((a) => a / dt)) };
      return { ...frame, pose, root: { ...frame.root, delta: [dx, rise, dz], mode: now?.name ?? '' } };
    },
    save: () => ({ ...at().save(), modes: JSON.parse(JSON.stringify({ on: now?.name ?? '', shown: shown && { ...shown, pose: shown.pose && Array.from(shown.pose) }, left: left && { ...left, before: left.before && { ...left.before, pose: Array.from(left.before.pose) } } })) }),
    load(state) { const { on = '', ...kept } = state.modes ?? {}; now = modes.find((m) => m.name === on) ?? null; at().load(state); ({ shown = null, left = null } = JSON.parse(JSON.stringify(kept))); },
    place(to, facing) { now = shown = left = null; own.place(to, facing); },
    // (set going as itself, the mode what is there calls for taking over with the next step)
    enter(state) { now = left = null; own.enter(state); shown = { pose: null, y: state.at[1], velocity: state.velocity, spin: null }; },
    configure({ modes: next = [], ...setup }) { own.configure(setup); for (const m of modes) { const { setup: its, model: _, character: __, ...told } = next.find((n) => n.name === m.name) ?? {}; if (its) { Object.assign(m, told); m.character.configure(its); } } },
    dress: each('dress'), profiling: each('profiling'), trace: each('trace'), watch: each('watch'),
  };
}
