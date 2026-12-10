// node src/corpus/taxonomy/taxonomy.test.mjs: each detector on synthetic tracks, the metadata labels, and coverage
import assert from 'node:assert/strict';
import { detect, gaitOf } from './detectors.js';
import { metadataLabels } from './metadata.js';
import { coverage, primaryOf } from './labels.js';
import { shown, PRESETS } from './taxonomy.js';

const FPS = 30, STAND = 0.96;
// a body walking or running along +z: hips at `height(t)`, feet stepping (planted for `duty` of each stride) on `ground`
function stride({ seconds = 4, speed = 0, period = 1, duty = 0.6, ground = () => 0, height = () => STAND, yaw = 0, backward = false, up = () => [0, 1, 0], hands = null, hipsAt = null }) {
  const n = Math.round(seconds * FPS), dir = backward ? -1 : 1, track = { fps: FPS, standing: STAND, hips: [], neck: [], head: [], hands: [[], []], feet: [[], []], yaw: [] };
  const foot = (t, offset) => {
    if (!speed) return [offset ? 0.1 : -0.1, ground(0), 0];
    const k = Math.floor(t / period + offset), t0 = (k - offset) * period, u = (t - t0) / period, z = (j) => dir * speed * ((j - offset) * period + duty * period / 2);
    if (u < duty) return [0, ground(z(k)), z(k)];
    const w = (u - duty) / (1 - duty), zz = z(k) + (z(k + 1) - z(k)) * w;
    return [0, ground(z(k)) + (ground(z(k + 1)) - ground(z(k))) * w + 0.1 * Math.sin(Math.PI * w), zz];
  };
  for (let i = 0; i < n; i++) {
    const t = i / FPS, at = hipsAt ? hipsAt(t) : [0, 0, dir * speed * t], g = ground(at[2]), hips = [at[0], g + height(t), at[2]], u = up(t);
    track.hips.push(hips); track.neck.push(hips.map((x, k) => x + 0.5 * u[k])); track.head.push(hips.map((x, k) => x + 0.7 * u[k]));
    track.feet[0].push(foot(t, 0)); track.feet[1].push(foot(t, 0.5)); track.yaw.push(yaw);
    const hand = hands?.(t, hips); track.hands.forEach((h, k) => h.push(hand ?? [k ? 0.2 : -0.2, hips[1] - 0.15 + 0.1 * Math.sin(t * 7 + k), hips[2] + 0.1 * Math.sin(t * 5 + k)]));
  }
  return track;
}
const types = (track) => new Set(detect(track).map((l) => l.type));
const has = (track, ...wanted) => { const got = types(track); for (const w of wanted) assert.ok(got.has(w), `expected ${w}, got ${[...got].join(', ')}`); return got; };
const lacks = (got, ...unwanted) => { for (const u of unwanted) assert.ok(!got.has(u), `did not expect ${u}`); };

// gait: speed and flight share
assert.equal(gaitOf(0.1, 0).type, 'idle'); assert.equal(gaitOf(1.4, 0).type, 'walk'); assert.equal(gaitOf(2.5, 0.3).type, 'jog');
assert.equal(gaitOf(4, 0.3).type, 'run'); assert.equal(gaitOf(7, 0.4).type, 'sprint'); assert.equal(gaitOf(2.2, 0).type, 'walk');
lacks(has(stride({ speed: 1.4, period: 1.1 }), 'walk'), 'run', 'stairs-up', 'jump', 'crouched', 'ducking', 'flip', 'backward');
has(stride({ speed: 4, period: 0.7, duty: 0.35 }), 'run');
has(stride({ speed: 6.5, period: 0.6, duty: 0.3 }), 'sprint');
lacks(has(stride({}), 'idle'), 'walk', 'crouched');
has(stride({ speed: 1.2, backward: true }), 'backward');
has(stride({ speed: 1.2, yaw: Math.PI / 2 }), 'strafe');
const turning = stride({}); turning.yaw = turning.yaw.map((_, i) => Math.min(Math.PI, Math.max(0, (i / FPS - 1.5) * Math.PI)));
has(turning, 'turn');
has(stride({ speed: 2, hipsAt: (t) => [0, 0, t < 2 ? 0 : 2 * (t - 2)], seconds: 5 }), 'start-stop');

