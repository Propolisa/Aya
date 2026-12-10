// Markers: the named scene "wave with a cue" (a 2 s Clip marked at 0.5 s and ranged over 1 to 1.5 s) placed as a strip,
// sped up and repeated, then baked; its events fired across a loop; and the marker commands as undoable steps.
import assert from 'node:assert/strict';
import { ClipBody } from './clip.js';
import { bakeClip, compileClip } from './program.js';
import { stripEnd, stripResized } from './graph.js';
import { retimeSpan } from './retime.js';
import { crossed, markersIn, snapTime } from './markers.js';
import { createDoc } from '../core/doc.js';
import { call } from '../core/commands.js';
import '../core/builtins.js';
import './markers.commands.js';
import { layerKinds } from '../motion/stages.js';
import '../motion/layers/clip.js';

const PARTS = ['root', 'Hips'], FPS = 30;
const values = (s) => Array.from({ length: s * FPS }, () => [0, 1, 0, 1, 0, 0, 0]).flat();
const cue = { id: 'cue', name: 'cue', at: 0.5, event: { on: true } }, span = { id: 'span', name: 'swing', at: 1, end: 1.5, event: { on: true, value: 0.7 } };
const wave = ClipBody.parse({ data: { body: { fps: FPS, parts: PARTS, values: values(2) } }, markers: [cue, span] });
const resolve = (k) => ({ 'mine/wave': wave })[k];
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

// a strip from 1 s, playing 0.25 s on at double speed, twice: each marker once per pass, mapped by the strip's time map
const film = ClipBody.parse({ tracks: [{ strips: [{ clip: 'mine/wave', start: 1, from: 0.25, speed: 2, repeat: 2 }] }] });
const placed = markersIn(film, resolve);
assert.deepEqual(placed.filter((m) => m.marker.id === 'cue').map((m) => m.at), [1.125, 2]);
const ranges = placed.filter((m) => m.marker.id === 'span');
assert.equal(ranges.length, 2); close(ranges[0].at, 1.375); close(ranges[0].end, 1.625); close(ranges[1].at, 2.25);

// the program fires them as a looping Clip passes: a range's end before the next loop's start
const program = compileClip(wave, resolve);
assert.equal(program.firing.length, 2);
const order = crossed(program.firing, 1.2, 0.6, program.length).map((e) => `${e.marker.name}:${e.value}`);
assert.deepEqual(order, ['swing:0', 'cue:1']);
assert.deepEqual(crossed(program.firing, 0.9, 1.6, 2).map((e) => e.value), [0.7, 0]);

// the Clip layer fires them as its time passes, looping, with the runtime's Event fields; never on a seek
{
  const kind = layerKinds.get('clip'), play = kind.make(kind.settings.parse({ clip: 'mine/wave', follow: true }), { skeleton: { names: ['Hips'], meanQ: [[1, 0, 0, 0]] } });
  const state = {}, fired = [], step = (dt, seek) => { const events = []; play({ x: new Float64Array(7), dt, weight: 1, state, events, seek, body: { position: [0, 0, 0] }, clips: new Map([['mine/wave', program]]) }); fired.push(...events.map((e) => `${e.kind}:${e.name}=${e.value}`)); };
  for (let k = 0; k < 12; k++) step(0.25);
  assert.deepEqual(fired, ['output:cue=1', 'output:swing=0.7', 'output:swing=0', 'output:cue=1', 'output:swing=0.7']);
  fired.length = 0; step(0, { at: 1.9 }); assert.deepEqual(fired, []);
}

// a bake keeps them, its strips' mapped into its time
const baked = bakeClip(film, resolve);
assert.deepEqual(baked.markers.map((m) => m.name), ['cue', 'swing', 'cue', 'swing']);
close(baked.markers[1].end, 1.625);

// snapping: to a marker within 8 px, else to the frame
assert.equal(snapTime(1.03, { zoom: 100, times: [1.1] }), 1.1);
close(snapTime(1.03, { zoom: 10, times: [2] }), 31 / 30);

