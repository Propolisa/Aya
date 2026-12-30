// The motion runtime: a character made from a model (model.js loadModel), a pipeline that picks its frame stages
// (travel, synthesis, balance, transition, warp, ground, flight; the model's own by default) and a stack of layers. Each update travels
// the latent point toward what the intent asks, synthesizes the channels from the coefficients there at the flywheel's
// phase, plays a move over them when a rule calls for one and hands it back as the transition method does, grounds the
// feet as the ground method does, runs the coefficient layers then the pose layers, keeps the balance, and answers the
// pose, the root's move and the events. It plays no keyframes: only coefficients.
// The root is the hips: its delta is their move in the world this frame, height included (the first frame's lifts them
// from the ground the character starts on), and the pose's hips rotation is within the heading frame (forward is
// (sin heading, cos heading) in x and z).
import { frameWorld, sensedGround } from './contracts.js';
import { compileRule, Rule } from './rules.js';
import { parkourOf } from './traversal/parkour.js';
import './traversal/affordance.js';
import { routeAround, pursue, straightTo } from './route.js';
import { ROOT, JOINTS, rotationOf, contactOf, localPose, CONTACT_POINTS, twoBone, aim, boneOfChannel } from './body.js';
import { locomotion, targetFor, WIDTH } from './target.js';
import { nearestRows } from './neighbours.js';
import { capsulesOf, sizeOf, endsOf } from '../checks/body.js';
import { partsOf, resisted } from './crowd.js';
import { CONTACT_RANGES } from './model.js';
import { tracksOf } from './tracks.js';
import { swimmingOf } from './swimming.js';
import { several } from './modes.js';
import { pinnedMoves } from './model-actions.js';
import { springTo } from './spring.js';
import { flightState } from './methods/flight.js';
import { standingCycles } from './methods/synthesis.js';
import { STEP, RADIUS, GRAVITY, HIP_ROOM } from './synth.js';
import { START } from './methods/steer.js';
import { UP, marksOf } from './methods/warp.js';
import { endsHanging, startsHanging } from './selection/labels.js';
import './methods/index.js';
import { compileCharacter, FRAME_STAGES, resetState, resetting } from './compile.js';
import { methodFor, layerKinds } from './stages.js';
import { layHands } from './layers.js';
import { Pose, axisAngle } from './kinematics.js';
import { SLOWEST } from './time.js';
import { chainOf, skeletonChain, boneNamed } from './bones.js';
import { moveItems } from './interact/items.js';
import { loweredOf } from './interact/measure.js';
import { solesOf } from './soles.js';
import { engineCharacter, canonicalSetup } from './handedness.js';
import { BODY_MASS } from './masses.js';
import { profiler } from './profile.js';
import { actionsOf, actionsStep } from './nodes.js';
import { heldKey } from './skillsets.js';
// (actions kept with those named left out, as released)
const withoutActions = (kept, ids) => Object.fromEntries(Object.entries(kept).filter(([id]) => !ids.includes(id)));
import { qconj, qexp, qlog, qmul, qrot } from '../corpus/analysis.js';
import { identityOf } from '../clips/blend.js';

const TAU = 2 * Math.PI, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// (TURN: the heading's spring, rad/s, and its fastest turn; GROUND_EASE: s the hips take to follow the ground, and the gait's play rate to follow the paced speed; GUIDE_EASE: the half-life a held rule draws the body onto its line over, s; LEAN_EASE: a lean back's, s; LANDED: m over its rest a falling foot meets the ground at; contact over ON is down, under OFF up)
// (RIM: eight points round the part of the footprint a capsule's rounded base rests on, half its radius out)
const RIM = Array.from({ length: 8 }, (_, k) => [Math.cos(k * Math.PI / 4) * RADIUS / 2, Math.sin(k * Math.PI / 4) * RADIUS / 2]);
const TURN = { rate: 5, most: 4 }, GROUND_EASE = 0.15, WARP_EASE = 0.02, GUIDE_EASE = 0.15, LEAN_EASE = 0.08, LANDED = 0.03, ON = 0.6, OFF = 0.3;
// (RISING: m a move's recording rises by onto its ledge for it to be a move up)
const RISING = 0.1;
// (DEEPEST: the deepest water read, m)
const DEEPEST = 100;
// (TOP: m apart a top past a face is read at, and the deepest it is read to)
const TOP = { in: 0.05, most: 2 };
const FEET = [['RightAnkle', 'RightToe'], ['LeftAnkle', 'LeftToe']].map((names) => names.map((n) => CONTACT_POINTS.indexOf(n)));
// (RIDE: s a drift of the hips off the steady line is forgotten in)
const RIDE = 1;
// (LEDGE: m ahead a face is looked for, the least height that is one, how far past its face its top is measured, how far
// ahead a face is looked for (`far` m plus `lead` s twice over at the body's speed), how much higher than its
// highest recording a mantle reaches, the room left before a wall, s the gait lags the asked speed by, the least room before a wall a start plays into; BIAS: s the asked speed's bias settles over, the most
// it adds and the miss it leaves, m/s, and the least turn, rad/s, a turn's is added at; BRAKE: m/s² a travel method without its own braking brakes at)
const LEDGE = { near: 0.3, step: 0.1, least: 0.3, top: 0.5, far: 1.5, lead: 0.5, reach: 0.1, room: 0.2, lag: 0.3, start: 1 }, BIAS = { time: 0.2, most: 1.5, near: 0.02, turning: 0.2 }, BRAKE = 5;
// (STAND: the body stands as the gait at its latent point slows under `speed` m/s and its turn under `turn` rad/s, eased over `ease` s)
const STAND = { speed: 0.5, turn: 0.5, ease: 0.15 };
// (LINE: a flight's line, taken from `speed` m/s on (a walk steps onto each tread, the hips following the ground under
// them, unless the ground method walks it, read `walk` as far ahead), the ground averaged `half` m either side, sampled
// every `sample` m, a rise over `riser` between samples a riser)
const LINE = { speed: 2, walk: 0.5, half: 0.3, sample: 0.05, riser: 0.05 };
// (LIFT: m off its hold the legs may leave a toe pushing off before it lifts)
const LIFT = 0.003;
// (SWING: m under the ground a swinging foot may reach before it lifts the hips)
const SWING = 0.3;
// (SPOT: m/s a spot is walked to at and the least, m from it the body is there, rad off its heading it may start at, s
// without getting nearer or turning further before it plays from where it is, the stick's push that calls it off, the
// most rad the facing asked leads the heading by, and by turning about on the spot, s stopped short that ends the walk,
// m before the end of a route the body turns toward its heading over;
// WHOLE: s of age a move played from a held one starts at, so it enters at full weight; STILL: m/s under which the body
// stands still)
// (AIMED: rad off the heading a move found along the stick's way turns the body by over its lead-in, at least; SKID: m/s²
// a pivot's hips slow along its line at most)
// (CARRY: s a stepped pivot's speed along its line takes to hand half way back to the gait's; HELD: s the gait's ask takes
// to come down to what a body held back makes)
// (JUMP: s a start's jump of the hips' speed takes to decay half way, so they speed up no harder than a sprinter's start)
const AIMED = 0.35, SKID = 8, CARRY = 0.08, HELD = 0.1, JUMP = 0.18;
// (PACED: the slowest and fastest a
// landing's clock runs against its recording's to meet the body's fall)
// (HALF: rad, just short of a half turn)
const HALF = Math.PI - 0.01;
const FALLING = 1, PACED = [0.5, 2], SPOT = { speed: 1, least: 0.6, near: 0.2, facing: 0.35, stall: 0.6, off: 0.3, lead: 0.4, pivot: 0.8, held: 0.2, turn: 0.6 }, WHOLE = 10, BUFFER = 0.3, STILL = 0.1, JOIN = 0.35;
const smooth = (v) => { const t = Math.max(0, Math.min(1, v)); return t * t * (3 - 2 * t); };
// (s Isolate and the Viewer take to come in or go, as a layer's blend does)
const VIEW_BLEND = 0.3;
// (no view asked: every node runs and the output is shown)
const NO_VIEW = Object.freeze({ isolate: [], viewer: null });
// rest: how far the pose starts from the rest pose (isolated, Latent Synthesis not); viewer: the node shown, and how far
const freshView = () => ({ rest: 0, viewer: null, shown: 0 });
// (the least weight a viewed Clip layer plays at for its tracks to be taken back to all of it)
const CLIP_SEEN = 0.05;
// whether a layer (by its runtime key) is kept by what is isolated: all of them while nothing is; else those named, a
// Group's layers by its key and a rule's by its id
const isolatedBy = (isolate) => (isolate.length ? (key) => isolate.some((k) => key === k || key.startsWith(`${k}/`)) : () => true);
// the heading's turn rate after dt s on its spring toward `turn` rad, no faster than the spring's most nor than GRIP m/s²
// of sideways pull allows at `speed` m/s: a turn's radius set by the speed, a pivot on the spot quick
const GRIP = 1.5 * 9.81;
// (GAIN: m/s², the most the gait's travel speeds up whatever cycle plays, under the Gym's 12 with margin, over `over` s as
// the Gym reads it, so a stride's own surge is left alone)
const GAIN = { most: 11, over: 0.1 };
// a faster cycle met on the way, as a runner's, plays slower until the body's speed has caught up with it: the gait's
// speed gains at most GAIN.most m/s² over GAIN.over s (a move sets its own pace)
function gained(s, gaitSpeed, dt, most) {
  const past = (s.gained ??= []), free = gaitSpeed * s.rate;
  past.forEach((p) => { p.age += dt; }); while (past.length > 1 && past[1].age >= GAIN.over) past.shift();
  const from = past[0], cap = from ? from.speed + most * Math.max(from.age, dt) : Infinity, speed = Math.min(free, cap);
  if (speed < free && gaitSpeed > 0) s.rate = speed / gaitSpeed;
  past.push({ age: 0, speed });
}
const turnedBy = (spring, rate, turn, speed, dt) => { const most = Math.min(spring.most, GRIP / Math.max(speed, 0.1)); return Math.max(-most, Math.min(most, rate + (spring.rate ** 2 * turn - 2 * spring.rate * rate) * dt)); };

// Rules: when an action plays (given what the character does now, `s`), and which of its moves fits best (the lowest cost).
// A character's own rules (rules.js, a Rule datablock each) come first, the gait's after. The ledge rule, every
// character's unless it names its own, mantles on its own when the body heads into a ledge it can climb, from as far as
// the warp method starts its best move; a recorded stop plays only once the stick is let go (a wall slowing the ask plays
// none) and the body is as slow as its recordings enter at: faster, travel brakes first.
// A start plays from its take-off (from), its lead-in of standing left out, so the body sets off at once,
// and only along the stick (within START.off rad of the heading: its starts all run straight ahead; the
// stick turned further, the body turns on the spot first, as the steer method has it);
// a start or a stop is the gait's own and yields to any other move a rule or a press calls for. Freerunning, the body
// bursts into the run at the travel method's rate, with no recorded start; a recorded turn plays from
// a run (at a walk the gait pivots quicker) when it turns as quickly as the gait would, and hands back once it faces the
// stick, so the stick always wins.
export const LEDGE_RULE = compileRule(Rule.schema.parse({ id: 'ledge', name: 'ledge' }));
// (QUICK: s a recorded turn's turning may take, as long as the heading's own spring takes to reverse, so the turn's radius
// stays the one the speed sets; TURNED: rad off the stick a turn hands back to the gait within)
const QUICK = 0.8, TURNED = 0.35;
// (RECOVERED: the share of the asked speed along the stick under which a landed move's recovery gives way to the gait)
const RECOVERED = 0.8;
// (RELEASED: m/s of the stick's ask under which it is let go)
const RELEASED = 0.3;
// (the candidates a pick keeps for the selection view)
const PICKED = 5;
export const GAIT_RULES = [
  { action: 'start', from: 'takeoff', when: (s) => !s.narrow && s.speed < START.speed && s.askedSpeed > START.asked && Math.abs(s.turn) < START.off && s.room > LEDGE.start && !(s.style?.freerun > 0.5), cost: (m, s) => Math.abs(m.exit - s.askedSpeed) + Math.abs(s.drift(m)) },
  { action: 'stop', when: (s) => !s.narrow && s.speed > 1.2 && s.stick < 0.2 && s.speed <= s.enters('stop')[1], cost: (m, s) => Math.abs(m.entry - s.speed) },
  { action: 'turn', when: (s) => !s.narrow && s.speed > 2.2 && Math.abs(s.turn) > 2.1, takes: (m) => m.flight <= QUICK, cost: (m, s) => Math.abs(m.turn - s.turn) + 0.3 * Math.abs(m.entry - s.speed) },
];
export const RULES = [LEDGE_RULE, ...GAIT_RULES];
// (a gait move whose recording runs backward, in or out, plays only while the body is asked backward with its facing
// locked, so a run never turns into a backward walk whatever the data holds)
const BACKWARD = 0.3, runsBackward = (m) => Math.min(m.entry, m.exit) < -BACKWARD;
const playable = (rule, m, now) => !GAIT_RULES.includes(rule) || ((now.backward || !runsBackward(m)) && (rule.takes?.(m, now) ?? true));

// the locomotion atoms (every gait action's cycles), their control and latent point, kept with the model
const walkingOf = (() => {
  const kept = new WeakMap();
  return (model) => model.locomotion ?? kept.get(model) ?? kept.set(model, locomotion([...new Set(model.actions.flatMap((a) => a.cycles))].map((j) => ({
    control: [1 + ROOT.forward, 1 + ROOT.side, 1 + ROOT.turn].map((s) => model.cycles.coeffs[j * model.cycles.stride + s]),
    point: model.cycles.points.subarray(j * model.dims, (j + 1) * model.dims),
  })), model.dims)).get(model);
})();

// a model's speed against a human's: its fastest gait over a human run's RUN m/s where under it, as a swimmer's, whose
// fastest stroke is then its run, else 1
// (none known, 1). The speeds a push asks (input/intent.js) and the gait's speed thresholds scale by it.
// (RELIABLE: the share of its gaits at or under the fastest it reliably reaches, one stray quick stroke no top speed)
const RUN = 3.5, RELIABLE = 0.95;
const scales = new WeakMap();
export function gaitScale(model) {
  if (scales.has(model)) return scales.get(model);
  const { coeffs, stride, reach } = model.cycles, speeds = [...new Set((model.actions ?? []).flatMap((a) => a.cycles))].map((j) => (reach ? reach[j][3] : coeffs[j * stride + 1 + ROOT.forward])).sort((a, b) => a - b), top = speeds[Math.floor(RELIABLE * (speeds.length - 1))] ?? 0;
  const scale = top > 0 ? Math.min(1, top / RUN) : 1; scales.set(model, scale); return scale;
}

// a model's tracks (tracks.js) as a pipeline's synthesis and travel play them, and its swimmer (swimming.js) where it swims
export function tracksFor(model, synthesis, travel, mass) {
  if (!synthesis.tracks) return { swimmer: null, tracks: null };
  const scale = gaitScale(model), swimmer = travel.swims && model.cycles.reach ? swimmingOf(model, travel.power, mass) : null;
  return { swimmer, tracks: tracksOf(model, synthesis.tracks, { stand: STAND.speed * scale, top: RUN * scale, tempo: travel.warp ?? 0.35, medium: swimmer?.medium }) };
}

