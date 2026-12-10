// Time Warp on the named scene "swaying walk" (a 3 s captured Clip, its root swaying and its hips turning, marked at
// 2 s): a span played at half speed makes it longer and moves what follows, easing in and out; applying it plays as the
// warp did, kept as frames (finely enough to stay within tolerance), keys or strips; a strip of it plays it warped.
import assert from 'node:assert/strict';
import { ClipBody } from './clip.js';
import { bakeClip, compileClip } from './program.js';
import { compared } from './reduce.js';
import { clipLength } from './graph.js';
import { firingIn } from './markers.js';
import { retimeSpan, warpApplied } from './retime.js';
import { timeWarpOf, warpScaled } from './time-warp.js';
import { formatOf } from './formats.js';
import { createDoc } from '../core/doc.js';
import { call } from '../core/commands.js';
import '../core/builtins.js';
import './time-warp.commands.js';

const FPS = 30, PARTS = ['root', 'Hips'];
const yaw = (a) => [Math.cos(a / 2), 0, Math.sin(a / 2), 0];
const values = Array.from({ length: 3 * FPS }, (_, f) => { const t = f / FPS; return [Math.sin(t), 1, 0, ...yaw(t)]; }).flat();
const step = { id: 'step', name: 'step', at: 2, event: { on: true } };
const sway = ClipBody.parse({ data: { body: { fps: FPS, parts: PARTS, values } }, markers: [step], influence: { blend: 'replace' } });
const resolve = (k) => ({ 'mine/sway': sway, 'mine/slow': slow })[k];
const near = (a, b, e, what) => assert.ok(Math.abs(a - b) < e, `${what}: ${a} != ${b}`);

// a span from 0.5 to 1 s retimed to last 1 s on a captured Clip: its warp plays it at half speed there
const slow = retimeSpan(sway, [0.5, 1], [0.5, 1.5]);
assert.ok(slow.warp?.keys.length);
const w = timeWarpOf(slow), before = clipLength(sway, resolve), after = clipLength(slow, resolve);
near(after - before, 0.5, 2e-3, 'the Clip is 0.5 s longer');
near(w.played(0.25), 0.25, 1e-9, 'before the span');
near(w.played(1), 1.5, 2e-3, 'its end');
near(w.content(w.played(0.8)), 0.8, 1e-9, 'played and content are inverse');
near(firingIn(slow, resolve)[0].at, 2.5, 2e-3, 'a marker after it moves by as much');

// never a jolt: the slowing eases in and out, meeting normal speed at the span's ends; the hips' turn (57°/s) changes
// speed from frame to frame far less than with a held (constant) segment
near(w.scale(0.5), 1, 1e-9, 'normal speed where the span starts'); near(w.scale(1), 1, 1e-9, 'and where it ends');
const held = timeWarpOf({ warp: { keys: [{ t: 0, v: 1, interp: 'constant' }, { t: 0.5, v: 2, interp: 'constant' }, { t: 1, v: 1, interp: 'constant' }] } });
const jump = (map) => { const v = Array.from({ length: 70 }, (_, i) => (map.content((i + 1) / FPS) - map.content(i / FPS)) * FPS * 180 / Math.PI); return Math.max(...v.slice(1).map((x, i) => Math.abs(x - v[i]))); };
console.log(`speed change a frame at the span's ends: held ${jump(held).toFixed(1)} deg/s, eased ${jump(w).toFixed(1)} deg/s`);
assert.ok(jump(w) < jump(held) / 2);

const warped = compileClip(slow, resolve), plain = compileClip(sway, resolve);
const rootX = (p, t) => p.evaluate(t).get('body').V[0];
near(rootX(warped, 2.5), rootX(plain, 2), 1e-3, 'after it, half a second later');

