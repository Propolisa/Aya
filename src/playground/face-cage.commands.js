// The Face Cage editor's commands, as Blender's Edit Mode has them for a mesh: select its points (the shared select
// commands, through the faceCage selection), move them (G, or a drag from a point), scale them (S), select all or none,
// mirror moves across the face, symmetrize one side onto the other, and fit the cage to the face again. Each change is
// kept on the Character's face.cage as one undoable change.
import { markRaw } from 'vue';
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { run } from '@/aya.js';
import { addModal, pointer } from '@/ui/input/events.js';
import { defineSelection } from '@/ui/input/select.commands.js';
import { CANONICAL, MIRROR, FACE_POINTS, cageFrame, mirrored, qrot } from '@/clips/face-cage.js';
import { faceData } from '@/clips/face.js';
import { staged } from '@/clips/clips.commands.js';
import { frameJoint } from '@/clips/record.js';
import { fitCage, fitPicture, fromWorld, toWorld } from '@/motion/engines/babylon-face.js';
import { showEditor, backToPrevious } from '@/ui/screen/screen.js';
import { cageStage } from './face-cage-stage.js';
import { followed } from './character.js';
import { cageOf, editedBound, faceCage, fitted, frameFace, keepCage, pointAt, rayAt, screenPoints, shownCage, toScreen, viewForward, viewRight } from './face-cage.js';
import { FALLOFF_CURVES, weight } from './ghost-shade.js';

