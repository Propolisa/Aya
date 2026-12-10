// The Training editor's small views in 2D: the clips as a mosaic by set, each cycle's clock on the phase ring, the
// basis's energy staircase, a curve fit, small multiples and the run's stages; every one on the theme's tokens.
import { STATUS } from './run.js';
import { context2d } from '@/ui/canvas.js';

const TOKENS = ['foreground', 'muted-foreground', 'view-back', 'view-grid', 'view-axis', 'good', 'weak', 'fail', 'select', 'playhead', 'series-other', ...Array.from({ length: 8 }, (_, i) => `series-${i + 1}`)];
export const tokens = () => { const cs = getComputedStyle(document.documentElement); return Object.fromEntries(TOKENS.map((t) => [t, cs.getPropertyValue(`--${t}`).trim()])); };
export const SERIES = 8;
export const seriesToken = (i) => (i < SERIES ? `series-${i + 1}` : 'series-other');
export const STATUS_TOKEN = { [STATUS.waiting]: 'view-grid', [STATUS.read]: 'view-axis', [STATUS.kept]: 'good', [STATUS.mended]: 'weak', [STATUS.flagged]: 'fail', [STATUS.left]: 'muted-foreground' };

// a canvas at its box's size in device pixels, cleared; its context in CSS px
export function fit(cv) {
  const r = devicePixelRatio || 1, w = Math.max(1, Math.round(cv.clientWidth * r)), h = Math.max(1, Math.round(cv.clientHeight * r));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const ctx = context2d(cv); ctx.setTransform(r, 0, 0, r, 0, 0); ctx.clearRect(0, 0, w, h); ctx.font = '10px system-ui'; ctx.textBaseline = 'alphabetic';
  return { ctx, W: w / r, H: h / r };
}

// ---- the clips: a cell each, a set to a band of rows with its name beside it, coloured by what the quality pass made
// of it; those the run expects but has not read yet wait in the last band. Returns the clip at a point: (x, y) => i or -1
const NAMES = 56;
export function drawMosaic(cv, run, C, hover = -1) {
  const { ctx, W, H } = fit(cv), { clips } = run, bySet = run.sets.map(() => []);
  clips.set.forEach((s, i) => bySet[s].push(i));
  const waiting = Math.max(0, run.expected - clips.name.length), bands = bySet.map((list, s) => ({ label: `${run.sets[s]} ${list.length}`, list })).filter((b) => b.list.length);
  if (waiting) bands.push({ label: `${waiting} to read`, list: new Array(waiting).fill(-1) });
  const rowsAt = (s) => bands.reduce((h, b) => h + Math.max(Math.ceil(b.list.length / Math.max(1, Math.floor((W - NAMES) / s))) * s, 11), 0);
  let s = 12; while (s > 2 && rowsAt(s) > H) s--;
  const cols = Math.max(1, Math.floor((W - NAMES) / s)), gap = s > 4 ? 1 : 0; let y = 0;
  for (const b of bands) {
    Object.assign(b, { y, h: Math.max(Math.ceil(b.list.length / cols) * s, 11) });
    ctx.fillStyle = C['muted-foreground']; ctx.fillText(b.label, 0, y + 9);
    b.list.forEach((i, k) => { ctx.fillStyle = C[STATUS_TOKEN[i < 0 ? STATUS.waiting : clips.status[i]]]; ctx.fillRect(NAMES + (k % cols) * s, y + Math.floor(k / cols) * s, s - gap, s - gap); });
    if (hover >= 0 && b.list.includes(hover)) { const k = b.list.indexOf(hover); ctx.strokeStyle = C.foreground; ctx.lineWidth = 1.5; ctx.strokeRect(NAMES + (k % cols) * s - 1, y + Math.floor(k / cols) * s - 1, s + 1, s + 1); }
    y += b.h;
  }
  return (px, py) => {
    const b = bands.find((x) => py >= x.y && py < x.y + x.h), col = Math.floor((px - NAMES) / s);
    return b && col >= 0 && col < cols ? b.list[Math.floor((py - b.y) / s) * cols + col] ?? -1 : -1;
  };
}

