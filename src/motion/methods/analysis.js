// Analysis: clips into gait cycles, one-off moves and contacts. The first method reads what src/corpus/analysis.js
// made, as today's trained export holds it (src/training/exports.js): its gait parts, every one on the canonical phase,
// are the cycles, and its gameplay events the moves.
import { z } from 'zod';
import { defineMethod } from '../stages.js';
import { unpack } from '../../training/pack.js';
import { qmul, qexp, qlog, qconj, mantles, SAMPLES } from '../../corpus/analysis.js';
import { ROOT, JOINTS, CONTACT_POINTS, rotationOf, contactOf, boneOfChannel } from '../body.js';
import { bonesOf, channelWeight } from '../../corpus/weights.js';
import { SOURCES } from '../../corpus/retarget.js';
import { partnerOf, reflectWxyz } from '../handedness.js';
import { Pose } from '../kinematics.js';
import { WIDTH } from '../target.js';

// the default locomotion, with no style asked: HOLD, the runners, the swimmers, 100STYLE's Neutral
// ACCAD's walks and runs and CMU's picked ones
const PLAIN_SETS = ['hold', 'dijon', 'bath', 'dorn', 'swim'];
const plain = (clip) => PLAIN_SETS.includes(clip.set) || clip.style === 'Neutral' || /^(ACCAD|CMU) (walk|run)$/.test(clip.style);

// a move's kind, as src/training/event-player.js eventKind names it (a labelled one by its label); a rise a mantle with
// the hands on the top, else a step (corpus/analysis.js mantles)
export const moveKind = (e) => (e.label ? e.label.kind : e.stop ? 'stop' : e.start ? 'start' : e.seat ? e.seat.kind : e.lift ? e.lift.kind : e.reach ? 'reach' : e.turn ? 'turn' : mantles(e) ? 'mantle' : e.rise > 0.1 ? 'step' : e.rise < -0.1 ? 'down' : 'jump');

// (a foot standing still, under STILL m/s, for PLANTED s or more while the body passes over it at PASSING m/s within a
// level move's flight is set on what it crosses: stairs or an obstacle traversed, not a jump, whatever the ground
// contacts say; a jump's feet hang still only at its top, the body still too)
const STILL = 0.4, PASSING = 1, PLANTED = 0.04, FEET = ['RightToe', 'LeftToe', 'RightAnkle', 'LeftAnkle'];
export function plantsInFlight(e, skeleton) {
  const pose = new Pose({ names: skeleton.names, parents: skeleton.parents, rest: skeleton.offsets, meanQ: skeleton.meanQ }), feet = FEET.map((n) => skeleton.names.indexOf(n)).filter((b) => b >= 0);
  const dt = e.flight / SAMPLES, at = [0, 0, 0]; let heading = 0, before = null, still = 0;
  for (const x of e.curves.slice(SAMPLES, 2 * SAMPLES + 1)) {
    pose.update(x, { heading, position: at, base: 0 });
    const now = feet.map((b) => [...pose.joint[b]]);
    still = before && Math.hypot(x[ROOT.forward], x[ROOT.side]) > PASSING && now.some((p, i) => Math.hypot(p[0] - before[i][0], p[1] - before[i][1], p[2] - before[i][2]) / dt < STILL) ? still + dt : 0;
    if (still >= PLANTED) return true;
    before = now; heading += x[ROOT.turn] * dt;
    at[0] += (Math.sin(heading) * x[ROOT.forward] + Math.cos(heading) * x[ROOT.side]) * dt; at[2] += (Math.cos(heading) * x[ROOT.forward] - Math.sin(heading) * x[ROOT.side]) * dt;
  }
  return false;
}
const kindOf = (e, skeleton) => { const kind = moveKind(e); return kind === 'jump' && plantsInFlight(e, skeleton) ? 'traverse' : kind; };

