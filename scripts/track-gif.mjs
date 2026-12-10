// A Gym scenario's tracks as an animated GIF, one panel a runtime side by side: the skeleton as lines in an oblique view
// from the side (z across, x into the picture), the level's boxes near it as outlines, and the stick's way as an arrow.
// Usage: node scripts/track-gif.mjs <gym id> <scenario id> <out.gif> <label=tracks.json>... [--from s] [--to s] [--project name]
//   the tracks files are what scripts/gym.mjs writes with TRACKS=<file>; ffmpeg from bylonder's dev dependencies
import { readFileSync, mkdtempSync, rmSync } from 'fs';
import { execFileSync } from 'child_process';
import { tmpdir } from 'os';
import path from 'path';
import { realBrowser } from './browser.mjs';
import { projectRoot } from '../server/blocks.js';

import { FFMPEG } from './ffmpeg.mjs';
const args = process.argv.slice(2), flag = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
const from = +(flag('--from') ?? 0), to = +(flag('--to') ?? Infinity), project = flag('--project') ?? 'parkour';
const [gymId, scenarioId, out, ...runs] = args;
const gym = JSON.parse(readFileSync(path.join(projectRoot(project), 'gyms', `${gymId}.json`), 'utf8'));
const tracks = runs.map((r) => { const [label, file] = r.split('='); return { label, track: JSON.parse(readFileSync(file, 'utf8'))[scenarioId] }; }).filter((t) => t.track);
const W = 360, H = 300, SCALE = 75, STEP = 2;

// the frames from `from` to `to` s, every STEP-th
const timed = (track) => { let t = 0; return track.frames.map((f) => { const at = t; t += f.dt; return { ...f, t: at }; }).filter((f, i) => f.t >= from && f.t <= to && i % STEP === 0); };
// one panel: the view centred on the hips' mean place over the clip
function panel({ label, track }, frame, centre) {
  const P = ([x, y, z]) => [W / 2 + (z - centre[2] - 0.45 * (x - centre[0])) * SCALE, H / 2 + 20 - (y - centre[1] + 0.25 * (x - centre[0])) * SCALE];
  const near = gym.level.boxes.filter((b) => Math.abs(b.x - centre[0]) < b.width / 2 + 3 && Math.abs(b.z - centre[2]) < b.depth / 2 + 3);
  const boxes = near.map((b) => {
    const [x0, x1, z0, z1] = [b.x - b.width / 2, b.x + b.width / 2, b.z - b.depth / 2, b.z + b.depth / 2], c = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
    const face = (y) => c.map(([x, z]) => P([x, y, z]).map((v) => v.toFixed(1)).join(',')).join(' ');
    return `<polygon points="${face(b.height)}" fill="#3a3f48" stroke="#8a93a3"/><polygon points="${face(0)}" fill="none" stroke="#555" stroke-dasharray="3 3"/>`
      + c.map(([x, z]) => { const [a, b2] = [P([x, 0, z]), P([x, b.height, z])]; return `<line x1="${a[0]}" y1="${a[1]}" x2="${b2[0]}" y2="${b2[1]}" stroke="#555"/>`; }).join('');
  }).join('');
  const bones = track.parents.map((p, j) => { if (p < 0) return ''; const [a, b] = [P(frame.joints[p]), P(frame.joints[j])]; return `<line x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}" stroke="#f0c27a" stroke-width="3" stroke-linecap="round"/>`; }).join('');
  const stick = frame.asked && Math.hypot(...frame.asked) > 0.3 ? (() => { const l = Math.hypot(...frame.asked), a = P([frame.at[0], 2.3, frame.at[2]]), b = P([frame.at[0] + frame.asked[0] / l * 0.6, 2.3, frame.at[2] + frame.asked[1] / l * 0.6]); return `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#fff" stroke-width="2" marker-end="url(#tip)"/>`; })() : '';
  return `<svg width="${W}" height="${H}"><defs><marker id="tip" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 z" fill="#fff"/></marker></defs><rect width="${W}" height="${H}" fill="#222"/>${boxes}${bones}${stick}<text x="8" y="18" fill="#ddd" font-size="13">${label}</text><text x="${W - 8}" y="18" fill="#999" font-size="12" text-anchor="end">${frame.t.toFixed(1)} s</text><text x="8" y="${H - 8}" fill="#999" font-size="11">the stick: white arrow</text></svg>`;
}

const clips = tracks.map((t) => ({ ...t, frames: timed(t.track) })), n = Math.min(...clips.map((c) => c.frames.length));
const centres = clips.map((c) => [0, 1, 2].map((k) => c.frames.reduce((a, f) => a + f.joints[0][k], 0) / c.frames.length));
const dir = mkdtempSync(path.join(tmpdir(), 'track-gif-'));
const { browser } = await realBrowser({ headless: true });
const page = await browser.newPage({ viewport: { width: W * clips.length, height: H } });
await page.setContent('<body style="margin:0;background:#222"><div id="f" style="display:flex"></div></body>');
for (let i = 0; i < n; i++) {
  await page.evaluate((html) => { document.getElementById('f').innerHTML = html; }, clips.map((c, k) => panel(c, c.frames[i], centres[k])).join(''));
  await page.locator('#f').screenshot({ path: path.join(dir, `${String(i).padStart(4, '0')}.png`) });
}
await browser.close();
execFileSync(FFMPEG, ['-y', '-loglevel', 'error', '-framerate', String(30 / STEP), '-i', path.join(dir, '%04d.png'), '-vf', 'split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse', out]);
rmSync(dir, { recursive: true });
console.log(out);
