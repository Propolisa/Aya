// Moves: how one-off moves are coded. A move is the analysis's 49 samples per channel (src/corpus/analysis.js
// eventsOf: 16 over the lead-in, 16 over the flight, 17 over the landing), plus its labels. A turn carries its heading
// change as a label and its turn rate as a profile of that change, so it plays at any angle. The first method keeps the
// fewest cosine (DCT-II) coefficients per channel that hold the move within a tolerance; keyframes keep the samples.
// A coded move is a record of fields: the labels, then the method's own; each field is quantized on its own scale, and
// an exact field (a count, the kind) keeps whole numbers as they are.
import { z } from 'zod';
import { defineMethod } from '../stages.js';
import { LEAD, SAMPLES, qconj, qexp, qlog, qmul } from '../../corpus/analysis.js';
import { JOINTS, ROOT, CONTACT_POINTS } from '../body.js';
import { skeletonChain } from '../bones.js';

export const MOVE_KINDS = ['start', 'stop', 'turn', 'mantle', 'step', 'jump', 'down', 'reach', 'pick', 'put', 'sit', 'stand', 'roll', 'wall-run', 'wall-kick', 'hang', 'climb-up'];
const LABELS = ['kind', 'flight', 'turn', 'rise', 'forward', 'height', 'distance', 'entry', 'exit'];
const N = 3 * SAMPLES + 1, mean = (rows, c) => rows.reduce((a, r) => a + r[c], 0) / rows.length;
const labelsOf = (m) => [MOVE_KINDS.indexOf(m.kind), m.flight, m.turn, m.rise, m.forward, m.box?.height ?? 0, m.box?.distance ?? 0, mean(m.curves.slice(0, SAMPLES), ROOT.forward), mean(m.curves.slice(2 * SAMPLES), ROOT.forward)];
const labelFields = () => LABELS.map((name, k) => ({ code: 'label', k, exact: name === 'kind' }));
const readLabels = (values) => Object.fromEntries(LABELS.map((name, k) => [name, name === 'kind' ? MOVE_KINDS[values[k]] : values[k]]));
// a turn's turn rate as a share of its heading change per second
const normalizedTurn = (m) => (m.kind === 'turn' && Math.abs(m.turn) > 0.1 ? m.turn : 1);
const channelOf = (m, c) => { const s = c === ROOT.turn ? normalizedTurn(m) : 1; return m.curves.map((r) => r[c] / s); };
// a traversal move's upper body (each bone's turn but the pelvis' and legs') smoothed over a Gaussian `sigma` s wide in
// its own time, zero phase (as mocap is cleaned), each sample weighed by the time it stands for
const timeOf = (m) => m.curves.map((_, i) => (i < SAMPLES ? LEAD * i / SAMPLES : i < 2 * SAMPLES ? LEAD + m.flight * (i - SAMPLES) / SAMPLES : LEAD + m.flight + LEAD * (i - 2 * SAMPLES) / SAMPLES));
const upperOf = (skeleton) => { const lower = new Set(['pelvis', 'left_leg', 'right_leg'].flatMap((id) => skeletonChain(skeleton, id).bones)); return new Set(skeleton.names.flatMap((n, b) => (lower.has(n) ? [] : [0, 1, 2].map((k) => JOINTS + 3 * b + k)))); };
const TRAVERSAL = ['mantle', 'step', 'jump', 'down'];
function cleaned(m, sigma, upper) {
  if (!sigma || !TRAVERSAL.includes(m.kind)) return m;
  const t = timeOf(m), span = t.map((v, i) => ((t[i + 1] ?? v) - (t[i - 1] ?? v)) / 2);
  const curves = m.curves.map((row, i) => {
    const w = t.map((u, j) => span[j] * Math.exp(-0.5 * ((u - t[i]) / sigma) ** 2)), sum = w.reduce((a, v) => a + v, 0);
    return row.map((v, c) => (upper.has(c) ? m.curves.reduce((a, r, j) => a + r[c] * w[j], 0) / sum : v));
  });
  return { ...m, curves };
}
const Clean = z.number().min(0).max(0.1).default(0).meta({ description: "Seconds a Gaussian smooths each traversal move's upper body over (spine, head and arms of a mantle, step, jump or drop), zero phase, as mocap is cleaned, so a synthetic clip's violent swing plays as a person's; its legs, root and contacts as recorded (0: as recorded)" });

