// Through the body: how far one body part passes into another, each a capsule a bone (body.js). Parts within a few
// joints of each other (an arm and its own shoulder, the trunk's pieces) meet by design and are not compared.
import { z } from 'zod';
import { defineReading } from './reading.js';
import { capsulesOf, scaleOf, endsOf, PARTS } from './body.js';
import { moveLabel, round } from './frames.js';

const TOLERANCE = 0.015, LIMIT = 0.03, APART = 3;
const sub = (a, b) => a.map((v, k) => v - b[k]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp01 = (v) => Math.max(0, Math.min(1, v));

// the closest points of segments ab and cd, and the distance between them
export function closestOf(a, b, c, d) {
  const u = sub(b, a), v = sub(d, c), w = sub(a, c), uu = dot(u, u), uv = dot(u, v), vv = dot(v, v), uw = dot(u, w), vw = dot(v, w);
  const det = uu * vv - uv * uv;
  let s = det > 1e-9 ? clamp01((uv * vw - vv * uw) / det) : 0, t = vv > 1e-9 ? clamp01((uv * s + vw) / vv) : 0;
  s = uu > 1e-9 ? clamp01((uv * t - uw) / uu) : 0;
  const p = a.map((x, k) => x + u[k] * s), q = c.map((x, k) => x + v[k] * t);
  return { p, q, gap: Math.hypot(...sub(p, q)) };
}
export const segmentGap = (a, b, c, d) => closestOf(a, b, c, d).gap;

// joints apart along the skeleton's tree
function hopsOf(parents) {
  const up = (j) => { const path = []; for (let k = j; k >= 0; k = parents[k]) path.push(k); return path; };
  const paths = parents.map((_, j) => up(j));
  return (i, j) => { const pj = new Set(paths[j]), k = paths[i].findIndex((x) => pj.has(x)); return k + paths[j].indexOf(paths[i][k]); };
}
// the pairs of capsules that should never meet: their bones APART joints or more from each other, not both the trunk
const TRUNK = new Set(['torso', 'neck', 'head']);
export function pairsOf(skeleton) {
  const capsules = capsulesOf(skeleton), hops = hopsOf(skeleton.parents), pairs = [];
  capsules.forEach((a, i) => capsules.slice(i + 1).forEach((b) => {
    const near = Math.min(...[a.from, a.to].flatMap((x) => [b.from, b.to].map((y) => hops(x, y))));
    if (near >= APART && !(TRUNK.has(a.kind) && TRUNK.has(b.kind))) pairs.push([a, b]);
  }));
  return pairs;
}
const bodies = new WeakMap();
const bodyOf = (frame) => bodies.get(frame.skeleton) ?? bodies.set(frame.skeleton, { pairs: pairsOf(frame.skeleton), scale: scaleOf(frame.skeleton, frame.joints) }).get(frame.skeleton);

defineReading({
  id: 'self', label: 'Through the body', unit: 'm', limit: LIMIT, group: 'body',
  describe: 'How deep one body part passes into another: the deepest pair this frame, each part a capsule sized from the skeleton. Parts a few joints apart or less are not compared',
  settings: z.object({
    tolerance: z.number().nonnegative().default(TOLERANCE).meta({ description: 'Depth that still reads as touching (skin, cloth), m' }),
    limit: z.number().nonnegative().default(LIMIT).meta({ description: 'Depth a player sees as passing through, m' }),
    parts: z.array(z.enum(PARTS)).default(PARTS).meta({ description: 'The body parts that count' }),
    scale: z.number().positive().default(1).meta({ description: "The parts' thickness against an adult's of the skeleton's size" }),
  }),
  read: ({ tolerance, parts, scale }) => (frame) => {
    const body = bodyOf(frame), through = [];
    for (const [a, b] of body.pairs) {
      if (!parts.includes(a.kind) || !parts.includes(b.kind)) continue;
      const ea = endsOf(a, frame.joints, body.scale), eb = endsOf(b, frame.joints, body.scale), depth = (a.radius + b.radius) * body.scale * scale - segmentGap(...ea, ...eb);
      if (depth > tolerance) through.push({ part: a.part, into: b.part, depth, ends: ea, radius: a.radius * body.scale * scale }, { part: b.part, into: a.part, depth, ends: eb, radius: b.radius * body.scale * scale });
    }
    const worst = through.reduce((w, p) => (!w || p.depth > w.depth ? p : w), null);
    return { value: worst?.depth ?? 0, part: worst?.part ?? null, into: worst?.into ?? null, through };
  },
  summary: (readings, frames) => {
    const out = { depth: 0, part: null, into: null, frame: null, during: null, frames: 0, pairs: {} };
    readings.forEach((r, i) => {
      if (!r?.value) return;
      out.frames++;
      for (const p of r.through) { const s = (out.pairs[`${p.part} / ${p.into}`] ??= { frames: 0, depth: 0 }); s.frames++; s.depth = Math.max(s.depth, round(p.depth, 3)); }
      if (r.value > out.depth) Object.assign(out, { depth: round(r.value, 3), part: r.part, into: r.into, frame: i, during: moveLabel(frames[i]) ?? frames[i].row ?? 'no move' });
    });
    return out;
  },
  score: { label: 'Through', unit: 'm', better: 'lower', of: (s) => s.depth },
  problems: (s, { limit }) => (s.depth > limit ? [`${s.part} ${(s.depth * 100).toFixed(0)} cm into ${s.into} at frame ${s.frame} (${s.during}); ${s.frames} frames through the body`] : []),
});
