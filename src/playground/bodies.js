// Characters playing together keep out of each other, as games keep their capsules apart: each meets the others in its
// World as upright capsules its rays hit, so a steer that slides along walls slides along them, and what overlap is left
// is eased apart after each one's steps, each giving way half. A Character standing still holds up a hand the others
// can high five (markup tagged high-five, as the High Five rule looks for).

import { boneNamed } from '../motion/bones.js';

// (m: a body's capsule; s: the half-life an overlap eases out in; m of overlap never exceeded; m/s under which a body
// stands still; m over the ground a held-up hand is marked at, and its size)
const BODY = { radius: 0.3, height: 1.8 }, EASE = 0.05, MOST = 0.1, STILL = 0.15, HAND = { up: 1.5, size: 0.15 };
const ease = (dt) => 1 - Math.exp(-dt * Math.LN2 / EASE);

// where a ray first meets an upright capsule standing at `at` ([x, ground, z]), as far along it as `far`, or null (a
// ray from inside it meets nothing: the easing apart frees it)
function rayCapsule(from, dir, far, at) {
  const ox = from[0] - at[0], oz = from[2] - at[2], a = dir[0] ** 2 + dir[2] ** 2;
  if (a < 1e-9 || ox * ox + oz * oz <= BODY.radius ** 2) return null;
  const b = 2 * (ox * dir[0] + oz * dir[2]), disc = b * b - 4 * a * (ox * ox + oz * oz - BODY.radius ** 2);
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a), y = from[1] + dir[1] * t;
  if (t < 0 || t > far || y < at[1] || y > at[1] + BODY.height) return null;
  const hit = from.map((v, k) => v + dir[k] * t), n = [hit[0] - at[0], 0, hit[2] - at[2]].map((v) => v / BODY.radius);
  return { at: hit, normal: n, tags: ['character'], distance: t };
}

// A World in which the Characters `others()` gives ([{ at }]) stand as capsules, and the hand marked `own` is not markup
export function worldAmong(world, own, others) {
  const ray = (from, dir, far) => {
    const l = Math.hypot(...dir), unit = dir.map((v) => v / l), hit = world.ray(from, dir, far);
    let best = hit && { ...hit, distance: Math.hypot(...hit.at.map((v, k) => v - from[k])) };
    for (const o of others()) { const h = rayCapsule(from, unit, best?.distance ?? far, o.at); if (h) best = h; }
    if (!best) return null;
    const { distance, ...found } = best;
    return { data: null, ...found };
  };
  return { ...world, ray, markup: (at, radius) => (world.markup?.(at, radius) ?? []).filter((m) => m.name !== own) };
}

// Characters ([{ at, character }]) overlapping eased apart, each half, never more than MOST into each other
export function separate(cast, dt) {
  const k = ease(dt);
  for (let i = 0; i < cast.length; i++) for (let j = i + 1; j < cast.length; j++) {
    const a = cast[i], b = cast[j], dx = b.at[0] - a.at[0], dz = b.at[2] - a.at[2], d = Math.hypot(dx, dz), over = 2 * BODY.radius - d;
    if (over <= 0) continue;
    const [ux, uz] = d > 1e-4 ? [dx / d, dz / d] : [1, 0], by = Math.max(over * k, over - MOST) / 2;
    nudge(a, -ux * by, -uz * by); nudge(b, ux * by, uz * by);
  }
}
const nudge = (p, dx, dz) => { p.character.nudge([dx, dz]); p.at[0] += dx; p.at[2] += dz; };

// A Character's held-up hand, as markup the others' High Five finds: over its right wrist while it stands still
export function handMark(scene, name) {
  const B = window.BABYLON, m = B.MeshBuilder.CreateBox(name, { size: HAND.size }, scene);
  Object.assign(m, { isPickable: false, isVisible: false, metadata: { tags: ['high-five'] } });
  m.setEnabled(false);
  return {
    name,
    update({ joints, skeleton, ground, speed }) {
      const wrist = joints?.[boneNamed(skeleton, 'RightWrist')], on = !!wrist && speed < STILL;
      m.setEnabled(on);
      if (on) { m.position.set(wrist[0], ground + HAND.up, wrist[2]); m.computeWorldMatrix(true); }
    },
    dispose: () => m.dispose(),
  };
}
