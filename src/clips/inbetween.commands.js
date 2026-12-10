// In-betweens and blends as Blender's operators, one family (inbetween.js) in two places: Pose > In-Betweens on the
// selected bones at the playhead, keyed there (Push Ctrl E, Relax Alt E, Breakdowner Shift E, Blend to Neighbor Shift
// Alt E), and the Graph Editor's Key > Blend and Key > Smooth on the selected keys. Each is a drag that sets its amount,
// shown on the Character or the curves as it goes; a click or Enter keeps it, Esc puts it back. With Temporal Editing on,
// Relax smooths the selected bones over Time Size instead, as the release of a Temporal edit folds a change in.
import { z } from 'zod';
import { defineCommand } from '@/core/commands.js';
import { run, state } from '@/aya.js';
import { defineMenu } from '@/ui/registry.js';
import { dragValue } from '@/ui/input/drag.js';
import { graph } from '@/timeline/graph.js';
import { setIn } from './clips.commands.js';
import { keepIk } from './clip-ik.js';
import { clipEditor } from './editor.js';
import { clipAt, draft } from './library.js';
import { editsOf, formatOf, keyPose, keyTimes } from './formats.js';
import { curveSamples, rekeyed } from './fcurve.js';
import { limitOf } from './reduce.js';
import { kindShown } from './curves.js';
import { graphEdit, parseKey } from './graph-keys.js';
import { fall, keyTolerance, toolSettings } from './tool-settings.js';
import { PARTS, bodyShown, clipPose, forget, keptBody, keyedBody, keyedReady, poseMode, posed, restOf, setLive } from './pose-mode.js';
import { keyedAhead } from './keying.js';
import { keysToEdit, keptReadout } from './curves.commands.js';
import { BLENDS, SMOOTHS, blended, blendedTurn } from './inbetween.js';

const Factor = z.number().optional().meta({ description: 'How far it goes; from the interface a drag sets it' });
// (an amount's drag: its range over 400 px, snapped to 0.05 with Ctrl)
const amountDrag = ({ label, range, start }, show, keep, cancel) => dragValue({ value: start, label, speed: (range[1] - range[0]) / 400, snap: 0.05, change: show, done: keep, cancel });

