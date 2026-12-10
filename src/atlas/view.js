// The Atlas on screen, engine-free: its orbit camera as Blender's 3D View moves it (turntable orbit, pan, zoom, axis
// views, perspective or orthographic, framing), the points under the pointer and in a gesture (projected with the last
// drawn view, indexed in a screen grid), the selection a point stands in for, the tools, and the cursor. Registered with
// the interface (atlas.ui.js), after the input modules it builds on; the Babylon scene (scene.js) draws what it says.
import { reactive } from 'vue';
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { run } from '@/aya.js';
import { picked } from '@/motions/selection.js';
import { addModal, contextTarget, pointer } from '@/ui/input/events.js';
import { defineSelection } from '@/ui/input/select.commands.js';
import { atlas, cursor, display, flat, fromWorld, selectedClips, shown, sphereOf } from './atlas.js';

// (rad: the vertical field of view; px: a point's radius as drawn, atoms and clips, how near the pointer picks one, and
// the screen grid's cell)
export const FOV = 0.8, RADIUS = { atoms: 2.5, clips: 3.5 }, PICK = 8, CELL = 32;
// Babylon's ArcRotateCamera: the eye at target + radius (cos alpha sin beta, cos beta, sin alpha sin beta), y up. It starts
// on the map from above, orthographic, as the familiar 2D map; auto: an axis view went orthographic and orbiting leaves it.
export const newCamera = () => reactive({ target: [0, 0, 0], alpha: -Math.PI / 2, beta: 1e-4, radius: 3, ortho: true, auto: true });
// the canvas and the view it last drew: viewProjection and its inverse (Babylon's row-vector order), size in CSS px, the
// frames drawn and the last one's time on the CPU in ms
export const newScreen = () => ({ el: null, matrix: null, inverse: null, width: 1, height: 1, drawn: 0, ms: 0 });
export const camera = newCamera(), screen = newScreen();
globalThis.aya.atlas.screen = screen;

// every view drawn this way (the Atlas's, the Training editor's): the navigation commands move the one under the pointer
const views = new Set();
export const defineView = (v) => (views.add(v), v);

// ---- projection
const project = (m, x, y, z, out, s = screen) => {
  const w = x * m[3] + y * m[7] + z * m[11] + m[15];
  out[0] = ((x * m[0] + y * m[4] + z * m[8] + m[12]) / w + 1) * 0.5 * s.width;
  out[1] = (1 - (x * m[1] + y * m[5] + z * m[9] + m[13]) / w) * 0.5 * s.height;
  return w > 0;
};
// a world point on screen in canvas px, or null behind the eye
export const toScreen = ([x, y, z], s = screen) => { const out = [0, 0]; return s.matrix && project(s.matrix, x, y, z, out, s) ? out : null; };

// every shown point projected with the last drawn view, and a grid of screen cells listing the points in each
let projected = { drawn: -1, points: null };
function projection() {
  const pts = shown.value;
  if (projected.drawn === screen.drawn && projected.points === pts) return projected;
  const n = pts.clip.length, xy = new Float32Array(2 * n), out = [0, 0], cols = Math.ceil(screen.width / CELL) + 1, rows = Math.ceil(screen.height / CELL) + 1;
  const cellOf = new Int32Array(n), starts = new Int32Array(cols * rows + 1);
  for (let i = 0; i < n; i++) {
    const front = project(screen.matrix, pts.at[3 * i], pts.at[3 * i + 1], pts.at[3 * i + 2], out), cx = Math.floor(out[0] / CELL), cy = Math.floor(out[1] / CELL);
    const on = front && cx >= 0 && cy >= 0 && cx < cols && cy < rows;
    xy[2 * i] = on ? out[0] : NaN; xy[2 * i + 1] = out[1]; cellOf[i] = on ? cy * cols + cx : -1;
    if (on) starts[cellOf[i] + 1]++;
  }
  for (let c = 0; c < cols * rows; c++) starts[c + 1] += starts[c];
  const items = new Int32Array(starts[cols * rows]), fill = starts.slice(0, -1);
  for (let i = 0; i < n; i++) if (cellOf[i] >= 0) items[fill[cellOf[i]]++] = i;
  return (projected = { drawn: screen.drawn, points: pts, xy, cols, rows, starts, items });
}
const origin = () => screen.el?.getBoundingClientRect() ?? { left: 0, top: 0 };

