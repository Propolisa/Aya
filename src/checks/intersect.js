// Intersection: how far the body passes into the world's geometry. The body as a capsule a bone (body.js), each asked of
// the World (World.overlap: the engine's solids, its ground and the items resting where the frame has them); a frame
// reads the deepest part's depth (m). A planted foot touches the ground by design, so it is tested by its bone line
// alone: sinking still counts.
import { z } from 'zod';
import { defineReading } from './reading.js';
import { capsulesOf, scaleOf, endsOf, PARTS } from './body.js';
import { downPoints, planted, round, moveLabel } from './frames.js';

const TOLERANCE = 0.02, LIMIT = 0.05;
// the wrists' order in a frame's `hands`, as the recorders give them
const HANDS = { right: 0, left: 1 };

// a skeleton's capsules and size, found once from the first pose seen
const bodies = new WeakMap();
const bodyOf = (frame) => bodies.get(frame.skeleton) ?? bodies.set(frame.skeleton, { capsules: capsulesOf(frame.skeleton), scale: scaleOf(frame.skeleton, frame.joints) }).get(frame.skeleton);
// whether a part rests by design this frame: a foot down, a hand planted on a surface
const resting = (frame, { kind, side }, exempt) => (kind === 'foot' && exempt.includes('feet') && downPoints(frame, side === 'left' ? 'Left' : 'Right').length > 0)
  || (kind === 'hand' && exempt.includes('hands') && planted(frame.hands?.[HANDS[side]] ?? Infinity));

defineReading({
  id: 'intersect', label: 'Through geometry', unit: 'm', limit: LIMIT, group: 'world',
  describe: "How deep the body passes into the world's geometry: the deepest body part's depth this frame, each part a capsule sized from the skeleton. Needs the World (its overlap) and joint names as the motion skeleton has them",
  settings: z.object({
    tolerance: z.number().nonnegative().default(TOLERANCE).meta({ description: 'Depth that still reads as touching (skin, contact), m' }),
    limit: z.number().nonnegative().default(LIMIT).meta({ description: 'Depth a player sees as passing through, m' }),
    parts: z.array(z.enum(PARTS)).default(PARTS).meta({ description: 'The body parts that count' }),
    planted: z.array(z.enum(['feet', 'hands'])).default(['feet']).meta({ description: 'Parts tested by their bone line alone while they rest on a surface by design' }),
    scale: z.number().positive().default(1).meta({ description: "The parts' thickness against an adult's of the skeleton's size" }),
  }),
  read: ({ tolerance, parts, planted: exempt, scale }) => (frame, prev, world) => {
    if (!world?.overlap) return null;
    const body = bodyOf(frame), through = [];
    for (const c of body.capsules) {
      if (!parts.includes(c.kind)) continue;
      const radius = resting(frame, c, exempt) ? 0 : c.radius * body.scale * scale, ends = endsOf(c, frame.joints, body.scale), hit = world.overlap(...ends, radius, frame.things);
      if (hit?.depth > tolerance) through.push({ part: c.part, ...hit, ends, radius });
    }
    const worst = through.reduce((a, p) => (!a || p.depth > a.depth ? p : a), null);
    return { value: worst?.depth ?? 0, part: worst?.part ?? null, into: worst?.into ?? null, through };
  },
  // the deepest frame, how many frames pass through, and each part's share
  summary: (readings, frames) => {
    const out = { depth: 0, part: null, into: null, frame: null, during: null, frames: 0, parts: {} };
    readings.forEach((r, i) => {
      if (!r?.value) return;
      out.frames++;
      for (const p of r.through) { const s = (out.parts[p.part] ??= { frames: 0, depth: 0 }); s.frames++; s.depth = Math.max(s.depth, round(p.depth, 3)); }
      if (r.value > out.depth) Object.assign(out, { depth: round(r.value, 3), part: r.part, into: r.into, frame: i, during: moveLabel(frames[i]) ?? frames[i].row ?? 'no move' });
    });
    return out;
  },
  score: { label: 'Through', unit: 'm', better: 'lower', of: (s) => s.depth },
  problems: (s, { limit }) => (s.depth > limit ? [`${s.part} ${(s.depth * 100).toFixed(0)} cm into ${s.into} at frame ${s.frame} (${s.during}); ${s.frames} frames through geometry: ${Object.entries(s.parts).sort((a, b) => b[1].frames - a[1].frames).map(([p, x]) => `${p} ${x.frames}`).join(', ')}`] : []),
});
