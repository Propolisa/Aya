// Canonical (motion data, the runtime): right-handed, +x the character's left at heading 0. Engine (Babylon, levels, tapes,
// cameras): left-handed, +x its right. One world mirrored in x; this module alone converts, so nothing else ever flips.
import { mirrorTerms } from './asks.js';
export const TO_ENGINE = [[-1, 0, 0], [0, 1, 0], [0, 0, 1]];
// the sign of x on the character's right, canonical: the right of its (right, up, ahead) frame
export const CANONICAL_RIGHT = -1;
// a point or direction ([x, y, z]); the mirror is its own inverse
export const toEngine = ([x, y, z]) => [-x, y, z], fromEngine = toEngine;
// a turn (quaternion [x, y, z, w]): M R M
export const turnToEngine = ([x, y, z, w]) => [x, -y, -z, w], turnFromEngine = turnToEngine;
// a heading (forward (sin h, cos h) in x and z) and a ground point or velocity ([x, z])
export const headingToEngine = (h) => -h, headingFromEngine = headingToEngine;
// (an ask's terms mirrored from an engine's axes, asks.js)
const AXES = { point: (v) => fromEngine(v), heading: headingFromEngine, turn: (v) => -v };
const groundToEngine = ([x, z]) => [-x, z], groundFromEngine = groundToEngine;

const thingTo = (t) => ({ ...t, ...(t.at && { at: toEngine(t.at) }), ...(t.centre && { centre: toEngine(t.centre) }), ...(t.yaw != null && { yaw: headingToEngine(t.yaw) }) });
const thingFrom = thingTo;
// (a place and turn [w, x, y, z])
const frameFrom = (f) => f && { at: fromEngine(f.at), turn: [f.turn[0], f.turn[1], -f.turn[2], -f.turn[3]] };
const hitFrom = (h) => h && { ...h, ...(h.at && { at: fromEngine(h.at) }), ...(h.normal && { normal: fromEngine(h.normal) }), ...(h.frame && { frame: frameFrom(h.frame) }) };
// (another Character as World.characters answers it: its place, ground velocity and parts' capsules)
const characterFrom = (o) => ({ ...o, at: fromEngine(o.at), velocity: groundFromEngine(o.velocity), capsules: o.capsules.map(([a, b, r]) => [fromEngine(a), fromEngine(b), r]) });
const thingsBy = (convert) => (things) => things && Object.fromEntries(Object.entries(things).map(([name, t]) => [name, convert(t)]));

// a laid prop (shapes.js laidProps) mirrored, its shape's triangles wound back as the mirror turns them
const mirrored = new WeakMap();
const solidTo = (shape) => {
  if (!mirrored.has(shape)) mirrored.set(shape, { points: shape.points.map((v, i) => (i % 3 ? v : -v)), triangles: shape.triangles.map((_, i) => shape.triangles[i - (i % 3) + [0, 2, 1][i % 3]]) });
  return mirrored.get(shape);
};
const laidTo = (p) => ({ ...p, at: toEngine(p.at), rotation: reflectWxyz(p.rotation), shape: solidTo(p.shape) });

// an engine's World (contracts.js) as the runtime asks it
const worlds = new WeakMap();
export function canonicalWorld(w) {
  if (worlds.has(w)) return worlds.get(w);
  const asked = {
    ...w,
    ground: (x, z) => w.ground(-x, z),
    get still() { return w.still ?? 0; },
    ...(w.surface && { surface: (x, z) => w.surface(-x, z) }),
    ...(w.ray && { ray: (from, dir, far) => hitFrom(w.ray(toEngine(from), toEngine(dir), far)) }),
    ...(w.sweep && { sweep: (r, from, to) => hitFrom(w.sweep(r, toEngine(from), toEngine(to))) }),
    ...(w.markup && { markup: (at, radius) => w.markup(toEngine(at), radius).map(thingFrom) }),
    ...(w.room && { room: (at) => fromEngine(w.room(toEngine(at))) }),
    ...(w.frame && { frame: (id) => frameFrom(w.frame(id)) }),
    ...(w.overlap && { overlap: (a, b, r, things) => hitFrom(w.overlap(toEngine(a), toEngine(b), r, thingsBy(thingTo)(things))) }),
    ...(w.props && { props: (laid) => w.props(laid.map(laidTo)) }),
    ...(w.characters && { characters: (at, radius) => w.characters(at.length === 2 ? groundToEngine(at) : toEngine(at), radius).map(characterFrom) }),
  };
  worlds.set(w, asked);
  return asked;
}

