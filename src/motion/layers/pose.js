// A pose laid over the motion by hand: bones turned, weighted by bone group, held or played as small DCT curves
import { z } from 'zod';
import { defineLayer } from '../stages.js';
import { boneOf, groupOf, BONE_GROUPS } from '../bones.js';
import { rotationOf } from '../body.js';
import { fromEuler, qexp, qlog, qmul, scaled } from '../kinematics.js';
import { Vec3 } from './target.js';

const Groups = z.partialRecord(z.enum(Object.keys(BONE_GROUPS)), z.number().min(0).max(1));
// a curve's value at u (0 to 1) from its DCT coefficients, 3 a term
const dct = (terms, k, u) => { let v = 0; for (let t = 0; 3 * t < terms.length; t++) v += terms[3 * t + k] * Math.cos(Math.PI * t * u); return v; };
// where a curve is at time t: forth and back over its period when it loops (a DCT's ends are flat, so it never jerks), held at its end once played
const placeAt = (play, t, period) => (play === 'once' ? Math.min(1, t / period) : 1 - Math.abs(((t / period) % 2) - 1));

defineLayer({
  kind: 'pose', category: 'animation', stage: 'pose',
  describe: 'A pose by hand, as manual animation with weight groups: bones turned (Euler degrees in their own frames) and added to the motion or put in its place, each bone group weighted, eased in and out by the layer\'s blend curve. A moving pose is a few DCT coefficients a bone played over a period, never keyframes',
  settings: z.object({
    mode: z.enum(['add', 'replace']).default('add').meta({ description: 'How the pose meets the motion', descriptions: { add: 'Turned on top of the motion', replace: 'The motion\'s turn replaced by the pose\'s' } }),
    bones: z.record(z.string(), Vec3).default({}).meta({ description: 'Each bone\'s turn, Euler XYZ degrees, by chain (its end bone) or bone' }),
    groups: Groups.default({}).meta({ description: 'Each bone group\'s weight; a group left out weighs 1' }),
    play: z.enum(['loop', 'once']).default('loop').meta({ description: 'How the curves play', descriptions: { loop: 'Forth and back over the period, again and again', once: 'Once over the period from when the layer blends in, then held' } }),
    period: z.number().positive().max(30).default(1).meta({ description: 'Seconds a curve plays over' }),
    curves: z.record(z.string(), z.array(Vec3)).default({}).meta({ description: 'Each bone\'s moving turn: its DCT coefficients (Euler XYZ degrees each), the first its mean' }),
  }),
  make: (s, { skeleton }) => {
    const weightOf = (b) => Object.entries(s.groups).reduce((w, [g, v]) => (groupOf(skeleton, g).includes(b) ? v : w), 1);
    const named = [...new Set([...Object.keys(s.bones), ...Object.keys(s.curves)])].map((ref) => [ref, boneOf(skeleton, ref)]).filter(([, b]) => b >= 0);
    const turns = named.map(([ref, bone]) => ({ bone, weight: weightOf(bone), held: Float64Array.from(s.bones[ref] ?? [0, 0, 0]), terms: Float64Array.from((s.curves[ref] ?? []).flat()) })).filter((t) => t.weight > 0);
    const euler = new Float64Array(3), q = new Float64Array(4), own = new Float64Array(4), out = new Float64Array(3);
    return (f) => {
      const m = f.state; m.t = f.weight ? (m.t ?? 0) + f.dt : 0;
      if (!f.weight) return;
      const u = placeAt(s.play, m.t, s.period);
      for (const { bone, weight, held, terms } of turns) {
        for (let k = 0; k < 3; k++) euler[k] = held[k] + dct(terms, k, u);
        const w = f.weight * weight, r = rotationOf(bone);
        fromEuler(q, euler);
        if (s.mode === 'add') { qmul(own, qexp(own, f.x[r], f.x[r + 1], f.x[r + 2]), scaled(q, q, w)); qlog(f.x, r, own); continue; }
        qlog(out, 0, q); for (let k = 0; k < 3; k++) f.x[r + k] += (out[k] - f.x[r + k]) * w;
      }
    };
  },
});