// ---- the phase ring: each sampled cycle a dot at its clock less the correction found so far, so the clocks, scattered
// as recorded, are seen being set to one time; the recorded clocks stay faint on the outer ring
export function drawPhase(cv, phase, C) {
  const { ctx, W, H } = fit(cv); if (!phase?.clock) return;
  const R = Math.min(W * 0.32, H / 2 - 8), cx = R + 8, cy = H / 2, dot = (a, r, size) => { ctx.beginPath(); ctx.arc(cx + Math.cos(a) * r, cy - Math.sin(a) * r, size, 0, 7); ctx.fill(); };
  ctx.strokeStyle = C['view-grid']; ctx.lineWidth = 1; for (const r of [R, R * 0.72]) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.stroke(); }
  ctx.fillStyle = C['muted-foreground']; ctx.globalAlpha = 0.35; phase.clock.forEach((a) => dot(a, R, 1.3));
  ctx.fillStyle = C['series-1']; ctx.globalAlpha = 0.55; phase.clock.forEach((a, k) => dot(a - (phase.phases?.[k] ?? 0), R * 0.72, 2));
  ctx.globalAlpha = 1; ctx.fillStyle = C.foreground; const x = cx + R + 14;
  ctx.fillText(`pass ${phase.iteration} of ${phase.of ?? '?'}`, x, cy - 14);
  ctx.fillStyle = C['muted-foreground']; ctx.fillText(phase.agreement !== undefined ? `agreement ${phase.agreement.toFixed(2)}` : phase.change !== undefined ? `step ${(+phase.change).toExponential(1)}` : 'from all ones', x, cy);
  ctx.fillText('outer: as recorded', x, cy + 14); ctx.fillText('inner: set', x, cy + 26);
}

// ---- the basis: every term's share of the energy, largest first, and their running sum up to the share kept
export function drawBasis(cv, basis, C) {
  const { ctx, W, H } = fit(cv); if (!basis?.shares) return;
  const n = basis.shares.length, top = basis.shares[0] || 1, base = H - 4, w = W / n;
  ctx.fillStyle = C['series-3']; basis.shares.forEach((v, i) => { const h = v / top * (H - 16); ctx.fillRect(i * w, base - h, Math.max(1, w - (w > 3 ? 1 : 0)), h); });
  ctx.strokeStyle = C.foreground; ctx.lineWidth = 1.2; ctx.beginPath(); let sum = 0;
  basis.shares.forEach((v, i) => { sum += v; const y = base - sum * (H - 16); i ? ctx.lineTo((i + 1) * w, y) : ctx.moveTo(w, y); }); ctx.stroke();
}

// ---- a track's harmonic fit over one window: the raw curve faint, the fit over it
export function drawFit(cv, curve, C) {
  const { ctx, W, H } = fit(cv); if (!curve?.raw) return;
  const all = [...curve.raw, ...curve.fitted], lo = Math.min(...all), hi = Math.max(...all), y = (v) => H - 3 - (v - lo) / (hi - lo || 1) * (H - 6);
  for (const [values, colour, width] of [[curve.raw, C['muted-foreground'], 1], [curve.fitted, C['series-1'], 1.8]]) { ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.beginPath(); values.forEach((v, i) => { const x = i / (values.length - 1) * W; i ? ctx.lineTo(x, y(v)) : ctx.moveTo(x, y(v)); }); ctx.stroke(); }
}

// ---- a small multiple: a line over its points, or bars (with the chosen one solid)
export function drawSpark(cv, values, C, { bars = false, chosen = -1, dim = () => false, colour = 'series-1', colours = null, log = false } = {}) {
  const { ctx, W, H } = fit(cv); if (!values.length) return;
  const v = log ? values.map((x) => Math.log10(Math.max(1e-12, x))) : values, lo = Math.min(...v, bars ? 0 : Infinity), hi = Math.max(...v), y = (x) => H - 2 - (x - lo) / (hi - lo || 1) * (H - 4);
  if (bars) { const w = W / v.length; v.forEach((x, i) => { ctx.fillStyle = C[i === chosen ? 'select' : colours?.[i] ?? colour]; ctx.globalAlpha = dim(i) ? 0.35 : 1; ctx.fillRect(i * w + 1, y(x), w - 2, H - 2 - y(x)); }); ctx.globalAlpha = 1; return; }
  ctx.strokeStyle = C[colour]; ctx.lineWidth = 1.5; ctx.beginPath(); v.forEach((x, i) => { const px = v.length > 1 ? i / (v.length - 1) * W : W / 2; i ? ctx.lineTo(px, y(x)) : ctx.moveTo(px, y(x)); }); ctx.stroke();
}

// ---- the run's stages along its time, each as long as it took, and the playhead; (x) => run ms for scrubbing
const ROW = 14;
export function drawStages(cv, run, clock, end, C) {
  const { ctx, W, H } = fit(cv), span = Math.max(end, 1), X = (t) => t / span * W, rows = Math.max(1, Math.floor((H - 4) / ROW));
  run.stages.forEach((s, i) => {
    const x = X(s.start), w = Math.max(2, X(s.end ?? clock) - x), y = 2 + (i % rows) * ROW;
    ctx.fillStyle = C[seriesToken(i % SERIES)]; ctx.globalAlpha = s.end === null ? 0.55 : 0.9; ctx.fillRect(x, y, w, ROW - 3); ctx.globalAlpha = 1;
    const label = `${s.stage}${s.ms !== undefined ? ` ${s.ms < 1000 ? `${s.ms} ms` : `${(s.ms / 1000).toFixed(1)} s`}` : ''}`;
    ctx.fillStyle = C.foreground; if (ctx.measureText(label).width < W - x - 4) ctx.fillText(label, x + 3, y + ROW - 5);
  });
  ctx.fillStyle = C.playhead; ctx.fillRect(X(clock) - 1, 0, 2, H);
  return (x) => x / W * span;
}