// Moves' joints their clips measured less than fully (corpus/weights.js), filled as the moves that measured them have
// them: kNN imputation, the mean of the NEIGHBOURS nearest (of its kind, where enough are) over the joints it measured,
// each sample on the shared grid so the fill keeps their timing, blended by its weights. So a partial clip's move
// never plays a missing arm at rest.
const NEIGHBOURS = 4;
export function filled(moves, B) {
  const C = moves[0]?.curves[0].length ?? 0, joint = (c) => c >= ROOT.height + 1 && c < C - CONTACT_POINTS.length;
  return moves.map((m) => {
    if (!m.weight) return m;
    // (weights against its best measured joint: a set trusted less as a whole, the generated one, keeps its own poses)
    const best = Math.max(...m.weight) || 1, u = Array.from({ length: C }, (_, c) => (joint(c) ? Math.min(1, channelWeight(m.weight, c, B) / best) : 1));
    const seen = u.flatMap((w, c) => ((c === ROOT.height || joint(c)) && w ? [c] : [])), missed = u.flatMap((w, c) => (w < 1 ? [c] : []));
    const donors = moves.filter((o) => o !== m && missed.every((c) => channelWeight(o.weight, c, B) >= 1)), kin = donors.filter((o) => o.kind === m.kind);
    if (!donors.length) return m;
    const gap = (o) => m.curves.reduce((a, r, t) => a + seen.reduce((s, c) => s + u[c] * (r[c] - o.curves[t][c]) ** 2, 0), 0);
    const near = (kin.length >= NEIGHBOURS ? kin : donors).map((o) => [gap(o), o]).sort((a, b) => a[0] - b[0]).slice(0, NEIGHBOURS).map(([, o]) => o);
    return { ...m, curves: m.curves.map((r, t) => Array.from(r, (x, c) => (u[c] >= 1 ? x : u[c] * x + (1 - u[c]) * near.reduce((s, o) => s + o.curves[t][c], 0) / near.length))) };
  });
}

// the corpus from an export's bytes (unzipped): the skeleton, cycles, moves, and the prior and slope training fitted;
// each cycle's and move's joint weights where its clip measured less than all (`weight`, per bone)
export function corpusOfExport(bytes) {
  const x = unpack(bytes), clips = new Map(x.clips.map((c) => [c.name, c])), B = x.skeleton.names.length;
  const clipOf = (name) => { const clip = clips.get(name) ?? { name }; return { ...clip, plain: plain(clip) }; };
  return {
    skeleton: { names: x.skeleton.names, parents: x.skeleton.parents, offsets: x.skeleton.offsets, tips: x.skeleton.tips, meanQ: x.meanQ },
    cycles: x.parts.map(({ start, period, mean, re, im, weight, clip }) => ({ start, period, mean, re, im, ...(weight && { weight }), clip: clipOf(clip) })),
    moves: filled(x.events.map((e) => ({ kind: kindOf(e, { ...x.skeleton, meanQ: x.meanQ }), curves: e.curves, weight: bonesOf(e, B), takeoff: e.takeoff, landing: e.landing, flight: e.flight, turn: e.turn ?? 0, rise: e.rise, forward: e.forward, box: e.box, unmeasured: e.unmeasured ?? [], clip: clipOf(e.clip) })), B),
    prior: x.prior, slope: x.slope,
  };
}

// a pose's channels mirrored across the body's middle, as motion matching's mirror tables do: each bone turned as its
// partner on the other side is, reflected (its x axis the body's side), the root's sideways speed and turn negated, and
// the feet's contacts swapped
export function mirrorOf({ names, meanQ }) {
  const C = JOINTS + 3 * names.length + CONTACT_POINTS.length, partner = names.map((n) => names.indexOf(partnerOf(n))), contacts = CONTACT_POINTS.map((p) => CONTACT_POINTS.indexOf(partnerOf(p)));
  return (row) => {
    const out = new Array(C);
    out[ROOT.forward] = row[ROOT.forward]; out[ROOT.side] = -row[ROOT.side]; out[ROOT.turn] = -row[ROOT.turn]; out[ROOT.height] = row[ROOT.height];
    names.forEach((_, b) => {
      const r = rotationOf(b), q = qmul(meanQ[b], qexp([row[r], row[r + 1], row[r + 2]]));
      out.splice(rotationOf(partner[b]), 3, ...qlog(qmul(qconj(meanQ[partner[b]]), reflectWxyz(q))));
    });
    contacts.forEach((p, k) => { out[contactOf(C, p)] = row[contactOf(C, k)]; });
    return out;
  };
}
// a move's mirrored twin: its turn the other way, its channels mirrored (and those not measured on the other side)
function mirrorMove(move, mirror, skeleton) {
  const partner = (b) => skeleton.names.indexOf(partnerOf(skeleton.names[b])), channel = (c) => (c < JOINTS ? c : rotationOf(partner(boneOfChannel(c))) + (c - JOINTS) % 3);
  return { ...move, curves: move.curves.map(mirror), turn: -move.turn, unmeasured: move.unmeasured.map(channel), weight: move.weight && move.weight.map((_, b) => move.weight[partner(b)]) };
}
// a cycle's mirrored twin, half a cycle on, where the other foot is as this one was
function mirrorCycle(cy, mirror, skeleton) {
  const K = cy.re.length, N = 4 * K, rows = Array.from({ length: N }, (_, i) => {
    const at = 2 * Math.PI * i / N + Math.PI; return mirror(Array.from(cy.mean, (m, c) => cy.re.reduce((x, re, k) => x + re[c] * Math.cos((k + 1) * at) - cy.im[k][c] * Math.sin((k + 1) * at), m)));
  }), wave = (f) => Float64Array.from(cy.mean, (_, c) => rows.reduce((a, row, i) => a + row[c] * f(2 * Math.PI * i / N), 0) / N), each = (f) => Array.from({ length: K }, (_, k) => wave((at) => 2 * f((k + 1) * at)));
  return { ...cy, mean: wave(() => 1), re: each(Math.cos), im: each((a) => -Math.sin(a)), ...(cy.weight && { weight: cy.weight.map((_, b) => cy.weight[skeleton.names.indexOf(partnerOf(skeleton.names[b]))]) }) };
}
// the moves a model mirrors: none, the turns, or all
const MIRRORED = { none: () => false, turns: (m) => m.kind === 'turn', all: () => true };