const sub = (a, b) => a.map((v, k) => v - b[k]), add = (a, b) => a.map((v, k) => v + b[k]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scale = (a, s) => a.map((v) => v * s);
const editedOf = () => { const p = followed(); if (!p?.bound) throw new CommandError('no Character with a model plays'); return p; };
const cageNow = (p) => { const c = shownCage(p); if (!c) throw new CommandError('the cage is still being fitted'); return c.map((q) => [...q]); };
const editing = () => faceCage.shown && !!shownCage();

defineSelection('faceCage', {
  selected: () => faceCage.selected.map(String),
  select: (keys) => { faceCage.selected = keys.map(Number); },
  hits: (test) => screenPoints().flatMap((q, i) => (test({ left: q.x - 1, right: q.x + 1, top: q.y - 1, bottom: q.y + 1 }) ? [String(i)] : [])),
  keyAt: (x, y) => { const i = pointAt(x, y); return i < 0 ? undefined : String(i); },
});

defineCommand({
  name: 'face.edit', label: 'Edit Face Cage', effect: 'view',
  describe: "Open the Face Cage editor: the playing Character's model in rest pose with its face cage over its face, to adjust how a face moves its skin",
  doc: "The cage is MediaPipe's face mesh fitted to the face; each point carries the skin near it, falling off over the Character's face.reach. Click or box select points, G or a drag moves them, A selects all, Alt A none; with Mirror on a move is mirrored across the face. Each move is kept on the Character's face.cage.",
  input: z.object({}),
  run: async () => {
    const p = editedOf(); showEditor('face_cage');
    if (!cageOf(p)) await fitted(p).done;
    frameFace();
  },
});

defineCommand({
  name: 'face.fit', label: 'Fit to Face', effect: 'edit',
  describe: "Fit the playing Character's face cage to its face again: the Face Landmarker finds MediaPipe's points on a picture of the face in rest pose, each placed on the skin under it",
  input: z.object({}),
  run: async () => {
    const p = editedOf(), entry = fitted(p, true); await entry.done;
    await keepCage(p, entry.cage);
    return { found: entry.found };
  },
});

defineCommand({
  name: 'face.select_all', label: 'Select All', effect: 'view', describe: "Select every point of the face cage, or none",
  input: z.object({ action: z.enum(['select', 'deselect', 'toggle']).default('toggle') }), poll: editing,
  run: (_, { action }) => { const all = action === 'select' || (action === 'toggle' && !faceCage.selected.length); faceCage.selected = all ? Array.from({ length: FACE_POINTS }, (_, i) => i) : []; },
});

defineCommand({
  name: 'face.done', label: 'Done', effect: 'view', describe: 'Close the Face Cage editor, back to the layout it was opened over',
  input: z.object({}),
  run: () => backToPrevious(),
});

defineCommand({
  name: 'face.mirror', label: 'Mirror', effect: 'view', describe: 'Mirror each move of the face cage across the face, as Blender\'s X mirror does',
  input: z.object({ on: z.boolean().optional() }),
  run: (_, { on }) => { faceCage.mirror = on ?? !faceCage.mirror; },
});

defineCommand({
  name: 'face.symmetrize', label: 'Symmetrize', effect: 'edit',
  describe: "Make the face cage symmetric: one side mirrored onto the other, the middle's points onto the middle",
  input: z.object({ from: z.enum(['left', 'right']).default('left').meta({ description: "The face's side kept" }) }),
  run: (_, { from }) => {
    const p = editedOf(), cage = cageNow(p), f = cageFrame(cage), across = qrot(f.q, [1, 0, 0]), side = (q) => dot(sub(q, f.centre), across);
    const out = cage.map((q, i) => {
      const m = MIRROR[i], d = sub(cage[m], f.centre), flipped = add(f.centre, sub(d, scale(across, 2 * dot(d, across))));
      if (m === i) return sub(q, scale(across, side(q)));
      return (from === 'left') === (side(q) > 0) ? q : flipped;
    });
    return keepCage(p, out);
  },
});

// ---- moving and scaling points, as Blender's G and S: a move in the view's plane through them, a scale about their middle
// as the pointer nears or leaves it; X Y Z keep either along one of the face's axes; mirrored when Mirror is on. With
// proportional editing on, the points within its size of the selection move too, as far as its falloff says by their
// distance from the nearest selected point; the wheel or Page Up and Down change its size, its reach ringed on screen.
const AXES = ['X', 'Y', 'Z'], GROW = { WHEELDOWNMOUSE: 1.1, PAGE_UP: 1.1, WHEELUPMOUSE: 1 / 1.1, PAGE_DOWN: 1 / 1.1 };
// each point's share of the move: 1 for the selected, by the falloff within `size` eye widths of them, else 0
function sharesOf(start, chosen, frame) {
  const reach = faceCage.size * frame.size, picked = new Set(chosen);
  return start.map((q, i) => {
    if (picked.has(i)) return 1;
    if (!faceCage.proportional) return 0;
    const d = Math.min(...chosen.map((c) => Math.hypot(...sub(q, start[c])))) / reach;
    return d < 1 ? weight(faceCage.falloff, d) : 0;
  });
}
const MIN_RING = 3;
function transform(p, mode, held) {
  const start = cageNow(p), frame = cageFrame(start), chosen = [...new Set(faceCage.selected)];
  if (!chosen.length) return false;
  const across = qrot(frame.q, [1, 0, 0]), mean = (ps) => ps.reduce((a, q) => add(a, scale(q, 1 / ps.length)), [0, 0, 0]);
  const bound = editedBound(), centre = mean(chosen.map((i) => toWorld(bound, start[i]))), middle = fromWorld(bound, centre);
  const normal = viewForward();
  const onPlane = (x, y) => { const { origin, direction } = rayAt(x, y); return add(origin, scale(direction, dot(sub(centre, origin), normal) / dot(direction, normal))); };
  const from = onPlane(pointer.x, pointer.y), reach = Math.hypot(...sub(from, centre)) || 1e-6;
  let axis = -1, cage = start, shares = sharesOf(start, chosen, frame);
  const along = (d) => { if (axis < 0) return d; const a = qrot(frame.q, [0, 1, 2].map((k) => +(k === axis))); return scale(a, dot(d, a)); };
  // (each point's move: the pointer's move, or its scaled distance from the middle less where it was)
  const moveOf = mode === 'scale'
    ? (i, now) => along(scale(sub(start[i], middle), Math.hypot(...sub(now, centre)) / reach - 1))
    : (i, now) => along(sub(fromWorld(bound, add(centre, sub(now, from))), middle));
  // (the proportional size's ring about the selection's middle, in the view's pixels)
  // (as small as a few pixels on screen, as large as ten eye widths)
  const sizedTo = (size) => Math.min(10, faceCage.circle?.r ? Math.max(size, faceCage.size * MIN_RING / faceCage.circle.r) : size);
  const ring = () => {
    if (!faceCage.proportional) { faceCage.circle = null; return; }
    const at = toScreen(centre), edge = toScreen(add(centre, scale(viewRight(), Math.hypot(...sub(toWorld(bound, add(middle, scale(across, faceCage.size * frame.size))), centre)))));
    const rect = cageStage().view.getBoundingClientRect();
    faceCage.circle = { x: at.x - rect.left, y: at.y - rect.top, r: Math.hypot(edge.x - at.x, edge.y - at.y) };
  };
  function update() {
    const now = onPlane(pointer.x, pointer.y);
    cage = [...start];
    shares.forEach((share, i) => {
      if (!share) return;
      const m = MIRROR[i], d = scale(moveOf(i, now), share);
      cage[i] = add(start[i], faceCage.mirror && m === i ? sub(d, scale(across, dot(d, across))) : d);
      if (faceCage.mirror && m !== i && !shares[m]) cage[m] = add(start[m], mirrored(frame, d));
    });
    faceCage.moving = markRaw(cage); ring();
  }
  // (the wheel sizes the proportional reach meanwhile, not the view: the camera's distance held)
  const camera = cageStage().camera, limits = [camera.lowerRadiusLimit, camera.upperRadiusLimit];
  camera.lowerRadiusLimit = camera.upperRadiusLimit = camera.radius;
  const end = (keep) => { stop(); [camera.lowerRadiusLimit, camera.upperRadiusLimit] = limits; faceCage.circle = null; if (!keep) { faceCage.moving = null; return; } keepCage(p, cage).finally(() => { faceCage.moving = null; }); };
  const stop = addModal({
    hints: () => [{ keys: held ? 'Release' : 'Click', label: 'Confirm' }, { keys: 'X Y Z', label: axis < 0 ? 'Along an axis' : `Along ${AXES[axis]}` },
      ...(faceCage.proportional ? [{ keys: 'Wheel', label: `Proportional Size ${faceCage.size.toFixed(2)}` }] : []), { keys: 'Esc', label: 'Cancel' }],
    handle(e) {
      if (e.type === 'MOUSEMOVE') update();
      else if (AXES.includes(e.type) && e.value === 'PRESS') { const a = AXES.indexOf(e.type); axis = axis === a ? -1 : a; update(); }
      else if (GROW[e.type] && faceCage.proportional && e.value === 'PRESS') { faceCage.size = sizedTo(faceCage.size * GROW[e.type]); shares = sharesOf(start, chosen, frame); update(); }
      else if ((held && e.type === held && e.value === 'RELEASE') || (!held && e.type === 'LEFTMOUSE' && e.value === 'PRESS') || e.type === 'RET' || e.type === 'NUMPAD_ENTER') end(true);
      else if (e.type === 'ESC' || (e.type === 'RIGHTMOUSE' && e.value === 'PRESS')) end(false);
      return true;
    },
  });
  update();
  return true;
}

defineCommand({
  name: 'face.proportional', label: 'Proportional Editing', effect: 'view',
  describe: "Move the points near the selected ones too, as far as the falloff says by their distance, as Blender's proportional editing does",
  input: z.object({ on: z.boolean().optional() }),
  run: (_, { on }) => { faceCage.proportional = on ?? !faceCage.proportional; },
});

defineCommand({
  name: 'face.falloff', label: 'Proportional Falloff', effect: 'view',
  describe: 'How proportional editing falls off with distance from the selection; with none given, the next one',
  input: z.object({ falloff: z.enum(Object.keys(FALLOFF_CURVES)).optional() }),
  run: (_, { falloff }) => { const names = Object.keys(FALLOFF_CURVES); faceCage.falloff = falloff ?? names[(names.indexOf(faceCage.falloff) + 1) % names.length]; },
});

defineCommand({
  name: 'face.result', label: 'Result', effect: 'view',
  describe: "Show the face as the cage deforms it beside the editor, playing what the Character plays, live as points move",
  input: z.object({ on: z.boolean().optional() }),
  run: (_, { on }) => { faceCage.result = on ?? !faceCage.result; },
});

defineCommand({
  name: 'face.cage_shown', label: 'Show Cage', effect: 'view',
  describe: "Draw the face cage's wireframe and points in the editor or in the result beside it",
  input: z.object({ side: z.enum(['editor', 'result']).default('editor'), on: z.boolean().optional() }),
  run: (_, { side, on }) => { faceCage.cage[side] = on ?? !faceCage.cage[side]; },
});

defineCommand({
  name: 'face.wireframe', label: 'Wireframe', effect: 'view',
  describe: "Draw the model's mesh as a wireframe in its own colour, under the cage",
  input: z.object({ on: z.boolean().optional() }),
  run: (_, { on }) => { faceCage.wire = on ?? !faceCage.wire; },
});

defineCommand({
  name: 'face.grab', label: 'Move', effect: 'view', describe: 'Move the selected points of the face cage with the pointer; X, Y or Z keeps the move along one of the face axes',
  input: z.object({}), poll: editing,
  run: () => { transform(editedOf(), 'move', null); },
  invoke: () => transform(editedOf(), 'move', null),
});

defineCommand({
  name: 'face.scale', label: 'Scale', effect: 'view', describe: 'Scale the selected points of the face cage about their middle as the pointer nears or leaves it; X, Y or Z scales along one of the face axes',
  input: z.object({}), poll: editing,
  run: () => { transform(editedOf(), 'scale', null); },
  invoke: () => transform(editedOf(), 'scale', null),
});

defineCommand({
  name: 'face.tweak', label: 'Tweak', effect: 'view', describe: 'Drag a point of the face cage: it is selected, if it was not, and moves with the pointer until the button is let go',
  input: z.object({}), poll: editing,
  run: () => {},
  invoke: (_, __, event) => {
    const i = pointAt(event?.x ?? pointer.x, event?.y ?? pointer.y); if (i < 0) return false;
    if (!faceCage.selected.includes(i)) faceCage.selected = [i];
    return transform(editedOf(), 'move', event?.type ?? 'LEFTMOUSE');
  },
});

// (for scripts that check the cage: its state, the followed Character's rig, its points on screen and the last fit's picture)
// a face capture's samples staged as Clip data (clip.new's staged), and the camera on the playing head
globalThis.aya = { ...globalThis.aya, face: { state: faceCage, rig: () => followed()?.faceRig ?? null, model: () => followed()?.bound ?? null, screenPoints, picture: fitPicture, canonical: CANONICAL,
  stage: (id, samples) => staged.set(id, faceData(samples, 30)), frameHead: () => frameJoint('Head', 0.6, 0.09), bound: editedBound, view: cageStage } };