// ---- a learned network's losses over its steps, log scale: training solid, held out dashed, each term its colour
export const LOSS_TOKEN = { train: 'series-1', reading: 'series-2', feet: 'series-3', latent: 'series-other' };
export function drawLosses(cv, losses, C) {
  const { ctx, W, H } = fit(cv); if (!losses?.steps.length) return;
  const lines = [...losses.series].filter(([name]) => LOSS_TOKEN[name.replace(/^test ?/, '') || 'train']), all = lines.flatMap(([, v]) => v.filter((x) => x > 0)).map(Math.log10);
  const lo = Math.min(...all), hi = Math.max(...all), last = losses.of || losses.steps.at(-1) || 1, x = (s) => s / last * (W - 2) + 1, y = (v) => H - 12 - (Math.log10(v) - lo) / (hi - lo || 1) * (H - 16);
  ctx.strokeStyle = C['view-grid']; ctx.lineWidth = 1; for (let d = Math.ceil(lo); d <= hi; d++) { const yy = y(10 ** d); ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(W, yy); ctx.stroke(); ctx.fillStyle = C['muted-foreground']; ctx.fillText(`1e${d}`, 2, yy - 2); }
  for (const [name, values] of lines) {
    ctx.strokeStyle = C[LOSS_TOKEN[name.replace(/^test ?/, '') || 'train']]; ctx.lineWidth = name === 'train' || name === 'test' ? 1.8 : 1.1; ctx.setLineDash(name.startsWith('test') ? [4, 3] : []);
    ctx.beginPath(); let on = false; values.forEach((v, i) => { if (!(v > 0)) return; const p = [x(losses.steps[i]), y(v)]; on ? ctx.lineTo(...p) : ctx.moveTo(...p); on = true; }); ctx.stroke();
  }
  ctx.setLineDash([]); ctx.fillStyle = C['muted-foreground']; ctx.fillText(`step ${losses.steps.at(-1)} of ${last}`, W - 90, H - 1);
}

// ---- each joint's error a bar, the trained cycles' over the held-out fold's when there is one; names beside
const JOINT_ROW = 10;
export function drawJoints(cv, joints, C) {
  const { ctx, W } = fit(cv); if (!joints) return;
  const most = Math.max(...(joints.train ?? []), ...(joints.held ?? []), 1), names = 62, w = (v) => v / most * (W - names - 34);
  joints.names.forEach((name, j) => {
    const y = j * JOINT_ROW;
    ctx.fillStyle = C['muted-foreground']; ctx.fillText(name.slice(0, 11), 0, y + 8);
    if (joints.held) { ctx.fillStyle = C['series-4']; ctx.fillRect(names, y + 1, w(joints.held[j]), 8); }
    ctx.fillStyle = C['series-1']; ctx.fillRect(names, y + (joints.held ? 3 : 1), w(joints.train?.[j] ?? 0), joints.held ? 4 : 8);
    ctx.fillStyle = C.foreground; const v = joints.held?.[j] ?? joints.train?.[j] ?? 0; ctx.fillText(`${v.toFixed(0)}`, names + w(Math.max(v, joints.train?.[j] ?? 0)) + 3, y + 8);
  });
}

// ---- each move kind: the numbers it is coded in against the samples analysed, per move
export function drawMoves(cv, moves, C) {
  const { ctx, W } = fit(cv); if (!moves?.kinds) return;
  const names = 50, w = (v) => v / Math.max(...moves.kinds.map((k) => k.samples), 1) * (W - names - 60);
  moves.kinds.forEach((k, i) => {
    const y = i * 12;
    ctx.fillStyle = C['muted-foreground']; ctx.fillText(`${k.kind} ${k.count}`, 0, y + 9);
    ctx.fillStyle = C['view-grid']; ctx.fillRect(names, y + 1, w(k.samples), 9);
    ctx.fillStyle = C['series-5']; ctx.fillRect(names, y + 1, w(k.numbers), 9);
    ctx.fillStyle = C.foreground; ctx.fillText(`${Math.round(k.numbers / k.samples * 100)}%`, names + w(k.samples) + 4, y + 9);
  });
}