// posture: crouched, crouch walk, ducking, prone, sit
lacks(has(stride({ height: () => 0.55 }), 'crouched'), 'crouch-walk');
has(stride({ speed: 1, height: () => 0.6 }), 'crouched', 'crouch-walk');
lacks(has(stride({ height: (t) => (t > 1.5 && t < 2 ? 0.72 : STAND) }), 'ducking'), 'crouched');
has(stride({ height: () => 0.2, up: () => [0, 0.05, 1] }), 'prone');
has(stride({ height: () => 0.5, hipsAt: () => [0, 0, -0.45] }), 'sit');

// rotation: a flip in the air, a roll on the ground
const flipping = (t) => { const a = t > 1 && t < 1.8 ? (t - 1) / 0.8 * 2 * Math.PI : 0; return [0, Math.cos(a), Math.sin(a)]; };
const lifted = (t) => (t > 1 && t < 1.8 ? STAND + 1.5 * Math.sin(Math.PI * (t - 1) / 0.8) : STAND);
const flip = stride({ height: lifted, up: flipping }); flip.feet = flip.feet.map(() => flip.hips.map((h, i) => [h[0], h[1] - 0.9 * flipping(i / FPS)[1], h[2] - 0.9 * flipping(i / FPS)[2]]));
lacks(has(flip, 'flip'), 'jump');
const roll = stride({ height: () => 0.35, up: (t) => { const a = Math.min(1, Math.max(0, t - 1.5)) * 2 * Math.PI; return [0, Math.cos(a), Math.sin(a)]; } });
roll.feet = roll.feet.map((_, k) => roll.hips.map((h, i) => [h[0] + 0.1 * Math.sin(i), h[1], h[2] + 0.3 * Math.cos(i / 3 + k)]));
has(roll, 'roll');

// hands on a top: a mantle onto a 1.2 m ledge, a vault over a 1 m rail
const ledge = (z) => (z > 1 ? 1.2 : 0), mantleHips = (t) => [0, 0, t < 1 ? t : t < 2 ? 1 + 0.4 * (t - 1) : 1.4 + 0.5 * (t - 2)];
const mantle = stride({ seconds: 4, hipsAt: mantleHips, height: (t) => (t < 1 ? STAND : t < 2 ? STAND + 1.2 * (t - 1) : STAND + 1.2), hands: (t, hips) => (t > 0.9 && t < 1.7 ? [0, 1.25, 1.05] : [0, hips[1], hips[2]]) });
mantle.feet = mantle.feet.map((_, k) => mantle.hips.map((h, i) => { const t = i / FPS; return t < 0.9 ? [k ? 0.1 : -0.1, 0, 0.9] : t < 2 ? [0, h[1] - 0.8, h[2] + 0.1 * Math.sin(t * 20)] : [k ? 0.1 : -0.1, 1.2, 1.9]; }));
has(mantle, 'mantle');
const vault = stride({ speed: 3, period: 0.7, duty: 0.35, seconds: 4, hands: (t, hips) => (t > 1.9 && t < 2.15 ? [0, 1, 6] : [0, hips[1], hips[2]]) });
vault.feet = vault.feet.map((f) => f.map((p, i) => (i / FPS > 1.85 && i / FPS < 2.4 ? [vault.hips[i][0], 1.1, vault.hips[i][2]] : p)));
has(vault, 'vault');

