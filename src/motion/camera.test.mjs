// The follow camera's policy on a World of boxes standing on flat ground: what each strategy does about a wall that
// comes between, a moment's occlusion, thin obstacles, the camera kept out of solids and the zoom.
import assert from 'node:assert/strict';
import { followCamera, cameraPreset } from './camera.js';
import { framing, middleOf, splitViewports } from '../playground/views.js';
import { crowd, resisted, avoided } from './crowd.js';

// a World of axis-aligned boxes ({ lo, hi }) on the ground at height 0, rays meeting a box's faces from outside or in
function boxWorld(boxes) {
  const enter = (o, d, { lo, hi }) => {
    let t0 = -Infinity, t1 = Infinity;
    for (let k = 0; k < 3; k++) {
      if (Math.abs(d[k]) < 1e-12) { if (o[k] < lo[k] || o[k] > hi[k]) return null; continue; }
      const a = (lo[k] - o[k]) / d[k], b = (hi[k] - o[k]) / d[k]; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
    }
    return t0 > t1 || t1 < 0 ? null : t0 >= 0 ? t0 : t1;
  };
  const ray = (from, dir, far) => {
    const hits = boxes.map((b) => enter(from, dir, b)).filter((t) => t !== null && t <= far).map((t) => ({ t, tags: [] }));
    if (dir[1] < 0) hits.push({ t: -from[1] / dir[1], tags: ['ground'] });
    const best = hits.filter((h) => h.t <= far).sort((a, b) => a.t - b.t)[0];
    return best ? { at: from.map((v, k) => v + dir[k] * best.t), normal: [0, 1, 0], tags: best.tags } : null;
  };
  const overlap = (p, _, r) => {
    let worst = p[1] < r ? { depth: r - p[1], normal: [0, 1, 0] } : null;
    for (const { lo, hi } of boxes) {
      const out = [0, 1, 2].map((k) => Math.max(lo[k] - p[k], 0, p[k] - hi[k])), outside = Math.hypot(...out);
      const inside = Math.min(...[0, 1, 2].flatMap((k) => [p[k] - lo[k], hi[k] - p[k]]));
      const depth = outside > 0 ? r - outside : r + inside;
      if (depth > 0 && (!worst || depth > worst.depth)) {
        const k = [0, 1, 2].flatMap((k) => [[k, -1, p[k] - lo[k]], [k, 1, hi[k] - p[k]]]).sort((a, b) => a[2] - b[2])[0];
        worst = { depth, normal: [0, 1, 2].map((i) => (i === k[0] ? k[1] : 0)) };
      }
    }
    return worst;
  };
  return { ray, overlap };
}

const c = (overrides = {}) => ({ ...cameraPreset('default'), ...overrides });
// the camera's distance and place after `seconds` of frames, the character at the origin, the view looking north
const settle = (camera, world, settings, seconds, at = [0, 0, 0]) => {
  let out; for (let t = 0; t < seconds; t += 1 / 60) out = camera.update(1 / 60, { at, alpha: -Math.PI / 2, beta: 1.35, world, c: settings });
  return out;
};
const open = boxWorld([]);
// a wall behind the character, 2 m back, across the view
const wall = boxWorld([{ lo: [-5, 0, -2.3], hi: [5, 4, -2] }]);
// a thin post 1.5 m back
const post = boxWorld([{ lo: [-0.05, 0, -1.55], hi: [0.05, 3, -1.45] }]);

{ const cam = followCamera(5); assert.ok(Math.abs(settle(cam, open, c(), 1).distance - 5) < 1e-6, 'nothing between: the nominal distance'); }

{ // a wall behind: Default keeps out of it, in no further than the wall allows, and draws it see-through
  const cam = followCamera(5), out = settle(cam, wall, c(), 2);
  assert.ok(out.distance >= 0.7 * 5 - 1e-6, `Default comes no closer than 70%: ${out.distance}`);
  assert.ok(!(wall.overlap(out.camera, out.camera, 0.2)?.depth > 0), 'the camera is not inside the wall');
}

