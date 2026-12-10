// node src/mocap/keypoints.test.mjs: every engine's keypoints named once, each shared map pointing at the points it
// names, RTMPose's answers read back into the picture and its crops placed, and the bench's answers on six frames of the
// wave-ok test clip giving the same joints through the shipped maps as through the bench's.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LAYOUTS, SHARED, HAND21, FACE68, MP_BODY33, FACE_POINTS, jointsOf, through } from './keypoints.js';
import { MODELS, CHOICES, DEFAULTS, unavailable } from './engines.js';
import { cropOf, decoded, asMediaPipe, partsOf } from './rtmpose.js';
import { boxAround, handFromBody, faceFromBody } from './crops.js';

for (const [name, points] of Object.entries(LAYOUTS)) assert.equal(new Set(points).size, points.length, `${name} names a point twice`);
assert.deepEqual([HAND21.length, FACE68.length, LAYOUTS.face106.length, LAYOUTS.coco17.length, LAYOUTS.halpe26.length, LAYOUTS.wholebody133.length, MP_BODY33.length, LAYOUTS.mp_face478.length], [21, 68, 106, 17, 26, 133, 33, 478]);
for (const layout of ['coco17', 'halpe26', 'wholebody133']) for (const [n, k] of Object.entries(jointsOf(layout))) assert.equal(MP_BODY33.includes(n) || /toe|heel|head|neck|^hip$/.test(n), true, `${layout}'s ${n} (${k}) has no MediaPipe joint and no foot or head`);

// each shared map: as long as its layout, every index inside the engine's, and the points it names where they should be
for (const [engine, maps] of Object.entries(SHARED)) for (const [shared, map] of Object.entries(maps)) {
  const size = LAYOUTS[engine].length, want = { face68: 68, left_hand21: 21, right_hand21: 21, irises: 2 }[shared];
  assert.equal(map.length, want, `${engine} ${shared}`);
  for (const m of map.flat()) assert.ok(m >= 0 && m < size, `${engine} ${shared} points past its ${size}`);
}
const named = (layout, shared) => through(LAYOUTS[layout], SHARED[layout][shared].map((m) => (Array.isArray(m) ? m[0] : m)));
assert.deepEqual(named('wholebody133', 'face68'), FACE68.map((n) => `face.${n}`));
assert.deepEqual(named('wholebody133', 'right_hand21'), HAND21.map((n) => `right_hand.${n}`));
assert.deepEqual(named('face106', 'irises'), ['right_pupil', 'left_pupil']);
assert.deepEqual(named('mp_face478', 'irises'), ['right_iris', 'left_iris']);
assert.deepEqual([...new Set(named('face106', 'face68').map((n) => n.replace(/_\d+$/, '')))], ['contour', 'right_brow', 'left_brow', 'nose_bridge', 'nose_base', 'right_eye', 'left_eye', 'outer_lip', 'inner_lip']);
// the face's named points: the same places in face6's 106 as in the 68 (the eyes its pupils), at the parts they name
const in106 = (m) => (Array.isArray(m) ? m.map((k) => SHARED.face106.face68[k]) : SHARED.face106.face68[m]);
for (const [n, m] of Object.entries(FACE_POINTS.face68)) if (!/Eye$/.test(n)) assert.deepEqual(FACE_POINTS.face106[n], in106(m), n);
const named68 = (n) => [FACE_POINTS.face68[n]].flat().map((k) => FACE68[k]);
assert.deepEqual([named68('Chin'), named68('MouthTop'), named68('RightBrow'), named68('LeftEye')], [['jaw_8'], ['inner_lip_2'], ['right_brow_2'], ['left_eye_0', 'left_eye_3']]);
assert.deepEqual([FACE_POINTS.face106.RightEye, FACE_POINTS.face106.LeftEye].map((k) => LAYOUTS.face106[k]), ['right_pupil', 'left_pupil']);
assert.deepEqual(Object.keys(FACE_POINTS.face106), Object.keys(FACE_POINTS.mp_face478));
// (a pair's middle is the middle of the two points)
assert.deepEqual(through([[0, 0], [2, 4], [6, 8]], [0, [1, 2]]), [[0, 0], [4, 6]]);

// the catalogue: every model downloadable from OpenMMLab with a licence and an input size, every part's default offered
for (const [id, m] of Object.entries(MODELS)) assert.ok(m.url.startsWith('https://download.openmmlab.com/') && m.licence.name && m.input.length === 2 && (LAYOUTS[m.layout] || m.layout === 'box'), id);
for (const [part, id] of Object.entries(DEFAULTS)) assert.equal(unavailable(CHOICES[part].find((c) => c.id === id), { cameras: part === 'body' ? 2 : 1, body: DEFAULTS.body }), '', part);
assert.equal(unavailable(CHOICES.hands.find((c) => c.id === 'rtmpose-m-hand5'), { cameras: 1 }), 'Needs 2 calibrated cameras');
assert.equal(unavailable(CHOICES.face.find((c) => c.id === 'wholebody'), { cameras: 3, body: 'rtmpose-m-body17' }), 'Needs a whole-body model for the body');
assert.equal(unavailable(CHOICES.face.find((c) => c.id === 'wholebody'), { cameras: 3, body: 'rtmw-m' }), '');