// the point nearest a client point within PICK px, or -1
export function nearestPoint(clientX, clientY) {
  if (!shown.value || !screen.matrix) return -1;
  const { xy, cols, rows, starts, items } = projection(), r = origin(), x = clientX - r.left, y = clientY - r.top;
  let best = -1, near = PICK * PICK;
  for (let cy = Math.floor((y - PICK) / CELL); cy <= Math.floor((y + PICK) / CELL); cy++) for (let cx = Math.floor((x - PICK) / CELL); cx <= Math.floor((x + PICK) / CELL); cx++) {
    if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) continue;
    for (let k = starts[cy * cols + cx]; k < starts[cy * cols + cx + 1]; k++) { const i = items[k], d = (xy[2 * i] - x) ** 2 + (xy[2 * i + 1] - y) ** 2; if (d < near) { near = d; best = i; } }
  }
  return best;
}
export const clipAt = (i) => atlas.value.clips[shown.value.clip[i]];
export const worldAt = (i) => Array.from(shown.value.at.subarray(3 * i, 3 * i + 3));

// a point stands for its clip, so the Atlas selects the Library's clips; a gesture tests each point's box on screen
defineSelection('atlas', {
  selected: () => [...picked.value],
  select: (clips) => run('motions.select', { clips }),
  keyAt: (x, y) => { const i = nearestPoint(x, y); return i < 0 ? undefined : clipAt(i).key ?? undefined; },
  hits: (test) => {
    if (!shown.value || !screen.matrix) return [];
    const { xy } = projection(), { clip } = shown.value, { clips } = atlas.value, r = origin(), R = RADIUS[display.points], box = {}, hit = new Uint8Array(clips.length);
    for (let i = 0; i < clip.length; i++) {
      if (Number.isNaN(xy[2 * i]) || hit[clip[i]]) continue;
      box.left = r.left + xy[2 * i] - R; box.right = box.left + 2 * R; box.top = r.top + xy[2 * i + 1] - R; box.bottom = box.top + 2 * R;
      if (test(box)) hit[clip[i]] = 1;
    }
    return clips.flatMap((c, k) => (hit[k] && c.key ? [c.key] : []));
  },
});