// the sample position (0 to 48) at t s into a move of this flight: straight between the landmarks (take-off, landing),
// or (smooth) a monotone cubic through them (Fritsch and Butland), so the pace of the samples never jumps at a landmark
// and a joint's velocity carries through it
export function sampleAt(t, flight, smooth = false) {
  const knots = [0, LEAD, LEAD + flight, 2 * LEAD + flight], i = t < LEAD ? 0 : t < LEAD + flight ? 1 : 2, span = knots[i + 1] - knots[i], s = Math.max(0, Math.min(1, (t - knots[i]) / span));
  if (!smooth) return SAMPLES * (i + s);
  const pace = knots.slice(1).map((k, j) => SAMPLES / (k - knots[j])), slope = (j) => (j === 0 ? pace[0] : j === 3 ? pace[2] : 2 * pace[j - 1] * pace[j] / (pace[j - 1] + pace[j]));
  const h00 = 2 * s ** 3 - 3 * s ** 2 + 1, h10 = s ** 3 - 2 * s ** 2 + s, h01 = -2 * s ** 3 + 3 * s ** 2, h11 = s ** 3 - s ** 2;
  return SAMPLES * i * h00 + span * slope(i) * h10 + SAMPLES * (i + 1) * h01 + span * slope(i + 1) * h11;
}
// a decoded move: its labels, its lead-in and length in seconds, and its channels at t s into it (a turn at `angle` rad,
// else as recorded), played through its samples by Catmull-Rom as the analysis samples moves, each joint along the
// short turn between neighbouring samples (a roll past half a circle turns on through it rather than back)
const playable = (labels, valueAt, smooth) => {
  let rows = null, spins = null;
  const decoded = (C) => Array.from({ length: N }, (_, i) => { const r = new Float64Array(C); for (let c = 0; c < C; c++) r[c] = valueAt(c, i); return r; });
  const row = (k, C) => (rows ??= decoded(C))[Math.max(0, Math.min(N - 1, k))];
  // (each sample's joints as quaternions, and the short turn to each sample from the one before, made once)
  const spun = (C) => (spins ??= (() => {
    const joints = Array.from({ length: (C - CONTACT_POINTS.length - JOINTS) / 3 }, (_, j) => JOINTS + 3 * j);
    const q = Array.from({ length: N }, (_, i) => joints.map((ch) => rotationAt(row(i, C), ch))), at = (k) => q[Math.max(0, Math.min(N - 1, k))];
    return { q, turn: Array.from({ length: N + 1 }, (_, k) => at(k).map((Q, j) => turnFrom(at(k - 1)[j], Q))) };
  })());
  return {
    ...labels, lead: LEAD, duration: 2 * LEAD + labels.flight,
    sample(t, out, angle = labels.turn) { return this.atSample(sampleAt(t, labels.flight, smooth), out, angle); },
    // one root channel of its C at t s, as sample gives it, its joints left out
    rootAt(t, ch, C, angle = labels.turn) {
      const u = sampleAt(t, labels.flight, smooth), i = Math.max(0, Math.min(N - 2, Math.floor(u))), v = spline(row(i - 1, C)[ch], row(i, C)[ch], row(i + 1, C)[ch], row(i + 2, C)[ch], u - i);
      return ch === ROOT.turn && labels.kind === 'turn' && Math.abs(labels.turn) > 0.1 ? v * angle : v;
    },
    // its channels at sample position u
    atSample(u, out, angle = labels.turn) {
      const i = Math.max(0, Math.min(N - 2, Math.floor(u))), s = u - i, [a, b, c, d] = [i - 1, i, i + 1, i + 2].map((k) => row(k, out.length));
      for (let ch = 0; ch < out.length; ch++) out[ch] = spline(a[ch], b[ch], c[ch], d[ch], s);
      const { q, turn } = spun(out.length);
      for (let j = 0, ch = JOINTS; ch < out.length - CONTACT_POINTS.length; ch += 3, j++) turned(q[i][j], turn[i][j], turn[i + 1][j], turn[i + 2][j], s, ch, out);
      if (labels.kind === 'turn' && Math.abs(labels.turn) > 0.1) out[ROOT.turn] *= angle;
      return out;
    },
  };
};
// Catmull-Rom from b (s = 0) to c (s = 1)
const spline = (a, b, c, d, s) => b + 0.5 * s * (c - a + s * (2 * a - 5 * b + 4 * c - d + s * (3 * (b - c) + d - a)));
// a joint's rotation vector at s between samples b (its rotation B) and c: Catmull-Rom over each sample's short turn from
// the one before (ab, bc, cd), laid end to end from b
const rotationAt = (row, ch) => qexp([row[ch], row[ch + 1], row[ch + 2]]), turnFrom = (p, q) => qlog(qmul(qconj(p), q));
function turned(B, ab, bc, cd, s, ch, out) {
  const r = qlog(qmul(B, qexp([0, 1, 2].map((k) => spline(-ab[k], 0, bc[k], bc[k] + cd[k], s)))));
  out[ch] = r[0]; out[ch + 1] = r[1]; out[ch + 2] = r[2];
}

