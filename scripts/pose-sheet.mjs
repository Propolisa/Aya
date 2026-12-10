// A Character's poses over a grid of the player's view and actions, played in Node from its project's data, measured,
// and drawn as contact sheets in a page of Aya's dev server (pose-sheet.html): a sheet a view and set of actions, a cell
// a pitch and yaw of the view, a row a pitch; close shots of moments, each from its own view; with --gif, a sweep of the view as a GIF. The grid is data: a project's
// .sheets/<name>.json (projects/archer/.sheets/aim.json describes each field by example).
// Usage: node --import ./scripts/node-vite.mjs scripts/pose-sheet.mjs <project> <sheet> <out folder> [--gif] [--quick]
import { mkdirSync, writeFileSync, readFileSync, rmSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { projectRoot, readProject } from '../server/blocks.js';
import { setupOf } from './recordings.mjs';
import { qmul, qconj, qrot } from '../src/corpus/analysis.js';
import { realBrowser, ayaUrl } from './browser.mjs';

const [PROJECT, NAME, OUT = '.', ...rest] = process.argv.slice(2), GIF = rest.includes('--gif'), QUICK = rest.includes('--quick'), DT = 1 / 60, DEG = Math.PI / 180;
import { FFMPEG } from './ffmpeg.mjs';
const root = projectRoot(PROJECT), spec = JSON.parse(readFileSync(join(root, '.sheets', `${NAME}.json`), 'utf8'));
mkdirSync(OUT, { recursive: true });
const setup = await setupOf({ data: readProject(root) }, `character:${spec.character}`, { boxes: [] }), { model, world } = setup;
const bone = (n) => model.skeleton.names.indexOf(n), start = (spec.heading ?? 0) * DEG;

// the view's ray at `pitch` and `yaw` degrees, yaw from the way the Character first faces turned by `heading`
const ray = (pitch, yaw) => ({ from: spec.eye ?? [0, 1.6, 0], dir: [Math.sin(yaw * DEG) * Math.cos(pitch * DEG), Math.sin(pitch * DEG), Math.cos(yaw * DEG) * Math.cos(pitch * DEG)] });

// a play from standing, the view and actions a function of time; every frame
function played(seconds, at) {
  const where = [0, 0, 0], character = setup.make(where, start), frames = [];
  for (let t = 0; t < seconds; t += DT) {
    const { actions, pitch, yaw } = at(t), view = ray(pitch, yaw), f = character.update(DT, { intent: { velocity: [0, 0], style: {}, actions, camera: view }, world });
    f.root.delta.forEach((v, k) => (where[k] += v));
    frames.push({ pose: Array.from(f.pose), at: [...where], heading: f.root.heading, props: f.props ?? [], contacts: f.contacts ?? {}, hands: f.hands && JSON.parse(JSON.stringify(f.hands)), joints: character.inspect().joints.map((j) => [...j]), view });
  }
  return frames;
}

// ---- the measures: an angle at a joint, a distance, a rise square to the view's line, a tilt off upright, an angle to
// the view's line, a joint off the view's line, a bone's nod below square to another's up, a joint inside the body
const sub = (a, b) => a.map((v, k) => v - b[k]), dot = (a, b) => a.reduce((s, v, k) => s + v * b[k], 0), len = (a) => Math.hypot(...a);
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (len(a) * len(b))))) / DEG;
const offLine = (p, a, d) => { const v = sub(p, a), u = d.map((x) => x / len(d)); return len(sub(v, u.map((x) => x * dot(v, u)))); };
// (up, square to the view's line)
const upAcross = (d) => { const u = d.map((x) => x / len(d)), v = [0, 1, 0].map((x, k) => x - u[1] * u[k]); return v.map((x) => x / len(v)); };
// (a bone's turn from the mean pose's in the world, and how far one bone's forward dips below square to another's up)
const { parents, meanQ } = model.skeleton, localOf = (pose, b) => [pose[4 * b + 3], pose[4 * b], pose[4 * b + 1], pose[4 * b + 2]];
const chained = (b, local) => (b < 0 ? [1, 0, 0, 0] : qmul(chained(parents[b], local), local(b)));
const turned = (pose, b) => qmul(chained(b, (k) => localOf(pose, k)), qconj(chained(b, (k) => meanQ[k])));
const nod = (pose, [from, to]) => 90 - angle(qrot(turned(pose, bone(to)), [0, 0, 1]), qrot(turned(pose, bone(from)), [0, 1, 0]));
const toSegment = (p, a, b) => { const ab = sub(b, a), u = Math.max(0, Math.min(1, dot(sub(p, a), ab) / dot(ab, ab))); return len(sub(p, a.map((v, k) => v + ab[k] * u))); };
function measured({ joints, view, pose }) {
  const j = (n) => joints[bone(n)];
  return Object.fromEntries(spec.measures.map((m) => [m.name,
    m.angle ? angle(sub(j(m.angle[0]), j(m.angle[1])), sub(j(m.angle[2]), j(m.angle[1])))
      : m.distance ? len(sub(j(m.distance[0]), j(m.distance[1]).map((v, k) => v + (m.offset?.[k] ?? 0))))
        : m.rise ? dot(sub(j(m.rise[1]), j(m.rise[0])), upAcross(view.dir))
          : m.line ? offLine(j(m.line), j(m.from), view.dir)
            : m.tilt ? angle(sub(j(m.tilt[1]), j(m.tilt[0])), [0, 1, 0])
              : m.across ? angle(sub(j(m.across[1]), j(m.across[0])), view.dir)
                : m.nod ? nod(pose, m.nod)
            : Math.min(...m.body.slice(1).map((b, i) => toSegment(j(m.inside), j(m.body[i]), j(b)))) - m.radius]));
}
const shown = (m) => Object.entries(m).map(([k, v]) => `${k} ${Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(2)}`).join(', ');