// ---- pose mode: the selected bones (the root with the Hips) between their keys either side of the playhead
const partsSelected = () => [...(poseMode.selected.includes('Hips') ? ['root'] : []), ...poseMode.selected].filter((p, i, all) => PARTS.includes(p) && all.indexOf(p) === i);
// (the body shown as keys: kept otherwise, as the edit will key it, once keyed ahead)
const keysShown = () => keyedBody.value ?? keyedAhead(keptBody(), 'body', keyTolerance())?.keyed;
function inbetweenPose(op, k, body, t = clipEditor.time) {
  const now = posed(), poses = new Map(), poseAt = (x) => poses.get(x) ?? poses.set(x, clipPose(x)).get(x);
  return Object.fromEntries(partsSelected().map((part) => {
    const times = keyTimes(body, [part]), a = times.findLast((x) => x < t - 1e-4) ?? t, b = times.find((x) => x > t + 1e-4) ?? t;
    const around = { v: now[part], left: poseAt(a)[part], right: poseAt(b)[part], a, b, t };
    return [part, part === 'root' ? now[part].map((v, e) => blended(op, { v, left: around.left[e], right: around.right[e], a, b, t, rest: restOf('root')[e] }, k)) : blendedTurn(op, around, k)];
  }));
}
// (Relax over Time Size: each selected bone's curves moved toward their Gaussian over a third of it, by the falloff, and
// folded into their keys as a Temporal edit's release does, keyed only where the Tolerance needs)
function relaxedOverTime(body, k, t = clipEditor.time) {
  const { temporalSize: size, temporalFalloff: falloff } = toolSettings, tol = keyTolerance(), fps = body.fps, parts = partsSelected();
  const n = Math.round(Math.max(...body.fcurves.flatMap((c) => c.keys.map((x) => x.t))) * fps) + 1, f0 = Math.max(0, Math.ceil((t - size) * fps)), f1 = Math.min(n - 1, Math.floor((t + size) * fps));
  return body.fcurves.map((c) => {
    if (!parts.includes(c.part) || f1 <= f0) return c;
    const curve = curveSamples(c, n, fps), smooth = SMOOTHS.gaussian.of(curve, fps, { sigma: (size * fps) / 3 });
    const v = Array.from({ length: f1 - f0 + 1 }, (_, j) => (smooth[f0 + j] - curve[f0 + j]) * k * fall(falloff, Math.abs((f0 + j) / fps - t) / size));
    return { ...c, keys: rekeyed(c.keys, { f0, v, at: [] }, fps, limitOf('body', c, tol)) };
  });
}
const temporalRelax = (op) => op === 'relax' && toolSettings.temporal;
const POSE_OPS = { push: ['pose.push', 'Push Pose from Breakdown'], relax: ['pose.relax', 'Relax Pose to Breakdown'], breakdown: ['pose.breakdown', 'Pose Breakdowner'], neighbour: ['pose.blend_to_neighbor', 'Blend to Neighbor'] };
for (const [op, [name, label]] of Object.entries(POSE_OPS)) {
  defineCommand({
    name, label, effect: 'edit', describe: `${BLENDS[op].describe}, the selected bones keyed at the playhead${op === 'relax' ? '; with Temporal Editing, smoothed over Time Size' : ''}`,
    input: z.object({ factor: Factor }),
    poll: () => poseMode.on && poseMode.selected.length > 0 && !!bodyShown.value,
    run: (ctx, { factor = BLENDS[op].start }) => {
      const { at, body } = keysToEdit(ctx);
      if (temporalRelax(op)) setIn(ctx, [...at, 'fcurves'], relaxedOverTime(body, factor));
      else setIn(ctx, at, keyPose(body, clipEditor.time, inbetweenPose(op, factor, body)));
      keepIk(ctx, at.slice(0, -2));
      forget(partsSelected());
      return partsSelected();
    },
    readout: keptReadout,
    invoke: async (_, input) => {
      await keyedReady();
      if (input.factor !== undefined) return run(name, input).catch(() => {});
      const body = keysShown(), was = poseMode.live, path = clipEditor.path;
      const show = (k) => { if (temporalRelax(op)) draft.value = { path, kind: 'body', edits: relaxedOverTime(body, k) }; else setLive(inbetweenPose(op, k, body)); };
      const end = () => { draft.value = null; poseMode.live = was; };
      amountDrag(BLENDS[op], show, (k) => { end(); run(name, { factor: k }).catch(() => {}); }, end);
      return true;
    },
  });
}
defineMenu({ id: 'VIEW3D_MT_pose_inbetweens', label: 'In-Betweens', items: () => Object.values(POSE_OPS).map(([command]) => command) });