// ---- the camera, as Blender's view navigation
const ORBIT = 0.01, ZOOM = 1.2, MIN_BETA = 1e-4, SMOOTH = 0.2;
const clampBeta = (b) => Math.min(Math.PI - MIN_BETA, Math.max(MIN_BETA, b));
const sub = (a, b) => a.map((v, k) => v - b[k]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
// the camera's right and up in the world, as the screen shows them (left-handed, y up)
export function axes2D({ alpha, beta } = camera) {
  const forward = unit([-Math.cos(alpha) * Math.sin(beta), -Math.cos(beta), -Math.sin(alpha) * Math.sin(beta)]), right = unit(cross([0, 1, 0], forward));
  return { right, up: cross(forward, right) };
}
// world units per CSS px at the target
const perPixel = (v) => (2 * v.camera.radius * Math.tan(FOV / 2)) / v.screen.height;

// Blender's smooth view: the camera eased to a new place in SMOOTH s, the shortest way round
let easing = 0;
function animateTo(next, { camera } = atlasView) {
  cancelAnimationFrame(easing);
  const from = { ...camera, target: [...camera.target] }, to = { ...from, ...next };
  to.alpha = from.alpha + Math.atan2(Math.sin(to.alpha - from.alpha), Math.cos(to.alpha - from.alpha));
  const start = performance.now(), ease = (t) => t * t * (3 - 2 * t);
  const step = (now) => {
    const t = Math.min(1, (now - start) / (SMOOTH * 1000)), k = ease(t), mix = (a, b) => a + (b - a) * k;
    Object.assign(camera, { alpha: mix(from.alpha, to.alpha), beta: mix(from.beta, to.beta), radius: mix(from.radius, to.radius), target: from.target.map((v, i) => mix(v, to.target[i])), ortho: to.ortho, auto: to.auto });
    if (t < 1) easing = requestAnimationFrame(step);
  };
  easing = requestAnimationFrame(step);
}

const orbit = ({ camera, flat }, dx, dy) => {
  cancelAnimationFrame(easing);
  if (flat) return;
  Object.assign(camera, { alpha: camera.alpha - dx * ORBIT, beta: clampBeta(camera.beta - dy * ORBIT) });
  if (camera.auto && camera.ortho) Object.assign(camera, { ortho: false, auto: false });
};
export const pan = (v, dx, dy) => {
  const { right, up } = axes2D(v.camera), k = perPixel(v);
  v.camera.target = v.camera.target.map((x, i) => x - right[i] * dx * k + up[i] * dy * k);
};
export const zoom = ({ camera }, steps) => { camera.radius = Math.min(500, Math.max(0.01, camera.radius / ZOOM ** steps)); };

// a drag following the pointer until the button that started it is released; a trackpad moves by its own deltas
function dragging(move, event, label) {
  if (event?.type === 'TRACKPADPAN' || event?.type === 'TRACKPADZOOM') return move(event.dx, event.dy, true);
  if (!/MOUSE$/.test(event?.type ?? '')) return false;
  let last = { x: pointer.x, y: pointer.y };
  const stop = addModal({
    hints: [{ keys: 'Release', label }],
    handle(e) {
      if (e.type === 'MOUSEMOVE') { move(pointer.x - last.x, pointer.y - last.y); last = { x: pointer.x, y: pointer.y }; }
      if ((e.type === event.type && e.value === 'RELEASE') || e.type === 'ESC') stop();
      return true;
    },
  });
}
// the view under the pointer, or in the area a menu opened in
const canvasUnder = () => { const el = contextTarget(); return el?.closest?.('[data-atlas]') ?? el?.closest?.('[data-area]')?.querySelector('[data-atlas]'); };
const viewUnder = () => { const el = canvasUnder(); return [...views].find((v) => v.screen.el === el) ?? atlasView; };
const view = { effect: 'view', poll: () => !!canvasUnder() };
const Delta = { dx: z.number().default(0), dy: z.number().default(0) };

defineCommand({ name: 'atlas.view_rotate', label: 'Orbit View', describe: 'Orbit the Atlas view around its centre, in pixels of pointer movement', ...view,
  input: z.object(Delta), run: (_, { dx, dy }) => orbit(viewUnder(), dx, dy), invoke: (_, __, event) => { const v = viewUnder(); return dragging((dx, dy) => orbit(v, dx, dy), event, 'Orbit'); } });
defineCommand({ name: 'atlas.view_move', label: 'Pan View', describe: 'Move the Atlas view across the screen, in pixels', ...view,
  input: z.object(Delta), run: (_, { dx, dy }) => pan(viewUnder(), dx, dy), invoke: (_, __, event) => { const v = viewUnder(); return dragging((dx, dy) => pan(v, dx, dy), event, 'Pan'); } });
defineCommand({ name: 'atlas.view_zoom', label: 'Zoom View', describe: 'Zoom the Atlas view in (above 0) or out (below 0) by steps', ...view,
  input: z.object({ delta: z.number().default(0) }), run: (_, { delta }) => zoom(viewUnder(), delta),
  invoke: (_, { delta }, event) => { const v = viewUnder(); return delta ? zoom(v, delta) : dragging((dx, dy, pad) => zoom(v, pad ? dy / 100 : -dy / 30), event, 'Zoom'); } });

// Blender's axis views from its numpad: front looks along +Y, right along -X, top down -Z (the map from above)
const AXIS_VIEWS = { front: [-Math.PI / 2, Math.PI / 2], back: [Math.PI / 2, Math.PI / 2], right: [0, Math.PI / 2], left: [Math.PI, Math.PI / 2], top: [-Math.PI / 2, MIN_BETA], bottom: [-Math.PI / 2, Math.PI - MIN_BETA] };
defineCommand({ name: 'atlas.view_axis', label: 'Axis View', describe: 'Look at the Atlas from the front, back, right, left, top or bottom; top shows the map as a plane', ...view,
  input: z.object({ type: z.enum(Object.keys(AXIS_VIEWS)) }),
  run: (_, { type }) => { const v = viewUnder(), [alpha, beta] = AXIS_VIEWS[type]; if (!v.flat) animateTo({ alpha, beta, ...(v.camera.auto || v.camera.ortho ? { ortho: true, auto: true } : {}) }, v); } });
defineCommand({ name: 'atlas.view_persportho', label: 'Perspective/Orthographic', describe: 'Switch the Atlas view between perspective and orthographic', ...view,
  input: z.object({}), run: () => { Object.assign(camera, { ortho: !camera.ortho, auto: false }); } });

// the view moved and zoomed to fit a sphere, as Blender frames
const BULK = () => ({ centre: [0, 0, 0], radius: flat.value ? Math.SQRT2 : Math.sqrt(3) });
export const atlasView = defineView({ camera, screen, bulk: BULK });
export const frame = (sphere, smooth = true, v = atlasView) => {
  if (!sphere) throw new CommandError('nothing to frame');
  const next = { target: sphere.centre, radius: (sphere.radius * 1.05) / Math.tan(FOV / 2) / Math.min(1, v.screen.width / v.screen.height) };
  if (smooth) animateTo(next, v); else Object.assign(v.camera, next);
};
export const frameAll = (v = atlasView) => frame(v.bulk(), false, v);
// Frame All fits the bulk of the map, as the Playground's pad framed it: outliers lie beyond it
defineCommand({ name: 'atlas.view_all', label: 'Frame All', describe: 'Fit the bulk of the map in the Atlas view (a few outliers lie beyond it)', ...view,
  input: z.object({}), run: () => { const v = viewUnder(); frame(v.bulk(), true, v); } });
defineCommand({ name: 'atlas.view_selected', label: 'Frame Selected', describe: 'Fit the selected clips in the Atlas view', ...view,
  input: z.object({}), run: () => frame(shown.value && sphereOf(shown.value, (c) => selectedClips.value[c])) });

// ---- tools: what a left-drag does in the Atlas, each with a keymap of its own (atlas.ui.js)
export const TOOLS = { select_box: 'Select Box', select_circle: 'Select Circle', select_lasso: 'Select Lasso', cursor: 'Cursor' };
defineCommand({ name: 'atlas.tool', label: 'Set Tool', describe: 'Choose what a left-drag does in the Atlas: select with a box, circle or lasso, or place the cursor', effect: 'view',
  input: z.object({ tool: z.enum(Object.keys(TOOLS)) }), run: (_, { tool }) => { display.tool = tool; } });

// ---- the cursor: where the pointer's ray meets the map's plane
const unproject = (sx, sy, depth) => {
  const m = screen.inverse, x = (sx / screen.width) * 2 - 1, y = 1 - (sy / screen.height) * 2;
  const w = x * m[3] + y * m[7] + depth * m[11] + m[15];
  return [0, 1, 2].map((k) => (x * m[k] + y * m[4 + k] + depth * m[8 + k] + m[12 + k]) / w);
};
function onPlane(clientX, clientY) {
  if (!screen.inverse) return null;
  const r = origin(), a = unproject(clientX - r.left, clientY - r.top, 0), d = sub(unproject(clientX - r.left, clientY - r.top, 0.5), a);
  if (Math.abs(d[1]) < 1e-9) return null;
  const t = -a[1] / d[1];
  return fromWorld([a[0] + d[0] * t, 0, a[2] + d[2] * t]);
}
const place = (at) => { cursor.value = at; };
// From a mouse button it follows the pointer until that button is released.
function dragCursor(_, __, event) {
  const under = () => onPlane(pointer.x, pointer.y) ?? cursor.value;
  place(under());
  if (!/MOUSE$/.test(event?.type ?? '')) return;
  const stop = addModal({
    hints: [{ keys: 'Release', label: 'Place Cursor' }],
    handle(e) {
      if (e.type === 'MOUSEMOVE') cursor.value = under();
      if ((e.type === event.type && e.value === 'RELEASE') || e.type === 'ESC') { stop(); place(cursor.value); }
      return true;
    },
  });
}
defineCommand({ name: 'atlas.cursor_set', label: 'Set Cursor', describe: 'Place the Atlas cursor on the PCA map: a point of reference for measuring and framing', effect: 'view',
  poll: () => atlas.value?.source === 'pca' && flat.value,
  input: z.object({ location: z.tuple([z.number(), z.number()]).meta({ description: 'A point of the PCA map: its first and second component' }) }),
  run: (_, { location }) => place(location), invoke: dragCursor });
