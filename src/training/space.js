// The Training editor's motion space, drawn by the Atlas's scene (atlas/scene.js) through a view of its own (its camera,
// flat on the map from above, navigated by the Atlas's view commands): every cycle a point at its place on the map's
// first two components, each pass of the PCA eased into the next and each k-means pass's colours eased in, so the
// space is seen settling as the fit converges. Points live in typed arrays; one draw call however many.
import { createScene, tokenColour } from '@/atlas/scene.js';
import { FOV, defineView, newCamera, newScreen, toScreen, frameAll } from '@/atlas/view.js';
import { scalesOf } from '@/atlas/atlas.js';

// (ms a pass eases over; px: a point's radius and how near the pointer picks one)
const EASE = 350, RADIUS = 2.2, PICK = 10;
const smooth = (t) => t * t * (3 - 2 * t);

export function createSpace(canvas, B) {
  const view = defineView({ camera: newCamera(), screen: newScreen(), flat: true, bulk: () => ({ centre: [0, 0, 0], radius: Math.SQRT2 }) });
  view.screen.el = canvas;
  const scene = createScene(canvas, B, view);
  let from = null, to = null, shown = null, tintFrom = null, tintTo = null, tints = null, started = 0, ids = null, scales = null;

  // a pass's points: the map's two components scaled on their bulk (so a few outliers cannot shrink it), on the plane
  function place(points) {
    const n = points.coords.length / points.dims, s = scalesOf(points.coords, points.dims).slice(0, 2), at = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) { at[3 * i] = (points.coords[points.dims * i] - s[0].mid) / s[0].half; at[3 * i + 2] = (points.coords[points.dims * i + 1] - s[1].mid) / s[1].half; }
    return { at, s };
  }
  const restart = () => { started = performance.now(); from = shown ? shown.slice() : to; tintFrom = tints ? tints.slice() : tintTo; };
  return {
    view,
    // the points to ease to (a new pass) and their colours, each [r, g, b, a] per point
    setPoints(points, colours) {
      if (!points) { to = shown = from = tints = null; scene.setPoints(new Float32Array(0), new Float32Array(0)); return; }
      const fresh = points.ids !== ids || shown?.length !== points.coords.length / points.dims * 3;
      if (fresh) { shown = tints = null; ids = points.ids; }
      const placed = place(points); scales = placed.s; to = placed.at; tintTo = colours;
      restart();
      if (fresh) { from = to; tintFrom = colours; frameAll(view); }
    },
    setColours(colours) { tintTo = colours; restart(); },
    // one frame, the points eased toward the newest pass; true while still easing
    render(colours) {
      if (!to) { scene.render({ radius: RADIUS, any: false, ring: colours.ring }); return false; }
      const k = smooth(Math.min(1, (performance.now() - started) / EASE));
      shown ??= new Float32Array(to.length); tints ??= new Float32Array(tintTo.length);
      for (let i = 0; i < to.length; i++) shown[i] = from[i] + (to[i] - from[i]) * k;
      for (let i = 0; i < tintTo.length; i++) tints[i] = tintFrom[i] + (tintTo[i] - tintFrom[i]) * k;
      scene.setPoints(shown, tints);
      scene.render({ radius: RADIUS, any: false, ring: colours.ring });
      return k < 1;
    },
    paint(back, grid) { scene.setBackground(back); scene.setGrid(grid, true); },
    // a map point (its two components) on screen, in canvas px
    toScreen: ([x, y]) => scales && toScreen([(x - scales[0].mid) / scales[0].half, 0, (y - scales[1].mid) / scales[1].half], view.screen),
    worldToScreen: (i) => shown && toScreen([shown[3 * i], 0, shown[3 * i + 2]], view.screen),
    // map units per px at the target, for sizes drawn in map units
    pxPerUnit: (axis) => scales && view.screen.height / (2 * view.camera.radius * Math.tan(FOV / 2)) / scales[axis].half,
    // the point nearest canvas px (x, y) within PICK, or -1
    pick(x, y, near = PICK) {
      if (!shown || !view.screen.matrix) return -1;
      let best = -1, d = near * near;
      for (let i = 0; i < shown.length / 3; i++) { const p = toScreen([shown[3 * i], 0, shown[3 * i + 2]], view.screen); if (!p) continue; const e = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (e < d) { d = e; best = i; } }
      return best;
    },
    resize: () => scene.resize(),
    dispose: () => scene.dispose(),
    tokenColour,
  };
}