// how far apart two cycles travel, 1 where they answer the same ask (target.js WIDTH)
const apart = (a, b) => WIDTH.reduce((d, w, c) => d + ((a.mean[c] - b.mean[c]) / w) ** 2, 0);
const grouped = (list, key) => [...list.reduce((m, x) => m.set(key(x), [...(m.get(key(x)) ?? []), x]), new Map()).values()];
// each take's cycles, one for each way it travels: of those that answer the same ask the one nearest the rest, so a
// minute at one pace on a belt has one say in the gait, not one for every stride
function onceEach(cycles) {
  const kept = new Set();
  for (let left of grouped(cycles, (cy) => cy.clip.name)) while (left.length) {
    const alike = left.map((a) => left.filter((b) => apart(a, b) <= 1)), most = Math.max(...alike.map((l) => l.length)), off = (i) => alike[i].reduce((d, b) => d + apart(left[i], b), 0);
    const pick = alike.map((l, i) => i).filter((i) => alike[i].length === most).reduce((a, b) => (off(b) < off(a) ? b : a));
    kept.add(left[pick]); left = left.filter((b) => !alike[pick].includes(b));
  }
  return cycles.filter((cy) => kept.has(cy));
}
// each performer has one say in the plain gait at a pace, however many takes they gave (HOLD is one man), one who runs
// with their arms tucked hardly any in the arms, and one who runs flat, the hips hardly rising, hardly any in a run but in the arms:
// enough to play where no other is near; an acted style has `acted` of its share
const ARM = /Collar|Shoulder|Elbow|Wrist/, TUCKED = 0.02, FLAT = 0.02, RUNS = 3; // (m/s: a walker's fastest is no run)
const performerOf = ({ set = '100style', name }) => (['100style', 'hold'].includes(set) ? set : name.split('_')[0]);
function shared(cycles, names, { tucked, flat, acted }) {
  const plains = cycles.filter((cy) => cy.clip.plain), mean = (l) => (l.length ? l.reduce((a, b) => a + b) / l.length : 1);
  const plainly = new Map(grouped(plains, (cy) => performerOf(cy.clip)).flatMap((own) => own.map((a) => [a, 1 / own.filter((b) => apart(a, b) <= 1).length])));
  return cycles.map((cy) => {
    const say = plainly.get(cy) ?? mean(plains.filter((b) => apart(cy, b) <= 1).map((b) => plainly.get(b))), arms = tucked.includes(cy.clip.set) ? TUCKED : 1, runs = flat.includes(cy.clip.set) && cy.mean[ROOT.forward] > RUNS ? FLAT : 1;
    return { ...cy, weight: names.map((n, b) => +((cy.weight?.[b] ?? 1) * say * (cy.clip.plain ? 1 : acted) * (ARM.test(n) ? arms : runs)).toFixed(5)) };
  });
}
// people recorded with one joint in the back turn it all in one of ours: what our joints there turn together, about the pose they turn from, is had by each in equal parts
const BACK = ['Chest', 'Chest2', 'Chest3', 'Chest4'], ONE_JOINTED = new Set(Object.keys(SOURCES).filter((set) => SOURCES[set].spine?.length === 3));
function backSpread(cycles, names) {
  const own = BACK.map((n) => rotationOf(names.indexOf(n))), even = (row) => { const out = Array.from(row); for (let e = 0; e < 3; e++) { const each = own.reduce((s, r) => s + row[r + e], 0) / own.length; for (const r of own) out[r + e] = each; } return out; };
  return cycles.map((cy) => (ONE_JOINTED.has(cy.clip.set) ? { ...cy, re: cy.re.map(even), im: cy.im.map(even) } : cy));
}
// a performer's fastest stride straight ahead played faster, by up to `most` of its pace and never past the fastest
// anyone was recorded at, so a pace few reach has more than their one way of running: every speed goes up with it, and
// the hips' rise and fall down by its square, as nothing falls faster than gravity has it
function quickened(cycles, most) {
  const ahead = cycles.filter((cy) => cy.clip.plain && Math.abs(cy.mean[ROOT.side]) < WIDTH[1] && Math.abs(cy.mean[ROOT.turn]) < WIDTH[2]), pace = (cy) => cy.mean[ROOT.forward], top = Math.max(...ahead.map(pace));
  const faster = (cy, by) => ({ ...cy, period: cy.period / by, mean: cy.mean.map((v, c) => (c <= ROOT.turn ? v * by : v)), ...Object.fromEntries(['re', 'im'].map((k) => [k, cy[k].map((row) => row.map((v, c) => (c <= ROOT.turn ? v * by : c === ROOT.height ? v / by ** 2 : v)))])) });
  return grouped(ahead, (cy) => performerOf(cy.clip)).flatMap((own) => { const best = own.reduce((a, b) => (pace(b) > pace(a) ? b : a)), out = []; if (pace(best) > RUNS) for (let v = pace(best) + WIDTH[0]; v <= Math.min(top, most * pace(best)); v += WIDTH[0]) out.push(faster(best, v / pace(best))); return out; });
}

