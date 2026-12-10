// A contact sheet of labelled clips, each seen from the side along its way: the body's poses, its hand and foot paths,
// its contacts (filled where they bear load), the obstacles (the dataset's solid, inferred outlined) and the warp
// targets. Usage: node src/corpus/obstacles/sheet.mjs <out.png> [clip keys...] (default: one clip of each move kind)
import '../../training/pipeline/page.mjs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { ROOT } from '../../training/pipeline/page.mjs';
import { bodyOf } from './infer.js';

const { corpus } = await import('../corpus.js');
const { readClip } = await import('../clip.js');
const { targetSkeleton } = await import('../retarget.js');
const [out = 'obstacles-sheet.png', ...asked] = process.argv.slice(2);
const index = JSON.parse(readFileSync(join(ROOT, 'data/exports/obstacles.json'), 'utf8')), labels = index.clips;
const KINDS = ['vault', 'mantle', 'climb', 'climb-up', 'hang', 'drop', 'roll', 'wall-run', 'wall-kick', 'flip'];
// (one clip of each kind, the surest first, then a second of each from another set until twelve)
function pick() {
  const taken = [], score = (k) => labels[k].confidence * labels[k].quality.score;
  for (const kind of KINDS) {
    const best = Object.keys(labels).filter((k) => !taken.includes(k) && labels[k].moves.some((m) => m.kind === kind && m.eligible)).sort((a, b) => score(b) - score(a))[0];
    if (best) taken.push(best);
  }
  for (const kind of KINDS) { const k = Object.keys(labels).filter((x) => !taken.includes(x) && !x.startsWith(taken.at(-1)?.split('/')[0]) && labels[x].moves.some((m) => m.kind === kind && m.eligible)).sort((a, b) => score(b) - score(a))[0]; if (k && taken.length < 12) taken.push(k); }
  return taken.slice(0, 12);
}
const keys = asked.length ? asked : pick();
const kimodo = JSON.parse(readFileSync(join(ROOT, 'data/mocap/kimodo/index.json'), 'utf8')).motions.map((m) => ({ name: `Kimodo ${m.file.replace('.bvh', '')}`, set: 'kimodo', file: m.file }));
const clips = new Map([...(await corpus(['parkour', 'parc', 'cmu', 'accad', 'generated'], { pick: false })), ...kimodo].map((c) => [`${c.set}/${c.file}`, c]));
const skel = await targetSkeleton(), W = 420, H = 300, PAD = 18;
const BONES = skel.parents.map((p, b) => [p, b]).filter(([p]) => p >= 0);
const C = { bg: '#1d1d1d', panel: '#262626', text: '#e6e6e6', muted: '#8a8a8a', ground: '#5a5a5a', box: '#3d5a80', inferred: '#e0a040', wall: '#c05050', body: '#6f6f6f', foot: '#4ea1ff', hand: '#ff8c42', target: '#7bd88f' };

