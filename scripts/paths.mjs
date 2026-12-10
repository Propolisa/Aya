// Top-down path plots of Gym tracks: the level's boxes shaded by height, each runtime's root path, and the stick's way
// every quarter second as a tick off the path, so moving against the stick shows at a glance.
// Usage: node scripts/paths.mjs <gym id> <out.png> <label=tracks.json>... [--only pattern] [--project name] [--title text]
//   [--window id=from:to,...]: the seconds of a scenario plotted (all of it by default); [--size px]: each plot's side
//   the tracks files are what scripts/gym.mjs writes with TRACKS=<file>
import { readFileSync } from 'fs';
import path from 'path';
import { realBrowser } from './browser.mjs';
import { projectRoot } from '../server/blocks.js';

const args = process.argv.slice(2), flag = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
const only = flag('--only'), project = flag('--project') ?? 'parkour', title = flag('--title') ?? '', CELL = +(flag('--size') ?? 260);
const windows = Object.fromEntries((flag('--window') ?? '').split(',').filter(Boolean).map((w) => { const [id, span] = w.split('='); return [id, span.split(':').map(Number)]; }));
const [gymId, out, ...runs] = args;
const gym = JSON.parse(readFileSync(path.join(projectRoot(project), 'gyms', `${gymId}.json`), 'utf8'));
const tracks = runs.map((r) => { const [label, file] = r.split('='); return { label, tracks: JSON.parse(readFileSync(file, 'utf8')) }; });
const scenarios = gym.scenarios.filter((s) => !only || new RegExp(only).test(s.id));
const COLOURS = ['#f0876a', '#6ab8f0', '#7bd88f', '#d8c07b'], TICK = 0.25, PAD = 0.8;

// one scenario's plot: the square around every path, the boxes in it, the paths and their stick ticks
function plot(s) {
  const [t0, t1] = windows[s.id] ?? [0, Infinity], within = (frames) => { let t = 0; return frames.filter((f) => { const on = t >= t0 && t <= t1; t += f.dt; return on; }); };
  const paths = tracks.map((t) => within(t.tracks[s.id]?.frames ?? [])), points = paths.flat().map((f) => [f.at[0], f.at[2]]);
  if (!points.length) return '';
  const lo = [0, 1].map((k) => Math.min(...points.map((p) => p[k])) - PAD), hi = [0, 1].map((k) => Math.max(...points.map((p) => p[k])) + PAD);
  const size = Math.max(hi[0] - lo[0], hi[1] - lo[1]), scale = CELL / size, cx = (lo[0] + hi[0]) / 2, cz = (lo[1] + hi[1]) / 2;
  // (x to the right, z up the picture)
  const X = (x) => (x - cx) * scale + CELL / 2, Y = (z) => CELL / 2 - (z - cz) * scale;
  const boxes = gym.level.boxes.map((b) => {
    const shade = Math.round(60 + Math.min(1, b.height / 3) * 120), c = Math.cos(b.yaw ?? 0), sn = Math.sin(b.yaw ?? 0);
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, w]) => [b.x + (u * b.width / 2) * c + (w * b.depth / 2) * sn, b.z - (u * b.width / 2) * sn + (w * b.depth / 2) * c]);
    return `<polygon points="${corners.map(([x, z]) => `${X(x).toFixed(1)},${Y(z).toFixed(1)}`).join(' ')}" fill="rgb(${shade},${shade},${shade + 10})" stroke="#888" stroke-width="0.5"><title>${b.name} ${b.height} m</title></polygon>`;
  }).join('');
  const lines = paths.map((frames, k) => {
    let t = 0, next = 0; const ticks = [];
    for (const f of frames) {
      if (t >= next && f.asked && Math.hypot(...f.asked) > 0.3) { const l = Math.hypot(...f.asked), u = [f.asked[0] / l, f.asked[1] / l]; ticks.push(`<line x1="${X(f.at[0]).toFixed(1)}" y1="${Y(f.at[2]).toFixed(1)}" x2="${X(f.at[0] + u[0] * 0.35).toFixed(1)}" y2="${Y(f.at[2] + u[1] * 0.35).toFixed(1)}" stroke="#fff" stroke-width="1" opacity="0.8"/>`); next = t + TICK; }
      t += f.dt;
    }
    const d = frames.map((f, i) => `${i ? 'L' : 'M'}${X(f.at[0]).toFixed(1)},${Y(f.at[2]).toFixed(1)}`).join('');
    return `<path d="${d}" fill="none" stroke="${COLOURS[k]}" stroke-width="2"/>${ticks.join('')}`;
  }).join('');
  const metres = Math.max(1, Math.round(size / 4)), bar = `<line x1="8" y1="${CELL - 8}" x2="${8 + metres * scale}" y2="${CELL - 8}" stroke="#ddd" stroke-width="2"/><text x="8" y="${CELL - 12}" fill="#ddd" font-size="10">${metres} m</text>`;
  return `<div class="cell"><div class="name">${s.name}</div><svg width="${CELL}" height="${CELL}"><rect width="${CELL}" height="${CELL}" fill="#262626"/>${boxes}${lines}${bar}</svg></div>`;
}

const legend = tracks.map((t, k) => `<span style="color:${COLOURS[k]}">&#9632; ${t.label}</span>`).join(' &nbsp; ');
const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#1d1d1d;color:#ddd;font:12px system-ui,sans-serif}#plots{padding:10px;display:flex;flex-wrap:wrap;gap:8px;width:${Math.min(scenarios.length, 4) * (CELL + 8)}px}
h1{font-size:14px;margin:0 0 6px;width:100%}.cell{width:${CELL}px}.name{height:30px;overflow:hidden}</style><div id="plots"><h1>${title} ${legend} &nbsp; <span style="color:#fff">| the stick</span></h1>${scenarios.map(plot).join('')}</div>`;
const { browser } = await realBrowser({ headless: true });
const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
await page.setContent(html); await page.locator('#plots').screenshot({ path: out });
await browser.close();
console.log(out);
