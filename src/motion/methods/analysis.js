// Analysis: clips into gait cycles, one-off moves and contacts. The first method reads what src/corpus/analysis.js
// made, as today's trained export holds it (src/training/exports.js): its gait parts, every one on the canonical phase,
// are the cycles, and its gameplay events the moves.
import { z } from 'zod';
import { defineMethod } from '../stages.js';
import { unpack } from '../../training/pack.js';
import { qmul, qexp, qlog, qconj, mantles, SAMPLES } from '../../corpus/analysis.js';
import { ROOT, JOINTS, CONTACT_POINTS, rotationOf, contactOf, boneOfChannel } from '../body.js';
import { bonesOf, channelWeight } from '../../corpus/weights.js';
import { partnerOf, reflectWxyz } from '../handedness.js';
import { Pose } from '../kinematics.js';

// the default locomotion, with no style asked: HOLD, the runners, 100STYLE's Neutral
// and ACCAD's walks and runs
const PLAIN_SETS = ['hold', 'dijon', 'bath', 'dorn'];
const plain = (clip) => PLAIN_SETS.includes(clip.set) || clip.style === 'Neutral' || /^ACCAD (walk|run)$/.test(clip.style);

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
// the moves a model mirrors: none, the turns, or all
const MIRRORED = { none: () => false, turns: (m) => m.kind === 'turn', all: () => true };

defineMethod('analysis', {
  name: 'export', describe: "Today's trained export: its gait parts as cycles, its gameplay events as moves",
  settings: z.object({ mirror: z.enum(['none', 'turns', 'all']).default('turns').meta({ description: 'The moves given a mirrored twin, so each plays either way', descriptions: {
    none: 'As recorded', turns: 'The turns, which the recordings make far more often to the left than to the right', all: 'Every move' } }) }),
  make: ({ mirror }) => (bytes) => {
    const corpus = corpusOfExport(bytes), flip = mirrorOf(corpus.skeleton);
    return { ...corpus, moves: [...corpus.moves, ...corpus.moves.filter(MIRRORED[mirror]).map((m) => mirrorMove(m, flip, corpus.skeleton))] };
  },
});