async function panel(key) {
  const l = labels[key], clip = clips.get(key), frames = await readClip(clip), body = bodyOf(frames, skel);
  // (the side view: along the way the centre of mass travels most, up)
  const a = body.com[0], b = body.com.at(-1), h = Math.atan2(b[0] - a[0], b[2] - a[2]), u = [Math.sin(h), Math.cos(h)];
  const along = (p) => (p[0] - a[0]) * u[0] + (p[2] - a[2]) * u[1];
  const pts = body.joints.flat(), xs = pts.map(along), ys = pts.map((p) => p[1]);
  const lo = [Math.min(...xs) - 0.4, Math.min(l.ground, ...ys) - 0.2], hi = [Math.max(...xs) + 0.4, Math.max(...ys) + 0.3], k = Math.min((W - 2 * PAD) / (hi[0] - lo[0]), (H - 2 * PAD - 20) / (hi[1] - lo[1]));
  const X = (p) => (PAD + (along(p) - lo[0]) * k).toFixed(1), Y = (y) => (H - PAD - (y - lo[1]) * k).toFixed(1);
  const svg = [`<rect width="${W}" height="${H}" fill="${C.panel}"/>`, `<line x1="0" x2="${W}" y1="${Y(l.ground)}" y2="${Y(l.ground)}" stroke="${C.ground}" stroke-width="2"/>`];
  for (const o of l.obstacles) {
    if (o.type === 'wall') { const p = o.at; svg.push(`<line x1="${X(p)}" x2="${X(p)}" y1="${Y(o.bottom)}" y2="${Y(o.touched + 0.3)}" stroke="${C.wall}" stroke-width="4"/>`); continue; }
    const c = Math.cos(o.yaw), s = Math.sin(o.yaw), corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [o.centre[0] + c * i * o.size[0] / 2 + s * j * o.size[2] / 2, 0, o.centre[2] - s * i * o.size[0] / 2 + c * j * o.size[2] / 2]).map(along);
    const x0 = PAD + (Math.min(...corners) - lo[0]) * k, x1 = PAD + (Math.max(...corners) - lo[0]) * k, bottom = o.centre[1] - o.size[1] / 2;
    svg.push(o.source === 'dataset' ? `<rect x="${x0.toFixed(1)}" y="${Y(o.top)}" width="${(x1 - x0).toFixed(1)}" height="${(Y(bottom) - Y(o.top)).toFixed(1)}" fill="${C.box}" opacity="0.75"/>`
      : `<rect x="${x0.toFixed(1)}" y="${Y(o.top)}" width="${(x1 - x0).toFixed(1)}" height="${(Y(Math.max(bottom, l.ground)) - Y(o.top)).toFixed(1)}" fill="${C.inferred}" fill-opacity="0.18" stroke="${C.inferred}" stroke-width="2" stroke-dasharray="5 3"/>`);
  }
  for (let i = 0; i < body.n; i += Math.max(1, Math.round(body.n / 9))) svg.push(...BONES.map(([p, c]) => `<line x1="${X(body.joints[i][p])}" y1="${Y(body.joints[i][p][1])}" x2="${X(body.joints[i][c])}" y2="${Y(body.joints[i][c][1])}" stroke="${C.body}" stroke-width="1.5"/>`));
  const path = (ps, colour, w = 1) => `<polyline fill="none" stroke="${colour}" stroke-width="${w}" opacity="0.7" points="${ps.map((p) => `${X(p)},${Y(p[1])}`).join(' ')}"/>`;
  svg.push(path(body.com, C.text, 1.5), ...body.feet.map((f) => path(f.toe, C.foot)), ...body.hands.map((f) => path(f.wrist, C.hand)));
  for (const c of l.contacts) { const colour = c.limb.endsWith('foot') ? C.foot : C.hand; svg.push(`<circle cx="${X(c.at)}" cy="${Y(c.at[1])}" r="${c.bears ? 4.5 : 3}" fill="${c.bears ? colour : 'none'}" stroke="${colour}" stroke-width="1.5"/>`); }
  const shown = []; for (const t of l.targets.filter((x) => x.name !== 'landing' || x.fall > 0.4)) if (!shown.some((o) => o.name === t.name && Math.abs(along(o.at) - along(t.at)) < 0.6) && shown.push(t)) svg.push(`<path d="M${X(t.at)} ${(+Y(t.at[1]) - 9).toFixed(1)} l5 -8 h-10 z" fill="${C.target}"/><text x="${(+X(t.at) + 6).toFixed(1)}" y="${(+Y(t.at[1]) - 12).toFixed(1)}" fill="${C.target}" font-size="10">${t.name}</text>`);
  const moves = [...new Set(l.moves.map((m) => `${m.kind}${m.height != null ? ` ${m.height.toFixed(1)} m` : ''}${m.eligible ? '' : ' (review)'}`))].slice(0, 4).join(', ');
  svg.push(`<text x="8" y="16" fill="${C.text}" font-size="12" font-weight="bold">${clip.name.slice(0, 54)}</text><text x="8" y="30" fill="${C.muted}" font-size="11">${l.source}, ${(l.confidence * 100).toFixed(0)}% sure, quality ${l.quality.score.toFixed(2)}${moves ? `: ${moves}` : ''}</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="Segoe UI, sans-serif">${svg.join('')}</svg>`;
}

const panels = []; for (const k of keys) panels.push(await panel(k));
const legend = `<div style="color:${C.muted};font:12px Segoe UI;padding:6px 2px">Side view along each clip's way. <b style="color:${C.box}">Solid</b>: the dataset's terrain; <b style="color:${C.inferred}">dashed</b>: inferred box; <b style="color:${C.wall}">red</b>: wall; dots: <b style="color:${C.foot}">feet</b>, <b style="color:${C.hand}">hands</b> (filled: load bearing); <b style="color:${C.target}">green</b>: warp targets.</div>`;
const html = `<body style="margin:0;background:${C.bg}"><div id="sheet" style="display:grid;grid-template-columns:repeat(4,${W}px);gap:6px;padding:8px;width:max-content">${panels.join('')}</div>${legend}</body>`;
const require = createRequire(import.meta.url);
process.env.PLAYWRIGHT_BROWSERS_PATH = fileURLToPath(new URL('../../../.tools/playwright', import.meta.url));
const browser = await require('playwright').chromium.launch(), page = await browser.newPage({ viewport: { width: 4 * W + 40, height: 3 * H + 80 } });
await page.setContent(html); await page.screenshot({ path: out, fullPage: true }); await browser.close();
console.log(`${keys.length} clips: ${keys.join(', ')}\nwritten ${out}`);
