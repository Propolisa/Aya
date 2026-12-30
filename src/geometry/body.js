// One Body's geometry stack stepped a frame on, after its pose is applied (geometry.js applies the stack). Its
// simulated entries each prepared from the skin now in stack order (a kind's engine-neutral step, seeing the entries
// before it: its Lies On), solved together (the kind's solve), then each settled and drawn by the engine. Scrubbing follows sim-history.js. Seen nowhere or far off, its
// simulations ease onto the skin and stop, and settle afresh once seen again.
import { rewound } from './sim-history.js';

const WARM = 15, FRAME = 1 / 60;

// look: { face, shapes, target, dt, clock (sim-history.js), seen (whether it is worth simulating: on screen and near),
// skinOf(mesh) the mesh's skin matrices now, worn (the items each Wearable shows, by its id: ctx.wear),
// water (the height of the water's surface over it, or null), alpha (how far
// through its last step to draw it) }. The face to play, as its kinds leave it
export const stepBody = (g, look) => { simulateBody(g, look); return drawStack(g, look); };

// its simulated entries a step on (warmed up on the pose shown after a scrub, or after a while unseen)
export function simulateBody(g, look) {
  const idle = look.seen === false, back = !idle && g.idle;
  g.idle = idle;
  for (let k = back ? WARM : rewound(g, look.clock, look.dt ?? 0); k > 0; k--) simulated(g, { ...look, dt: FRAME }, idle);
  simulated(g, g.played ? { ...look, dt: g.played } : look, idle);
}
function simulated(g, at, idle) {
  const skins = new Map(), skin = (mesh) => skins.get(mesh) ?? skins.set(mesh, at.skinOf(mesh)).get(mesh);
  const layers = new Map(), stepped = g.applied.filter((a) => a.kind.step && a.state), of = (a) => ({ dt: at.dt ?? 0, skin: a.state.skin, aim: a.on ? 1 : 0, layers, idle, worn: at.worn, water: at.water ?? null });
  for (const a of stepped) {
    a.state.skin = skin(a.state.mesh);
    a.kind.step(a.state, of(a), a.settings);
    layers.set(a.name, a.state);
  }
  // (each solver once, over every state it steps: a Body's simulations solve together)
  for (const solve of new Set(stepped.map((a) => a.kind.solve))) solve(stepped.filter((a) => a.kind.solve === solve).map((a) => a.state));
  for (const a of stepped) {
    a.activity = a.kind.settle(a.state, of(a));
    if (!a.on && a.state.share === 0) a.faded = true;
  }
}
// each entry drawn as it is now, alpha of the way through its last step
export function drawStack(g, look) {
  let face = look.face ?? null;
  for (const a of g.applied) face = a.kind.draw ? a.kind.draw(a, { ...look, face }) ?? face : face;
  return face;
}