// applied: frames resampled where they play, the warp gone, playing as it did within 0.5 cm, kept as frames
const applied = warpApplied(slow, resolve), kept = compileClip(applied, resolve);
assert.equal(applied.warp, undefined);
assert.equal(formatOf(applied.data.body).id, 'samples');
near(applied.markers[0].at, 2.5, 2e-3, 'its marker moved');
let worst = 0;
for (let t = 0; t < after - 0.05; t += 0.01) worst = Math.max(worst, Math.abs(rootX(kept, t) - rootX(warped, t)));
assert.ok(worst < 0.005, `applied plays as warped: ${worst}`);
// a fast turn (to 344°/s) sped up then slowed: resampled finely enough that no captured frame is skipped and every joint
// stays within 0.5 cm and 0.5° of the warped Clip at 250 checks a second
{
  const fast = ClipBody.parse({ data: { body: { fps: FPS, parts: PARTS, values: Array.from({ length: 3 * FPS }, (_, f) => [0, 1, 0, ...yaw(Math.sin(6 * f / FPS))]).flat() } }, influence: { blend: 'replace' },
    warp: retimeSpan(sway, [0.5, 1], [0.5, 0.75]).warp });
  fast.warp = { keys: warpScaled(fast.warp.keys, [1.5, 2], 2.5) };
  const out = warpApplied(fast, resolve).data.body, err = compared('body', ...[bakeClip({ ...fast, markers: [] }, resolve, 250).data.body, bakeClip({ ...fast, warp: undefined, data: { body: out } }, resolve, 250).data.body].map((d, _, all) => ({ ...d, values: d.values.slice(0, Math.min(...all.map((x) => x.values.length))) })));
  console.log(`applied at ${out.fps} fps: ${err.cm.toFixed(3)} cm, ${err.deg.toFixed(3)} deg from the warped Clip`);
  assert.ok(err.cm <= 0.5 && err.deg <= 0.5);
}

// a keyed Clip's keys move to where they play, their handles scaled by the slowing there
const keyed = ClipBody.parse({ data: { body: { fps: FPS, parts: ['Hips'], frames: 61, fcurves: [{ part: 'Hips', index: 1, keys: [0, 0.75, 1.5].map((t) => ({ t, v: t, r: [0.1, 0] })) }] } },
  warp: held && { keys: [{ t: 0, v: 1, interp: 'constant' }, { t: 0.5, v: 2, interp: 'constant' }, { t: 1, v: 1, interp: 'constant' }] } });
const keys = warpApplied(keyed, resolve).data.body.fcurves[0].keys;
assert.deepEqual(keys.map((k) => +k.t.toFixed(2)), [0, 1, 2]);
near(keys[1].r[0], 0.2, 1e-9, 'a handle in the slowed span');

// a strip of the warped Clip lasts as long as it plays, and plays it warped
const film = ClipBody.parse({ tracks: [{ strips: [{ clip: 'mine/slow', start: 1 }] }] });
near(clipLength(film, resolve), 1 + after, 1e-6, 'the strip ends where its Clip does');
const hipsY = (p, t) => { const k = p.layout.kinds.get('body'); return p.evaluate(t).get('body').V[k.at[k.index.get('Hips')] + 2]; };
near(hipsY(compileClip(film, resolve), 2), hipsY(warped, 1), 1e-9, 'the strip plays it warped');
// applied to the film: its strip laid where it plays
const filmWarped = { ...film, warp: { keys: [{ t: 0, v: 2, interp: 'constant' }] } };
const strip = warpApplied(ClipBody.parse(filmWarped), resolve).tracks[0].strips[0];
near(strip.start, 2, 1e-6, 'a strip starts where its start plays'); near(strip.speed, 0.5, 1e-6, 'and plays as slowly');
// the commands: a warp set, then applied, each one undoable step
{
  const doc = createDoc(), ctx = { doc }, path = 'clips["mine/sway"]', now = () => ClipBody.parse(doc.data.clips['mine/sway']);
  doc.load({ clips: { 'mine/sway': sway } }); doc.commit?.('load');
  call(ctx, 'clip.warp_set', { path, keys: slow.warp.keys });
  assert.equal(now().warp.keys.length, 4);
  call(ctx, 'clip.warp_apply', { path });
  assert.equal(now().warp, undefined); near(now().markers[0].at, 2.5, 2e-3, 'applied in the document');
  doc.undo(); assert.equal(now().warp.keys.length, 4);
  call(ctx, 'clip.warp_set', { path, keys: [] }); assert.equal(now().warp, undefined);
}
console.log('time warp: ok');