// createCharacter's options and configure()'s setup: a layer set in the world's axes (a target point, a turn as Euler XYZ
// degrees), the start place and heading
const layerFrom = (l) => (l.settings?.space !== 'world' ? l : { ...l, settings: { ...l.settings,
  ...(l.settings.target && { target: fromEngine(l.settings.target) }),
  ...(l.settings.rotation && { rotation: [l.settings.rotation[0], -l.settings.rotation[1], -l.settings.rotation[2]] }) } });
// a model's retarget (skeleton-retarget.js) asked in canonical axes: where it draws each joint of a pose ({ joint, turned
// [w, x, y, z] }) on a World's ground
const drawnFrom = (binding) => (pose, world) => binding.drawn({ joints: pose.joint.map(toEngine), rotations: pose.turned.map(([w, x, y, z]) => turnToEngine([x, y, z, w])) },
  { ground: (x, z) => world?.ground(-x, z) ?? 0 }).map(toEngine);
export const canonicalSetup = (setup) => ({ ...setup,
  ...(setup.drawn && { drawn: drawnFrom(setup.drawn) }),
  ...(setup.layers && { layers: setup.layers.map(layerFrom) }),
  ...(setup.position && { position: groundFromEngine(setup.position) }),
  ...(setup.heading != null && { heading: headingFromEngine(setup.heading) }),
  ...(setup.modes && { modes: setup.modes.map((m) => ({ ...m, setup: canonicalSetup(m.setup) })) }) });

// an Intent mirrored: the engine's into the runtime's, or the runtime's into an engine's whose axes are canonical (Godot)
export const mirrorIntent = (intent) => ({ ...intent,
  ...(intent.velocity && { velocity: groundFromEngine(intent.velocity) }),
  ...(intent.facing != null && { facing: headingFromEngine(intent.facing) }),
  ...(intent.rates && { rates: mirrorTerms(intent.rates, AXES) }),
  ...(intent.wants && { wants: intent.wants.map((w) => mirrorTerms(w, AXES)) }),
  ...(intent.goal && { goal: groundFromEngine(intent.goal) }),
  ...(intent.camera && { camera: { from: fromEngine(intent.camera.from), dir: fromEngine(intent.camera.dir), ...(intent.camera.own && { own: fromEngine(intent.camera.own) }), ...(intent.camera.look && { look: fromEngine(intent.camera.look) }) } }),
  ...(intent.inputs && { inputs: Object.fromEntries(Object.entries(intent.inputs).map(([name, v]) => [name, Array.isArray(v) ? fromEngine(v) : v])) }) });
const pointTo = (p) => p && toEngine(p);
// a node overlay's shape (viewport/node-overlays.js), placed in the world
// a prop a node puts in the scene: in the world, or in a bone's frame, mirrored alike
const placedTo = (v) => (Array.isArray(v) ? toEngine(v) : { ...v, at: toEngine(v.at) });
const propTo = (p) => ({ ...p, at: toEngine(p.at ?? [0, 0, 0]), ...(p.rotation && { rotation: reflectWxyz(p.rotation) }), ...(p.points && { points: p.points.map(placedTo) }), ...(p.bones && { bones: Object.fromEntries(Object.entries(p.bones).map(([b, q]) => [b, reflectWxyz(q)])) }) });
const shapeTo = (sh) => ({ ...sh, ...(sh.at && { at: toEngine(sh.at) }), ...(sh.to && { to: toEngine(sh.to) }), ...(sh.normal && { normal: toEngine(sh.normal) }), ...(sh.points && { points: sh.points.map(toEngine) }) });