// ---- DCT-II: coefficients c_j with x_i = sum_j c_j cos(pi / N (i + 1/2) j)
const COS = Array.from({ length: N }, (_, j) => Float64Array.from({ length: N }, (_, i) => Math.cos(Math.PI / N * (i + 0.5) * j)));
const dct = (v) => Array.from({ length: N }, (_, j) => v.reduce((a, x, i) => a + x * COS[j][i], 0) * (j ? 2 : 1) / N);
const idct = (c, i) => { let x = 0; for (let j = 0; j < c.length; j++) x += c[j] * COS[j][i]; return x; };
// the fewest leading coefficients of each channel of `group` (channels played together, as a joint's three) whose sum
// stays within `tolerance` of the samples, measured as the group's vector error at every sample
function countsFor(group, tolerance) {
  const coefs = group.map(dct), recon = group.map(() => new Float64Array(N)), counts = group.map(() => 0);
  const miss = (g) => { let worst = 0; for (let i = 0; i < N; i++) worst = Math.max(worst, Math.abs(group[g][i] - recon[g][i])); return worst; };
  const error = () => { let worst = 0; for (let i = 0; i < N; i++) { let s = 0; for (let g = 0; g < group.length; g++) s += (group[g][i] - recon[g][i]) ** 2; worst = Math.max(worst, Math.sqrt(s)); } return worst; };
  while (error() > tolerance) {
    const g = group.map((_, k) => k).filter((k) => counts[k] < N).sort((a, b) => miss(b) - miss(a))[0];
    if (g === undefined) break;
    const j = counts[g]++; for (let i = 0; i < N; i++) recon[g][i] += coefs[g][j] * COS[j][i];
  }
  return group.map((_, g) => coefs[g].slice(0, counts[g]));
}
const DEG = Math.PI / 180;
// each channel's group and tolerance: the root's speeds, turn and height on their own, each joint's three together, the contacts on their own
function groups(C, t, m) {
  const joints = (C - JOINTS - 4) / 3, turn = t.turn / Math.abs(normalizedTurn(m));
  return [[[ROOT.forward], t.speed], [[ROOT.side], t.speed], [[ROOT.turn], turn], [[ROOT.height], t.height],
    ...Array.from({ length: joints }, (_, b) => [[JOINTS + 3 * b, JOINTS + 3 * b + 1, JOINTS + 3 * b + 2], t.degrees * DEG]),
    ...[0, 1, 2, 3].map((p) => [[C - 4 + p], t.contact])];
}
const Timing = z.enum(['linear', 'smooth']).default('linear').meta({ description: 'How time runs between a move\'s landmarks: a smooth pace, or straight lines whose pace jumps at take-off and landing' });
const Tolerance = z.object({
  timing: Timing,
  clean: Clean,
  degrees: z.number().positive().default(0.5).meta({ description: "Largest error of a joint's rotation, degrees" }),
  speed: z.number().positive().default(0.05).meta({ description: 'Largest error of the root speeds, m/s' }),
  turn: z.number().positive().default(0.05).meta({ description: 'Largest error of the turn rate, rad/s' }),
  height: z.number().positive().default(0.01).meta({ description: 'Largest error of the root height, m' }),
  contact: z.number().positive().default(0.05).meta({ description: 'Largest error of a contact' }),
});