defineMethod('analysis', {
  name: 'export', describe: "Today's trained export: its gait parts as cycles, its gameplay events as moves",
  settings: z.object({
    tucked: z.array(z.string()).default([]).meta({ description: 'The mocap sets whose arms count for little, as people running with their arms tucked: the gait takes their legs and trunk, and its arms from the others' }),
    flat: z.array(z.string()).default([]).meta({ description: 'The mocap sets whose people run flat, their hips hardly rising: a run is taken from the others where any are near' }),
    acted: z.number().min(0).max(1).default(1).meta({ description: 'How much say an acted walk or run (angry, strutting, groping in the dark) has in the gait beside a plain one, whose posture it would lend: a little plays only where no plain one is near. As a style it plays whole' }),
    back: z.enum(['recorded', 'spread']).default('recorded').meta({ description: "The back of people recorded with one joint in it, as the runners are", descriptions: { recorded: 'Turns where that joint lies, in one of ours', spread: 'Turns along its whole length, each of our joints an equal part' } }),
    repeats: z.enum(['kept', 'once']).default('kept').meta({ description: "A take's cycles that travel alike", descriptions: {
      kept: 'Each counts, so a long steady take outweighs a short one', once: 'One stands for them all, and every performer has the same say at a pace' } }),
    quicken: z.number().min(1).max(1.5).default(1).meta({ description: "How much faster than recorded a runner's fastest stride may play, so the fastest paces have more than one runner (1: as recorded)" }),
    sides: z.enum(['recorded', 'even']).default('recorded').meta({ description: "The gait's two sides", descriptions: {
      recorded: 'As recorded: a performer may swing one arm further than the other', even: 'Every cycle has a mirrored twin, so neither side leads' } }),
    mirror: z.enum(['none', 'turns', 'all']).default('turns').meta({ description: 'The moves given a mirrored twin, so each plays either way', descriptions: {
      none: 'As recorded', turns: 'The turns, which the recordings make far more often to the left than to the right', all: 'Every move' } }),
  }),
  make: ({ tucked, flat, acted, back, repeats, quicken, sides, mirror }) => (bytes) => {
    const whole = corpusOfExport(bytes), read = back === 'spread' ? { ...whole, cycles: backSpread(whole.cycles, whole.skeleton.names) } : whole, once = repeats === 'once' ? onceEach(read.cycles) : read.cycles, taken = quicken > 1 ? [...once, ...quickened(once, quicken)] : once, cycles = repeats === 'once' || tucked.length || flat.length || acted < 1 ? shared(taken, read.skeleton.names, { tucked, flat, acted }) : taken, flip = mirrorOf(read.skeleton);
    return { ...read, cycles: sides === 'even' ? [...cycles, ...cycles.map((cy) => mirrorCycle(cy, flip, read.skeleton))] : cycles, moves: [...read.moves, ...read.moves.filter(MIRRORED[mirror]).map((m) => mirrorMove(m, flip, read.skeleton))] };
  },
});