// the commands: add, rename (a computed one turns manual), move, delete, each undoable, an output event declared
const doc = createDoc(), ctx = { doc };
doc.load({ clips: { 'mine/wave': { ...wave, markers: [{ ...cue, source: 'computed', by: 'motion' }] } } }); doc.commit?.('load');
const path = 'clips["mine/wave"]', markersNow = () => doc.data.clips['mine/wave'].markers;
const id = call(ctx, 'clip.marker_add', { path, at: 1.5, end: 1.8 });
assert.equal(markersNow().length, 2); assert.equal(markersNow()[1].name, 'F_45');
call(ctx, 'clip.marker_set', { path, id: 'cue', values: { name: 'hit', event: { on: true } } });
assert.equal(markersNow()[0].source, 'manual');
assert.deepEqual(doc.data.clips['mine/wave'].outputs.map((o) => [o.name, o.type]), [['hit', 'event']]);
call(ctx, 'clip.markers_move', { path, ids: [id], by: 0.25, ends: 'end' });
close(markersNow()[1].end, 2.05);
call(ctx, 'clip.markers_remove', { path, ids: ['cue'] });
assert.deepEqual(markersNow().map((m) => m.id), [id]);
doc.undo(); assert.equal(markersNow().length, 2);
// resizing a strip by its ends: trimmed, extended past its Clip into a repeat, stretched about the other end
{
  const s = { start: 1, from: 0, speed: 1, repeat: 1 };
  assert.deepEqual(stripResized(s, 2, 'end', 2.5), { ...s, to: 1.5 });
  close(stripResized(s, 2, 'end', 4).repeat, 1.5);
  const t = stripResized(s, 2, 'start', 1.5); close(t.start, 1.5); close(t.from, 0.5); close(stripEnd(t, 2), 3);
  const st = stripResized(s, 2, 'start', 2, true); close(st.start, 2); close(st.speed, 2); close(stripEnd(st, 2), 3);
}
// rippled: the strip after and the marker after move with its end
{
  const two = { ...wave, tracks: [{ strips: [{ clip: 'mine/look', start: 0 }, { clip: 'mine/look', start: 2 }] }], markers: [{ ...cue, at: 2.5 }] };
  doc.load({ clips: { 'mine/look': { ...wave, id: 'mine/look', name: 'look' }, 'mine/two': { ...two, id: 'mine/two', name: 'two' } } }); doc.commit?.('load');
  call(ctx, 'clip.strip_resize', { path: 'clips["mine/two"].tracks[0].strips[0]', side: 'end', to: 3, stretch: true, ripple: true });
  const now = doc.data.clips['mine/two'];
  close(now.tracks[0].strips[0].speed, 2 / 3); close(now.tracks[0].strips[1].start, 3); close(now.markers[0].at, 3.5);
}
// retiming a span: keys inside laid over the new span (handles scaled), those after moved along when it ripples; data
// kept as frames has its Time Warp scaled (time-warp.test.mjs)
{
  const keyed = ClipBody.parse({ data: { body: { fps: FPS, parts: ['Hips'], frames: 61, fcurves: [{ part: 'Hips', index: 1, keys: [0, 0.5, 1, 1.5].map((t) => ({ t, v: t, r: [0.1, 0] })) }] } }, markers: [{ id: 'm', at: 1.5 }] });
  const out = retimeSpan(keyed, [0.5, 1], [0.5, 1.5], { ripple: true });
  assert.deepEqual(out.data.body.fcurves[0].keys.map((k) => k.t), [0, 0.5, 1.5, 2]);
  close(out.data.body.fcurves[0].keys[1].r[0], 0.2); close(out.markers[0].at, 2); assert.equal(out.data.body.frames, 76);
  assert.deepEqual(retimeSpan(keyed, [0.5, 1], [0.5, 1.5]).data.body.fcurves[0].keys.map((k) => k.t), [0, 0.5, 1.5]);
  assert.ok(retimeSpan(wave, [0, 1], [0, 2]).warp.keys.length);
}
console.log('markers: ok');