{ // Classic Spring Arm pulls in in front of the wall
  const cam = followCamera(5), out = settle(cam, wall, c({ occlusion: 'pull-in', closest: 0.1, closestMetres: 0.3, minOcclusion: 0 }), 2);
  assert.ok(out.distance < 2.2 && out.distance > 1, `in front of the wall: ${out.distance}`);
  assert.ok(!out.between, 'pulled in, nothing stands between');
}

{ // a moment's occlusion moves nothing
  const cam = followCamera(5), s = c({ occlusion: 'pull-in', minOcclusion: 0.25 });
  settle(cam, open, s, 0.5);
  const out = settle(cam, wall, s, 0.2);
  assert.ok(Math.abs(out.distance - 5) < 0.05 || !wall.ray, 'blocked for less than the minimum: still at the distance');
}

{ // a thin post is ignored by a pull-in, and never drawn as hiding
  const cam = followCamera(5), out = settle(cam, post, c({ occlusion: 'pull-in', minOcclusion: 0 }), 1);
  assert.ok(Math.abs(out.distance - 5) < 0.05, `thin post ignored: ${out.distance}`);
}

{ // the zoom moves the nominal distance within the range
  const cam = followCamera(5), s = c();
  cam.zoom(-10, s); assert.equal(cam.state.nominal, s.nearest);
  cam.zoom(100, s); assert.equal(cam.state.nominal, s.farthest);
}

{ // see-through with the wall between the character and the camera: the distance kept, the wall drawn see-through
  const far = boxWorld([{ lo: [-5, 0, -3.2], hi: [5, 4, -3] }]), cam = followCamera(5), out = settle(cam, far, c(), 2);
  assert.ok(out.distance >= 3.5 - 1e-6, 'kept back');
  assert.ok(!(far.overlap(out.camera, out.camera, 0.2)?.depth > 0), 'never inside');
}
// two or more players: a shared camera stands back to frame them, split screen gives each a viewport; their bodies meet
// in each other's World and are eased apart
{
  const two = [[0, 0, 0], [4, 0, 0]], mid = middleOf(two);
  assert.deepEqual(mid, [2, 0, 0]);
  assert.ok(framing(two, mid, 0.8) > framing([[1.5, 0, 0], [2.5, 0, 0]], mid, 0.8), 'farther apart, farther back');
  const cam = followCamera(5), open = boxWorld([]);
  let out; for (let i = 0; i < 600; i++) out = cam.update(1 / 60, { at: mid, alpha: -Math.PI / 2, beta: 1.35, world: open, c: c(), frame: 20 });
  assert.ok(Math.abs(out.distance - c().farthest) < 0.01, 'eased back to Zoom Out, no further');
  assert.deepEqual(splitViewports(2, 'vertical'), [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]]);
  assert.deepEqual(splitViewports(2, 'horizontal'), [[0, 0.5, 1, 0.5], [0, 0, 1, 0.5]]);
  assert.deepEqual(splitViewports(2, 'shared'), [[0, 0, 1, 1], [0, 0, 1, 1]]);
  // (another Character, standing at x 2, as crowd.js meets it)
  const upright = (x) => [[[x, 0, 0], [x, 1.8, 0], 0.3]], cast = crowd();
  cast.keep('them', { at: [2, 0, 0], velocity: [0, 0], capsules: upright(2) });
  const among = cast.among(boxWorld([]), 'mine'), hit = among.ray([0, 0.5, 0], [1, 0, 0], 5);
  assert.ok(Math.abs(hit.at[0] - 1.7) < 2e-3 && hit.normal[0] < 0 && hit.tags.includes('character'), 'another Character met as its parts');
  assert.equal(among.ray([0, 2.5, 0], [1, 0, 0], 5), null, 'over its head');
  assert.equal(among.characters([0, 0, 0]).length, 1, 'the others near, never itself');
  const [into, back] = resisted([0.05, 0], upright(1.6), among.characters([1.6, 0, 0]), 1 / 60);
  assert.ok(into < 0 && Math.abs(back) < 1e-9, 'a step into another taken out, its overlap eased off');
  const [side] = avoided([1.4, 0], { at: [0, 0], velocity: [1.4, 0], radius: 0.3 }, [{ at: [3, 0, 0.1], velocity: [-1.4, 0], radius: 0.3 }]);
  assert.ok(side < 1.4, 'a head-on meeting anticipated: slowed before it');
}
console.log('camera: ok');
