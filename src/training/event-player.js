// Playing events (analysis.js eventsOf: jumps, hops, steps up and down, from the capture as recorded): the one whose rise
// and approach best match the world ahead and whose run-up speed matches the body's plays on its own timeline (lead-in,
// flight, landing, each stretch at its recorded length), faded in from the gait and back out over FADE s while the gait
// runs on underneath, so the hand-back is in step. Its height channel is taken against the support it left, and the
// difference between its rise and the world's is spread over its flight, so it lands on the box that is there.
import { LEAD, SAMPLES, standingHeight, CONTACT_POINTS, mantles } from '../corpus/analysis.js';
import { state } from './state.js';
import { STEP } from '../motion/synth.js';
import { TRAVERSAL, traversal, travelOf, GAP_LAND, GAP_TAKEOFF } from '../motion/traversal/kinds.js';
import { bonesOf, channelWeight } from '../corpus/weights.js';

export { TRAVERSAL, traversal, travelOf, GAP_LAND, GAP_TAKEOFF };

const VAULT_NEAR = 1.5, REACH_SPAN = 3; // (m; s)
const smooth = (s) => s * s * (3 - 2 * s), TURN_PACE = 1.2, TURN_BRAKE = 0.5, MERGE = 0.15, RISEN = 0.55, RATE = 1.8, FADE = 0.25, COST = { rise: 0.15, distance: 0.5, speed: 1, pose: 0.35, upright: 0.6, turn: 0.5, gap: 0.6 }; // (s; the scale of each mismatch in the choice: m, m, m/s, rad)
// its run-up: mean forward and sideways speed over the lead-in
const runUp = (e) => [0, 1].map((k) => e.curves.slice(0, SAMPLES).reduce((a, x) => a + x[k], 0) / SAMPLES);
export const entrySpeed = (e) => Math.hypot(...runUp(e));
// (the speed a move leaves at: over its tail, after landing; matched only for moves on the level, as one onto or off a
// ledge leaves as fast as its climb or drop allows)
const LEVEL_MOVES = ['jump', 'gap', 'turn', 'stop', 'start'];
const runOut = (e) => (e.out ??= e.curves.slice(2 * SAMPLES).reduce((a, x) => a + x[0], 0) / (e.curves.length - 2 * SAMPLES));
// how far the body travels in an event's lead-in (its forward speed over the lead, as recorded)
export const leadTravel = (e) => e.curves.slice(0, SAMPLES).reduce((a, x) => a + x[0], 0) / SAMPLES * LEAD;
// the kind of a recorded event, from its own rise (vaults and climbs over the top have no data yet); the traversal an
// obstacle calls for, the gap's numbers and a flight's travel are kinds.js's
// (a vault: level on both sides with a box over a step close ahead at take-off, its own box from the clip's props)
export const eventKind = (e) => (e.label ? e.label.kind : e.stop ? 'stop' : e.start ? 'start' : e.seat ? e.seat.kind : e.lift ? e.lift.kind : e.reach ? 'reach' : e.turn ? 'turn' : Math.abs(e.rise) <= 0.1 && e.box?.height > STEP && e.box.distance < VAULT_NEAR ? 'vault' : e.rise > 0.1 ? (e.rise <= TRAVERSAL.low ? 'onto' : 'climb') : e.rise < -0.1 ? 'down' : 'jump');
// the joints' rms difference (rad) between two channel rows, and how far an event's hips turn off upright at most
// (a gap over the channels by how much the move measured each: corpus/weights.js)
const JOINTS = 4, poseGap = (a, b, e = {}) => { const B = (a.length - 8) / 3, w = bonesOf(e, B); let s = 0, n = 0; for (let c = JOINTS; c < a.length - 4; c++) { const u = channelWeight(w, c, B); s += u * (a[c] - b[c]) ** 2; n += u; } return Math.sqrt(s / (n || 1)); };
const tilt = (e) => Math.max(...e.curves.map((x) => Math.hypot(x[4], x[5], x[6])));
// a move the obstacle labels name (a landing roll, a wall run, a wall kick, a climb up): done within LABELLED.span s, ending
// on its feet within LABELLED.stand of standing height over where it lands (a hang ends with no foot down), turning LABELLED.spin rad at most
// (a hang stays level and a climb-up rises to the height its labels measured, within LABELLED.rise m)
const LABELLED = { span: 3.2, stand: 0.45, spin: 1, rise: 1 };
const footAtEnd = (e) => { const last = e.curves.at(-1); return Math.max(...last.slice(last.length - CONTACT_POINTS.length)); };
const standsAtEnd = (e) => Math.abs(e.curves.at(-1)[3] - e.rise - standingHeight(state.skeleton)) <= LABELLED.stand && footAtEnd(e) >= 0.5;
const RISES = { hang: () => 0, 'climb-up': (label) => label.height };
const risesAsLabelled = (e) => !RISES[e.label.kind] || Math.abs(e.rise - RISES[e.label.kind](e.label)) <= LABELLED.rise;
const labelPlayable = (e) => e.flight <= LABELLED.span && risesAsLabelled(e) && (e.label.kind === 'hang' ? footAtEnd(e) < 0.5 : standsAtEnd(e));
// what gameplay can trigger, as a game action is: a change of height made within GAME.span s (a ramp walked up rises
// over seconds; a turn about within GAME.turn: at a run it brakes, plants and drives off again), a jump that lifts the hips GAME.lift m or more (a long running stride does not), begun and ended
// standing (the hips within GAME.stand of standing height over the support, a foot on it at the end; a climb may begin
// as the run-up leaps for the wall, within GAME.leap) and upright
// throughout (the hips never turned GAME.tilt rad off their mean: no flip, roll or crawl; a vault's swing over the bar
// and a mantle's lean onto its hands turn them up to GAME.swing); a traversal (onto, vault,
// down) carries the body forward GAME.travel m or more through its flight (a lift or a clean rises in place)
const GAME = { span: 1.2, turn: 1.6, lift: 0.08, stand: 0.2, leap: 0.25, tilt: 0.8, swing: 1.4, travel: 0.25 };
const flightTravel = (e) => e.curves.slice(SAMPLES, 2 * SAMPLES).reduce((a, x) => a + x[0] * e.flight / SAMPLES, 0);
export const playable = (e, kind) => {
  if (e.label) return labelPlayable(e);
  const stand = standingHeight(state.skeleton), first = e.curves[0], last = e.curves.at(-1), feet = last.slice(last.length - CONTACT_POINTS.length);
  // (sitting down or standing up: upright enough, done within GAME.span, a foot down at the end, and resting on the seat:
  // still after sitting down, still before standing up, as a crouch on a box that the analysis reads as a seat is not)
  // (a reach: upright, the feet down at its ends, held no longer than REACH_SPAN, standing in place: a reach that steps
  // would fight the body being lined up to it)
  if (kind === 'reach') return e.flight <= REACH_SPAN && Math.abs(leadTravel(e)) < 0.15 && Math.abs(travelOf(e)) < 0.2 && tilt(e) <= GAME.swing && Math.max(...feet) >= 0.5 && Math.max(...first.slice(first.length - CONTACT_POINTS.length)) >= 0.5;
  // (a pick or put: bent as far as lifting takes, the feet down and standing at both ends, done within GAME.span)
  if (kind === 'pick' || kind === 'put') return e.flight <= GAME.span && tilt(e) <= GAME.swing && Math.max(...feet) >= 0.5 && Math.abs(first[3] - stand) <= GAME.stand && Math.abs(last[3] - stand) <= GAME.stand;
  if (kind === 'sit' || kind === 'stand') return e.flight <= GAME.span && tilt(e) <= GAME.tilt && Math.max(...feet) >= 0.5 && (kind === 'sit' ? tailTravel(e) : Math.abs(leadTravel(e)) + leadSpan(e, SAMPLES / 2)) <= SEATED;
  return e.flight <= (kind === 'turn' || kind === 'start' ? GAME.turn : GAME.span) && (kind !== 'jump' || e.peak >= GAME.lift) && tilt(e) <= (kind === 'vault' || mantles(e) ? GAME.swing : GAME.tilt) && (!['onto', 'vault', 'down'].includes(kind) || flightTravel(e) >= GAME.travel)
    && Math.abs(first[3] - stand) <= (kind === 'climb' ? GAME.leap : GAME.stand) && Math.abs(last[3] - e.rise - stand) <= GAME.stand && Math.max(...feet) >= 0.5;
};
// the sitting down or standing up (kind 'sit' or 'stand') whose start is nearest the pose `x` now
export const chooseSeat = (events, kind, x) => events.filter((e) => eventKind(e) === kind && playable(e, kind)).map((e) => [e, poseGap(e.curves[0], x, e)]).sort((a, b) => a[1] - b[1])[0]?.[0] ?? null;
// the event of kind `kind` that best fits the obstacle ahead ({ height, distance }) at speed `speed` from the pose `x`
// now: its rise, approach and run-up, its entry pose against the body's (one it blends into without a jolt), how far it
// strays from upright (a cartwheel or a roll is no game jump), and its exit against its entry (it ends on its feet as
// it began). Onto a box, the two best on either side of its height blend on their shared grid, so a height between two
// recordings is met by neither stretched far
// (plain: without freerun, a step taken in passing is a plain one: parkour takes only when nothing plain fits, as the gait
// keeps to plain locomotion when no style is asked)
// (variety: among the moves that fit within VARIETY of the best, one is drawn, never the one played last of that kind
// when another fits, as games keep a repeated action from looking canned; the draw is seeded, so a tape replays the same)
export function chooseEvent(events, box, kind, speed, x, angle = 0, plain = false) {
  const all = candidates(events, box, kind, speed, x, angle), calm = plain ? all.filter(({ e }) => e.clip.style !== 'Parkour') : all, scored = calm.length ? calm : all;
  const fit = scored.filter(({ cost }) => cost <= (scored[0]?.cost ?? 0) + VARIETY), fresh = fit.filter(({ e }) => e.clip.name !== lastPlayed[kind]), from = fresh.length ? fresh : fit;
  const chosen = from[Math.floor(draw() * from.length)]; if (!chosen) return null;
  lastPlayed[kind] = chosen.e.clip.name;
  return pick([chosen, ...scored.filter((c) => c !== chosen)], box, kind);
}
const VARIETY = 1, lastPlayed = {};
let seed = 1; const draw = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
// (a fresh start of the draw and of what was played last: a tape played from its start chooses as it did before)
export const reseed = (n = 1) => { seed = n; for (const k in lastPlayed) delete lastPlayed[k]; };
// (the draw's state, kept in a snapshot so play restored mid-tape chooses as it did: Aya's Timeline)
export const draws = { get: () => ({ seed, last: { ...lastPlayed } }), set: (d) => { reseed(d.seed); Object.assign(lastPlayed, d.last); } };
// AddBiomechanics serves the body's prior; its actions join gameplay once checked by eye: Camargo's stair steps (a calm
// step up or down at walking or jogging pace; its ramps' stretches and level strides read as steps or jumps are not),
// the first from level ground (the hips' height over the lead-in within LEVEL m: one taken mid-staircase brings the last
// step's lift with it)
const SEATED = 0.12, tailTravel = (e) => Math.abs(e.curves.slice(2 * SAMPLES).reduce((a, x) => a + x[0], 0) / SAMPLES * LEAD);
const LEVEL = 0.12, checked = (e) => /^ABM Camargo2021_.*_stair_/.test(e.clip.name) && leadSpan(e) <= LEVEL;
// (the hips' height range over the lead-in's first `n` samples)
const leadSpan = (e, n = SAMPLES) => { const h = e.curves.slice(0, n).map((x) => x[3]); return Math.max(...h) - Math.min(...h); };
// CMU's takes say what was performed: a traversal from one counts when its description names one (a dancer's jete, a
// cleaner's stride or a dribble the analysis reads as a step or a jump is not a game's step or jump)
const CMU_ACTION = /step|stair|climb|jump|leap|hop|vault|ledge|box|stool|bench|platform|over|parkour|obstacle|curb|uneven|terrain/i;
const CMU_ACROBATIC = /flip|cartwheel|handspring|somersault|acrobat|gymnast|danc|ballet|singing|punch|kick/i, ACROBATIC = CMU_ACROBATIC; // (a take of flips, a dance or a fight holds a step that may be one, but its moves are not a game's plain ones)
// PARC's generated climbs failed the look check (the body pitches flat in a dive and rises beside the wall); its captured
// climbs, and its generated steps up and down, passed (one drop, teaser_3394, turns a foot round for a moment)
const GENERATED = /^PARC teaser_/;
// ?actions=<pattern>: gameplay takes only events from clips whose name matches, any library's (for checking them by eye)
const ONLY = (() => { const p = globalThis.location && new URLSearchParams(location.search).get('actions'); return p ? new RegExp(p) : null; })();
// (the locomotion takes: 100STYLE's Neutral, HOLD's walking and running categories, ACCAD's walks and runs, and the
// generated starts and stops (as stops only: a generated turn mid-run veered a planned route))
const GAIT = /^(:Neutral|hold:HOLD (walk|omni walk|backward|sidestep|turn|jog|sprint|omni run|start-stop|transitions)|accad:ACCAD (walk|run)|generated:Generated stopstart)$/;
// whether gameplay plays an event (of kind `kind`): playable, and from a library and clip its actions are taken from (a
// turn is part of the gait: from the locomotion libraries, plain as the gait is (100STYLE's Neutral, not its styles); a reach from HOLD's takes of reaching and
// handling things)
// (a move the obstacle labels name plays from any set, as its labels found it)
// (how far an event turns the body, rad: a jump, vault or climb that turns in the air is a trick, not the move asked)
const spinOf = (e) => (e.spin ??= e.curves.reduce((a, x, i) => a + x[2] * (i >= SAMPLES && i < 2 * SAMPLES ? e.flight : LEAD) / SAMPLES, 0)), SPIN_MOST = 0.5;
export const inGameplay = (e, kind) => (e.label ? playable(e, kind) && Math.abs(spinOf(e)) <= LABELLED.spin : playable(e, kind) && (kind === 'turn' || Math.abs(spinOf(e)) <= SPIN_MOST) && (kind !== 'reach' || /^HOLD (reach|box|chair)$/.test(e.clip.style)) && (!['pick', 'put'].includes(kind) || ['HOLD box', 'Generated crate'].includes(e.clip.style) || (e.clip.set === 'accad' && /Box/.test(e.clip.name))) && (e.clip.set !== 'accad' || (/^ACCAD (actions|walk|run)$/.test(e.clip.style) && !ACROBATIC.test(e.clip.name))) && (!['turn', 'stop', 'start'].includes(kind) || GAIT.test(`${e.clip.set ?? ''}:${e.clip.style}`)) && !(kind === 'turn' && e.clip.set === 'generated') && (e.clip.style !== 'Biomechanics' || checked(e)) && (e.clip.set !== 'cmu' || kind === 'turn' || kind === 'stop' || (CMU_ACTION.test(e.clip.name) && !CMU_ACROBATIC.test(e.clip.name))) && !(kind === 'climb' && GENERATED.test(e.clip.name)));
// a jump across a gap (kind 'gap', traversal.js): a recorded jump, step up or drop by its change of height, whose flight
// carries it GAP_LAND past the gap (box.gap m from take-off to the far face); it takes off GAP_TAKEOFF short of the lip
const gapKind = (h) => (h > 0.1 ? 'onto' : h < -0.1 ? 'down' : 'jump');
// every playable event of kind `kind` with its cost, cheapest first (chooseEvent's ranking, for it and for checks): its
// rise, distance, pose, uprightness and its speed going in (and coming out, on the level) against the body's
export function candidates(events, box, kind, speed, x, angle = 0) {
  const as = kind === 'gap' ? gapKind(box.height) : kind;
  return events.filter((e) => eventKind(e) === as && (ONLY ? playable(e, as) && ONLY.test(e.clip.name) : inGameplay(e, as)))
    .map((e) => ({ e, cost: (((kind === 'vault' ? e.box.height : e.rise) - box.height) / COST.rise) ** 2 + (kind === 'gap' ? ((travelOf(e) - box.gap - GAP_LAND) / COST.gap) ** 2 : !['jump', 'stop'].includes(kind) ? ((e.box.distance - box.distance) / COST.distance) ** 2 : 0) + ((runUp(e)[0] - speed) ** 2 + runUp(e)[1] ** 2 + (LEVEL_MOVES.includes(kind) ? (runOut(e) - (box.exit ?? speed)) ** 2 : 0)) / COST.speed ** 2
    + ((x ? poseGap(e.curves[0], x, e) : 0) / COST.pose) ** 2 + (poseGap(e.curves.at(-1), e.curves[0], e) / COST.pose) ** 2 + (tilt(e) / COST.upright) ** 2 + (kind === 'turn' ? ((e.turn - angle) / COST.turn) ** 2 : 0) })).sort((a, b) => a.cost - b.cost);
}
function pick(passing, box, kind) {
  const best = passing[0]?.e; if (!best || kind === 'jump' || kind === 'turn' || kind === 'vault' || kind === 'gap') return best ?? null;
  // (blended only with one alike: entry and exit poses within COST.pose, flight within 30%; unlike timings averaged move fast)
  const alike = (e) => poseGap(e.curves[0], best.curves[0]) < COST.pose && poseGap(e.curves.at(-1), best.curves.at(-1)) < COST.pose && Math.abs(e.flight - best.flight) < 0.3 * best.flight;
  const other = passing.slice(1, 12).find(({ e, cost }) => Math.sign(e.rise - box.height) !== Math.sign(best.rise - box.height) && cost < passing[0].cost + 4 && alike(e))?.e;
  if (!other) return best;
  const w = Math.abs(best.rise - box.height) / Math.abs(best.rise - other.rise), mix = (a, b) => a + (b - a) * w;
  return { ...best, rise: mix(best.rise, other.rise), flight: mix(best.flight, other.flight), box: { ...best.box, distance: mix(best.box.distance, other.box.distance) },
    curves: best.curves.map((row, i) => row.map((v, c) => mix(v, other.curves[i][c]))), blend: { with: other, weight: w } };
}
export class EventPlayer {
  // (aim: the obstacle in the world, { near: m to its near face from here, depth: m face to face, own: the recording's
  // own { distance, depth } when its props do not give it, as for a gap }: the recording's
  // own obstacle is mapped onto it (motion warping): its forward travel through lead-in and flight keeps what it ran
  // before and after its obstacle and takes up only the difference, so a world that matches the recording plays it as
  // recorded; the root then follows the event's own warped speed, not the feet)
  // (skip: s of the lead-in left out, so a press acts at once; the fade-in starts where it starts)
  // (tail: s played after landing before the gait takes back over; short for a jump or turn, so it carries on running)
  // (clear: m the obstacle stands above the one recorded, added to the body's height over the flight on an arc)
  // (speed: the body's speed on entry, kept through the lead-in as motion warping keeps the player's momentum: the
  // performer's own approach, often braking, never slows the body; the flight alone is warped to fit)
  constructor(event, rise, aim = null, angle = null, skip = 0, tail = LEAD, clear = 0, speed = null) {
    Object.assign(this, { e: event, t: skip, start: skip, rise, clear, speed, pace: speed, length: LEAD + event.flight + tail, spin: event.turn && angle ? Math.max(0.6, Math.min(1.4, angle / event.turn)) : 1 });
    // (aimed at a ledge, the move keeps to the line square to it, as motion warping holds a move to its target: its own
    // sway sideways and turning stay, its net drift and net turn over the take are taken out)
    const span = (i) => (i >= SAMPLES && i < 2 * SAMPLES ? event.flight : LEAD) / SAMPLES, whole = event.curves.reduce((a, _, i) => a + span(i), 0);
    this.drift = aim ? [1, 2].map((c) => event.curves.reduce((a, x, i) => a + x[c] * span(i), 0) / whole) : [0, 0];
    const first = Math.floor(skip / LEAD * SAMPLES), recorded = event.curves.slice(first, 2 * SAMPLES).reduce((a, x, i) => a + x[0] * (i + first < SAMPLES ? LEAD : event.flight) / SAMPLES, 0); // (the travel still to come from where it is entered)
    const box = aim?.own ?? (event.box?.distance < 3 ? event.box : { distance: 0.3, depth: 0 }), near = leadTravel(event) * (1 - skip / LEAD) + box.distance;
    const travel = aim ? recorded + (aim.near - near) + (aim.depth - (box.depth || aim.depth)) : recorded, flight = event.curves.slice(SAMPLES, 2 * SAMPLES).reduce((a, x) => a + x[0] * event.flight / SAMPLES, 0);
    // (a turn plays at no more than TURN_PACE times its recorded pace, braked into over TURN_BRAKE s as runners do: warped
    // faster, the stride's own surge and brake would grow with it)
    if (speed !== null && angle !== null) this.pace = Math.min(speed, TURN_PACE * flight / event.flight);
    const ahead = speed === null ? null : speed * (LEAD - skip); // (the lead-in's travel at the entry speed)
    this.warp = ahead === null ? (aim && recorded > 0.05 ? Math.max(0.4, Math.min(2.5, travel / recorded)) : 1) : aim && flight > 0.05 ? Math.max(0.4, Math.min(2.5, (travel - ahead) / flight)) : Math.max(0.4, Math.min(2.5, this.pace / Math.max(0.3, flight / event.flight)));
    // (rate: the clip played faster, up to RATE times, so its warped flight carries the body's entry speed, as games
    // scale a traversal's play rate; root velocities are per clip second, so they scale with it)
    this.rate = speed === null || flight < 0.05 ? 1 : Math.max(1, Math.min(RATE, this.pace / (flight / event.flight * this.warp)));
  }
  // (hold: the event stays on its last pose, at rest, until another takes over, as a seat holds the body; from: the pose
  // it fades in from in place of the gait's, as standing up starts from the seated pose; lift: m the seat stands above
  // the recorded one, reached over the flight, or left from it with liftOut)
  get done() { return !this.hold && this.t >= this.length; }
  // given up before take-off (the player let go or turned away): it fades back into the gait over FADE from where it is,
  // having lifted nothing; from take-off on, a move is committed
  get committed() { return this.t >= LEAD; }
  abandon() { if (this.committed) return; Object.assign(this, { rise: 0, clear: 0, hold: false, length: Math.min(this.length, this.t + FADE) }); }
  // the event's channels at its time t: each stretch (before, flight, after) mapped onto its SAMPLES on the grid, read
  // between samples on a Catmull-Rom curve (straight lines between them would turn every joint's speed in a step at
  // each, a pop where a long move's samples lie far apart)
  at(t) {
    const { e } = this, lead = LEAD, f = e.flight, grid = t < lead ? t / lead * SAMPLES : t < lead + f ? SAMPLES + (t - lead) / f * SAMPLES : 2 * SAMPLES + (t - lead - f) / lead * SAMPLES;
    const n = e.curves.length, i = Math.min(n - 2, Math.floor(grid)), w = Math.min(1, grid - i), w2 = w * w, w3 = w2 * w;
    const [p0, p1, p2, p3] = [i - 1, i, i + 1, i + 2].map((k) => e.curves[Math.max(0, Math.min(n - 1, k))]);
    return p1.map((x, c) => 0.5 * (2 * x + (p2[c] - p0[c]) * w + (2 * p0[c] - 5 * x + 4 * p2[c] - p3[c]) * w2 + (3 * x - p0[c] - 3 * p2[c] + p3[c]) * w3));
  }
  // the channels now: the gait's `x` faded into the event's; height against the support it left, corrected to `rise`
  mix(x, dt) {
    const t = (this.t += dt * this.rate), y = this.at(Math.min(t, this.length)), s = Math.max(0, Math.min(1, (t - LEAD) / this.e.flight)), r = Math.min(1, s / RISEN), ease = this.rise > this.e.rise ? r * r * (3 - 2 * r) : s * s * (3 - 2 * s); // (a higher top than recorded is reached by RISEN of the flight, before the feet cross the face, as warp targets are)
    y[1] -= this.drift[0]; y[2] -= this.drift[1];
    if (this.lift) y[3] += this.lift * (this.liftOut ? 1 - smooth(s) : smooth(s)); // (a seat higher or lower than the recorded one: sat down onto it, stood up from it)
    y[3] += -(this.e.support0 ?? 0) + (this.rise - this.e.rise) * ease; // (height over the support it left, landing on the world's box)
    if (this.speed !== null && t < LEAD) { const k = smooth(Math.max(0, (t - LEAD + MERGE) / MERGE)); const own = this.pace / this.rate; y[0] = own + (y[0] * this.warp - own) * k; y[1] *= this.warp * k; } // (the entry speed, merging into the warped flight's over MERGE s)
    else if (t < LEAD + this.e.flight) { y[0] *= this.warp; y[1] *= this.warp; }
    if (this.pace !== this.speed) y[0] *= 1 + (this.speed / this.pace - 1) * (1 - smooth(Math.min(1, (t - this.start) / TURN_BRAKE))); // (braking from the entry speed to the turn's pace)
    if (this.clear && s > 0 && s < 1) y[3] += this.clear * Math.sin(Math.PI * s);
    y[2] *= this.spin; // (a turn turns as far as asked)
    y[0] *= this.rate; y[1] *= this.rate; y[2] *= this.rate;
    if (this.hold && t >= this.length) y[0] = y[1] = y[2] = 0;
    // (the pose it came from only while fading in: fading out, the gait takes over)
    const fade = Math.max(0, Math.min(1, (t - this.start) / FADE, this.hold ? 1 : (this.length - t) / FADE)), w = fade * fade * (3 - 2 * fade), gait = Float64Array.from(this.from && t - this.start < FADE ? this.from : x); gait[3] += this.rise * ease; // (the gait underneath rises with it)
    // (a start, entered from a stand, moves the root as it was recorded from its first frame: the gait under it is the run
    // already asked for, whose speed would lurch the body on)
    const B = (gait.length - 8) / 3, measured = bonesOf(this.e, B), still = this.own && this.speed === null;
    return gait.map((v, c) => (still && c < 3 ? y[c] : v + (y[c] - v) * w * channelWeight(measured, c, B))); // (what the clip did not measure follows the gait)
  }
}
