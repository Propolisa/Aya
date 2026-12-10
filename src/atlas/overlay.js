// What the Atlas draws over its scene in 2D, as Blender draws over a view: the actions' outlines and names, the hovered
// point's ring, the cursor, and the axes gizmo in the corner.
import { atlas, cursor, display, flat, hull, regions, toWorld } from './atlas.js';
import { RADIUS, axes2D, toScreen, worldAt } from './view.js';
import { context2d } from '@/ui/canvas.js';

const TOKENS = ['foreground', 'muted-foreground', 'text-hi', 'select', 'header', 'view-cursor', 'axis-x', 'axis-y', 'axis-z'];
const tokens = (el) => { const cs = getComputedStyle(el); return Object.fromEntries(TOKENS.map((t) => [t, cs.getPropertyValue(`--${t}`).trim()])); };

function chip(ctx, text, x, y, C) {
  const w = ctx.measureText(text).width + 8;
  ctx.globalAlpha = 0.85; ctx.fillStyle = C.header; ctx.beginPath(); ctx.roundRect(x, y - 11, w, 15, 3); ctx.fill();
  ctx.globalAlpha = 1; ctx.fillStyle = C.foreground; ctx.fillText(text, x + 4, y);
}
const ring = (ctx, [x, y], r, colour, width = 1.5) => { ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.stroke(); };

// an action's outline: the hull on screen of its points' extremes, its name at its centre
function region(ctx, r, C) {
  const pts = hull(r.extremes.map(toScreen).filter(Boolean)), centre = toScreen(r.centre);
  if (pts.length < 2 || !centre) return;
  ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath();
  ctx.globalAlpha = r.active ? 0.12 : 0.05; ctx.fillStyle = r.active ? C.select : C.foreground; ctx.fill(); ctx.globalAlpha = 1;
  ctx.lineWidth = r.active ? 1.5 : 1; ctx.strokeStyle = r.active ? C.select : C['muted-foreground']; ctx.setLineDash(r.active ? [] : [4, 3]); ctx.stroke(); ctx.setLineDash([]);
  const text = `${r.name} (${r.count})`; chip(ctx, text, centre[0] - ctx.measureText(text).width / 2 - 4, centre[1], C);
}

// Blender's 3D cursor: a ring of alternating colours with four ticks
function drawCursor(ctx, C) {
  const at = toScreen(toWorld(cursor.value)); if (!at) return;
  const [x, y] = at;
  ctx.setLineDash([4, 4]); ring(ctx, at, 9, C['view-cursor']); ctx.lineDashOffset = 4; ring(ctx, at, 9, C['text-hi']); ctx.setLineDash([]); ctx.lineDashOffset = 0;
  ctx.strokeStyle = C['text-hi']; ctx.lineWidth = 1; ctx.beginPath();
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(x + dx * 12, y + dy * 12); ctx.lineTo(x + dx * 17, y + dy * 17); }
  ctx.stroke();
}

// (px: the gizmo's radius and its circles') Blender's navigation gizmo: each axis a circle in its colour, the far ends
// hollow; the map's y axis is the world's z, as Blender's Y lies on its floor
const GIZMO = 34, BALL = 8;
function gizmo(ctx, w, C) {
  const { right, up } = axes2D(), cx = w - GIZMO - 14, cy = GIZMO + 14, along = (d, v) => d[0] * v[0] + d[1] * v[1] + d[2] * v[2];
  const axes = [[[1, 0, 0], C['axis-x'], 'X'], [[0, 0, 1], C['axis-y'], 'Y'], ...(flat.value ? [] : [[[0, 1, 0], C['axis-z'], 'Z']])];
  const ends = axes.flatMap(([d, colour, label]) => [1, -1].map((s) => ({ s, colour, label, x: cx + s * GIZMO * along(d, right), y: cy - s * GIZMO * along(d, up) })));
  ctx.textAlign = 'center';
  for (const e of ends.sort((a, b) => a.s - b.s)) {
    if (e.s > 0) { ctx.strokeStyle = e.colour; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(e.x, e.y); ctx.stroke(); }
    ctx.beginPath(); ctx.arc(e.x, e.y, BALL, 0, 2 * Math.PI);
    if (e.s > 0) { ctx.fillStyle = e.colour; ctx.fill(); ctx.fillStyle = C.header; ctx.fillText(e.label, e.x, e.y + 4); } else { ctx.globalAlpha = 0.5; ctx.strokeStyle = e.colour; ctx.lineWidth = 1.5; ctx.stroke(); ctx.globalAlpha = 1; }
  }
  ctx.textAlign = 'start';
}

export function drawOverlay(el, hover) {
  const dpr = devicePixelRatio || 1, w = el.clientWidth, h = el.clientHeight;
  if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr); }
  const ctx = context2d(el), C = tokens(el);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
  if (!atlas.value) return;
  ctx.font = getComputedStyle(el).font;
  for (const r of regions.value) region(ctx, r, C);
  if (hover >= 0) { const at = toScreen(worldAt(hover)); if (at) ring(ctx, at, RADIUS[display.points] + 4, C['text-hi'], 2); }
  if (cursor.value && flat.value) drawCursor(ctx, C);
  gizmo(ctx, w, C);
}