// a Frame mirrored: the runtime's into the engine's, or the engine's into canonical axes. Its pose stays as it is.
export const frameTo = (frame) => ({ ...frame, root: { ...frame.root, delta: toEngine(frame.root.delta), ...(frame.root.ride && { ride: toEngine(frame.root.ride) }), heading: headingToEngine(frame.root.heading) }, events: frame.events.map((e) => ({ ...e, at: toEngine(e.at) })), props: frame.props?.map(propTo), camera: frame.camera && { ...frame.camera, toward: frame.camera.toward && toEngine(frame.camera.toward), from: frame.camera.from && toEngine(frame.camera.from), about: frame.camera.about && toEngine(frame.camera.about) } });

// a runtime Character asked and answering in the engine's axes. Its pose stays the canonical skeleton's local turns, as
// worldPose places them; save() and load() keep the runtime's own state as it is.
export function engineCharacter(c) {
  return {
    ...c,
    instead: (world, other) => c.instead(canonicalWorld(world), canonicalWorld(other)),
    update(dt, { intent = {}, world } = {}) {
      return frameTo(c.update(dt, { intent: mirrorIntent(intent), world: world && canonicalWorld(world) }));
    },
    place: (at, facing) => c.place(groundFromEngine(at), headingFromEngine(facing)),
    enter: ({ at, heading, velocity, turn = null }) => c.enter({ at: fromEngine(at), heading: headingFromEngine(heading), velocity: fromEngine(velocity), turn: turn && reflectWxyz(turn) }),
    standing() { const { at, heading } = c.standing(); return { at: at[1] === null ? [-at[0], null, at[2]] : toEngine(at), heading: headingToEngine(heading) }; },
    nudge: (by) => c.nudge(groundFromEngine(by)),
    configure: (setup) => c.configure(canonicalSetup(setup)),
    offers: () => c.offers().map((o) => ({ ...o, ...(o.target && { target: thingTo(o.target) }) })),
    plan() {
      const p = c.plan(), t = p?.traversal;
      return p && { path: p.path.map(toEngine), traversal: t && { ...t, face: pointTo(t.face), takeoff: pointTo(t.takeoff), landing: pointTo(t.landing) } };
    },
    traced() {
      const t = c.traced();
      return t && { ...t, steps: t.steps.map((s) => (s.marks ? { ...s, marks: s.marks.map(thingTo) } : s)) };
    },
    inspect() {
      const now = c.inspect();
      return Object.assign(now, {
        joints: now.joints.map(toEngine), position: [-now.position[0], now.position[1], now.position[2]], heading: headingToEngine(now.heading), facing: now.facing === null ? null : headingToEngine(now.facing),
        watched: Object.fromEntries(Object.entries(now.watched).map(([k, j]) => [k, j.map(toEngine)])),
        marks: now.marks.map(thingTo), overlays: Object.fromEntries(Object.entries(now.overlays).map(([k, shapes]) => [k, shapes.map(shapeTo)])), things: thingsBy(thingTo)(now.things),
        selection: now.selection && { ...now.selection, at: toEngine(now.selection.at) },
      });
    },
  };
}

// a clip ({ root, q }: frames, turns [w, x, y, z] in each bone's parent) mirrored across the body's middle, canonical to
// canonical, for training's mirror augmentation: the root reflected as toEngine reflects, each bone taking its partner's
// turn reflected (a symmetric skeleton: each Left bone's offset its Right partner's, reflected)
export const partnerOf = (name) => name.replace(/^(Left|Right)/, (s) => (s === 'Left' ? 'Right' : 'Left'));
export const reflectWxyz = ([w, x, y, z]) => { const [a, b, c, d] = turnToEngine([x, y, z, w]); return [d, a, b, c]; };
export function mirrorClip(frames, { names }) {
  const partner = names.map((n) => names.indexOf(partnerOf(n)));
  return frames.map((f) => ({ ...f, root: toEngine(f.root), q: f.q.map((_, b) => reflectWxyz(f.q[partner[b]])) }));
}