const pitches = QUICK ? [spec.pitches[0], 0, spec.pitches.at(-1)] : spec.pitches, yaws = QUICK ? [spec.yaws[0], 0, spec.yaws.at(-2)] : spec.yaws, sheets = QUICK ? spec.sheets.slice(0, 1) : spec.sheets;
const cells = sheets.map(({ label, actions }) => ({ label, cells: pitches.flatMap((pitch) => yaws.map((yaw) => {
  const last = played(spec.seconds, () => ({ actions, pitch, yaw })).at(-1), m = measured(last);
  console.log(`${label} pitch ${pitch} yaw ${yaw}: heading ${(last.heading / DEG).toFixed(0)}, ${shown(m)}`);
  return { label: `${label} pitch ${pitch} yaw ${yaw}`, ...last, m };
})) }));

// ---- the close shots: each a play of its actions, let go at `release` s if given, shot at its end from its own view
const shots = QUICK ? [] : (spec.shots ?? []).map(({ label, seconds, release, actions, pitch = 0, yaw = 0, view }) => ({ label, ...played(seconds, (t) => ({ actions: release === undefined || t < release ? actions : {}, pitch, yaw })).at(-1), shot: view }));

// ---- the sweep: the view eased between its keys ([s, pitch, yaw])
const keyed = (t) => { const k = spec.sweep.keys, i = Math.max(0, k.findIndex((key) => key[0] > t) - 1), [t0, p0, y0] = k[i], [t1, p1, y1] = k[i + 1] ?? k[i], u = t1 > t0 ? (t - t0) / (t1 - t0) : 0, e = u * u * (3 - 2 * u); return { pitch: p0 + (p1 - p0) * e, yaw: y0 + (y1 - y0) * e }; };
const sweep = GIF ? played(spec.sweep.keys.at(-1)[0], (t) => ({ actions: spec.sweep.actions, ...keyed(t) })) : [];
if (GIF) {
  const moved = sweep.slice(1).map((f, i) => Math.max(...f.joints.map((p, k) => len(sub(sub(p, f.at), sub(sweep[i].joints[k], sweep[i].at))))));
  const jerk = moved.slice(2).map((v, i) => Math.abs(v - 2 * moved[i + 1] + moved[i]));
  console.log(`sweep: most a joint moves in a frame ${(Math.max(...moved.slice(60)) * 100).toFixed(1)} cm, most change of that ${(Math.max(...jerk.slice(60)) * 100).toFixed(2)} cm`);
}

const { browser, page } = await realBrowser({ headless: true, viewport: { width: 1600, height: 1400 } });
page.on('pageerror', (e) => console.log('page error:', e.message));
const framed = (frames, view) => frames.map(({ label, pose, at, heading, props, contacts, hands, view: ray, shot }) => ({ label, pose, at, heading, props, contacts, hands, look: ray.dir, ...view, ...shot }));
try {
  await page.goto(`${ayaUrl()}/scripts/pose-sheet.html?model=${encodeURIComponent(spec.model ?? 'akai')}`); await page.waitForFunction(() => window.poseReady, null, { timeout: 120000 });
  for (const [name, view] of Object.entries(spec.views)) for (const sheet of cells) {
    const shots = await page.evaluate((frames) => window.poseShots(frames), framed(sheet.cells, view));
    await page.evaluate(([s, columns, title]) => window.poseGrid(s, columns, title), [shots, yaws.length, `${spec.title}: ${name}, ${sheet.label}`]);
    const file = `${OUT}/${NAME}-${name}-${sheet.label}.png`;
    await page.locator('#out').screenshot({ path: file }); console.log(file);
  }
  if (shots.length) {
    const taken = await page.evaluate((frames) => window.poseShots(frames), framed(shots, {}));
    await page.evaluate(([s, columns, title]) => window.poseGrid(s, columns, title), [taken, shots.length, `${spec.title}: close`]);
    const file = `${OUT}/${NAME}-close.png`;
    await page.locator('#out').screenshot({ path: file }); console.log(file);
  }
  if (GIF) {
    const dir = mkdtempSync(join(tmpdir(), 'pose-sheet-')), every = sweep.filter((_, i) => i % 3 === 0).map((f) => ({ ...f, label: '' }));
    for (let i = 0; i < every.length; i += 30) {
      const shots = await page.evaluate((frames) => window.poseShots(frames), framed(every.slice(i, i + 30), spec.sweep));
      shots.forEach((s, k) => writeFileSync(join(dir, `${String(i + k).padStart(4, '0')}.png`), Buffer.from(s.src.split(',')[1], 'base64')));
    }
    execFileSync(FFMPEG, ['-y', '-loglevel', 'error', '-framerate', '20', '-i', join(dir, '%04d.png'), '-vf', 'split[a][b];[a]palettegen=reserve_transparent=0[p];[b][p]paletteuse', `${OUT}/${NAME}-sweep.gif`]);
    rmSync(dir, { recursive: true, force: true }); console.log(`${OUT}/${NAME}-sweep.gif`);
  }
} finally { await browser.close(); }
process.exit(0);