/** @returns {import('./contracts.js').Character & { doing: () => { move: { kind: string, rule: string } | null, airborne: boolean }, inspect: () => object, weight: (layer: number, value: number) => void, configure: (setup: object) => void }} */
// `interpret`: the layer stack run as it was before it was compiled (compile.js), for debugging. It is asked and answers
// in the engine's axes (handedness.js); it runs in the canonical data's.
export const createCharacter = (model, setup = {}) => engineCharacter(bodyOf(model, canonicalSetup(setup)));
// (and with it the Characters it goes on as, where it has modes)
function bodyOf(model, { modes = [], ...setup }) {
  const own = canonicalCharacter(model, setup), { mass, position, heading } = setup;
  return modes.length ? several(own, modes.map(({ model: its, setup: given, ...mode }) => ({ ...mode, character: canonicalCharacter(its, { ...given, mass, position, heading }) }))) : own;
}
function canonicalCharacter(model, { pipeline = { stages: model.header.pipeline }, parkour = null, layers = [], slots = [], rules = [LEDGE_RULE], styles = new Map(), clips = new Map(), items = {}, drawn = null, mass = BODY_MASS, position = [0, 0], heading = 0, interpret = false } = {}) {
  const program = compileCharacter(model, { pipeline, layers }, { interpret }), { body } = program, prof = profiler();
  // (while profiling, each stage's methods, layer and rule timed as a part of the step: profile.js; else as they are)
  let profiling = false;
  const methods = { ...program.methods }, timedStage = (stage, method) => (profiling ? prof.each(stage, 'stage', method) : method), timedRules = (list) => (profiling ? list.map((r) => prof.each(r.id, 'rule', r)) : list);
  const timedStack = (made) => { for (const op of made.ops) { op.raw ??= op.run; op.run = profiling ? prof.time(op.key, 'layer', op.raw) : op.raw; } return made; };
  let { travel, synthesis, balance, transition, ground: grounding, flight, warp, steer, plausibility, select } = methods;
  // (a frame stage's method swapped in place when its pick in the pipeline changes: a mute, a method, its settings)
  const swap = { travel: (m) => (travel = m), synthesis: (m) => (synthesis = m), balance: (m) => (balance = m), transition: (m) => (transition = m), ground: (m) => (grounding = m),
    flight: (m) => (flight = m), warp: (m) => (warp = m), steer: (m) => (steer = m), plausibility: (m) => (plausibility = m), select: (m) => (select = m) };
  const pickOf = (p, stage) => JSON.stringify(p?.stages?.[stage] ?? null), picks = Object.fromEntries(FRAME_STAGES.map((stage) => [stage, pickOf(pipeline, stage)]));
  const repipe = (next) => { for (const stage of FRAME_STAGES) if (pickOf(next, stage) !== picks[stage]) { picks[stage] = pickOf(next, stage); swap[stage](timedStage(stage, methods[stage] = methodFor(next, stage))); } };
  // (the rules as the Character's parkour method matches them to the world)
  const matched = (rules, block) => parkourOf(block).rules(rules, model);
  let stack = program.stack, stacked = layers, slotted = slots, own = matched(rules, parkour), ruled = [...own, ...GAIT_RULES];
  // (the heading's spring, as quick as the travel method's responsiveness asks)
  const turning = { rate: TURN.rate * (travel.respond ?? 1), most: TURN.most * (travel.respond ?? 1) };
  // (whether a rule reaches a hand to something, whose place a step of the feet would move)
  const reaches = (rule) => stacked.some((l) => l.rule === rule && l.kind === 'reach');
  // a rule's layers are on while its move plays or it holds
  const ruleOn = (rule) => s.move?.rule === rule || s.holding.some((r) => r.id === rule);
  // where the pose layers aimed this frame ({ at, kind }), for drawing
  let marks = [];
  // (the hips' and legs' bones)
  const lowerBones = new Set(['pelvis', 'left_leg', 'right_leg'].flatMap((id) => skeletonChain(model.skeleton, id).bones.map((n) => model.skeleton.names.indexOf(n))));
  const C = model.channels, dims = model.dims, standSpeed = STAND.speed * gaitScale(model), walking = walkingOf(model), moveByAtom = new Map(model.moves.map((m) => [m.atom, m])), idles = synthesis.idle ? standingCycles(model) : [];
  const blend = () => ({ coeffs: new Float64Array(model.cycles.stride), ranges: new Float64Array(CONTACT_RANGES), atoms: [] });
  const here = blend(), styled = blend(), x = new Float64Array(C), moved = new Float64Array(C), target = new Float64Array(dims);
  const fresh = () => ({
    latent: Array.from(targetFor(walking, [0, 0, 0])), velocity: new Array(dims).fill(0), phase: 0, heading, turnRate: 0,
    position: [position[0], null, position[1]], start: { at: [position[0], null, position[1]], heading }, alone: null, base: null, travel: [0, 0], control: [0, 0], bias: [0, 0], rate: 1, grip: 1, settle: [0, 0], limbs: {}, move: null, feet: [false, false], asked: null, inertia: null, locks: CONTACT_POINTS.map(() => null), ride: [0, 0], flight: flightState(), layers: stack.start(), memory: stack.keys.map(() => ({})),
    view: freshView(), things: {}, carrying: null, holding: [], left: {}, floor: null, lean: [0, 0], steer: new Array(dims).fill(0), pull: [0, 0], falling: false, jumped: false, turnBias: 0, stand: 1, idle: { at: 0, next: null, t: 0, seed: 1 }, look: null, away: false, narrow: false, guarded: false, stick: 0, stickWay: [0, 0], spin: null, along: null, skid: null, pace: null, stance: null, paced: null, carry: null, line: null, teeter: null, brace: null, grade: [0, 0], given: [0, 0], coeffs: null, track: null, asking: [0, 0, 0], sea: null, ask: null, asker: {}, attitude: null, course: null, courseRate: 0, aimOff: null
  });
  let s = fresh();
  // the layers' frames, made once and refreshed each frame; `lift` takes what a pose layer raises the hips by (m); `place`
  // places the body for a layer that plays a Clip alone, there and then: its root's place in the Clip (side, forward, m)
  // and its hips' height, the balance then left to it; `root` gives the Character's root as it is at that layer: where
  // it stands (x, ground, z) and its heading
  let lifted = 0, placed = false;
  // (where the root's step began, and whether a node's root motion took the step's place: poseFrame.move)
  let stepFrom = [0, 0, 0], rootMoved = false;
  // (the water the body is in, however deep: its surface's height and how deep it lies over the ground there; null out
  // of water)
  // (the floor water carries a floating body on: `depth` under its surface as it goes in, then wherever it swims)
  const floatFloor = (w, depth) => (s.sea ? s.sea.y : w.top - depth + x[ROOT.height]) - x[ROOT.height];
  // (read once a step)
  let sensed = { clock: null, at: null };
  const waterAt = () => {
    if (sensed.clock === s.clock) return sensed.at;
    const w = poseFrame.world, [x, y, z] = s.position, g = w?.ground?.(x, z) ?? s.base ?? 0, top = w?.markup?.([x, g, z], DEEPEST)?.find((m) => m.tags.includes('water') && m.at[1] > (y ?? g));
    sensed = { clock: s.clock, at: top && top.at[1] > g ? { top: top.at[1], depth: top.at[1] - g } : null };
    return sensed.at;
  };
  // (the body moved by [side, forward] m in its own frame)
  const capped = ([x, z], most) => { const l = Math.hypot(x, z); return most != null && l > most ? [x * most / l, z * most / l] : [x, z]; };
  // (a pose layer's step of the body, root motion's, slides along walls and edges as walking does; one warped over what it
  // meets passes over what stays under its hips; neither passes into another Character, whose overlap travel eases out)
  const shiftBy = ([side, forward], over = false) => {
    const H = body.heading, dx = forward * Math.sin(H) + side * Math.cos(H), dz = forward * Math.cos(H) - side * Math.sin(H);
    body.position = [s.position[0], 0, s.position[2]];
    const [mx, mz] = among(!body.groundAt ? [dx, dz] : over ? body.clear(dx, dz, s.position[1]) : body.slide(dx, dz), poseFrame.world, 0);
    s.position[0] += mx; s.position[2] += mz;
  };
  // (`steer` moves the latent point itself along a direction from the next frame on: the gait travels there)
  const steered = new Float64Array(dims);
  const coefficientFrame = { ...resetting, model, styles, latent: null, coeffs: here.coeffs, synthesize: (z) => synthesis.blend(model, z, styled).coeffs, steer: (d, w) => { for (let i = 0; i < dims; i++) steered[i] += d[i] * w; }, dt: 0 };
  // (how fast its nodes ask motion time to pass from the next frame: each asked share, 0 to 1, of the Time's scale, together)
  const scaleTime = (k) => { poseFrame.timeScale = Math.max(SLOWEST, poseFrame.timeScale * Math.max(0, Math.min(1, k))); };
  const poseFrame = { ...resetting, model, x, body, clips, drawn, seek: null, worn: {}, actions: actionsOf(() => s.actions ?? {}), faceTo: (h) => { s.faced = h; }, take: (name) => takeThing(name), character: () => ({ at: [s.position[0], s.position[1] ?? s.base ?? 0, s.position[2]], start: { at: [s.start.at[0], s.start.at[1] ?? 0, s.start.at[2]], heading: s.start.heading }, heading: body.heading, velocity: [s.travel[0], 0, s.travel[1]], seated: !!s.move?.held, speed: Math.hypot(...s.travel), grounded: !s.flight.air, airborne: s.flight.air?.t ?? 0, clearance: s.clearance ?? 0, rising: s.flight.air ? s.flight.v + s.flight.offset[1] : 0, pitch: Math.asin(Math.max(-1, Math.min(1, poseFrame.view?.dir?.[1] ?? 0))), get water() { return waterAt()?.depth ?? 0; } }), prior: () => model.covariance.at(s.latent), solving: plausibility.solving, pose: new Pose(model.skeleton), lift: (dy) => { lifted += dy; }, move: (step, share = 1, over = false) => { if (!rootMoved) { rootMoved = true; s.position[0] = stepFrom[0] + (s.position[0] - stepFrom[0]) * (1 - share); s.position[2] = stepFrom[2] + (s.position[2] - stepFrom[2]) * (1 - share); } shiftBy(step, over); },
    hips: (height, shift = null) => { placed = true; x[ROOT.height] = height; s.position[1] = body.base + height; if (shift) shiftBy(shift); },
    // (the fastest a pose layer lets the body go, from the next frame)
    fastest: (speed) => { s.fastest = Math.min(s.fastest ?? Infinity, speed); },
    float: (depth) => { const w = waterAt(); if (w) { s.floorAsked = floatFloor(w, depth); s.floatAsked = true; } },
    launch: (speed) => { s.flight.air = { y: (s.flight.y ?? s.position[1]) + s.flight.offset[0], v: speed, t: 0, stood: 0, launched: true }; s.locks.fill(null); }, place: (root, height, motion) => { placed = true; placeAlone({ root, height, motion }); }, root: () => ({ at: [s.position[0], s.base ?? 0, s.position[2]], heading: body.heading }) };
  // pose watch: the pose a watched stage (by name) or layer (by key) gives, kept as it leaves it; a coefficient node's at
  // the phase it plays
  let watching = new Set(); const watched = new Map();
  // (and the Viewer's node: its pose kept as it leaves it, shown as the output while it is viewed)
  const viewed = new Float64Array(C); let seen = false;
  // how much each layer changed what it works on this step, the sum of its channels' changes: measured once read, for
  // the Node Editor to light the layers that shape the pose now
  const effects = new Map(); let measuring = false, measured = null;
  const measureFrom = (channels) => { if (!measuring) return; if (measured?.length !== channels.length) measured = new Float64Array(channels.length); measured.set(channels); };
  const measure = (key, channels, frame) => {
    if (!measuring) return; let d = 0; for (let i = 0; i < channels.length; i++) { d += Math.abs(channels[i] - measured[i]); measured[i] = channels[i]; }
    if (frame) { d += frame.fingersMoved ?? 0; frame.fingersMoved = 0; }
    effects.set(key, d);
  };
  const peek = (key, channels = x) => {
    if (watching.has(key)) watched.set(key, Float64Array.from(channels));
    if (key === s.view.viewer) { viewed.set(channels); seen = true; }
  };
  const peekCoefficients = (key) => {
    if (!watching.has(key) && key !== s.view.viewer) return;
    const c = new Float64Array(C); synthesis.evaluate(model, here.coeffs, s.phase, c); peek(key, c);
  };
  // (each joint's turn at rest, off the mean pose, as the channels keep it; the hips keep the Character's facing)
  const atRest = model.skeleton.names.map((_, b) => b && qlog(qconj(model.skeleton.meanQ[b])));
  // (a pose whose hips a layer placed, a State Machine's, its feet met to the ground as foot IK meets a game's: the hips
  // offset on two critically damped springs, so its pull eases in too, toward how far the lowest foot will lie under
  // where it stands flat LEAD s on, each foot weighed by how near the floor it is; then a leg lifts out what is still
  // under, as feet-clear has it. A foot high in its swing is left, and a body bent over, rolling or lying, keeps its hips)
  // (OFFSET: s the offset takes to come half way; LEAD: s ahead a foot's fall is read; NEAR: m over the floor a foot
  // stops weighing, and the most of a fall read ahead, and twice it under, a foot beside a face, not in the floor;
  // UPRIGHT: the neck's lean, as the cosine of it, over which the hips come to move not at all to wholly)
  let sunk = null; const OFFSET = 0.04, LEAD = 0.2, NEAR = 0.1, UPRIGHT = [0.75, 0.9];
  const flatOf = () => {
    const bound = model.skeleton.block?.bones, heights = bound && pointBones.map((b) => bound[b].at[1]), sole = bound && Math.min(...heights);
    return bound ? heights.map((h) => h - sole) : CONTACT_POINTS.map((p) => (p.endsWith('Toe') ? grounding.toe : grounding.rest));
  };
  const uprightOf = (at) => { const up = at[named('Neck')].map((v, k) => v - at[0][k]); return Math.max(0, Math.min(1, (up[1] / Math.hypot(...up) - UPRIGHT[0]) / (UPRIGHT[1] - UPRIGHT[0]))); };
  const unsink = (ground, dt) => {
    const kind = layerKinds.get('feet-clear');
    sunk ??= { run: kind.make(kind.settings.parse({ margin: 0 }), { skeleton: model.skeleton, channels: x.length }), state: {}, flat: flatOf(), offset: [0, 0], aim: [0, 0], was: null };
    const at = body.fk(x, body.position).at, clear = pointBones.map((b, p) => at[b][1] - ground(at[b][0], at[b][2]) - sunk.flat[p]);
    const ahead = clear.map((c, p) => c + Math.max(-NEAR, Math.min(0, (c - (sunk.was?.[p] ?? c)) / dt * LEAD))); sunk.was = clear;
    const wanted = Math.max(0, ...FEET.map((points) => { const c = Math.min(...points.map((p) => ahead[p])); return -c * Math.max(0, Math.min(1, 1 - c / NEAR, 2 + c / NEAR)); }));
    springTo(sunk.aim, wanted * uprightOf(at), OFFSET / 2, dt); springTo(sunk.offset, sunk.aim[0], OFFSET / 2, dt);
    x[ROOT.height] += sunk.offset[0]; s.position[1] += sunk.offset[0];
    Object.assign(poseFrame, { state: sunk.state, weight: 1 }); sunk.run(poseFrame);
  };
  // the channels' joints taken toward the rest pose by w
  const toRest = (channels, w) => atRest.forEach((v, b) => { if (v) for (let e = 0; e < 3; e++) { const c = JOINTS + 3 * b + e; channels[c] += (v[e] - channels[c]) * w; } });
  // Isolate and the Viewer eased in and out over VIEW_BLEND: the pose from rest while Latent Synthesis and every
  // coefficient layer are left out; the viewed node taken out before another comes in
  function easeView({ isolate, viewer }, kept, dt) {
    const synthesizes = !isolate.length || isolate.includes('synthesis') || stack.ops.some((op) => op.stage === 'coefficients' && kept(op.key));
    const v = s.view, step = dt / VIEW_BLEND, asked = viewer === 'output' ? null : viewer;
    v.rest = Math.max(0, Math.min(1, v.rest + (synthesizes ? -step : step)));
    if (asked !== v.viewer && v.shown > 0) v.shown = Math.max(0, v.shown - step);
    else { v.viewer = asked; v.shown = Math.max(0, Math.min(1, v.shown + (asked ? step : -step))); }
  }
  // a viewed Clip layer's tracks as it plays them there, whole: its change over the pose before it, at its weight, taken
  // back to all of it
  const before = new Float64Array(C); let layerWeights = null;
  const viewFrom = (weights) => { layerWeights = weights; if (s.view.viewer) before.set(x); };
  function viewLayer(key) {
    if (!s.view.viewer) return;
    const w = layerWeights.get(key) ?? 0;
    if (key === s.view.viewer && stack.ops.find((op) => op.key === key)?.kind === 'clip' && w > CLIP_SEEN) for (let c = 0; c < C; c++) viewed[c] = before[c] + (x[c] - before[c]) / w;
    before.set(x);
  }
  // what the nodes looked at see (the view's `see`), by runtime key: plain shapes (viewport/node-overlays.js) a layer
  // gives by f.see while f.seeing, never read back. Shapes in a bone's space are placed in the world as the frame ends.
  let sightings = {}, lookedAt = '', seers = new Map(), lookedRules = [];
  const NO_SEER = { seeing: false, see: undefined };
  function lookAt(see = []) {
    sightings = {};
    if (see.join('|') === lookedAt) return;
    // (none looked at sees nothing, where none isolated keeps everything)
    const looked = see.length ? isolatedBy(see) : () => false; lookedAt = see.join('|'); lookedRules = see.filter((k) => ruled.some((r) => r.id === k));
    seers = new Map(stack.ops.filter((op) => looked(op.key)).map((op) => [op.key, { seeing: true, see: (shape) => (sightings[op.key] ??= []).push(shape) }]));
  }
  const seerOf = (key) => seers.get(key) ?? NO_SEER;
  // Slots (skillsets.js): each held by the Skillset whose action was used last where one plays at a time, every fill eased
  // toward its share over the Slot's blend, its share an input its layers' weights follow; a fill that lets its Slot go
  // reads its own actions as released (releasedFor, by its share's input), so what it was doing winds down
  const releasedFor = new Map(), released = new Map(), allActions = poseFrame.actions;
  function claimSlots(dt) {
    releasedFor.clear(); poseFrame.actions = allActions;
    for (const slot of slotted) {
      const held = ((s.slots ??= {})[slot.name] ??= { holder: slot.fills[0].key, shares: {} });
      const used = slot.mode === 'one' && slot.fills.find((f) => f.key !== held.holder && f.actions.some((a) => allActions.pressed(a)));
      if (used) held.holder = used.key;
      for (const f of slot.fills) {
        const want = slot.mode === 'all' || f.key === held.holder ? 1 : 0, was = held.shares[f.key] ?? want;
        held.shares[f.key] = slot.blend > 0 ? want + (was - want) * Math.exp((-3 * dt) / slot.blend) : want;
        if (Math.abs(held.shares[f.key] - want) < 1e-3) held.shares[f.key] = want;
        poseFrame.inputs[heldKey(f.key)] = held.shares[f.key];
        if (want === 0) releasedFor.set(heldKey(f.key), released.get(f.key) ?? released.set(f.key, actionsOf(() => withoutActions(s.actions, f.actions))).get(f.key));
      }
    }
  }
  // a rule looked at sees what its situation found: where, its thing, and the points it holds by chain
  const isPoint = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
  function seeRules() {
    for (const rule of lookedRules) {
      const found = aimOf(rule).found; if (!found) continue;
      const points = [[rule, found.at], [found.thing?.name, found.thing?.at], ...Object.entries(found.targets ?? {})].filter(([, at]) => isPoint(at));
      if (points.length) (sightings[rule] ??= []).push(...points.map(([text, at]) => ({ kind: 'points', at: [...at], text, role: 'found' })));
    }
  }
  function placeSightings() {
    seeRules();
    let posed = null;
    for (const shapes of Object.values(sightings)) for (const shape of shapes) {
      const bone = shape.space?.bone; if (bone === undefined) continue;
      posed ??= body.fk(x, body.position);
      const place = (v) => { const o = qrot(posed.rot[bone], v); return o.map((c, k) => c + posed.at[bone][k]); };
      Object.assign(shape, { space: 'world', ...(shape.at && { at: place(shape.at) }), ...(shape.to && { to: place(shape.to) }), ...(shape.points && { points: shape.points.map(place) }), ...(shape.normal && { normal: qrot(posed.rot[bone], shape.normal) }) });
    }
  }
  // the pose the output shows: the viewed node's as far as it is shown, the runtime's own otherwise
  const shownOut = new Float64Array(C);
  function shownPose() {
    if (!seen || !s.view.shown) return x;
    const w = smooth(s.view.shown);
    for (let c = 0; c < C; c++) shownOut[c] = x[c] + (viewed[c] - x[c]) * w;
    return shownOut;
  }
  // joint trace (trace.js): while on, the channels as each step of the frame leaves them, in pipeline order; null while off
  // (a coefficient step is kept as its coefficients until the frame's phase is known; `noted` counts the marks noted)
  let tracing = false, steps = null, coefficientSteps = null, traced = null, noted = 0;
  const note = (key, about) => { if (steps) steps.push({ key, channels: Float64Array.from(x), ...about }); };
  const layerNoted = (key) => { const op = stack.ops.find((o) => o.key === key); return { layer: op && stacked[op.layer], rule: op?.rule }; };
  const noteCoefficients = (key) => coefficientSteps?.push({ key, coeffs: Float64Array.from(here.coeffs), ...(key === 'synthesis' ? { atoms: here.atoms.map(([j, w]) => ({ ...model.cycles.sources[j], share: w })) } : layerNoted(key)) });
  const noteLayer = (key) => { if (!steps) return; note(key, { ...layerNoted(key), marks: marks.slice(noted) }); noted = marks.length; };

  // (the ground, never lower than a held rule's floor; afloat, the floor water carries the body on, however low, but where
  // the ground rises over the hips, a wall)
  const groundOf = (world) => (px, pz) => { const g = world?.ground?.(px, pz) ?? 0, f = s.floor ?? -Infinity; return s.afloat && g < f + x[3] ? f : Math.max(g, f); };
  // the floor under the body's footprint, as a capsule's base finds it: the ground at its centre, or a top under its RIM
  // more than a step over it that the feet are over, which the base rests on at its edge
  const supportOf = (ground, px, pz, feet) => {
    const centre = ground(px, pz);
    return RIM.reduce((top, [a, b]) => { const h = ground(px + a, pz + b); return h > Math.max(top, centre + STEP) && h <= feet ? h : top; }, centre);
  };
  // the first face ahead within `far`, if one rises: { distance } to it (to the step it is found at; `exact()` to the
  // centimetre) and { height } of its top over the floor here (a stair's riser, no higher than STEP over the tread
  // before it, is walked: a staircase is no face; a fall over STEP wider than the body ends the way: past a lip lies a
  // gap, not a face)
  function faceAhead(ground, far, h = s.heading) {
    const [px, , pz] = s.position, under = supportOf(ground, px, pz, s.footAt ?? -Infinity), rise = (d) => ground(px + Math.sin(h) * d, pz + Math.cos(h) * d) - under;
    let tread = 0, lip = null;
    for (let d = LEDGE.step; d <= far; d += LEDGE.step) {
      const riser = rise(d) - tread; tread = rise(d);
      if (riser < -STEP && !lip) lip = { at: d, level: tread - riser };
      else if (lip && tread >= lip.level - STEP) lip = null;
      if (lip && d - lip.at > RADIUS) return null;
      if (rise(d) < LEDGE.least || riser <= STEP) continue;
      let height = rise(d); for (let e = d; e <= d + LEDGE.top; e += LEDGE.step) height = Math.max(height, rise(e));
      const edge = () => { let [lo, hi] = [d - LEDGE.step, d]; while (hi - lo > 0.01) { const mid = (lo + hi) / 2; if (rise(mid) < LEDGE.least) lo = mid; else hi = mid; } return hi; };
      // (a face nearer than LEDGE.near, the body against it, is warped onto as that far, so a move's lead-in has room; edge() is where it is)
      return { distance: Math.max(d, LEDGE.near), height, exact: () => Math.max(LEDGE.near, edge()), edge, way: h };
    }
    return null;
  }
  // the ground's grade along the heading where it is walked: a rise over a step is a face, not a slope, and the grade is
  // kept within the slopes the fit saw
  function gradeAt(ground, h) {
    const [px, , pz] = s.position, at = (d) => ground(px + Math.sin(h) * d, pz + Math.cos(h) * d), [a, b, c] = [-0.5, 0, 0.5].map(at);
    if (Math.abs(c - b) > STEP || Math.abs(b - a) > STEP) return 0;
    const [lo, hi] = model.slope.range ?? [-Infinity, Infinity]; return Math.max(lo, Math.min(hi, c - a));
  }
  // the line through a flight's treads `d` m along `u` from the hips: the ground's mean over LINE.half either side; null
  // with no riser in reach (the flat, a slope) or a face or a drop (a rise or fall over STEP between samples) on the way
  function treadLine(ground, u, d) {
    const [px, , pz] = s.position, from = Math.min(0, d - LINE.half), to = Math.max(0, d + LINE.half);
    let sum = 0, n = 0, was = null, risers = 0;
    for (let e = from; e <= to + 1e-9; e += LINE.sample) {
      const g = ground(px + u[0] * e, pz + u[1] * e), step = was === null ? 0 : Math.abs(g - was); was = g;
      if (step > STEP) return null;
      risers += step > LINE.riser;
      if (Math.abs(e - d) <= LINE.half + 1e-9) { sum += g; n++; }
    }
    return risers ? sum / n : null;
  }
  // the ground's rise from the body to (x, z) and its grade, where the way there is a slope: null with a riser or a drop on it
  function slopeTo(ground, x, z) {
    const [px, , pz] = s.position, far = Math.hypot(x - px, z - pz), n = Math.ceil(far / LINE.sample), at = (k) => ground(px + (x - px) * k / n, pz + (z - pz) * k / n);
    for (let k = 1; k <= n; k++) if (Math.abs(at(k) - at(k - 1)) > LINE.riser) return null;
    return n ? { rise: at(n) - at(0), grade: (at(n) - at(0)) / far, far } : { rise: 0, grade: 0, far: 0 };
  }
  // the normal of ground that climbs by `grade` the way the body faces
  const slopePlane = (grade) => { const l = Math.hypot(1, grade); return [(-grade * Math.sin(s.heading)) / l, 1 / l, (-grade * Math.cos(s.heading)) / l]; };
  // whether a slope is one the gait walks: no steeper than the fit saw
  const walked = (slope) => { const [lo, hi] = model.slope?.range ?? [-Infinity, Infinity]; return !!slope && slope.grade >= lo && slope.grade <= hi; };
  // how far the ground rises `t` s ahead along the travel where it is a slope, at most as steep as the fit saw; 0 with a
  // riser or a drop on the way
  function riseAhead(ground, t) {
    const slope = slopeTo(ground, s.position[0] + s.travel[0] * t, s.position[2] + s.travel[1] * t), range = model.slope?.range;
    return !slope ? 0 : range ? Math.max(range[0] * slope.far, Math.min(range[1] * slope.far, slope.rise)) : slope.rise;
  }
  // the grade the gait leans into: as found, or eased there on a spring as the ground method asks (stairs step it)
  const slopeOf = (grade, dt) => { if (!grounding.slope) return grade; springTo(s.grade, grade, grounding.slope, dt); return s.grade[0]; };
  // the gait's mean forward and sideways speed at a latent point (the last one asked kept)
  let aimedAt = null, aimed = null;
  const speedAt = (z) => {
    if (!aimedAt || aimedAt.some((v, i) => v !== z[i])) { aimed = synthesis.speeds(model, z); aimedAt = Array.from(z); }
    return aimed;
  };
  // an action's moves, those pinned alone when a rule pins some; the speeds they enter at, least and most; the highest any rises
  const movesOf = (id, pins) => pinnedMoves(model.actions.find((a) => a.id === id)?.moves ?? [], pins);
  const entries = new Map(), enters = (id) => entries.get(id) ?? entries.set(id, ((m) => (m.length ? [Math.min(...m), Math.max(...m)] : [0, 0]))(movesOf(id).map((m) => m.entry))).get(id);
  // (the top a move reaches: what it stands on, or the lip its hands hold at its end when it ends hanging)
  const topOf = (m) => marksOf(model, m).grip ?? m.rise, highest = (id) => Math.max(-Infinity, ...movesOf(id).map(topOf));
  // how far a move carries the body forward from its start to its landing, as played from the speed it is entered at; its
  // mean sideways speed over all of it
  // (the channel's 30 samples kept per move, so ranking moves each frame decodes none)
  // (a move's root channel at t s, without posing its joints where the move can)
  const rootAt = (m, t, channel) => (m.rootAt ? m.rootAt(t, channel, C) : m.sample(t, new Float64Array(C))[channel]);
  const sampledOf = new WeakMap(), samplesOf = (m, channel, until) => {
    const kept = sampledOf.get(m) ?? sampledOf.set(m, new Map()).get(m), key = `${channel} ${until}`;
    return kept.get(key) ?? kept.set(key, Float64Array.from({ length: 30 }, (_, i) => rootAt(m, (i + 0.5) / 30 * until, channel))).get(key);
  };
  const meanOf = (m, channel, until, scale = () => 1) => samplesOf(m, channel, until).reduce((a, v, i) => a + v * scale((i + 0.5) / 30 * until), 0) / 30;
  // (a move's hips over its take-off floor through its flight, sampled; its fall, the descent with the fastest drop in
  // it, from its top to its impact, where it slows to under IMPACT of that drop as feet or hands meet the ground)
  const IMPACT = 0.3;
  const flightOf = (m) => (m.flown ??= Array.from({ length: 61 }, (_, i) => { const t = m.lead + (i / 60) * m.flight; return { t, h: rootAt(m, t, ROOT.height) }; }));
  const fallOf = (m) => m.fall ??= (() => {
    const f = flightOf(m), down = (i) => (f[i].h - f[Math.min(f.length - 1, i + 1)].h) / (f[1].t - f[0].t), fastest = f.reduce((k, _, i) => (down(i) > down(k) ? i : k), 0);
    let top = fastest; while (top > 0 && f[top - 1].h >= f[top].h) top--;
    const touch = Math.max(fastest, f.findIndex((_, i) => i > fastest && down(i) < IMPACT * down(fastest)));
    return { touch: f[touch].t, time: f[touch].t - f[top].t };
  })();
  // (a landing joined in the air: its hips fall on from the body's height and speed under gravity, its floor set under
  // them, till its impact meets them over the ground, so the fall keeps the body's momentum and the move only poses it;
  // joined as long before its impact as that fall takes, which is past its top when it falls for as long)
  const heightAt = (m, t) => { const f = flightOf(m), u = Math.max(0, Math.min(f.length - 1.001, ((t - m.lead) / m.flight) * (f.length - 1))), i = Math.floor(u); return f[i].h + (f[i + 1].h - f[i].h) * (u - i); };
  // (its clock paced so its impact comes as the body's fall ends, as motion warping meets a mark in time)
  const fallPaced = (fitted, dt) => {
    const ball = s.move?.ball, left = ball && s.move.left - s.move.age;
    if (!ball || s.move.t >= s.move.touch || fitted.waiting) return fitted;
    return { ...fitted, advance: dt * Math.max(PACED[0], Math.min(PACED[1], (s.move.touch - s.move.t) / Math.max(left, dt))) };
  };
  const landingOf = (m, { y, v, speed, height }) => {
    const { touch } = fallOf(m), over = height - (heightAt(m, touch) - m.rise), left = (Math.sqrt(v * v + 2 * GRAVITY * Math.max(0, over)) - v) / GRAVITY;
    const landing = y - height - m.rise;
    return { t: touch - left, left, ball: { y, v, speed }, from: landing, base: landing, landing, touch };
  };
  // (the hips coming down through the air faster than FALLING m/s: their height over the ground where they land, and the drop
  // from standing that brings a body down as fast, the same all through a flight)
  const fallingOf = (ground) => {
    if (!(s.flight.v < -FALLING) || s.position[1] == null || s.move?.held) return null;
    // (the time to fall onto the ground under the body, as fast as the hips go with the flight's own speed over the pose's,
    // then onto the ground where that carries it)
    const y = s.position[1], v = Math.max(0, -s.flight.v - s.flight.offset[1]), fall = (g) => (Math.sqrt(v * v + 2 * GRAVITY * Math.max(0, y - g)) - v) / GRAVITY, at = (t) => ground(s.position[0] + s.travel[0] * t, s.position[2] + s.travel[1] * t);
    // (over the ground it lands on: a fall still over the top it left lands nothing yet)
    const under = ground(s.position[0], s.position[2]), below = at(fall(under));
    return Math.abs(under - below) > STEP ? null : { y, v, speed: Math.hypot(...s.travel), height: y - below, drop: y + (v * v) / (2 * GRAVITY) - below - legs[0] - grounding.rest, left: fall(below) };
  };
  const travelOf = (m, entered) => meanOf(m, ROOT.forward, m.lead + m.flight, (t) => transition.speed(t, m, entered)) * (m.lead + m.flight), drift = (m) => (m.drift ??= meanOf(m, ROOT.side, m.duration));
  // how far a move's lead-in carries the body as played
  const leadOf = (m, entered) => meanOf(m, ROOT.forward, m.lead, (t) => transition.speed(t, m, entered)) * m.lead;
  // (a rule's cost of a move, the push the warp method would need to land it where what was found asks and, for a traversal,
  // the speed it would lose, as the warp method weighs those)
  // (as the select stage ranks them, once a frame a rule: the winner first, each with its scorers' costs and reasons)
  const rankings = new WeakMap(), contextOf = (rule, now) => ({ rule, now, fit, warp, found: rule.found?.(now) });
  // (a rule's moves its parkour method takes there)
  const candidatesOf = (rule, now) => { const moves = movesOf(rule.action, rule.pins); return rule.candidates?.(moves, now) ?? moves; };
  const rankOf = (rule, now) => {
    const kept = rankings.get(now) ?? rankings.set(now, new Map()).get(now);
    return kept.get(rule) ?? kept.set(rule, select.rank(candidatesOf(rule, now).filter((m) => playable(rule, m, now)), contextOf(rule, now))).get(rule);
  };
  const bestOf = (rule, now) => { const best = rankOf(rule, now)[0]; return best && !best.rejected ? best.move : null; };
  // the last pick: its rule and its candidates, best first, for the selection view
  let picked = null;
  // (the best kept, and the rejected that cost less than the winner)
  const pickedFrom = (rule, now) => {
    const ranked = rankOf(rule, now), kept = ranked.filter((c) => !c.rejected), beaten = ranked.filter((c) => c.rejected && c.total < kept[0].total);
    return { rule: rule.id ?? rule.action, at: [...s.position], candidates: [...kept.slice(0, PICKED), ...beaten.slice(0, PICKED)].map(({ move, total, parts, rejected }) => ({ id: move.id, total, parts, ...(rejected && { rejected }) })) };
  };
  // what the warp method asks of the runtime: the lead-in and travel as the transition plays them, a face's point and
  // the way to it ([x, z, along x, along z]), how far ahead of the body a face point is along that way, the body's speed,
  // the speed the stick asks, and the gait's phase nearest a move's first pose
  const fit = {
    model, leadOf, travelOf, played: transition.speed, speed: () => Math.hypot(...s.travel), asked: () => s.stick, phaseOf: (m) => nearestPhase(m.sample(0, new Float64Array(C))),
    faceAt: (distance) => { const h = s.look ?? s.heading; return [s.position[0] + Math.sin(h) * distance, s.position[2] + Math.cos(h) * distance, Math.sin(h), Math.cos(h)]; },
    ahead: ([x, z, ux, uz]) => (x - s.position[0]) * ux + (z - s.position[2]) * uz,
    // (how far the body stands to the side of the line through a face point along its way, on its right positive)
    across: ([x, z, ux, uz]) => (s.position[0] - x) * uz - (s.position[2] - z) * ux,
    // (the least room between a face and the body's parts under `top` as last shown, each as thick as the intersect check sizes it)
    room: (face, top) => roomTo(face, top),
    // (how deep the top past a face is: how far along its way the ground stays within a step of the ground just past it)
    depth: ([fx, fz, ux, uz]) => { const at = (d) => fit.ground(fx + ux * d, fz + uz * d), top = at(TOP.in); let d = TOP.in; while (d < TOP.most && Math.abs(at(d + TOP.in) - top) < STEP) d += TOP.in; return d; },
  };
  const parts = capsulesOf(model.skeleton), shown = partsOf(model.skeleton);
  // (the other Characters the body's parts, as last shown, meet resist its move, its overlap eased out over dt: crowd.js)
  const among = (move, world, dt) => { const others = s.joints && world?.characters?.(s.position); return others?.length ? resisted(move, shown(s.joints), others, dt) : move; };
  const size = sizeOf(model.skeleton);
  function roomTo([fx, fz, ux, uz], top) {
    if (!s.joints) return Infinity;
    let least = Infinity;
    for (const c of parts) for (const e of endsOf(c, s.joints, size)) if (e[1] - c.radius * size < top) least = Math.min(least, (fx - e[0]) * ux + (fz - e[2]) * uz - c.radius * size);
    return least;
  }
  const spine = chainOf(model.skeleton, 'spine'), leanQ = new Float64Array(4);
  function leanBack(angle) {
    const pose = poseFrame.pose.update(x, body); axisAngle(leanQ, Math.cos(body.heading), 0, -Math.sin(body.heading), -angle / spine.length);
    for (const b of spine) pose.turn(x, b, leanQ);
  }
  // where an aiming rule's move (a mantle) starts: as far from what it found (a face, an edge) as the warp method starts
  // its best move
  const takeoff = (now) => (rule, found) => { const m = bestOf(rule, now); return m ? warp.takeoff(fit, m, now.speed, found) : 0; };
  const climbable = (id, height) => height <= highest(id) + LEDGE.reach;
  // a move to play now, if a rule calls for one: the rule's action's move of least cost, as the warp method plans it, with
  // the rule it plays for and where it commits (an aiming rule's onto what it found, as plain data: its exact distance
// measured; a start from its take-off)
  // (with what its situation found and where it plays, and from a held move at full weight)
  // (a pressed move that aims at nothing joins its lead-in within JOIN s of take-off, at the moment whose pose is nearest the
  // body's, so a jump leaves the ground off the next footfall as a person's does)
  const joinedAt = (m, angle) => {
    let best = m.lead, least = Infinity;
    for (let t = Math.max(0, m.lead - JOIN); t <= m.lead; t += 1 / 60) {
      m.sample(t, probe, angle); let d = 0; for (let c = JOINTS; c < C; c++) d += (probe[c] - x[c]) ** 2;
      if (d < least) { least = d; best = t; }
    }
    return best;
  };
  const begin = (m, angle, found, speed, rule = {}, now = {}) => { const ledge = found && { ...found, exact: found.exact?.() ?? found.distance }; return { atom: m.atom, t: rule.from === 'takeoff' ? m.lead : rule.button && !rule.aims ? joinedAt(m, angle) : 0, age: now.seated ? WHOLE : 0, angle, ledge, entered: speed, toward: s.look ?? s.heading, ...(found?.aim != null ? { way: found.aim } : found && s.look != null && Math.abs(wrap(s.look - s.heading)) > AIMED && { way: s.look }), rule: rule.id, commit: rule.commit, action: m.kind, hold: rule.hold, found: rule.found?.(now), spot: rule.spot?.(m, now) ?? null, ...warp.start(fit, m, { ledge, speed }), ...(rule.from === 'air' && landingOf(m, now.falling)) }; };
  // what the buttons offer here, as games prompt them: each rule whose situation found something to use, nearest first,
  // while the body is free to take one (playing no move but a held one or the gait's start or stop)
  const free = () => !s.move || s.move.held || ['start', 'stop'].includes(s.move.action);
  const offersOf = (now, world) => (free() ? ruled.map((r) => r.offer?.(now, world)).filter(Boolean).sort((a, b) => a.distance - b.distance) : []);
  let lastNow = null, planned = null;
  // what the body plans, for drawing: the path ahead the stick's ask (as the steer method fitted it) carries it along,
  // the heading on its spring and the speed paced as update() has them, PLAN.step s apart over PLAN.ahead s; and the
  // traversal it takes or is about to take, the face and where it leaves the ground and lands, as the warp method plans
  // them ([x, y, z] each)
  const PLAN = { ahead: 1.2, step: 0.1 };
  function pathAhead() {
    const [vx, vz] = planned.velocity ?? [0, 0], asked = Math.hypot(vx, vz), facing = planned.facing ?? null, control = [...s.control], at = [s.position[0], s.position[2]];
    let h = s.heading, rate = s.turnRate;
    const points = [[at[0], fit.ground(...at), at[1]]];
    for (let t = 0; t < PLAN.ahead - 1e-9; t += PLAN.step) {
      const turn = wrap((facing ?? (asked > 0.1 ? Math.atan2(vx, vz) : h)) - h);
      rate = turnedBy(s.spin ?? turning, rate, turn, Math.hypot(...control), PLAN.step); h += rate * PLAN.step;
      travel.pace(control, travel.curve === 'face' && facing == null ? [asked * (1 + Math.cos(turn)) / 2, 0] : [vx * Math.sin(h) + vz * Math.cos(h), vx * Math.cos(h) - vz * Math.sin(h)], PLAN.step);
      at[0] += (control[0] * Math.sin(h) + control[1] * Math.cos(h)) * PLAN.step; at[1] += (control[0] * Math.cos(h) - control[1] * Math.sin(h)) * PLAN.step;
      points.push([at[0], fit.ground(...at), at[1]]);
    }
    return points;
  }
  // (the rule whose move plays onto a face, else the first aiming rule whose situation is found ahead)
  function traversalAhead(now) {
    const taking = s.move?.face && s.move.ledge && ruled.find((r) => r.id === s.move.rule), rule = taking ?? ruled.find((r) => r.aims && (r.when(now), r.found(now)));
    if (!rule) return null;
    const found = !taking && rule.found(now), ledge = taking ? s.move.ledge : { ...found, exact: found.exact?.() ?? found.distance }, m = taking ? moveByAtom.get(s.move.atom) : bestOf(rule, now);
    const face = taking ? s.move.face : fit.faceAt(ledge.exact), marks = m && warp.marks?.(fit, m, ledge), at = (d) => { const x = face[0] + face[2] * d, z = face[1] + face[3] * d; return [x, fit.ground(x, z), z]; };
    // (how many of its moves fit what is ahead, of all, as its parkour method has them)
    const fits = !taking && `${rule.id} ${candidatesOf(rule, now).length}/${movesOf(rule.action, rule.pins).length}`;
    return { rule: rule.id, taking: !!taking, ...(fits && { fit: fits }), face: at(0), takeoff: marks && at(-marks.takeoff), landing: marks && at(marks.landing) };
  }
  const planOf = () => planned && lastNow && { path: pathAhead(), traversal: traversalAhead(lastNow) };
  // (of the rules a button asks for, the one whose situation found its thing nearest plays, as games offer the nearest
  // action first)
  const nearest = (rule, now) => {
    if (!rule.when(now)) return false;
    const far = (r) => r.found(now)?.distance ?? Infinity, rival = (r) => r !== rule && !r.holds && r.button === rule.button && r.when(now) && far(r) < far(rule);
    return !rule.button || !ruled.some(rival);
  };
  // (a character's own rules first, then an action a tap asks for, then the gait's own moves unless `gait` is false)
  function chooseMove(now, gait = true, air = false) {
    now.takeoff = takeoff(now);
    // (an aiming rule that found its situation but is not near enough yet keeps it from the aiming rules after it, so the
    // first rule that takes a face is the one that does)
    let aimed = false;
    const play = (rule) => {
      if ((aimed || now.away || (steer.cancel && now.stick < RELEASED && !rule.button)) && rule.aims && !rule.from) return null;
      const best = !rule.holds && nearest(rule, now) && bestOf(rule, now);
      if (!best) { aimed ||= rule.aims && !!rule.found?.(now); return null; }
      picked = pickedFrom(rule, now);
      return begin(best, rule.action === 'turn' ? now.turn : best.turn, rule.aims ? rule.found(now) ?? now.ledge : null, now.speed, rule, now);
    };
    // (in the air, only a landing takes over)
    for (const rule of ruled.filter((r) => !GAIT_RULES.includes(r) && (!air || r.from === 'air'))) { const m = play(rule); if (m) return m; }
    if (air) return null;
    const asked = now.asked && !now.seated && model.actions.find((a) => a.id === now.asked && a.moves.length);
    if (asked) return begin(asked.moves[0], asked.moves[0].turn, null, now.speed);
    for (const rule of gait ? GAIT_RULES : []) { const m = play(rule); if (m) return m; }
    return null;
  }
  // the gait's phase whose joints and contacts are nearest a pose (the one played now)
  const PHASES = 64, probe = new Float64Array(C);
  // (with the synthesis easing the upper body, matched against the gait at the latent point, what the ease moved taken out)
  function nearestPhase(pose = x) {
    let best = s.phase, least = Infinity;
    const gait = synthesis.eases === 'upper' ? here.coeffs.map((v, i) => v - easedBy[i]) : here.coeffs;
    for (let k = 0; k < PHASES; k++) {
      const phase = TAU * k / PHASES; synthesis.evaluate(model, gait, phase, probe);
      let d = 0; for (let c = JOINTS; c < C; c++) d += (probe[c] - pose[c]) ** 2;
      if (d < least) { least = d; best = phase; }
    }
    return best;
  }
  // the channels inertialization carries: those before the contacts, the hips' height in the world in the height's place
  const N = C - CONTACT_POINTS.length, carried = (channels, height) => Array.from(channels.subarray(0, N), (v, c) => (c === ROOT.height ? height : v));
  // inertialization (Bollo; Holden's springs): when what plays switches, the offset between the source carried on and
  // what plays now, and between their velocities, decays on a spring, so neither pose nor velocity jumps
  // (the gait's velocity is its own, from where it was `step` back on its phase: a gait re-phased or jumped never reads as a speed)
  const gaitAt = (phase, base) => { synthesis.evaluate(model, here.coeffs, phase, probe); probe[ROOT.forward] *= s.rate; probe[ROOT.side] *= s.rate; return carried(probe, base + probe[ROOT.height]); };
  function inertialize(switched, source, input, step, dt) {
    switched &&= !!s.inertia;
    const k = s.inertia ??= { source, halflife: transition.halflife, input: [...input], velocity: new Array(N).fill(0), base: s.base, offset: Array.from({ length: N }, () => [0, 0]) };
    if (switched) k.halflife = s.jumped ? JUMP / (travel.respond ?? 1) : transition.halflife;
    // (a jump's slower half-life eases the hips' speed alone: the pose lands as quickly as any switch, so a foot set down is on the ground)
    k.offset.forEach((xv, c) => springTo(xv, 0, c < ROOT.height ? k.halflife : transition.halflife, dt));
    const gait = switched && gaitAt(s.phase, s.base), before = gait && gaitAt(s.phase - step, k.base ?? s.base);
    for (let i = 0; i < N; i++) {
      const velocity = switched ? (gait[i] - before[i]) / dt : (input[i] - k.input[i]) / dt;
      if (switched) { k.offset[i][0] += k.input[i] + k.velocity[i] * dt - input[i]; k.offset[i][1] += k.velocity[i] - velocity; }
      k.velocity[i] = velocity; k.input[i] = input[i];
    }
    k.base = s.base; k.source = source;
    return k.offset;
  }
  // how planted a contact point is: its contact on its own range (a range too flat to tell is taken as it is); a foot as its
  // most planted point
  const pointContact = (p, ranges, channels = x) => { const lo = ranges[2 * p], hi = ranges[2 * p + 1], v = channels[contactOf(C, p)]; return hi >= ON && hi - lo >= 0.2 ? (v - lo) / (hi - lo) : v; };
  const footContact = (f, ranges) => Math.max(...FEET[f].map((p) => pointContact(p, ranges)));
  // the contact points' bones, their hips and ankles, the legs' lengths from hip to ankle, and how many joints up give way
  // to a lock
  const named = (n) => boneNamed(model.skeleton, n), side = (n) => (n.startsWith('Right') ? 'Right' : 'Left'), pointBones = CONTACT_POINTS.map(named);
  // (the ankles a stepped pivot pins, which the pose layers leave where it holds them)
  const pinnedAnkles = new Set(FEET.map(([a]) => pointBones[a]));
  const hipBones = CONTACT_POINTS.map((n) => named(`${side(n)}Hip`)), ankleBones = CONTACT_POINTS.map((n) => named(`${side(n)}Ankle`));
  const legs = ankleBones.map((b, p) => { let l = 0; for (let j = b; j !== hipBones[p]; j = model.skeleton.parents[j]) l += Math.hypot(...model.skeleton.rest[j]); return l; });
  const giving = CONTACT_POINTS.map((n) => (n.endsWith('Toe') ? 3 : 2));
  // how down the ground method reads a foot point where the motion places it, from its height and speed (0: not read)
  const lying = (p, at, dt, tread) => (grounding.down && s.motionAt ? grounding.down(p, at[1] - tread(at[0], at[2]), Math.hypot(at[0] - s.motionAt[p][0], at[2] - s.motionAt[p][2]) / dt) : 0);
  // the ground method's locks moved on a frame (`stance`: whether the body stands still, and idle; `tread`: the ground under a point) and the legs solved to
  // them: the held points
  // (on a flight, the height a foot point stands at on its tread, which the pose layers raise it to)
  const standsOn = (p, { treads, tread }) => treads && ((at) => tread(at[0], at[2]) + (CONTACT_POINTS[p].endsWith('Toe') ? grounding.toe : grounding.rest));
  // (on stairs at a run, as the ground method has it: a toe holds through push-off as its heel rises)
  const pushesOff = ({ stairs }) => stairs && !s.move && Math.hypot(...s.travel) > LINE.speed;
  // a foot point as the ground method reads it, in a pose's joints `at`: where it is, its hip, leg and foot
  const pointOf = (p, at, stance) => ({ at: at[pointBones[p]], stands: standsOn(p, stance), heel: pushesOff(stance), hip: at[hipBones[p]], leg: legs[p], foot: at[ankleBones[p]].map((v, k) => v - at[pointBones[p]][k]) });
  // how far a foot point lies over what the World has under it, past its rest: 0 touching a solid there, or in water:
  // under the surface of the water the body is in, however deep, or within WADE m of a surface over it
  const WADE = 2, gapOf = (p, at, world) => {
    const rest = CONTACT_POINTS[p].endsWith('Toe') ? grounding.toe : grounding.rest, over = at[1] - world.ground(at[0], at[2]) - rest;
    const borne = over <= 0 || (world.overlap?.(at, at, rest + grounding.near)?.depth ?? -1) > 0 || at[1] <= (waterAt()?.top ?? -Infinity) || !!world.markup?.(at, WADE).some((m) => m.tags.includes('water'));
    return borne ? 0 : over;
  };
  function lockFeet(ranges, dt, stance) {
    const pose = body.fk(x, body.position), points = CONTACT_POINTS.map((_, p) => ({
      ...pointOf(p, pose.at, stance), contact: Math.max(pointContact(p, ranges), lying(p, pose.at[pointBones[p]], dt, stance.tread)), shown: s.shown?.[p],
      gap: stance.world && grounding.onto !== 'motion' ? (at) => gapOf(p, at, stance.world) : null,
    }));
    s.motionAt = points.map((q) => [...q.at]);
    // (a stepped pivot sets the feet itself once one is down, a step it has begun finished)
    const stepping = steer.steps && (s.locks.some((l) => l?.pivotStep) || (s.pace !== null && s.locks.some((l) => l?.hold >= 1))); s.pinned = stepping;
    const pivot = stepping && { at: [s.position[0], s.position[2]], heading: body.heading, line: s.line, pace: s.pace ?? 0, stance: s.stance, ground: body.groundAt, dt };
    const held = (stepping ? steer.steps(s.locks, points, pivot) : grounding.hold(s.locks, points, dt, Math.exp(here.coeffs[0]), stance)).map(({ point, target, hold, lock }) => ({ point, bone: pointBones[point], target, hold, lock, weight: 1, reach: giving[point], stands: s.locks[point]?.spring ? 0 : s.locks[point]?.hold ?? 0 }));
    s.feetSet = !stepping || steer.settled(s.locks, points, pivot);
    // (a point the motion sets down where the World has nothing still holds the hips as the motion has them, though no lock holds it)
    s.refused = points.some((q, p) => q.gap && q.contact >= grounding.on && !(s.locks[p]?.hold >= 1) && q.gap(q.at) > grounding.near);
    if (!held.length) return held;
    if (grounding.solve === 'legs') { reachLegs(held, pose, stepping); liftOff(held, points, dt); }
    else {
      body.prior = model.covariance.at(s.latent);
      for (let i = 0; i < grounding.steps; i++) { const dx = body.solve(x, held, 0); body.prior.channels.forEach((c, k) => (x[c] += dx[k])); }
    }
    return held;
  }
  // each leg to its ankle's goal in closed form, then its foot turned toward its held toe from where the leg left it, as
  // firmly as it is held. A held toe carries the ankle as the foot holds it, and a held ankle is drawn from there to its
  // lock as firmly as it is held.
  const kneeBones = FEET.map(([a]) => named(CONTACT_POINTS[a].replace('Ankle', 'Knee')));
  // (`byFoot`: each knee bent over its held foot's toes rather than the heading, as a pivot turns the body over them)
  function reachLegs(held, pose, byFoot = false) {
    const goal = (p) => held.find((h) => h.bone === pointBones[p]), forward = [Math.sin(body.heading), 0, Math.cos(body.heading)];
    const over = (heel, toe) => { const d = [toe.lock[0] - heel.lock[0], 0, toe.lock[2] - heel.lock[2]], l = Math.hypot(d[0], d[2]); return l > 1e-6 ? d.map((v) => v / l) : forward; };
    FEET.forEach(([a, t], f) => {
      const heel = goal(a), toe = goal(t), free = toe ? toe.target.map((v, k) => v - pose.at[pointBones[t]][k] + pose.at[pointBones[a]][k]) : pose.at[pointBones[a]];
      const ankle = heel ? free.map((v, k) => v + (heel.lock[k] - v) * heel.hold) : toe && free;
      // (a held toe kept in its place as the heel lifts, as the ground method pivots: the ankle a foot's length from it)
      if (ankle && toe && grounding.pivot) {
        const along = ankle.map((v, k) => v - toe.target[k]), far = Math.hypot(...along), foot = Math.hypot(...pose.at[pointBones[a]].map((v, k) => v - pose.at[pointBones[t]][k]));
        if (far > 1e-6) ankle.forEach((v, k) => { ankle[k] = v + (toe.target[k] + along[k] * foot / far - v) * toe.hold; });
        // (and the heel raised about it as far as the leg needs to reach it, as a foot pushes off from its toe)
        if (grounding.rises) { const up = raised(ankle, toe.target, pose.at[hipBones[a]], foot, legs[a]); ankle.forEach((v, k) => { ankle[k] = v + (up[k] - v) * toe.hold; }); }
      }
      if (ankle) twoBone(x, model.skeleton.meanQ, pose, [hipBones[a], kneeBones[f], pointBones[a]], ankle, byFoot && heel && toe ? over(heel, toe) : forward, grounding.soft);
    });
    if (!FEET.some(([, t]) => goal(t))) return;
    const legsPosed = body.fk(x, body.position);
    FEET.forEach(([a, t]) => { const toe = goal(t), free = legsPosed.at[pointBones[t]]; if (toe) aim(x, model.skeleton.meanQ, legsPosed, pointBones[a], pointBones[t], free.map((v, k) => v + (toe.lock[k] - v) * toe.hold)); });
  }

  // a move's feet carried `by` m each (in FEET's order) along its `way` [ux, uz]: each leg reaches its ankle there, its foot
  // turned so its toe goes along too; once the move is done, handed back over the transition's halflife as the pose is, so
  // a foot no lock holds never snaps back
  function carryFeet(by, way, dt) {
    const was = s.feetCarried, fading = !way && was && transition.halflife;
    s.feetCarried = way ? { by, way } : fading ? { ...was, by: was.by.map((d) => d * 0.5 ** (dt / transition.halflife)) } : null;
    const carried = s.feetCarried?.by.map((d) => Math.abs(d) > 1e-4) ?? [];
    if (!carried.some(Boolean)) { s.feetCarried = null; return; }
    const [ux, uz] = s.feetCarried.way, moved = (p, f) => [p[0] + ux * s.feetCarried.by[f], p[1], p[2] + uz * s.feetCarried.by[f]];
    const pose = body.fk(x, body.position), forward = [Math.sin(body.heading), 0, Math.cos(body.heading)], toes = FEET.map(([, t], f) => moved(pose.at[pointBones[t]], f));
    FEET.forEach(([a], f) => { if (carried[f]) twoBone(x, model.skeleton.meanQ, pose, [hipBones[a], kneeBones[f], pointBones[a]], moved(pose.at[pointBones[a]], f), forward, grounding.soft); });
    const bent = body.fk(x, body.position);
    FEET.forEach(([a, t], f) => { if (carried[f]) aim(x, model.skeleton.meanQ, bent, pointBones[a], pointBones[t], toes[f]); });
  }

  // the ankle `at` a foot's length `foot` from the toe, turned about it toward the hip until a leg `leg` long reaches it (as
  // it is when it reaches, or the toe lies beyond any foot and leg)
  function raised(at, toe, hip, foot, leg) {
    const u = hip.map((v, k) => v - toe[k]), d = Math.hypot(...u);
    if (Math.hypot(...at.map((v, k) => v - hip[k])) <= leg || d >= leg + foot || d < 1e-6) return at;
    const a = (d * d + foot * foot - leg * leg) / (2 * d), r = Math.sqrt(Math.max(0, foot * foot - a * a)), w = at.map((v, k) => v - toe[k]);
    const on = w.reduce((sum, v, k) => sum + v * u[k], 0) / d, side = w.map((v, k) => v - on * u[k] / d), n = Math.hypot(...side) || 1;
    return toe.map((v, k) => v + a * u[k] / d + r * side[k] / n);
  }

  // a toe pushing off, its heel up, that the legs left more than LIFT from its hold lifts there, as the ground method
  // lets it, so it never drags
  function liftOff(held, points, dt) {
    if (!grounding.lift) return;
    const at = body.fk(x, body.position).at;
    for (const h of held) {
      const lock = s.locks[h.point], shown = at[h.bone];
      if (!points[h.point].heel || !CONTACT_POINTS[h.point].endsWith('Toe') || !(lock?.hold >= 1) || lock.spring || s.locks[h.point ^ 1]?.hold >= 1) continue;
      if (Math.hypot(shown[0] - h.target[0], shown[2] - h.target[2]) <= LIFT) continue;
      grounding.lift(lock, points[h.point], shown, dt);
      h.target = [...shown]; h.lock = h.target;
    }
  }

  // each foot's next footfall as the gait has it, while it swings in the gait: { at: [x, z] where its ankle comes down, t:
  // s until it does, hips: the hips' height that rests its lower point on the ground there } (null for a foot down, in a
  // move, or none within a period), the gait sampled ahead AHEAD times over its period at the cadence it plays, the
  // crossing of its contact found between samples, its root carried along its travel, as motion matching reads its future feet
  const AHEAD = 12, future = new Float64Array(C);
  const contactAt = (points, ranges, t, cadence) => { synthesis.evaluate(model, here.coeffs, s.phase + cadence * t, future); return Math.max(...points.map((p) => pointContact(p, ranges, future))); };
  function footfalls(ranges, cadence, ground) {
    if (s.move || cadence <= 0) return null;
    const period = TAU / cadence;
    return FEET.map((points) => {
      let was = Math.max(...points.map((p) => pointContact(p, ranges)));
      if (was >= ON) return null;
      for (let k = 1; k <= AHEAD; k++) {
        const t0 = period * (k - 1) / AHEAD, t1 = period * k / AHEAD, c = contactAt(points, ranges, t1, cadence);
        if (c < ON) { was = c; continue; }
        const t = t0 + (t1 - t0) * (ON - was) / (c - was);
        contactAt(points, ranges, t, cadence);
        const pose = body.fk(future, body.position).at, hip = pose[named('Hips')], moved = (q) => [q[0] + s.travel[0] * t, q[2] + s.travel[1] * t], at = moved(pose[pointBones[points[0]]]);
        const hips = Math.max(...points.map((p) => { const q = pose[pointBones[p]]; return ground(...moved(q)) + (CONTACT_POINTS[p].endsWith('Toe') ? grounding.toe : grounding.rest) + hip[1] - q[1]; }));
        return { at, t, hips };
      }
      return null;
    });
  }

  // the most the hips may rise with every fully held foot point still within its leg's reach, as the ground method judges
  // it, in a pose's joints `at` (none held: Infinity), never lower than the most they settle
  function reachable(at, stance) {
    let most = Infinity;
    s.locks.forEach((lock, p) => {
      if (!(lock?.hold >= 1) || lock.spring) return;
      const q = pointOf(p, at, stance), { from, far } = grounding.reachOf(lock.at, q), h = Math.hypot(from[0] - q.hip[0], from[2] - q.hip[2]);
      if (h < far) most = Math.min(most, from[1] - q.hip[1] + Math.sqrt(far * far - h * h));
    });
    return Math.max(-grounding.most, most);
  }

  // the cadence added on a run-up (rad/s) so the gait reaches the phase its move starts on as the body gets there
  const steering = (f, cadence) => {
    if (f?.phase == null) return 0;
    const most = f.stride * cadence; return Math.max(-most, Math.min(most, wrap(f.phase - s.phase - cadence * f.within) / Math.max(f.within, 1e-3)));
  };

  // walking to where a move plays, then turning to face as it does, as games line a character up to an interaction:
  // walked there or as near as the way allows (no nearer for SPOT.stall s), then turned or as far as it turns, it plays;
  // the stick calls it off
  function approach(intent, dt, ground) {
    const spot = s.move.spot, here = [s.position[0], s.position[2]], off = Math.abs(wrap(spot.heading - s.heading));
    // (around: along a route round what stands in the way, found once, its length left; straight there when nothing does)
    if (spot.route === undefined) { const way = spot.approach === 'around' ? routeAround(ground, here, spot.from, ground(...here)) : []; spot.route = way.length > 1 ? { points: [here, ...way], done: 0 } : null; }
    const { way: go, left: l } = spot.route ? pursue(spot.route, here) : straightTo(here, spot.from);
    if (Math.hypot(...(intent.velocity ?? [0, 0])) > SPOT.off) { s.move = null; return intent; }
    const [key, left] = spot.walked ? ['turned', off] : ['best', l];
    if (left < (spot[key] ?? Infinity) - 0.02) Object.assign(spot, { [key]: left, since: 0 }); else spot.since += dt;
    // (walked there, or held up: stalled, or stopped short a moment once on its way)
    spot.first ??= l;
    if (!spot.walked && (l < SPOT.near || spot.since > SPOT.stall || (spot.since > SPOT.held && spot.first - l > SPOT.near && Math.hypot(...s.travel) < STILL))) Object.assign(spot, { walked: true, since: 0, about: off > Math.PI / 2 });
    // (turned toward its heading no more than its lead ahead of where it faces, so the turn eases in, an about-turn
    // quicker; about to face back, the way it already turns)
    const lead = spot.about ? SPOT.pivot : SPOT.lead, way = wrap(spot.heading - s.heading);
    const facing = s.heading + Math.max(-lead, Math.min(lead, Math.abs(way) > Math.PI - 0.3 && s.turnRate * way < 0 ? way + Math.sign(s.turnRate) * 2 * Math.PI : way));
    if (spot.walked && (off < SPOT.facing || spot.since > SPOT.stall)) spot.there = true;
    if (spot.walked) return { ...intent, velocity: [0, 0], facing };
    const velocity = go.map((v) => v * Math.max(SPOT.least, Math.min(SPOT.speed, 2 * l)));
    // (facing the way to it, so the walk keeps to its line, turned toward its heading over the last SPOT.turn m: a spot
    // near is stepped to facing its heading, as into a seat between tables; turning more than a quarter, the way its
    // heading lies, so the body never turns past it the long way round)
    const along = Math.atan2(go[0], go[1]), aim = along + wrap(spot.heading - along) * smooth(1 - l / SPOT.turn), turn = wrap(aim - s.heading);
    // (kept inside a half turn, which the facing is read as)
    const side = wrap(spot.heading - s.heading), round = Math.abs(turn) > Math.PI / 2 && turn * side < 0 ? Math.sign(side) * HALF : turn;
    return { ...intent, velocity, facing: s.heading + round };
  }
  // the share of what is left of a move's line-up taken this frame: the rest of a smooth schedule, so the hips never
  // jump; over the lead-in to where the move starts, its own travel free after, or (keep) over the lead-in and half
  // the flight to where it ends, and kept there (a seat)
  const lineUpShare = (m, t, advance, keep) => {
    const span = keep ? m.lead + m.flight / 2 : m.lead, u = (v) => smooth(v / span), done = u(t);
    return done < 1 ? (u(t + advance) - done) / (1 - done) : keep ? 1 : 0;
  };
  // the gait's ask eased down by what of its travel a wall, an edge or a rise held back this frame (`lost`: m forward and
  // sideways in the heading's frame), over HELD s, so the legs never cycle faster than the body goes
  const heldBack = (lost, dt) => lost.forEach((m, k) => {
    if (m * s.control[k] > 0) s.control[k] -= Math.sign(s.control[k]) * Math.min(Math.abs(m / dt), Math.abs(s.control[k])) * Math.min(1, dt / HELD);
  });
  // the item held, as situations see it
  const thingOf = (name) => name && { name, ...s.things[name], type: items[s.things[name].item] };
  // what a rule's layers aim at: what its situation found, live (an item where it is now), with where its move plays
  // and how far the move is, while its move plays or it holds
  // (a rule let go of: its layers fade out aiming where they last aimed, carried with the body)
  const withBody = ({ found, at }) => { const by = s.position.map((v, k) => v - (at[k] ?? v)); return { ...found, ...(found.targets && { targets: Object.fromEntries(Object.entries(found.targets).map(([k, p]) => [k, p.map((v, i) => v + by[i])])) }) }; };
  // (what a layer's rule aims at, and the move it plays; none for a layer no rule holds)
  const NO_AIM = { found: undefined, playing: undefined };
  function aimOf(rule) {
    const held = s.holding.find((r) => r.id === rule), playing = s.move?.rule === rule && s.move, left = !playing && !held && s.left[rule];
    const found = playing ? playing.found : held?.found ?? (left && withBody(left));
    if (!found) return NO_AIM;
    // (an item taken, by a node from the hand, is aimed at no more: its reaches ease off)
    const thing = found.thing && !s.things[found.thing.name]?.taken && (found.thing.name === s.carrying ? thingOf(s.carrying) : { ...found.thing, ...s.things[found.thing.name] });
    const m = playing && moveByAtom.get(playing.atom);
    return { found: { ...found, ...playing?.spot, ...(found.thing && { thing: thing || null }) }, playing: m && { t: playing.t, lead: m.lead, flight: m.flight, duration: m.duration, lowered: loweredOf(model, m)(playing.t) } };
  }

  // the body drawn onto a held rule's line (along it) or point on a critically damped spring of half-life `ease` s, and
  // turned to its heading
  function guideBody({ at, along = [0, 0], heading, ease = GUIDE_EASE }, dt) {
    const off = [at[0] - s.position[0], at[1] - s.position[2]], on = off[0] * along[0] + off[1] * along[1];
    [0, 1].forEach((k) => { const xv = [off[k] - on * along[k], s.pull[k]]; springTo(xv, 0, ease, dt); s.position[2 * k] += off[k] - on * along[k] - xv[0]; s.pull[k] = xv[1]; });
    if (heading != null) s.heading += wrap(heading - s.heading) * (1 - Math.exp(-dt / ease));
  }

  // the stick fitted to the world by the steer method: the velocity and facing travel is asked, the way ahead is looked
  // for along, and whether the body turns on the spot
  function fitStick(intent, ground, world, dt) {
    s.stickWay = intent.velocity ?? [0, 0]; s.stick = Math.hypot(...s.stickWay);
    const style = intent.style ?? {}, [px, , pz] = s.position, under = ground(px, pz), riseAlong = (h) => (d) => ground(px + Math.sin(h) * d, pz + Math.cos(h) * d) - under;
    const out = steer.ask({ at: [px, pz], heading: s.heading, speed: Math.hypot(...s.travel), travel: s.travel, dt, velocity: intent.velocity ?? [0, 0], facing: intent.facing ?? null, floor: s.base ?? under, ground, world, brake: travel.brake ?? BRAKE, moving: !!s.move, line: s.holding.find((r) => r.guide?.along)?.guide.along ?? null, held: s.holding.some((r) => r.keeps || r.hangs), style, settled: s.feetSet ?? true,
      faceAlong: (way, far) => faceAhead(ground, far, way), takes: (face) => ruled.some((r) => r.aims && r.fits(face, { style, climbable, rise: riseAlong(face.way) })) });
    s.look = out.look; s.away = out.away; s.narrow = out.narrow; s.guarded = out.guarded; s.spin = out.spin ?? null; s.along = out.along ?? null; s.pace = out.pace ?? null; s.stance = out.stance ?? null; s.line = out.along ?? s.line; s.teeter = out.teeter ?? null; s.brace = out.brace ?? null;
    return out.velocity === intent.velocity && out.facing === (intent.facing ?? null) ? intent : { ...intent, velocity: out.velocity, ...(out.facing != null && { facing: out.facing }) };
  }

  // standing (eased in as the gait at the latent point slows and the body stops turning, whatever the cycles there turn): the synthesis's standing cycles mixed in over the
  // coefficients, the next crossfaded in over a loop once one has looped as often as the synthesis asks
  function standIn(dt, rate) {
    const c = here.coeffs, wanted = (1 - smooth(Math.hypot(c[1 + ROOT.forward], c[1 + ROOT.side]) / standSpeed)) * (1 - smooth(Math.abs(rate) / STAND.turn));
    s.stand += (wanted - s.stand) * (1 - Math.exp(-dt / STAND.ease));
    if (!idles.length || s.stand < 1e-4) return;
    const { stride, coeffs, ranges } = model.cycles, i = s.idle, fade = i.next === null ? 0 : smooth(i.t);
    const shares = [[idles[i.at], s.stand * (1 - fade)], ...(i.next === null ? [] : [[idles[i.next], s.stand * fade]])];
    for (let k = 0; k < stride; k++) here.coeffs[k] *= 1 - s.stand;
    for (let k = 0; k < CONTACT_RANGES; k++) here.ranges[k] *= 1 - s.stand;
    for (const [j, w] of shares) {
      for (let k = 0; k < stride; k++) here.coeffs[k] += w * coeffs[j * stride + k];
      for (let k = 0; k < CONTACT_RANGES; k++) here.ranges[k] += w * ranges[j * CONTACT_RANGES + k];
    }
  }
  // the synthesis's tracks, and its swimmer where the travel method swims
  const { swimmer, tracks } = tracksFor(model, synthesis, travel, mass);
  function followTrack(dt) {
    if (!tracks) return;
    const k = (s.track ??= tracks.start()), [forward, side, turn] = s.asking;
    tracks.follow(k, swimmer ? swimmer.choosing(s.ask, tracks, k, s.sea, s.phase, s.heading) : { speed: Math.hypot(forward, side), off: Math.atan2(side, forward), turn }, here, dt, !!swimmer);
  }
  // the coefficients eased toward those at the latent point over the synthesis's `ease`, each on a critically damped spring,
  // the root's mean travel and turn (and with `stride` the cycle's period) over its `pace` (at once without one)
  const eased = [0, 0], easedBy = new Float64Array(model.cycles.stride), travelling = new Set([ROOT.forward, ROOT.side, ROOT.turn].map((c) => 1 + c).concat(synthesis.stride ? [0] : []));
  // (each coefficient's channel: its mean's, or its basis term's; with `eases` upper, only the turns of the bones above the hips ease)
  const channelOf = (i) => (i <= C ? i - 1 : model.terms[Math.floor((i - 1 - C) / 2)][1]), upper = (i) => i > 0 && channelOf(i) >= JOINTS && channelOf(i) < N && !lowerBones.has(boneOfChannel(channelOf(i)));
  const easing = (i) => (travelling.has(i) ? synthesis.pace : synthesis.eases === 'upper' && !upper(i) ? 0 : synthesis.ease);
  function easeCoefficients(dt) {
    if (!synthesis.ease) return;
    const k = (s.coeffs ??= { at: Array.from(here.coeffs), v: new Array(here.coeffs.length).fill(0) });
    for (let i = 0; i < here.coeffs.length; i++) {
      const halflife = easing(i);
      if (!halflife) { k.at[i] = here.coeffs[i]; k.v[i] = 0; continue; }
      eased[0] = k.at[i]; eased[1] = k.v[i]; springTo(eased, here.coeffs[i], halflife, dt);
      easedBy[i] = eased[0] - here.coeffs[i]; k.at[i] = here.coeffs[i] = eased[0]; k.v[i] = eased[1];
    }
  }
  // whether the stick sets the body off from standing, or pushes it again as it slows to a stand, with no recorded start
  // to play: the gait at the latent point too slow to step while the stick asks a walk or more
  const startRule = GAIT_RULES.find((r) => r.action === 'start');
  function startsStanding(asked, now) {
    const free = !s.move || s.move.action === 'stop', still = Math.hypot(...speedAt(s.latent).slice(0, 2)) < standSpeed;
    return free && still && !!s.inertia && !s.holding.length && Math.hypot(...asked) > START.asked && !(startRule.when(now) && movesOf('start').length);
  }
  // the latent point jumped to the walk asked, at rest there, the switch inertialized
  function jumpTo(target) {
    s.latent = Array.from(target); s.velocity.fill(0);
    s.stand = 0; s.coeffs = null; s.jumped = true;
  }
  // the synthesis's idle Clip played as far as the body stands (`upright`, eased after the stand, so a start that drops it
  // at once never snaps the pose): its bones and its hips' height over the channels, on its own clock, which starts again
  // each time the body comes to a stand
  const idling = new WeakMap();
  function standInClip(dt) {
    springTo(s.upright ??= [s.stand, 0], s.stand, STAND.ease, dt);
    const p = synthesis.clip && poseFrame.clips.get(synthesis.clip), k = p?.layout.kinds.get('body'), w = Math.max(0, Math.min(1, s.upright[0]));
    s.idleClock = !k || w < 1e-4 ? 0 : (s.idleClock ?? 0) + dt;
    if (!s.idleClock) return;
    const own = idling.get(p) ?? idling.set(p, { acc: p.accumulator(), base: identityOf(k), out: new Float64Array(k.size), root: k.at[k.parts.indexOf('root')],
      bones: k.parts.flatMap((name, o) => { const b = model.skeleton.names.indexOf(name); return b >= 0 && k.types[o].size === 4 ? [[b, k.at[o]]] : []; }) }).get(p);
    p.evaluate(s.idleClock % p.length, own.acc); p.poseOver(own.acc, 'body', own.base, own.out);
    for (const [b, o] of own.bones) {
      const v = qlog(qmul(qconj(model.skeleton.meanQ[b]), own.out.subarray(o, o + 4))), r = rotationOf(b);
      for (let e = 0; e < 3; e++) x[r + e] += (v[e] - x[r + e]) * w;
    }
    if (own.root !== undefined) x[ROOT.height] += (own.out[own.root + 1] - x[ROOT.height]) * w;
  }
  // a standing cycle's loops counted (`loops` of the gait's cycle played): once it has looped enough, the next fades in
  function loopIdle(loops) {
    const i = s.idle; if (idles.length < 2) return;
    i.t += loops;
    if (i.next !== null && i.t >= 1) Object.assign(i, { at: i.next, next: null, t: 0 });
    else if (i.next === null && i.t >= synthesis.idle) { i.seed = (i.seed * 16807) % 2147483647; Object.assign(i, { next: (i.at + 1 + i.seed % (idles.length - 1)) % idles.length, t: 0 }); }
  }

  // a step, profiled: the World's queries timed as World
  // (and the ground sensed: contracts.js sensedGround, kept across steps)
  // (FORGET: s on a load moves its sensed ground's clock, past any height's life)
  const FORGET = 1;
  let lived = 0;
  // (askedWorld: the World as the last update was given it, which a prompt's offers ask, never the step's sensed ground)
  let worlds = new WeakMap(), askedWorld = null, felt = [];
  const worldOf = (w) => { if (!w) return w; if (!worlds.has(w)) { const asked = profiling ? prof.each('world queries', 'world', w) : w; const sense = sensedGround(asked.ground, () => lived, () => w.still ?? 0); sense.feel(felt); worlds.set(w, { ...asked, ground: sense.at, sense }); } return worlds.get(w); };
  // profiling on or off: the stages, layers, rules and World timed or as they are
  function profile(on) {
    if (on === profiling) return;
    profiling = on; prof.enable(on); worlds = new WeakMap();
    for (const stage of FRAME_STAGES) swap[stage](timedStage(stage, methods[stage]));
    timedStack(stack); ruled = [...timedRules(own), ...GAIT_RULES];
  }
  function profiledUpdate(dt, input = {}) { lived += dt; askedWorld = input.world ?? null; prof.begin(); try { return update(dt, { ...input, world: worldOf(askedWorld) }); } finally { prof.end(); } }

  // afloat, an Intent as the swimmer is asked it, and as the rest of the step reads it: a velocity across
  const laid = (channels) => (s.sea ? swimmer.lying(s.sea, channels, body.heading, body.bank ?? 0) : channels);
  function askedAfloat(intent, dt) {
    const [vx, vz] = intent.velocity ?? [0, 0], pushed = Math.hypot(vx, vz), [ex, , ez] = intent.camera?.dir ?? [Math.sin(s.heading), 0, Math.cos(s.heading)], level = Math.hypot(ex, ez) || 1;
    poseFrame.going = pushed > 0.1 ? [vx / pushed, 0, vz / pushed] : [ex / level, 0, ez / level];
    if (!swimmer || !s.afloat) { s.ask = null; s.asker = {}; return intent; }
    if (s.sea) s.sea.near = swimmer.nears(s.sea, waterAt());
    const { ask, velocity } = swimmer.asked(s.asker, intent, dt, { heading: s.heading, q: s.sea?.q ?? null, off: s.sea?.off ?? 0, moving: s.sea?.velocity ?? null, under: s.position[1] === null ? Infinity : (waterAt()?.top ?? Infinity) - s.position[1], run: RUN * gaitScale(model) }); s.ask = ask; poseFrame.going = ask.going;
    return { ...intent, velocity };
  }

  function update(dt, { intent = {}, world: worldAsked } = {}) {
    const world = worldAsked && frameWorld(worldAsked);
    // (a seek the input asks of the layers that play the Clip editor's Clip: its time from this frame on)
    poseFrame.seek = intent.seek ?? null; rootMoved = false;
    // (the values its player asks that its layers read by name, an aim, a draw, with its nodes' outputs added this frame;
    // a node reading one that runs after it reads it as it was the step before)
    poseFrame.inputs = { ...s.fed, ...intent.inputs };
    // (what its nodes read: the clock, the actions held, the player's view; a facing a node asked last frame)
    s.clock = (s.clock ?? 0) + dt; actionsStep(s.actions ??= {}, intent.actions, dt); claimSlots(dt);
    Object.assign(poseFrame, { world, time: { dt, t: s.clock, scale: scaleTime }, timeScale: 1, view: intent.camera ?? null, props: [], prompts: {}, hud: {}, hidden: [], camera: null });
    if (s.faced != null) { intent = { ...intent, facing: s.faced }; s.faced = null; }
    // (the view the input asks, Isolate and the Viewer: view state, never the Character's)
    // (and the kinds the view mutes, as the Clip preview's Corrections off does)
    const view = intent.view ?? NO_VIEW, isolated = isolatedBy(view.isolate), muted = new Set(view.mute), kindOf = muted.size ? new Map(stack.ops.map((op) => [op.key, op.kind])) : null;
    const kept = muted.size ? (key) => isolated(key) && !muted.has(kindOf.get(key)) : isolated;
    s.view ??= freshView(); seen = false; lookAt(view.see);
    // (Reset State: the nodes asked start their state afresh this step)
    if (view.reset?.length) { const reset = isolatedBy(view.reset); stack.keys.forEach((key, i) => reset(key) && resetState(s.memory[i])); }
    if (s.move?.spot?.from && !s.move.spot.there) intent = approach(intent, dt, groundOf(world));
    intent = fitStick(intent, groundOf(world), world, dt); planned = intent;
    intent = askedAfloat(intent, dt);
    const events = [], ground = fit.ground = groundOf(world), [vx, vz] = capped(intent.velocity ?? [0, 0], s.fastest), askedSpeed = Math.hypot(vx, vz); s.fastest = null;
    const facing = intent.facing ?? (askedSpeed > 0.1 ? Math.atan2(vx, vz) : s.heading), turn = wrap(facing - s.heading);
    // the heading: a critically damped spring toward the facing
    // (a pivot on a narrow top turns on its own spring, as quick as a step turn)
    let rate = turnedBy(s.spin ?? turning, s.turnRate, turn, Math.hypot(...s.travel), dt);
    // the latent point: toward the locomotion that carries the body as asked (in the heading frame, paced by the travel
    // method), styles added; the ask is biased by what the gait there would still miss of it, so the gait settles at it
    // (facing the way it goes: a curve asked with no facing of its own is run facing along it, slowed by the turn left)
    const h = s.heading, ask = s.control, speed = Math.hypot(...s.travel), brake = travel.brake ?? BRAKE, faces = travel.curve === 'face' && intent.facing == null;
    const asked = faces ? [askedSpeed * (1 + Math.cos(turn)) / 2, 0] : [vx * Math.sin(h) + vz * Math.cos(h), vx * Math.cos(h) - vz * Math.sin(h)];
    // (a face ahead no rule takes in the styles asked: the body brakes to stand before it, as runners do; a route
    // walked to a spot keeps its own clearance)
    const look = s.look ?? h, riseAlong = (way) => (d) => ground(s.position[0] + Math.sin(way) * d, s.position[2] + Math.cos(way) * d) - ground(s.position[0], s.position[2]), rise = riseAlong(look), style = intent.style ?? {};
    const face = Math.max(askedSpeed, s.stick) > 0.5 || speed > 0.5 || intent.action ? faceAhead(ground, Math.max(LEDGE.far + 2 * speed * LEDGE.lead, speed ** 2 / (2 * brake) + RADIUS + LEDGE.room) + LEDGE.step, look) : null;
    // (in the air the body cannot brake: it goes on over what its feet clear)
    const airborne = !!s.flight.air && !s.move;
    const wall = face && !airborne && !(s.move?.spot?.route && !s.move.spot.there) && !ruled.some((r) => r.aims && r.fits(face, { style, climbable, rise })) ? face.distance - RADIUS - LEDGE.room : Infinity;
    if (wall <= speed ** 2 / (2 * brake) + speed * LEDGE.lag) asked[0] = Math.min(asked[0], 0);
    // (a move committed to whose start lies ahead: run up to it at the pace it asks)
    if (s.move?.approach != null) [asked[0], asked[1]] = [s.move.approach, 0];
    // (a kept hold is driven by the stick: the gait stands)
    if (s.holding.some((h) => h.keeps)) [asked[0], asked[1]] = [0, 0];
    const jumps = travel.starts === 'jump' && startsStanding(asked, { narrow: s.narrow, speed, askedSpeed, turn, room: wall, style });
    if (jumps) { const walk = START.asked / Math.hypot(...asked); asked.forEach((v, i) => (ask[i] = v * walk)); }
    travel.pace(ask, asked, dt);
    // (a track carries its own travel: it is chosen by the ask itself, not by what a blend is asked so as to deliver it)
    s.asking = [...asked, rate]; targetFor(walking, [ask[0] + s.bias[0], ask[1] + s.bias[1], s.asking[2] + s.turnBias], target);
    const there = speedAt(target), biased = (bias, want, got) => (Math.abs(want - got) > BIAS.near ? Math.max(-BIAS.most, Math.min(BIAS.most, bias + (want - got) * Math.min(1, dt / BIAS.time))) : bias);
    // (facing along a curve, the gait's own sideslip in it is left as the data has it)
    const slips = faces && Math.abs(rate) > BIAS.turning;
    s.bias[0] = biased(s.bias[0], ask[0], there[0]); s.bias[1] = slips ? s.bias[1] * Math.exp(-dt / BIAS.time) : biased(s.bias[1], ask[1], there[1]);
    // (the travel method meeting the turn: asked past the heading's turn rate until the gait there turns as fast, while it turns)
    s.turnBias = travel.turn === 'met' && Math.abs(rate) > BIAS.turning ? biased(s.turnBias, rate, there[2]) : s.turnBias * Math.exp(-dt / BIAS.time);
    for (const [id, amount] of Object.entries(intent.style ?? {})) { const d = styles.get(id)?.direction ?? model.styles.get(id); if (d) for (let i = 0; i < dims; i++) target[i] += amount * d[i]; }
    for (let i = 0; i < dims; i++) target[i] += s.steer[i];
    if (jumps) jumpTo(target);
    travel.step(s.latent, s.velocity, target, dt);

    // the coefficients there, the coefficient layers over them, the ground's grade, then the channels at the phase
    steps = tracing ? [] : null; coefficientSteps = steps && []; noted = 0;
    synthesis.blend(model, s.latent, here); followTrack(dt); standIn(dt, rate); easeCoefficients(dt);
    if (jumps) s.phase = nearestPhase();
    peekCoefficients('synthesis'); noteCoefficients('synthesis');
    stack.blend(s.layers, dt, ruleOn, kept);
    easeView(view, kept, dt);
    Object.assign(coefficientFrame, { styles, latent: s.latent, dt });
    steered.fill(0); effects.clear(); measureFrom(here.coeffs);
    stack.coefficients(here.coeffs, s.layers, s.memory, coefficientFrame, { after: (key) => { peekCoefficients(key); noteCoefficients(key); measure(key, here.coeffs); } }); s.steer = Array.from(steered);
    const grade = model.slope ? slopeOf(gradeAt(ground, h), dt) : 0;
    if (grade) model.slope.channels.forEach((c, k) => (here.coeffs[1 + c] += model.slope.b[k] * grade));
    // a move, when a rule calls for one, its clock and root as the warp method fits them to the world once the body has run
    // up to its start
    const newly = intent.action && intent.action !== s.asked ? intent.action : null; s.asked = intent.action ?? null;
    // (a tap is kept for BUFFER s while a move plays, as games buffer the next input)
    s.tap = newly ? { action: newly, left: BUFFER, offer: intent.offer ?? null } : s.tap && s.tap.left > dt ? { ...s.tap, left: s.tap.left - dt } : null;
    // (rules with no action hold while their situation does; a held move gives way to a rule that plays from it)
    const base = s.base ?? ground(s.position[0], s.position[2]), held = { ...intent.style, ...(intent.action && { [intent.action]: 1 }) };
    const now = { speed, askedSpeed, turn, backward: asked[0] < -BACKWARD, asked: s.tap?.action ?? null, held, enters, highest, topOf, climbable, drift, ledge: face, rise, riseAlong, room: wall,
      world, at: [s.position[0], s.position[1] ?? base, s.position[2]], heading: h, look, away: s.away, narrow: s.narrow, guarded: s.guarded, stick: s.stick, style, reach: intent.reach ?? Infinity, base, model, seated: s.move?.held ? s.move : null, carrying: thingOf(s.carrying), things: s.things, catalog: items,
      dt, clock: s.clock, move: s.move?.action ?? null, holding: Object.fromEntries(s.holding.map((r) => [r.id, r.found])), falling: fallingOf(ground), fallOf, landingOf };
    now.offer = s.tap?.offer ?? null; lastNow = now;
    const was = s.holding;
    s.holding = ruled.filter((r) => r.holds && r.when(now)).map((r) => ({ id: r.id, found: r.found(now), floor: r.floor(now), guide: r.guide(now), hangs: r.hangs, keeps: r.keeps, doing: r.doing }));
    // (a kept hold commits as it starts and lands as it lets go, as a move does; the press that lets go is its own)
    for (const h of s.holding) s.left[h.id] = { found: h.found, at: [...s.position] };
    const keptNow = (h) => h.keeps && s.holding.some((k) => k.id === h.id), keptBefore = (h) => h.keeps && was.some((k) => k.id === h.id);
    for (const h of s.holding.filter((k) => k.keeps && !keptBefore(k))) events.push({ kind: 'commit', at: [...s.position], action: h.doing, rule: h.id });
    for (const h of was.filter((k) => k.keeps && !keptNow(k))) { events.push({ kind: 'land', at: [...s.position], action: h.doing, rule: h.id }); s.tap = null; now.asked = null; }
    // (and a node's, asked the frame before, as water carries a swimmer)
    s.floor = s.holding.reduce((f, r) => (r.floor === null ? f : Math.max(f ?? -Infinity, r.floor)), s.floorAsked ?? null); s.floorAsked = null; s.afloat = !!s.floatAsked; s.floatAsked = false;
    // (and a start or stop, the gait's own, gives way to any other move a rule or a tap asks for; a move that has landed
    // gives way to a tap, or to any rule's once on top, feet down, when the transition chains them, unless it
    // holds: a sit gives way once it is held, to what starts from the seat)
    const landed = (move) => { const m = moveByAtom.get(move.atom); return move.t >= m.lead + m.flight; };
    // (the ground under the body, over the floor or the top its move ends on)
    const overEnd = ({ base, ledge }) => ground(s.position[0], s.position[2]) - base - (ledge?.height ?? 0);
    const onTop = (move) => s.clearance <= LANDED && overEnd(move) > -STEP;
    // (a move not yet taken off gives way to the stick turned far from where it goes, as the steer method allows; a leap
    // only while the body can still stop before its lip, so it never runs on into the gap)
    // (and, landed on nothing higher and standing on what it landed on, its hands off any top it rose onto, to the stick or a
    // route's plan turned as far, as the steer method allows)
    const called = s.move && moveByAtom.get(s.move.atom), stickWay = Math.atan2(...(s.stickWay ?? [0, 0])), off = called && s.stick > 0.5 ? Math.abs(wrap(stickWay - s.move.toward)) : 0;
    const released = (move, m) => move.t >= Math.max(0, ...marksOf(model, m).grips.flat().map(([, to]) => to));
    const standsOn = called && landed(s.move) && (called.rise > RISING ? onTop(s.move) && released(s.move, called) : Math.abs(overEnd(s.move)) < STEP);
    // (and, as the steer method allows, to the stick let go, a move the stick asked for, or the style its rule plays in let
    // go, while the body can still stop before its face)
    const its = called && ruled.find((r) => r.id === s.move.rule), unstyled = its?.block?.style && !((intent.style?.[its.block.style] ?? 0) > 0.5);
    const letGo = called && steer.cancel && ((s.stick < RELEASED && !its?.button) || unstyled) && !(s.move.face && fit.ahead(s.move.face) - RADIUS < speed ** 2 / (2 * brake));
    // (a move from a hang is committed: the hands hold, there is nothing to stop on)
    const early = (steer.calloff && off > steer.calloff || letGo) && s.move.t < called.lead && !startsHanging(called) && !(s.move.ledge?.width != null && fit.ahead(s.move.face) < speed ** 2 / (2 * brake)), late = steer.tail && off > steer.tail && called.rise <= RISING && standsOn;
    // (and, standing on what it landed on, its recovery to the stick held, once it carries the body slower along it than asked;
    // a route's plan, committed while a move plays, lets it play out, as the transition method allows)
    const alongStick = s.stick > 0.5 ? (s.travel[0] * s.stickWay[0] + s.travel[1] * s.stickWay[1]) / s.stick : Infinity;
    const recovers = transition.exit != null && standsOn && s.move.t >= called.lead + called.flight + transition.exit && alongStick < RECOVERED * askedSpeed && !intent.routed;
    // (a gait turn gives way to the gait once the body faces the stick: the stick wins)
    const turned = called?.kind === 'turn' && s.stick > 0.5 && Math.abs(wrap(stickWay - s.heading)) < TURNED;
    // (and a gait stop to the stick pushed again: the run picks up from where the stop has got to; a start to the stick let
    // go: the gait eases to a stand from where the start has got to, a shuffle or a step for a touch of the stick)
    const restarts = called?.kind === 'stop' && s.stick > START.asked, eased = called?.kind === 'start' && s.stick < RELEASED;
    // (and a move landed and run off what it landed on to the gait, which falls from there)
    const ranOff = called && called.rise <= RISING && landed(s.move) && overEnd(s.move) < -STEP;
    if (called && !s.move.held && !s.move.spot && (turned || restarts || eased || ranOff || (!GAIT_RULES.some((r) => r.action === s.move.action) && (early || late || recovers)))) {
      if (transition.match && (late || recovers || letGo || restarts || eased)) s.phase = nearestPhase();
      s.move = null;
    }
    const yields = !s.move || s.move.held || ['start', 'stop'].includes(s.move.action) || (!!s.tap && landed(s.move)) || (transition.chain && !s.move.hold && landed(s.move) && onTop(s.move));
    // (and a move flying past its top, as a fall, or a body falling with none, to a landing joined in the air, which takes
    // the whole fall over: nothing of the flight stays on top of it)
    const lands = s.move ? !yields && now.falling && !s.move.ball && !s.move.held : s.falling;
    if ((yields || lands) && !s.holding.some((h) => h.keeps)) { const next = chooseMove(now, !s.move, lands); if (next) { s.move = next; s.tap = null; if (next.ball) Object.assign(s.flight, { y: s.position[1], v: -next.ball.v, air: null, offset: [0, 0] }); } }
    // (a move the body still runs up to switched for one of its rule's that starts where it is and fits its pace better)
    else if (warp.runup === 'switched' && s.move?.approach != null) {
      const rule = ruled.find((r) => r.id === s.move.rule), found = rule?.aims && rule.when(now) && rule.found(now), was = moveByAtom.get(s.move.atom);
      const startable = (m) => m !== was && warp.startsAt(fit, m, now.speed, found) >= found.distance;
      const best = found && select.rank([was, ...candidatesOf(rule, now).filter(startable)], contextOf(rule, now), was).find((c) => !c.rejected)?.move;
      if (best && best !== was) s.move = begin(best, best.turn, found, now.speed, rule, now);
    }
    const approaching = !!s.move?.spot?.from && !s.move.spot.there, atSpot = !!s.move?.spot && !s.move.spot.grounded && !approaching;
    const fitted = s.move && fallPaced(warp.step(fit, moveByAtom.get(s.move.atom), s.move, dt), dt), playing = fitted && !fitted.waiting && !approaching, carriedWay = playing && fitted.feet && s.move.face?.slice(2);
    // (the gait played faster or slower, stride for stride, to keep the paced speed, as the travel method allows; on a run-up
    // its cadence steered so the move starts on the phase nearest its first pose, as runners adjust their stride)
    const gaitSpeed = Math.hypot(here.coeffs[1 + ROOT.forward], here.coeffs[1 + ROOT.side]), swims = swimmer && s.afloat && s.ask, reached = swims ? tracks.speed(s.track) : gaitSpeed;
    const rateWanted = swims && !swims.way ? swims.tempo : travel.warp && (swims || gaitSpeed > standSpeed) ? Math.max(1 - travel.warp, Math.min(1 + travel.warp, (swims ? swims.speed : Math.hypot(...ask)) / Math.max(reached, 1e-3))) : 1;
    s.rate += (rateWanted - s.rate) * (1 - Math.exp(-dt / WARP_EASE));
    gained(s, gaitSpeed, dt, s.move ? Infinity : GAIN.most * (travel.respond ?? 1));
    const cadence = TAU * s.rate / Math.exp(here.coeffs[0]);
    s.phase = (s.phase + (cadence + steering(fitted, cadence)) * dt) % TAU; loopIdle(cadence * dt / TAU); if (tracks) tracks.loop(s.track, cadence * dt / TAU, here.coeffs[0]);
    synthesis.evaluate(model, here.coeffs, s.phase, x); standInClip(dt);
    x[ROOT.forward] *= s.rate; x[ROOT.side] *= s.rate;
    // (what the stride adds to the gait's steady travel: braked as a foot lands, driven on as it pushes off, over the foot that stands)
    const surges = [ROOT.forward, ROOT.side].map((c) => x[c] - here.coeffs[1 + c] * s.rate);
    if (s.view.rest) toRest(x, smooth(s.view.rest));
    for (const { coeffs, ...about } of coefficientSteps ?? []) {
      const c = synthesis.evaluate(model, coeffs, s.phase, new Float64Array(C)); c[ROOT.forward] *= s.rate; c[ROOT.side] *= s.rate;
      steps.push({ ...about, channels: c });
    }
    note('slope', { grade });
    const ranges = Float64Array.from(here.ranges), gaitHeight = x[ROOT.height];
    s.base ??= ground(s.position[0], s.position[2]);
    // (set going over the ground, it goes on through the air)
    if (s.going != null) { const stood = s.base + gaitHeight, over = s.position[1] - stood; if (!s.afloat && over > STEP) { Object.assign(s.flight, { y: stood, offset: [over, s.going] }); poseFrame.launch(s.going); } s.going = null; }

    // the move faded in over the gait and handed back as the transition method does
    let w = 0, rootShare = 0, moveHeight = 0, flying = false, moveTop = null, played = null, dropFloor = null;
    const source = playing ? s.move.atom : null, entering = playing && !s.move.begun, action = playing ? s.move.action : null;
    if (playing) {
      const m = moveByAtom.get(s.move.atom), t0 = s.move.t;
      s.move.base ??= ground(s.position[0], s.position[2]);
      // (a move that aims at nothing and plays at no spot comes down on the ground where its travel lands it, its floor
      // eased there over its flight: a jump on a slope lands on the slope; a turn, which never leaves it, stands on the
      // ground under the body)
      // (and, as the ground method has it, a start or a stop, which never leave it either, along a slope the gait walks all
      // the way it travels, and a lead-in, run on the body's floor up to take-off; a start or a stop over steps or steeper
      // ground keeps its own floor)
      const follows = grounding.landed === 'follows', ofGait = GAIT_RULES.some((r) => r.action === m.kind);
      if (follows && ofGait) s.move.walked ??= walked(slopeTo(ground, ...fit.faceAt(meanOf(m, ROOT.forward, m.duration) * m.duration).slice(0, 2)));
      if ((m.kind === 'turn' || (follows && ofGait && s.move.walked)) && !s.move.spot) s.move.base = s.base;
      else if (!s.move.ledge && !s.move.spot) {
        if (follows && t0 < m.lead && s.move.walked !== false) s.move.from = s.base;
        // (a face higher than the move rises and a step is no floor it lands on)
        s.move.from ??= s.move.base; s.move.landing ??= ground(...fit.faceAt(travelOf(m, s.move.entered)).slice(0, 2));
        if (s.move.landing > s.move.from + Math.max(0, m.rise) + STEP) s.move.landing = s.move.from;
        // (never below the ground under the body, nor dropping faster than a fall: a jump a wall stops over a roof stays on it)
        const planned = s.move.ball ? s.move.landing : s.move.from + (s.move.landing - s.move.from) * smooth((t0 - m.lead) / Math.max(m.flight, 1e-3));
        // (a start or a stop, whose feet never leave the ground, on the body's own floor, which eases up a stair)
        const held = Math.max(planned, ofGait ? s.base : ground(s.position[0], s.position[2]));
        s.move.falling = held < s.move.base ? (s.move.falling ?? 0) + GRAVITY * dt : 0;
        s.move.base = s.move.ball ? held : Math.max(held, s.move.base - s.move.falling * dt);
      }
      s.move.begun = true;
      // (the top a move rises onto, or drops off)
      if (s.move.ledge && (m.rise > UP || m.rise < -RISING)) moveTop = s.move.base + (m.rise > UP ? s.move.ledge.height : 0);
      // (a move that holds keeps its weight past its end)
      m.sample(t0, moved, s.move.angle); w = transition.weight(s.move.age, s.move.age + (s.move.hold ? Infinity : (m.duration - t0) / fitted.scale)); moved[ROOT.forward] *= fitted.scale; moved[ROOT.side] *= fitted.advance / dt;
      if (steps) played = { ...m.source, kind: m.kind, rule: s.move.rule, t: t0, share: w };
      // (a transition that inertializes hands the root, the hips' height too, to the move at once, the pose fading in: the
      // warp's root carries the body from its first frame, so a run-up never overruns where the move takes off)
      const rooted = transition.halflife ? 1 : w; rootShare = rooted;
      for (let c = 0; c < C; c++) if (c !== ROOT.height) x[c] += (moved[c] - x[c]) * (c < ROOT.height ? rooted : w);
      for (let i = 0; i < CONTACT_RANGES; i++) ranges[i] += (m.range[i] - ranges[i]) * w;
      x[ROOT.forward] += fitted.forward * rooted; x[ROOT.side] += (fitted.side ?? 0) * rooted;
      if (fitted.most !== undefined) x[ROOT.forward] = Math.min(x[ROOT.forward], fitted.most);
      // (a landing joined in the air carries the body's speed to its impact, then sheds what its own run-out lacks over the
      // rest of it, as a roll turns a run's momentum into its tumble)
      if (s.move.ball) {
        const { speed } = s.move.ball, shed = 1 - smooth((t0 - s.move.touch) / Math.max(m.duration - s.move.touch, 1e-3));
        if (t0 < s.move.touch) { x[ROOT.forward] = speed; x[ROOT.side] = 0; } else x[ROOT.forward] += Math.max(0, speed - x[ROOT.forward]) * shed;
      }
      const lift = s.move.spot?.lift ?? 0, sat = smooth((t0 - m.lead) / m.flight);
      // (as the ground method has it, a move fitted to no ledge lowered by how far its feet stand over its floor where they touch down)
      const lowered = grounding.soles === 'contacts' && !s.move.ledge ? solesOf(model, m, grounding.rest, grounding.toe)(t0) : 0;
      moveHeight = s.move.base + moved[ROOT.height] + fitted.lift + lift * (s.move.spot?.out ? 1 - sat : sat) - lowered; flying = t0 >= m.lead && t0 < m.lead + m.flight;
      // (a landing joined in the air: its hips are the body's own fall until its impact, the pose alone the clip's)
      const fell = s.move.ball && s.move.age < s.move.left && ((τ) => s.move.ball.y - s.move.ball.v * τ - (GRAVITY * τ * τ) / 2)(s.move.age);
      if (fell !== false && fell != null) { moveHeight = fell; flying = true; }
      if (s.move.ledge?.height < -RISING && t0 < m.lead) dropFloor = s.move.base + fitted.lift;
      // (landed, as the ground method has it, a move that rises onto nothing: its floor rises with the ground under the
      // body wherever that is higher, so a tail walked up steps never sinks into them)
      if (grounding.landed !== 'kept' && !s.move.spot && m.rise <= RISING && t0 >= m.lead + m.flight) {
        const rest = (s.move.rest ??= [0, 0]), under = ground(s.position[0], s.position[2]) - (moveHeight - moved[ROOT.height]);
        springTo(rest, follows && !s.move.ledge && s.move.walked !== false ? under : Math.max(0, under), GROUND_EASE, dt); moveHeight += rest[0];
      }
      // (committed as it starts, its lead-in part of it, or at take-off where its rule says so)
      if (s.move.commit === 'takeoff' ? t0 <= m.lead && t0 + fitted.advance > m.lead : entering) events.push({ kind: 'commit', at: [...s.position], action: m.kind, part: m.id, ...(s.move.rule && { rule: s.move.rule }) });
      if (t0 <= m.lead + m.flight && t0 + fitted.advance > m.lead + m.flight) {
        events.push({ kind: 'land', at: [...s.position], action: m.kind, ...(s.move.rule && { rule: s.move.rule }) });
      }
      // (a move found along the stick's way turns the body onto it by its landing)
      const aim = s.move.way != null && t0 < m.lead + m.flight ? wrap(s.move.way - s.heading) / Math.max((m.lead + m.flight - t0) * dt / Math.max(fitted.advance, 1e-6), dt) : 0;
      rate += ((moved[ROOT.turn] + fitted.turn) * fitted.advance / dt + aim - rate) * rooted;
      // (a transition that syncs: the gait, still unseen, joins the fade-out on the phase that meets the move's last pose)
      const left = (m.duration - t0) / fitted.scale;
      if (transition.sync && !s.move.synced && left <= transition.fade) { s.move.synced = true; s.phase = (nearestPhase(m.sample(m.duration, probe.slice(), s.move.angle)) - cadence * left + 2 * TAU) % TAU; }
      s.move.age += dt;
      // (a transition that matches hands back to the gait at the phase nearest the move's last pose)
      if ((s.move.t += fitted.advance) >= m.duration && s.move.hold) Object.assign(s.move, { t: m.duration, held: true });
      else if (s.move.t >= m.duration) {
        if (transition.match) s.phase = nearestPhase();
        s.move = null;
      }
    }
    // (a transition that hands back at once: the offset it leaves rides on the channels and the hips' height)
    let lift = 0;
    if (transition.halflife) {
      const input = carried(x, s.base + gaitHeight + (moveHeight - s.base - gaitHeight) * rootShare);
      const offset = inertialize(entering || s.jumped || source !== s.inertia?.source, source, input, cadence * dt, dt);
      // (nothing pushes the body in the air: a move's flight crosses the ground at its own speed, which took off at the body's,
      // and a landing joined in the air falls as the body does)
      if (flying) for (const c of [ROOT.forward, ROOT.side, ...(s.move?.ball ? [ROOT.height] : [])]) offset[c].fill(0);
      for (let c = 0; c < N; c++) if (c !== ROOT.height) x[c] += offset[c][0];
      lift = offset[ROOT.height][0];
    }
    s.jumped = false;
    peek('transition'); note('transition', { move: played });

    // the root: the hips carried by the channels' speeds, at their height over the ground, as a move carries them while one
    // plays on
    const moving = !!s.move && s.move.approach == null && !approaching, lineUp = atSpot && playing && s.move ? lineUpShare(moveByAtom.get(s.move.atom), s.move.t - (fitted?.advance ?? 0), fitted?.advance ?? dt, s.move.spot.keep) : 0;
    s.turnRate = rate; s.heading += rate * dt;
    // (a move at a spot: its heading, then its hips, lined up to the spot as it plays)
    if (lineUp && s.move.spot.heading != null) s.heading += wrap(s.move.spot.heading - s.heading) * lineUp;
    // (standing, as the ground method has it: the gait's mean travel held, its sway kept)
    const standing = grounding.stand ? s.stand * (1 - w) * s.rate : 0;
    // (never faster toward a wall than the body can still stop from before it: the speed over that walled off)
    const walled = moving ? 0 : Math.max(0, x[ROOT.forward] - Math.sqrt(2 * brake * Math.max(0, wall)));
    const H = s.heading, before = stepFrom = [...s.position], f = x[ROOT.forward] - walled - here.coeffs[1 + ROOT.forward] * standing, sd = x[ROOT.side] - here.coeffs[1 + ROOT.side] * standing;
    // (a move found along the stick's way carries the hips onto it over its lead-in, a cut, as the body turns after them)
    const aimed = moving && s.move?.way != null && moveByAtom.get(s.move.atom), T = aimed ? H + wrap(s.move.way - H) * smooth(s.move.t / aimed.lead) : H;
    // (the body's capsule keeps a walk off walls and edges; a move carries the body over what it traverses)
    const hips = () => s.base + gaitHeight + (moveHeight - s.base - gaitHeight) * rootShare + lift, dx = (f * Math.sin(T) + sd * Math.cos(T)) * dt, dz = (f * Math.cos(T) - sd * Math.sin(T)) * dt;
    Object.assign(body, { groundAt: ground, position: [s.position[0], 0, s.position[2]], base: s.base });
    // (a pivot keeps the hips to the line of the top it turns on, paced along it as the steer method asks, or sliding to a
    // stop along it no harder than SKID; a paced one hands back to the gait as inertialization does, what the gait's speed
    // misses of its own eased out on a spring)
    const lined = !moving && s.along ? (s.pace !== null ? s.pace * dt : Math.max(s.along[0] * dx + s.along[1] * dz, (s.skid ?? -Infinity) - SKID * dt * dt)) : null; s.skid = lined;
    if (s.paced && s.pace === null) s.carry = [[s.paced[0] - dx / dt, 0], [s.paced[1] - dz / dt, 0]];
    s.paced = lined !== null && s.pace !== null ? [s.along[0] * s.pace, s.along[1] * s.pace] : null;
    if (s.carry) { s.carry.forEach((xv) => springTo(xv, 0, CARRY, dt)); if (Math.hypot(s.carry[0][0], s.carry[1][0]) < 0.01) s.carry = null; }
    const [cx, cz] = s.carry && lined === null ? [dx + s.carry[0][0] * dt, dz + s.carry[1][0] * dt] : [dx, dz];
    // (and, as the steer method allows, slides along a face rather than into it, under the gait's own moves too)
    // (and, as the steer method allows, in the run-out of a move landed on what it leapt or dropped to, rising onto
    // nothing, toward a wall no rule takes)
    const gaitMove = moving && GAIT_RULES.some((r) => r.action === s.move?.action);
    const runOut = moving && steer.runout && Number.isFinite(wall) && s.move && landed(s.move) && moveByAtom.get(s.move.atom).rise <= RISING && Math.abs(overEnd(s.move)) < STEP;
    const place = { at: [s.position[0], s.position[2]], floor: s.base, world, brakes: !runOut };
    const [sx, sz] = lined !== null ? [s.along[0] * lined, s.along[1] * lined] : !moving || gaitMove || runOut ? steer.slide?.(place, cx, cz, dt) ?? [cx, cz] : [cx, cz];
    // (afloat, the water alone moves the body)
    if (swims) s.sea ??= swimmer.enters(x, s.heading, s.travel, (s.floor ?? s.base) + x[ROOT.height]); else s.sea = null;
    const gone = swims ? swimmer.step(s.sea, swims, tracks, s.track, { x, phase: s.phase, loops: cadence * dt / TAU, log: here.coeffs[0], dt, water: waterAt() }) : null, [px, pz] = gone ? swimmer.within(s.sea, s.position, gone, world) : [sx, sz];
    const [mx, mz] = among(moving ? body.clear(px, pz, hips()) : airborne ? body.clear(px, pz, s.footAt + STEP + HIP_ROOM) : body.slide(px, pz), world, dt);
    if (!moving && lined === null) heldBack([walled * dt + (cx - mx) * Math.sin(H) + (cz - mz) * Math.cos(H), (cx - mx) * Math.cos(H) - (cz - mz) * Math.sin(H)], dt);
    if (gone) { swimmer.held(s.sea, [px - mx, pz - mz]); poseFrame.going = swimmer.asPosed(s.sea, poseFrame.going, H, body.bank ?? 0); }
    poseFrame.working = gone ? swimmer.working(s.sea, H, body.bank ?? 0) : null;
    // (the travel, and the speed the pose hands on, are the steady line's; the hips ride about it, which the view leaves out,
    // drawn back to it in case they drift)
    const [ahead, across] = surges.map((v) => v * (1 - rootShare) * (gone ? 0 : 1)), rides = [ahead * Math.sin(T) + across * Math.cos(T), ahead * Math.cos(T) - across * Math.sin(T)];
    s.travel = [mx / dt - rides[0], mz / dt - rides[1]]; s.ride = s.ride.map((at, k) => (at + rides[k] * dt) * Math.exp(-dt / RIDE)); s.position[0] += mx; s.position[2] += mz;
    x[ROOT.forward] -= ahead; x[ROOT.side] -= across;
    // (the held feet go with the hips as they line up, so the stance is the move's own)
    if (lineUp && s.move.spot.at) {
      const shift = [(s.move.spot.at[0] - s.position[0]) * lineUp, (s.move.spot.at[1] - s.position[2]) * lineUp];
      s.position[0] += shift[0]; s.position[2] += shift[1];
      for (const lock of s.locks) if (lock) { lock.at[0] += shift[0]; lock.at[2] += shift[1]; }
    }
    const guide = s.holding.find((r) => r.guide)?.guide; if (guide) guideBody(guide, dt); else s.pull = [0, 0];
    // (the ground followed, but not under a move at a spot: a seat's top is not the floor the feet stand on)
    // (while a move fitted to what it found plays at full weight, its floor is the ground under it; fading in or out, the
    // gait under it eases there, so the hips never jump; under a move down it stands on the move's floor: past a lip the
    // ground below is no floor yet)
    // (and under a move at full weight the unseen gait's floor moving is no speed of its own the hand-back keeps)
    // (in the gait, a slope's ground read as far ahead along the travel as the floor eases, so the eased floor keeps to
    // the ground under the body instead of lagging it: never below it uphill, nor above it downhill)
    const slopeAhead = s.move ? 0 : riseAhead(ground, GROUND_EASE);
    // (on stairs, as the ground method has it, the line through their treads ahead of the hips, so they climb and descend
    // a flight as a ramp; walked, in the gait at a walk too, read nearer)
    const v = Math.hypot(...s.travel), treaded = grounding.stairs !== 'under', walkedUp = grounding.stairs === 'walked', along = treaded && v > LINE.speed && s.travel.map((c) => c / v);
    const g = supportOf(ground, s.position[0], s.position[2], s.footAt ?? -Infinity), line = along ? treadLine(ground, along, v * GROUND_EASE) : null;
    const walkLine = walkedUp && !along && !s.move && v > STILL ? treadLine(ground, s.travel.map((c) => c / v), v * GROUND_EASE * LINE.walk) : null;
    // (and once a move's feet are set on its top, the top)
    const topped = playing && fitted.onTop ? moveTop : null;
    // (ground more than a step from the floor, but under a move fitted to what it found, is the floor at once: fallen to
    // below, as a character controller walks off a ledge, or a top the body comes down on above; the flight method carries
    // the hips from where they are)
    const leaps = !atSpot && !s.move?.ledge && Math.abs(g - s.base) > STEP, drops = leaps && g < s.base;
    const floored = topped !== null ? Math.max(g, topped) : (s.move?.ledge && w >= 1) || leaps ? g : dropFloor ?? s.base + ((line ?? walkLine ?? g + slopeAhead) - s.base) * (1 - Math.exp(-dt / GROUND_EASE));
    // (a floor met at once moves the hips no more than the flight method carries them: its arc goes on from where they are,
    // by the share of them that stands on the floor, a move's own height being none of it)
    if (!atSpot) { if (w >= 1 && s.inertia) s.inertia.base += floored - s.base; if (leaps && s.flight.y !== null) { const met = (floored - s.base) * (1 - rootShare); s.flight.y += met; s.flight.offset[0] -= met; } s.base = floored; }
    if (gone) s.base = s.sea.y - gaitHeight;
    // (where it started stands on the ground it first stood on)
    s.start.at[1] ??= s.base;
    // (the first frame lifts the root from the ground it starts on to the hips)
    if (before[1] === null) before[1] = g;
    body.heading = H; body.position = [s.position[0], 0, s.position[2]]; body.base = hips() - x[ROOT.height];
    // (the ground method: the hips settle so the planted foot rests on the ground, on a spring, less as a move takes over)
    // (a foot over ground more than STEP from the body's own stands on the body's: a wall's top is no tread, nor the drop past a ledge's edge)
    const under = Math.max(g, topped ?? -Infinity), tread = (px, pz) => { const g = ground(px, pz); return Math.abs(g - under) > STEP ? under : g; };
    // (on stairs, as the ground method has it, a foot of the gait under a tread higher than the body's floor, or under its
    // tread on a flight's line, stands on it, as the pose layers raise it there: the hips only lower, to let the lower foot
    // reach its tread, as a game's pelvis does, and nothing under a tread lands them)
    const ankleAt = body.fk(x, body.position).at, ankles = FEET.map(([a, t]) => {
      const p = ankleAt[pointBones[a]], g = tread(p[0], p[2]), q = ankleAt[pointBones[t]], gt = tread(q[0], q[2]), height = p[1] - g, toe = q[1] - gt;
      const under = treaded && !moving && (line !== null || (walkedUp ? Math.max(g, gt) : g) > s.base + LINE.riser) && (height < grounding.rest || toe < grounding.toe);
      return { height: under ? Math.max(height, grounding.rest) : height, ground: g, toe: under ? Math.max(toe, grounding.toe) : toe, under };
    });
    // (a body that hangs, held by its hands, stands on no foot; let go, it falls free until a foot comes down to the ground)
    const hanging = s.holding.some((r) => r.hangs) || (!!s.move?.held && endsHanging(moveByAtom.get(s.move.atom)));
    // (the feet where the hips are: lifted by the settle and the flight's arc)
    const gap = Math.min(...ankles.map((a) => (grounding.gap ? grounding.gap(a) : a.height - (grounding.rest ?? 0)))) + s.settle[0] + s.flight.offset[0];
    s.clearance = Math.max(0, gap); s.footAt = under + s.clearance;
    s.falling = hanging || drops || !!s.flight.air?.launched || (s.falling && gap > LANDED);
    // (falling or carried by water a body stands on no foot: a foot that pauses there is not planted, nor held in place)
    const footless = s.falling || s.afloat;
    if (footless) { s.locks.fill(null); s.refused = false; }
    const planted = [0, 1].map((f) => !footless && footContact(f, ranges) > ON);
    // (walked, on a flight the hips rise only as far as every held foot point still reaches)
    const ceiling = walkedUp && !moving && (line ?? walkLine) !== null ? reachable(ankleAt, { treads: line !== null, tread, stairs: true }) : Infinity;
    springTo(s.settle, Math.min(grounding.settle({ ankles, planted }), ceiling) * (1 - w), grounding.halflife, dt);
    // (the flight method: given what holds the body (a foot held, or firmly; planted, for a ground method that holds none;
    // water, for a body it carries),
    // whether a move plays and is in its own flight, and how low the hips may go before the lower foot meets the ground,
    // the hips' height may take a ballistic arc)
    const holds = (least) => hanging || s.afloat || (grounding.hold ? s.locks.some((l) => l && l.hold >= least) || s.refused : planted.some(Boolean));
    // (under the gait, a flight method keeping the floor under planted feet counts each as far as it is planted)
    const swinging = (f) => (flight.feet === 'planted' && !moving ? (1 - smooth((footContact(f, ranges) - OFF) / (ON - OFF))) * SWING : 0);
    const floor = (grounding.rest ?? 0) - Math.min(...ankles.map((a, f) => (a.under ? Infinity : a.height + swinging(f)))) - s.settle[0];
    const grounded = atSpot && !!s.move, ledge = moving && !!s.move.ledge;
    // (on a flight taken at a run, the gait keeps to its line, as a game's capsule walks stairs: only a move flies)
    // (and walked, as the ground method has it, a walk over a flight: no flight of the gait's)
    // (the gait's next footfall, which a flight method may land its arc on)
    const falls = footfalls(ranges, cadence, tread), next = falls?.filter(Boolean).reduce((a, b) => (b.t < a.t ? b : a), { t: Infinity });
    const flew = !!s.flight.air, onLine = (line ?? walkLine) !== null && !moving, arc = flight.arc(s.flight, { y: hips() + s.settle[0], absorbed: !!s.move?.ball, held: holds(0) || grounded || onLine, firm: holds(1) || grounded || onLine, moving, flying, leaps: moving && s.move.ledge?.takeoff != null, ledge, floor, tread: Math.max(...ankles.map((a) => a.ground)), landing: Number.isFinite(next?.t) ? next : null, dt });
    // (a fall ends as its arc lands the lower foot on the ground, so the feet hold from that frame)
    if (s.falling && !hanging && flew && !s.flight.air) s.falling = false;
    body.base += s.settle[0] + arc; s.position[1] = hips() + s.settle[0] + arc;
    carryFeet(carriedWay && fitted.feet.map((d) => d * w), carriedWay, dt);
    // (and it may hold planted foot points where they touched down)
    // (standing: not asked to go, and slow or playing a move at its spot)
    const still = askedSpeed < STILL && (atSpot || speed < STILL), locked = grounding.hold && !s.falling && !s.afloat && lockFeet(ranges, dt, { speed, still, idle: still && !s.move, spot: still && !!s.move?.spot && !reaches(s.move.rule), gait: !s.move, level: !s.move || Math.abs(moveByAtom.get(s.move.atom).rise) < RISING, down: !!s.move && moveByAtom.get(s.move.atom).rise < -RISING, tread, world, treads: line !== null, stairs: line !== null || (treaded && Math.abs(g - s.base) > LINE.riser) });
    peek('ground'); peek('flight'); note('ground');
    // (a lean back the warp asks for, from the pose as it stands: the spine pitched back about the hips as far as it asks,
    // eased back on a spring once it asks less)
    const leanWanted = playing && fitted.lean ? fitted.lean(body.fk(x, body.position).at) * w : 0, leaned = s.lean[0];
    springTo(s.lean, leanWanted, LEAN_EASE, dt);
    if (leanWanted > s.lean[0]) s.lean = [leanWanted, (leanWanted - leaned) / dt];
    if (Math.abs(s.lean[0]) > 1e-4) leanBack(s.lean[0]);
    note('warp');

    // (how far a move other than the gait's own start, stop or turn plays, which pose layers give way to; handed back
    // over the transition's halflife where it eases them back)
    const given = GAIT_RULES.some((r) => r.action === action) ? 0 : w;
    if (transition.layers && given < s.given[0]) springTo(s.given, given, transition.halflife, dt); else s.given = [given, 0];

    // the pose layers, then the balance: the centre of mass back where the motion had it over the planted feet
    const contacts = {}; marks = []; poseFrame.hands = null; poseFrame.fingersMoved = 0; poseFrame.shapes = null; poseFrame.face = null;
    if (stack.posing(s.layers)) {
      const was = body.fk(x, body.position).at, wanted = planted.some(Boolean) ? body.centre(x) : null;
      const held = locked || FEET.flatMap((points, f) => (planted[f] ? points.map((p) => ({ bone: pointBones[p], target: was[pointBones[p]], weight: 1 })) : []));
      const load = s.carrying && { at: s.things[s.carrying].at, mass: items[s.things[s.carrying].item]?.mass ?? 0 }, centre = { at: wanted };
      lifted = 0; placed = false;
      Object.assign(poseFrame, { mass, things: placedThings(), carrying: s.carrying && { name: s.carrying, item: s.things[s.carrying]?.item }, pinned: s.pinned ? pinnedAnkles : null, teeter: s.teeter, brace: s.brace, world, ground, floor: s.base, slope: slopePlane(grade), top: moveTop, moving: s.given[0], rules: [s.move?.rule, ...s.holding.map((r) => r.id)], grip: playing && fitted.grip && s.move?.face ? { weights: fitted.grip.map((g) => g * w), top: moveTop, face: s.move.face } : null, held, support: held.map((p) => p.target), events, marks, load, centre, dt, planted, travel: s.travel, asked: [vx, vz], turnRate: s.turnRate, phase: s.phase, footfalls: falls });
      // (what a layer holds, a hand to a target, is a contact a retargeted character lands too, as firmly as the layer is on,
      // unless it is placed on the body itself; the feet's contacts are their footfalls')
      const weights = new Map(stack.weights(s.layers, poseFrame.inputs)); let from = held.length;
      const hold = (key) => { for (const h of held.slice(from)) if (!h.body) contacts[model.skeleton.names[h.bone]] = Math.max(contacts[model.skeleton.names[h.bone]] ?? 0, weights.get(key) ?? 1); from = held.length; };
      viewFrom(weights); measureFrom(x);
      stack.pose(x, s.layers, s.memory, poseFrame, { extra: (op, f) => { const aim = aimOf(op.rule), seer = seerOf(op.key); f.found = aim.found; f.playing = aim.playing; f.seeing = seer.seeing; f.see = seer.see; f.actions = releasedFor.get(op.held) ?? allActions; }, after: (key) => { hold(key); peek(key); viewLayer(key); noteLayer(key); measure(key, x, poseFrame); } });
      if (!placed) { s.alone = null; if (!muted.has('balance')) balance.keep({ body, x, wanted: centre.at, held, prior: poseFrame.prior() }); }
      layHands(poseFrame);
      if (lifted) s.position[1] += lifted;
      if (placed && grounding.rest !== undefined) unsink(ground, dt);
    }
    if (flight.absorb) absorbLanding(dt);
    peek('balance'); peek('output'); note('balance'); placeSightings();
    traced = steps && { steps, heading: body.heading };

    // footfalls and liftoffs: of the limbs near the ground, as the ground method reads them, else of the contact channels
    const joints = body.fk(x, body.position).at; s.joints = joints;
    s.shown = pointBones.map((b) => [...joints[b]]);
    // (the items it moves: one picked up rides in the hands, one carried follows them, one put down is set)
    const playedMove = playing && s.move && moveByAtom.get(s.move.atom);
    moveItems(s, items, playedMove && { action: s.move.action, t: s.move.t, lowered: loweredOf(model, playedMove)(s.move.t), found: s.move.found, spot: s.move.spot }, joints, model, dt);
    if (grounding.touching) for (const limb of grounding.limbs) {
      const p = joints[named(limb)], was = s.limbs[limb], speed = was ? Math.hypot(p[0] - was.at[0], p[2] - was.at[2]) / dt : 0;
      // (a limb a layer holds to a target past OFF, a hand on a hold, touches too)
      // (a foot stepping back under the body is in the air)
      const point = CONTACT_POINTS.indexOf(limb), stepping = !!s.locks[point]?.step;
      const down = !stepping && (grounding.touching({ limb, height: p[1] - ground(p[0], p[2]), speed, down: was?.down, hold: point < 0 ? undefined : s.locks[point]?.hold ?? 0 }) || (contacts[limb] ?? 0) > OFF);
      if (down !== !!was?.down) events.push({ kind: down ? 'footfall' : 'liftoff', at: [...p], part: limb });
      s.limbs[limb] = { at: [...p], down }; contacts[limb] = stepping ? 0 : Math.max(contacts[limb] ?? 0, +down);
    }
    else [0, 1].forEach((f) => {
      const c = footContact(f, ranges), down = s.feet[f] ? c > OFF : c > ON;
      contacts[CONTACT_POINTS[FEET[f][0]]] = +down;
      if (down === s.feet[f]) return;
      s.feet[f] = down; const ankle = joints[pointBones[FEET[f][0]]];
      events.push({ kind: down ? 'footfall' : 'liftoff', at: [ankle[0], s.base, ankle[2]], part: CONTACT_POINTS[FEET[f][0]] });
    });
    s.fed = Object.fromEntries(Object.entries(poseFrame.inputs).filter(([k]) => !(k in (intent.inputs ?? {}))));
    return { pose: localPose(model.skeleton, laid(shownPose())), root: { delta: s.position.map((v, k) => v - before[k]), heading: H, floor: s.floor, ride: [s.ride[0], 0, s.ride[1]] }, events, contacts, hands: poseFrame.hands, shapes: poseFrame.shapes, face: poseFrame.face, props: poseFrame.props, prompts: poseFrame.prompts, hud: poseFrame.hud, hidden: poseFrame.hidden, worn: poseFrame.worn, camera: poseFrame.camera, timeScale: poseFrame.timeScale };
  }

  // (m a Clip's root moves in one frame at most, travelling)
  const JUMP = 0.5;
  // a Clip played alone, its hips at its height and the body by its root motion, turned to the Character's heading:
  // origin, where its root is in the Clip from where the Character started (s.start), so each loop, play, seek and edit
  // shows it there; travel, moved as its root moves, going on from where a loop ended; place, held where it is; with no
  // height, at the height it stands
  function placeAlone({ root: [side, forward], height, motion = 'origin' }) {
    const H = body.heading, dx = forward * Math.sin(H) + side * Math.cos(H), dz = forward * Math.cos(H) - side * Math.sin(H);
    const was = s.alone?.last; s.alone = { last: [dx, dz] };
    if (motion === 'origin') { s.position[0] = s.start.at[0] + dx; s.position[2] = s.start.at[2] + dz; }
    // (a step longer than JUMP is a loop or a seek: no move)
    else if (motion === 'travel' && was && Math.hypot(dx - was[0], dz - was[1]) < JUMP) { s.position[0] += dx - was[0]; s.position[2] += dz - was[1]; }
    body.position = [s.position[0], 0, s.position[2]];
    if (height !== null) { x[ROOT.height] = height + s.base - body.base; s.position[1] = height + s.base; }
  }

  // a hard landing absorbed (the flight method's `absorb`): the joints' rotations eased from the pose shown before it into
  // the landing's, the offset between them decaying on a spring over a third of it (inertialization)
  function absorbLanding(dt) {
    if (s.flight.landed && s.shownPose) s.landing = s.shownPose.map((v, i) => [v - x[JOINTS + i], 0]);
    if (s.landing) {
      s.landing.forEach((xv, i) => { springTo(xv, 0, flight.absorb / 3, dt); x[JOINTS + i] += xv[0]; });
      if (s.landing.every(([v]) => Math.abs(v) < 1e-4)) s.landing = null;
    }
    s.shownPose = Array.from(x.subarray(JOINTS, N));
  }

  // the items where the runtime has them, each with its size
  // a thing a node takes (an arrow into a quiver, a stone into the hand that throws it): gone from the world and the
  // hands, kept by name so nothing finds it or lays it again
  const takeThing = (name) => {
    if (s.things[name]?.taken) return false;
    s.things[name] = { item: s.things[name]?.item, at: s.things[name]?.at ?? [0, 0, 0], taken: true };
    if (s.carrying === name) s.carrying = null;
    return true;
  };
  const placedThings = () => Object.fromEntries(Object.entries(s.things).map(([name, t]) => [name, { ...t, size: items[t.item]?.size }]));
  // the cycle atom that plays most, or (a synthesis that mixes none) the one nearest the latent point
  // the Clips its clip layers play now: each layer's key, its Clip, the time it plays and its weight
  const playedClips = () => { const w = new Map(stack.weights(s.layers, poseFrame.inputs)); return stack.keys.flatMap((key, i) => (s.memory[i]?.played ? [{ key, ...s.memory[i].played, weight: w.get(key) ?? 0 }] : [])); };
  const playedAtom = () => (tracks && s.track?.at >= 0 ? tracks.playing(s.track) : here.atoms.length ? here.atoms.reduce((a, b) => (b[1] > a[1] ? b : a))[0] : nearestRows(model.cycles.index, s.latent, 1)[0]?.[0]);
  // the stack recompiled from new layers: a layer blended out while it is still fading
  function restack(layers) {
    const was = new Map(stack.keys.map((key, i) => [key, i]));
    lookedAt = null; stack = timedStack(program.restack(layers, new Set(stack.keys.filter((_, i) => s.layers[i] > 0)), stack.made));
    s.layers = stack.keys.map((key) => s.layers[was.get(key)] ?? 0); s.memory = stack.keys.map((key) => s.memory[was.get(key)] ?? {});
    stacked = layers;
  }

  return {
    update: profiledUpdate,
    // the last step's time and its parts' own times (profile.js)
    profile: () => prof.last(),
    // profiling on or off (off, its timers cost nothing)
    profiling: profile,
    save: () => JSON.parse(JSON.stringify(s)),
    // (all it goes on from, for a copy: its state and the ground it has felt; and one that goes on from a copy as it would have: game/black-box.js)
    kept: () => ({ state: s, lived, felt: worlds.has(askedWorld) ? worlds.get(askedWorld).sense.kept() : [] }),
    // (another asked in a World's stead from here on, the ground felt in it felt still)
    instead: (world, other) => { if (worlds.has(world)) worldOf(other).sense.feel(worlds.get(world).sense.kept()); },
    resume: (kept) => { s = { ...fresh(), ...kept.state }; lived = kept.lived; felt = kept.felt; worlds = new WeakMap(); },
    // (a move saved under another build of the model, whose atom this one lacks, is let go: the gait carries on; layers
    // saved for another stack start afresh)
    load: (state) => {
      const start = fresh(); s = { ...start, ...JSON.parse(JSON.stringify(state)) };
      // (the ground it sensed was another time's: past its life)
      lived += FORGET;
      // (saved before it kept where it started: where it stands)
      s.start ??= { at: [...s.position], heading: s.heading };
      if (s.move && !moveByAtom.has(s.move.atom)) s.move = null;
      if (s.memory.length !== start.memory.length) Object.assign(s, { layers: start.layers, memory: start.memory });
    },
    // (standing afresh at `at` ([x, z]), facing `facing`: as a new level places it)
    place: (at, facing) => { s = { ...fresh(), position: [at[0], null, at[1]], start: { at: [at[0], null, at[1]], heading: facing }, heading: facing }; },
    // (set going from where a body is: its hips at `at` ([x, y, z]), its velocity m/s, `turn` how they lie in the world; in water, there)
    enter({ at, heading: facing, velocity: [vx, vy, vz], turn = null }) {
      const ahead = [vx * Math.sin(facing) + vz * Math.cos(facing), vx * Math.cos(facing) - vz * Math.sin(facing)], still = Math.hypot(...ahead) < standSpeed;
      s = { ...fresh(), position: [...at], start: { at: [...at], heading: facing }, heading: facing, travel: [vx, vz], control: ahead, latent: Array.from(targetFor(walking, [...ahead, 0])), stand: still ? 1 : 0, going: vy };
      if (swimmer) Object.assign(s, { sea: swimmer.goes(turn ?? qmul(qexp([0, facing, 0]), model.skeleton.meanQ[0]), [vx, vy, vz], at[1]), afloat: true, floatAsked: true, floorAsked: at[1] - model.cycles.coeffs[1 + ROOT.height] });
    },
    // where its hips are and the way it faces; and what its conditions read (state-machine.js holding)
    standing: () => ({ at: [...s.position], heading: s.heading }), senses: () => poseFrame,
    // (moved over the ground by [dx, dz] m as something pushes it, its state kept)
    nudge: ([dx, dz]) => { s.position[0] += dx; s.position[2] += dz; },
    // the model's mesh pieces, as the host found them (engines/babylon piecesOf), for nodes to read (NodeContext pieces)
    dress: (pieces) => { poseFrame.pieces = pieces; },
    weight(layer, value) { restack(stacked.map((l, i) => (i === layer ? { ...l, weight: value } : l))); },
    // the stages (by name) and layers (by key) whose poses inspect() answers as `watched`
    watch: (keys) => { watching = new Set(keys); watched.clear(); },
    // the watched poses as the frame's own: each a local pose, and how far its hips are over the frame's (m)
    watched: () => Object.fromEntries([...watched].map(([k, c]) => [k, { pose: localPose(model.skeleton, c), lift: c[ROOT.height] - x[ROOT.height] }])),
    // joint trace on or off: while on, traced() is the last frame's steps (trace.js composition reads them), else null
    trace: (on) => { tracing = on; if (!on) traced = null; },
    traced: () => traced,
    // what the buttons offer where the last frame left the body: [{ rule, label, button, target: { name, at }, distance }]
    offers: () => (lastNow ? offersOf(lastNow, askedWorld) : []),
    // what it plans where the last frame left it, for drawing: { path, traversal } (pathAhead, traversalAhead), or null
    plan: planOf,
    // a new stack, rules and styles in place of these, the character playing on: each layer kept blended as far as the
    // layer of its name was, its state kept
    configure(setup) {
      if (setup.pipeline) repipe(setup.pipeline);
      restack(setup.layers ?? []); slotted = setup.slots ?? []; own = matched(setup.rules ?? [LEDGE_RULE], setup.parkour); ruled = [...timedRules(own), ...GAIT_RULES]; styles = setup.styles ?? new Map(); poseFrame.clips = setup.clips ?? new Map(); poseFrame.drawn = setup.drawn ?? null;
    },
    // what it plays now, for checks and pictures: the channels and how plausible they are (their Mahalanobis distance under
    // the covariance at the latent point, worked out when read), the joints in the world, the heading and the facing asked
    // this frame (null when none), the latent point and its speed,
    // the move and the rule it plays for, the contact points held, whether it flies, each layer's weight now by its key and
    // where the layers aimed
    // and what a layer shows of its state inside it (a State Machine's states, presses and conditions), worked out when read
    // the Clips the layers play now, each at its time (cheap: kept by the Timeline every frame)
    played: playedClips,
    // the values the stack's nodes gave this step, by "<node name>.<output>"
    fed: () => s.fed,
    // what it does now, read every frame: the move it plays and whether it flies
    doing: () => ({ move: s.move && { kind: moveByAtom.get(s.move.atom).kind, rule: s.move.rule }, airborne: !!s.flight.air }),
    inspect: () => ({ selection: picked, get effects() { measuring = true; return Object.fromEntries(effects); }, get plausibility() { return model.covariance.at(s.latent).distance(x); }, control: [...s.control], bias: [...s.bias], channels: Float64Array.from(x), joints: body.fk(laid(x), body.position).at, latent: [...s.latent], latentSpeed: Math.hypot(...s.velocity), phase: s.phase, speed: Math.hypot(...s.travel), position: [...s.position], heading: s.heading, facing: planned?.facing ?? null,
      move: s.move && { kind: moveByAtom.get(s.move.atom).kind, clip: moveByAtom.get(s.move.atom).source?.clip ?? null, t: s.move.t, rule: s.move.rule, playing: s.move.approach == null }, turnRate: s.turnRate, watched: Object.fromEntries([...watched].map(([k, channels]) => [k, body.fk(channels, body.position).at])), held: s.locks.filter((l) => l?.hold > 0.5).length, airborne: !!s.flight.air, layers: Object.fromEntries(stack.weights(s.layers, poseFrame.inputs)), states: Object.fromEntries(stack.keys.flatMap((key, i) => (s.memory[i]?.state != null ? [[key, s.memory[i].state]] : []))), get inside() { return Object.fromEntries(stack.ops.flatMap((op, i) => (layerKinds.get(op.kind)?.inside && stacked[op.layer]?.kind === op.kind ? [[op.key, JSON.parse(JSON.stringify(layerKinds.get(op.kind).inside(stacked[op.layer].settings ?? {}, s.memory[i] ?? {}, poseFrame)))]] : []))); }, resets: Object.fromEntries(stack.keys.map((key, i) => [key, s.memory[i].resets ?? 0])), clips: playedClips(), atoms: here.atoms, marks, overlays: sightings, base: s.base, clip: model.cycles.clips[playedAtom()] ?? null, atom: playedAtom() ?? null, track: s.track && { ...s.track }, things: JSON.parse(JSON.stringify(placedThings())), carrying: s.carrying }),
  };
}