// footfalls: stairs, a slope, a single step and a drop
lacks(has(stride({ speed: 0.8, period: 1, ground: (z) => Math.floor(z / 0.3) * 0.17, seconds: 6 }), 'stairs-up'), 'slope-up');
has(stride({ speed: 0.8, period: 1, ground: (z) => -Math.floor(z / 0.3) * 0.17, seconds: 6 }), 'stairs-down');
lacks(has(stride({ speed: 1.2, period: 1, ground: (z) => 0.15 * z, seconds: 6 }), 'slope-up'), 'stairs-up');
has(stride({ speed: 1.2, period: 1, ground: (z) => (z > 2.5 ? 0.3 : 0) }), 'step-up');
has(stride({ speed: 1.2, period: 1, ground: (z) => (z > 2.5 ? -0.9 : 0) }), 'drop');

// flight: a standing jump and a gap jump
const jump = stride({ height: lifted }); jump.feet = jump.feet.map((f) => f.map((p, i) => (i / FPS > 1 && i / FPS < 1.8 ? [p[0], jump.hips[i][1] - 0.9, p[2]] : p)));
lacks(has(jump, 'jump'), 'gap-jump', 'flip');
const gap = stride({ speed: 4, period: 0.7, duty: 0.35, seconds: 4, height: (t) => (t > 1.5 && t < 2.1 ? STAND + 0.5 * Math.sin(Math.PI * (t - 1.5) / 0.6) : STAND) });
gap.feet = gap.feet.map((f) => f.map((p, i) => (i / FPS > 1.5 && i / FPS < 2.1 ? [0, gap.hips[i][1] - 0.8, gap.hips[i][2]] : p)));
has(gap, 'gap-jump');

// metadata: 100STYLE's take and style, a runner's belt, a generated clip's category and prompt, a file name
const of = (clip) => Object.fromEntries(metadataLabels(clip).map((l) => [l.type, l.source]));
assert.deepEqual(of({ name: 'Angry_BW', style: 'Angry', take: 'BW' }), { 'style:Angry': 'metadata:style', walk: 'metadata:take', backward: 'metadata:take' });
assert.equal(of({ name: 'Dijon x', set: 'dijon', prompt: 's1, fast, 4.4 m/s', style: 'Dijon run' }).run, 'metadata:speed');
assert.equal(of({ name: 'Generated x', set: 'generated', category: 'wallclimb', prompt: 'A person climbs a wall' }).climb, 'metadata:category');
const stairs = of({ name: 'ABM Camargo2021_AB06_split0_stair_1_l_01_01_segment_2', set: 'abm' });
assert.equal(stairs.stairs, 'metadata:name'); assert.ok(!('stairs-up' in stairs));
assert.equal(of({ name: 'HOLD G3', set: 'hold', style: 'HOLD jump' }).jump, 'metadata:style');

// labels: the primary type of a moment, coverage and agreement
const clip = { name: 'a', set: 's', seconds: 4, labels: [{ type: 'walk', source: 'metadata:take', confidence: 0.9 }, { type: 'run', source: 'detector:gait', confidence: 0.8, from: 0, to: 4 }, { type: 'stairs-up', source: 'detector:footfalls', confidence: 0.7, from: 1, to: 3 }, { type: 'style:Angry', source: 'metadata:style', confidence: 1 }] };
assert.equal(primaryOf(clip, 2), 'stairs-up'); assert.equal(primaryOf(clip, 0.5), 'run');
const c = coverage([clip, { name: 'b', set: 's', seconds: 2, labels: [{ type: 'walk', source: 'metadata:take', confidence: 0.9 }, { type: 'walk', source: 'detector:gait', confidence: 0.9, from: 0, to: 2 }] }]);
assert.equal(c.types.walk.clips, 2); assert.equal(c.types['stairs-up'].windows, 2); assert.ok(c.gaps.includes('flip'));
assert.deepEqual(c.agreement.walk, { both: 1, metadata: 1, detector: 0 });
assert.equal(c.gait.walk.run, 1);
assert.equal(shown('sprint', PRESETS.game), 'run'); assert.equal(shown('style:Angry', PRESETS.game), null);
console.log('taxonomy: ok');