defineMethod('moves', {
  name: 'dct', describe: 'The fewest cosine coefficients per channel that hold each move within a tolerance',
  settings: Tolerance,
  make: (tolerance) => (moves, skeleton) => {
    const C = moves[0]?.curves[0].length ?? 0, upper = tolerance.clean ? upperOf(skeleton) : null, fields = [...labelFields(), ...Array.from({ length: C }, (_, c) => ({ code: 'count', c, exact: true })), ...Array.from({ length: C }, (_, c) => ({ code: 'dct', c }))];
    const records = moves.map((recorded) => {
      const m = cleaned(recorded, tolerance.clean, upper), coefs = new Array(C);
      for (const [channels, tol] of groups(C, tolerance, m)) countsFor(channels.map((c) => channelOf(m, c)), tol).forEach((k, g) => (coefs[channels[g]] = k));
      const values = [...labelsOf(m), ...coefs.map((k) => k.length), ...coefs.flat()];
      const slots = [...LABELS.keys(), ...Array.from({ length: C }, (_, c) => LABELS.length + c), ...coefs.flatMap((k, c) => k.map(() => LABELS.length + C + c))];
      return { values, slots };
    });
    return { fields, records };
  },
  read: ({ timing }) => (q, scales, C) => {
    const L = LABELS.length, labels = readLabels(Array.from({ length: L }, (_, k) => q[k] * scales[k])), coefs = []; let at = L + C;
    for (let c = 0; c < C; c++) { const n = q[L + c]; coefs.push(Float64Array.from(q.subarray(at, at + n), (v) => v * scales[L + C + c])); at += n; }
    return playable(labels, (c, i) => idct(coefs[c], i), timing === 'smooth');
  },
});

defineMethod('moves', {
  name: 'keyframes', describe: "The analysis's 49 samples per channel as they are",
  settings: z.object({ timing: Timing, clean: Clean }),
  make: ({ clean }) => (moves, skeleton) => {
    const C = moves[0]?.curves[0].length ?? 0, upper = clean ? upperOf(skeleton) : null, fields = [...labelFields(), ...Array.from({ length: C }, (_, c) => ({ code: 'sample', c }))];
    return { fields, records: moves.map((recorded) => { const m = cleaned(recorded, clean, upper); return { values: [...labelsOf(m), ...Array.from({ length: C }, (_, c) => channelOf(m, c)).flat()], slots: [...LABELS.keys(), ...Array.from({ length: C * N }, (_, i) => LABELS.length + Math.floor(i / N))] }; }) };
  },
  read: ({ timing }) => (q, scales, C) => {
    const L = LABELS.length, labels = readLabels(Array.from({ length: L }, (_, k) => q[k] * scales[k]));
    const samples = Array.from({ length: C }, (_, c) => Float64Array.from(q.subarray(L + c * N, L + (c + 1) * N), (v) => v * scales[L + c]));
    return playable(labels, (c, i) => samples[c][i], timing === 'smooth');
  },
});