// a crop grown to the model's shape, and SimCC's peaks (two bins a pixel) read back into the picture
assert.deepEqual(cropOf([100, 100, 40, 80], [192, 256]), [82.5, 90, 75, 100]);
const simcc = (peaks, bins) => ({ dims: [1, peaks.length, bins], data: Float32Array.from({ length: peaks.length * bins }, (_, i) => (i % bins === peaks[Math.floor(i / bins)] ? 0.9 : 0.1)) });
const [read] = decoded(simcc([0, 192, 383], 384), simcc([0, 256, 511], 512), [[45, 70, 150, 200]], [192, 256]);
assert.deepEqual(read.image, [[45, 70], [120, 170], [45 + 383 / 384 * 150, 70 + 511 / 512 * 200]]);
assert.deepEqual(read.seen.map((v) => +v.toFixed(3)), [0.9, 0.9, 0.9]);

// a COCO body as MediaPipe's 33 by name, unseen where it has none; a whole body's face and hands as their own parts
const coco = { layout: 'coco17', image: LAYOUTS.coco17.map((_, k) => [k, 2 * k]), seen: LAYOUTS.coco17.map(() => 0.8) }, mp = asMediaPipe(coco);
assert.deepEqual(mp.image[MP_BODY33.indexOf('left_knee')], [13, 26]);
assert.equal(mp.seen[MP_BODY33.indexOf('left_pinky')], 0);
const whole = { layout: 'wholebody133', image: LAYOUTS.wholebody133.map((_, k) => [k, 0]), seen: LAYOUTS.wholebody133.map(() => 1) }, parts = partsOf(whole);
assert.deepEqual([parts.face.image[0][0], parts.hands[0].image[0][0], parts.hands[1].image[20][0], parts.hands[0].label], [23, 91, 132, 'Left']);
// crops: a hand's past its wrist, a face's round the head, and none from points too few or on one spot
const arm = { layout: 'coco17', image: LAYOUTS.coco17.map(() => [0, 0]), seen: LAYOUTS.coco17.map(() => 0) };
Object.assign(arm.image, { 7: [100, 100], 9: [100, 200] }); Object.assign(arm.seen, { 7: 1, 9: 1 });
assert.deepEqual(handFromBody(arm, 'left'), [35, 175, 130, 130]);
assert.equal(handFromBody(arm, 'right'), null);
const head = { layout: 'coco17', image: LAYOUTS.coco17.map(() => [0, 0]), seen: LAYOUTS.coco17.map(() => 0) };
Object.assign(head.image, { 0: [50, 50], 3: [40, 45], 4: [60, 45] }); Object.assign(head.seen, { 0: 1, 3: 1, 4: 1 });
assert.deepEqual(faceFromBody(head, 2).map((v) => +v.toFixed(3)), [24, 20.667, 52, 52]);
assert.equal(boxAround({ image: [[1, 1], [1, 1], [1, 1]], seen: [1, 1, 1] }), null);

// the bench's answers named through the shipped maps: the same joints, at the same places (to a tenth of a pixel, as the fixture keeps them)
const fixture = JSON.parse(readFileSync(new URL('./fixtures/rtmpose-frames.json', import.meta.url), 'utf8')), [W, H] = fixture.size;
const px = ([x, y]) => [x * W, y * H];
function shippedNamed(found) {
  const out = {};
  // (a whole body's own joints come first, before its face and hands)
  if (found.body) for (const [n, k] of Object.entries(jointsOf(found.body.layout))) if (found.body.seen[k] >= 0.3) out[`body.${n}`] = px(found.body.image[k]);
  for (const h of found.hands ?? []) h.image.forEach((p, k) => (out[`${h.label}.${HAND21[k]}`] = px(p)));
  if (found.face) through(found.face.image, found.face.layout === 'face68' ? FACE68.map((_, k) => k) : SHARED[found.face.layout].face68).forEach((p, k) => (out[`face.${FACE68[k]}`] = px(p)));
  return out;
}
let compared = 0;
for (const [id, frames] of Object.entries(fixture.settings)) for (const { found, named: want } of frames) {
  const got = shippedNamed(found ?? {});
  assert.deepEqual(Object.keys(got).sort(), Object.keys(want).sort(), id);
  for (const [n, p] of Object.entries(want)) { assert.ok(Math.hypot(p[0] - got[n][0], p[1] - got[n][1]) < 0.1, `${id} ${n}`); compared++; }
}
assert.ok(compared > 500, `only ${compared} joints compared`);
console.log(`keypoints: ${Object.keys(LAYOUTS).length} layouts, ${Object.keys(MODELS).length} RTMPose models, ${compared} joints the same as the bench's`);
