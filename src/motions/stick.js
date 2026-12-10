import { toEngine } from '@/motion/handedness.js';
import { context2d } from '@/ui/canvas.js';

const YAW = 0.6, PITCH = 0.32;
const colors = () => { const cs = getComputedStyle(document.documentElement); return Object.fromEntries(['left', 'right', 'mid', 'ground', 'muted-foreground'].map((k) => [k === 'muted-foreground' ? 'muted' : k, cs.getPropertyValue('--' + k).trim()])); };
let C = null;
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { C = colors(); });
export { YAW };

// tint(joint): a bone's colour in place of its side's, or null
export function draw(canvas, m, t, yaw = YAW, tint = null) {
  const dpr = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const ctx = context2d(canvas); C ??= colors();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
  const J = m.J, base = t * J * 3, P = m.pos;
  const cx = P[base], cz = P[base + 2];
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(PITCH), sp = Math.sin(PITCH);
  const span = Math.max(2.2, m.hi - m.lo + 0.4), scale = Math.min(w, h) * 0.86 / span;
  const midY = (m.hi + m.lo) / 2;
  const EYE = 4;
  const proj = (px, py, pz) => { const [x, y, z] = toEngine([px - cx, py - midY, pz - cz]);
    const rx = cy * x - sy * z, rz = sy * x + cy * z, depth = rz * cp - y * sp, k = EYE / (EYE + depth);
    return [w / 2 + rx * scale * k, h / 2 - (y * cp + rz * sp) * scale * k, depth]; };
  // The grid is fixed to the world, so a sliding foot crosses its lines.
  const R = 2.5, gx = Math.round(cx * 10) / 10, gz = Math.round(cz * 10) / 10;
  for (const [step, alpha, width] of [[0.1, 0.18, 0.5], [0.5, 0.45, 1], [1, 0.75, 1.4]]) {
    const x0 = Math.ceil((gx - R) / step) * step, z0 = Math.ceil((gz - R) / step) * step;
    ctx.beginPath(); ctx.lineWidth = width; ctx.strokeStyle = C.ground; ctx.globalAlpha = alpha;
    for (let x = x0; x <= gx + R + 1e-6; x += step) { const a = proj(x, 0, gz - R), b = proj(x, 0, gz + R); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
    for (let z = z0; z <= gz + R + 1e-6; z += step) { const a = proj(gx - R, 0, z), b = proj(gx + R, 0, z); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // A planted foot leaves one tight print, a sliding one a streak.
  const TRAIL = 1, PRINTS = 2, at = (f, j) => [P[(f * J + j) * 3], P[(f * J + j) * 3 + 1], P[(f * J + j) * 3 + 2]];
  m.toes.forEach((j, k) => {
    const colour = C[m.side[j]];
    ctx.strokeStyle = colour; ctx.lineWidth = 1; ctx.globalAlpha = 0.35; ctx.beginPath();
    for (let f = Math.max(0, t - Math.round(TRAIL * m.fps)); f <= t; f++) { const q = proj(...at(f, j)); f === Math.max(0, t - Math.round(TRAIL * m.fps)) ? ctx.moveTo(...q) : ctx.lineTo(...q); }
    ctx.stroke(); ctx.fillStyle = colour;
    for (let f = Math.max(0, t - Math.round(PRINTS * m.fps)); f <= t; f++) {
      if (!m.down[k][f]) continue; const q = proj(...at(f, j));
      ctx.globalAlpha = 0.15 + 0.6 * (1 - (t - f) / (PRINTS * m.fps)); ctx.beginPath(); ctx.ellipse(q[0], q[1], Math.max(2, 0.045 * scale), Math.max(1.5, 0.045 * scale * sp), 0, 0, Math.PI * 2); ctx.fill();
    }
  });
  ctx.globalAlpha = 1;
  ctx.fillStyle = C.ground; ctx.globalAlpha = 0.35; ctx.beginPath();
  const sh = proj(cx, 0, cz); ctx.ellipse(sh[0], sh[1], 0.3 * scale, 0.3 * scale * sp, 0, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
  const pts = []; for (let j = 0; j < J; j++) pts.push(proj(P[base + j * 3], P[base + j * 3 + 1], P[base + j * 3 + 2]));
  const joint = (name) => m.joints.findIndex((j) => j.name === name), [lh, rh, head] = [joint('LeftHip'), joint('RightHip'), joint('Head')];
  const across = lh >= 0 && rh >= 0 ? [P[base + lh * 3] - P[base + rh * 3], P[base + lh * 3 + 2] - P[base + rh * 3 + 2]] : [1, 0], al = Math.hypot(...across) || 1, ahead = [-across[1] / al, across[0] / al];
  const g0 = proj(cx, 0, cz), g1 = proj(cx + ahead[0] * 0.45, 0, cz + ahead[1] * 0.45), g2 = proj(cx + ahead[0] * 0.3 - ahead[1] * 0.1, 0, cz + ahead[1] * 0.3 + ahead[0] * 0.1), g3 = proj(cx + ahead[0] * 0.3 + ahead[1] * 0.1, 0, cz + ahead[1] * 0.3 - ahead[0] * 0.1);
  ctx.strokeStyle = C.muted; ctx.lineWidth = 2; ctx.globalAlpha = 0.8; ctx.beginPath(); ctx.moveTo(g0[0], g0[1]); ctx.lineTo(g1[0], g1[1]); ctx.moveTo(g2[0], g2[1]); ctx.lineTo(g1[0], g1[1]); ctx.lineTo(g3[0], g3[1]); ctx.stroke(); ctx.globalAlpha = 1;
  const bones = m.joints.map((jt, j) => (jt.parent < 0 || m.hidden[j] ? null : { j, p: jt.parent, depth: (pts[j][2] + pts[jt.parent][2]) / 2 })).filter(Boolean).sort((a, b) => b.depth - a.depth);
  const near = Math.min(...bones.map((b) => b.depth)), far = Math.max(...bones.map((b) => b.depth)), depthShade = (d) => (far - near < 1e-6 ? 1 : 1 - (d - near) / (far - near));
  ctx.lineCap = 'round';
  const headR = Math.max(3, scale * 0.07) * EYE / Math.max(EYE * 0.1, EYE + (head >= 0 ? pts[head][2] : 0));
  const drawHead = () => {
    if (head < 0) return; const [hx, hy] = pts[head], tip = proj(P[base + head * 3] + ahead[0] * 0.16, P[base + head * 3 + 1], P[base + head * 3 + 2] + ahead[1] * 0.16);
    ctx.globalAlpha = 1; ctx.fillStyle = C.mid; ctx.beginPath(); ctx.arc(hx, hy, headR, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = C.mid; ctx.lineWidth = Math.max(2, headR * 0.5); ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(tip[0], tip[1]); ctx.stroke();
  };
  const headDepth = head >= 0 ? pts[head][2] : -Infinity; let headDrawn = false;
  for (const b of bones) {
    if (!headDrawn && b.depth < headDepth) { drawHead(); headDrawn = true; }
    const shade = depthShade(b.depth); ctx.globalAlpha = 0.45 + 0.55 * shade; ctx.lineWidth = Math.max(1.5, scale * 0.035 * (0.75 + 0.35 * shade)) * EYE / (EYE + b.depth);
    ctx.strokeStyle = tint?.(b.j) ?? C[m.side[b.j]]; ctx.beginPath(); ctx.moveTo(pts[b.p][0], pts[b.p][1]); ctx.lineTo(pts[b.j][0], pts[b.j][1]); ctx.stroke();
  }
  if (!headDrawn) drawHead();
  ctx.globalAlpha = 1;
}