// ---- the Graph Editor: the selected keys of each curve shown, between the keys either side of each run of them
const bareData = () => { const d = clipEditor.path && kindShown.value && clipAt(state.value, clipEditor.path, true)?.data?.[kindShown.value]; return d && formatOf(d) ? d : null; };
const idOf = (id) => (/^\d+$/.test(id) ? +id : id);
// a channel's keys as kept (a keys body's own, its handles left to Blender's auto where they were)
const keptKeys = (data, id) => (formatOf(data).id === 'keys' ? data.fcurves.find((c) => `${c.part}[${c.index}]` === id)?.keys ?? [] : formatOf(data).keysOf(data, id, kindShown.value));
// (a channel's value at rest: a turn's w 1, the root's place where it stands, else 0)
const restValue = (id) => { const [, part, e] = /^(.+)\[(\d+)\]$/.exec(String(id)) ?? []; return part === 'root' ? restOf('root')[+e] : part && +e === 0 && part !== 'root' && kindShown.value === 'body' ? 1 : 0; };
// each touched channel's keys with the selected ones changed by `change(key, around, curve)`
function blendKeys(change) {
  const data = bareData(), fps = data.fps, kind = kindShown.value, out = {};
  const by = Object.groupBy(graphEdit.selected.map(parseKey).filter((k) => !k.side), (k) => String(k.id));
  for (const [id, sel] of Object.entries(by)) {
    const frames = new Set(sel.map((k) => k.f)), keys = [...keptKeys(data, idOf(id))].sort((a, b) => a.t - b.t), on = keys.map((k) => frames.has(Math.round(k.t * fps)));
    const curve = formatOf(data).channels(data, kind).find((c) => String(c.id) === id)?.curve;
    out[id] = keys.map((k, i) => {
      if (!on[i]) return k;
      let a = i, b = i; while (a > 0 && on[a]) a--; while (b < keys.length - 1 && on[b]) b++;
      return { ...k, v: change(k, { v: k.v, left: keys[a].v, right: keys[b].v, a: keys[a].t, b: keys[b].t, t: k.t, rest: restValue(id) }, curve) };
    });
  }
  return out;
}
const written = (keysBy) => { const data = bareData(), format = formatOf(data); return editsOf(Object.entries(keysBy).reduce((d, [id, keys]) => format.withKeys(d, idOf(id), keys, kindShown.value), data)); };
const graphPoll = () => graph.mode === 'clip' && !!bareData() && graphEdit.selected.length > 0;
function graphOperator(name, label, op, describe, change, extra = {}) {
  defineCommand({
    name, label, effect: 'edit', describe, poll: graphPoll,
    input: z.object({ factor: Factor, ...extra }),
    run: (_, { factor = op.start, ...options }) => run('clip.curves_set', { path: clipEditor.path, kind: kindShown.value, edits: written(blendKeys(change(factor, options))) }),
    invoke: (_, input) => {
      if (input.factor !== undefined) return run(name, input).catch(() => {});
      const path = clipEditor.path, kind = kindShown.value, end = () => { draft.value = null; };
      amountDrag(op, (k) => { draft.value = { path, kind, edits: written(blendKeys(change(k, input))) }; }, (k) => { end(); run(name, { ...input, factor: k }).catch(() => {}); }, end);
      return true;
    },
  });
}
const GRAPH_BLENDS = { breakdown: 'graph.breakdown', neighbour: 'graph.blend_to_neighbor', default: 'graph.blend_to_default', ease: 'graph.ease', push_pull: 'graph.push_pull' };
for (const [op, name] of Object.entries(GRAPH_BLENDS)) graphOperator(name, BLENDS[op].label, BLENDS[op], `${BLENDS[op].describe}, on the selected keys`, (k) => (key, around) => blended(op, around, k));
const SMOOTH_AMOUNT = { label: 'Factor', range: [0, 1], start: 1 };
graphOperator('graph.gaussian_smooth', SMOOTHS.gaussian.label, SMOOTH_AMOUNT, 'Move the selected keys toward their curve smoothed by a Gaussian', (k, { sigma }) => (key, _, curve) => key.v + (SMOOTHS.gaussian.of(curve, 1, { sigma })[Math.round(key.t * bareData().fps)] - key.v) * k,
  { sigma: z.number().positive().default(2).meta({ description: 'How wide the Gaussian is, in frames' }) });
graphOperator('graph.butterworth_smooth', SMOOTHS.butterworth.label, SMOOTH_AMOUNT, 'Move the selected keys toward their curve low passed by a Butterworth filter (zero phase), keeping fast changes only below the cutoff', (k, { cutoff }) => (key, _, curve) => key.v + (SMOOTHS.butterworth.of(curve, bareData().fps, { cutoff })[Math.round(key.t * bareData().fps)] - key.v) * k,
  { cutoff: z.number().positive().default(3).meta({ description: 'The frequency it keeps motion below (Hz)' }) });
defineMenu({ id: 'GRAPH_MT_key_blending', label: 'Blend', items: () => Object.values(GRAPH_BLENDS) });
defineMenu({ id: 'GRAPH_MT_key_smoothing', label: 'Smooth', items: () => ['graph.gaussian_smooth', 'graph.butterworth_smooth'] });
