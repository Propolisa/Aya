// A store scene recorded from the app: a Character with cloth played in the try-cloth project on the test server
// (5520), every call its Body's PointWorld is given kept from the page's start, with each Cloth entry's draw tables (draw.js),
// the rest of the model skinned each frame (to draw around it), the views an engine draws it from (VIEWS: around the
// model's chest by its heading, as the app's pictures of SHOTS frames show them) and one frame of the app's own drawn
// cloths to check the draw prep against. node exports/store/record-app.mjs [sophie] [walk|turn] [auto|gpu|cpu]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { realBrowser, ayaUrl } from '../../scripts/browser.mjs';
import { save } from './record.mjs';
import { numbersOf } from './scenes.mjs';

const WHO = process.argv[2] ?? 'sophie', TAPE = process.argv[3] ?? 'walk', DEVICE = process.argv[4] ?? 'auto';
// (seconds, speed (m/s), aim (rad)): a walk with a quarter turn, or a turn on the spot
const TAPES = { walk: [[0.5, 0, 0], [1.5, 1.4, 0], [1, 1.4, -Math.PI / 2]], turn: [[0.5, 0, 0], [1.5, 0.3, Math.PI], [0.5, 0, Math.PI]] };
const step = (m) => console.log(`[record-app] ${m}`);
// (radians about the model from ahead of it, a camera DISTANCE m from its chest and RISE m above, vertical field FOV)
export const VIEWS = { 'three-quarter': 0.6, back: Math.PI, 'back-three-quarter': 2.5 }, DISTANCE = 2.4, RISE = 0.2, FOV = Math.PI / 6;
const SHOTS = [40, 90, 140];

const { browser, context, page } = await realBrowser({ headless: true, args: ['--enable-unsafe-webgpu'], viewport: { width: 960, height: 720 } });
page.on('pageerror', (e) => step(`page error: ${e.message}`));
// (the test server doesn't watch exports/: a recorder it served before a save is stale until it restarts)
const served = await (await fetch(`${ayaUrl()}/exports/store/record.js`)).text();
if (!served.replace(/\r\n/g, '\n').startsWith(readFileSync(fileURLToPath(new URL('./record.js', import.meta.url)), 'utf8').replace(/\r\n/g, '\n').trimEnd())) {
  await browser.close();
  throw new Error('the test server serves an old exports/store/record.js: restart it (npm run dev:test)');
}
await context.addInitScript(() => {
  globalThis.__store = Promise.all([import('/exports/store/record.js'), import('/src/geometry/cloth/avbd/world.js')]).then(([r, w]) => r.recordClass(w.PointWorld));
});
step('opening');
await page.goto(`${ayaUrl()}/?project=try-cloth&workspace=character&runtime=${WHO}`);
await page.waitForFunction(() => globalThis.aya?.run && globalThis.aya?.cast?.().length > 0, null, { timeout: 120000, polling: 500 });
step('loaded');
await page.evaluate((device) => import('/src/geometry/cloth/solver.js').then((s) => s.useSimulationDevice(device)), DEVICE);
await page.waitForFunction((who) => globalThis.aya.run('character.play', { character: who }).then(() => true, () => false), WHO, { timeout: 120000, polling: 1000 });
step('cast');
await page.waitForFunction(() => { const cloths = globalThis.aya.face.model()?.geometry?.applied?.filter((a) => a.kind.kind === 'cloth') ?? []; return cloths.length && cloths.every((a) => a.state?.cloth?.id >= 0); }, null, { timeout: 120000, polling: 500 });
await page.waitForTimeout(1000);
step(`playing ${TAPE}`);
// (each frame drawn: the steps so far and the rest of the model, skinned, in the world)
await page.evaluate(async ([legs, views, distance, rise, fov, shots]) => {
  const B = globalThis.BABYLON;
  const { playTape } = await import('/src/playground/character.js'), c = globalThis.aya.cast()[0], frames = [];
  const scene = globalThis.BABYLON.EngineStore.LastCreatedScene, logs = await globalThis.__store;
  const cloths = globalThis.aya.face.model().geometry.applied.filter((x) => x.kind.kind === 'cloth').map((x) => x.state), world = cloths[0].cloth.body.pool.points;
  // (the cloths' own meshes as the app draws it, without the triangles the cloth draws)
  const meshes = scene.meshes.filter((m) => m.skeleton && m.isEnabled() && m.isVisible && m.getTotalVertices() > 0);
  const kept = (globalThis.__kept = { meshes: meshes.map((m) => ({ name: m.name, indices: Array.from(m.getIndices()) })), frames: [], shots: [], from: logs.get(world).steps() });
  // (positions and normals in the world, each mesh's positions then its normals)
  const worldOf = (m) => {
    const p = m.getPositionData(true, true), q = m.getNormalsData(true, true), w = m.getWorldMatrix(), out = new Float32Array(2 * p.length), v = new B.Vector3();
    for (let i = 0; i < p.length; i += 3) {
      B.Vector3.TransformCoordinatesFromFloatsToRef(p[i], p[i + 1], p[i + 2], w, v); out[i] = v.x; out[i + 1] = v.y; out[i + 2] = v.z;
      B.Vector3.TransformNormalFromFloatsToRef(q[i], q[i + 1], q[i + 2], w, v); v.normalize(); out[p.length + i] = v.x; out[p.length + i + 1] = v.y; out[p.length + i + 2] = v.z;
    }
    return out;
  };
  const headings = [];
  let turn = 0;
  for (const [seconds, speed, aim] of legs) for (let k = 0; k < seconds * 60; k++) { turn += (aim - turn) * 0.04; const h = c.heading + turn; headings.push(h); frames.push([1 / 60, { velocity: [Math.sin(h) * speed, Math.cos(h) * speed] }]); }
  const camera = new B.FreeCamera('view', B.Vector3.Zero(), scene, false);
  camera.fov = fov;
  globalThis.__watch = scene.onAfterRenderObservable.add(() => {
    const at = meshes.map(worldOf), steps = logs.get(world).steps(), body = at[meshes.findIndex((m) => /Body/.test(m.name))];
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < body.length / 2; i += 3) { cx += body[i]; cy += body[i + 1]; cz += body[i + 2]; }
    const n = body.length / 6, heading = headings[Math.min(headings.length - 1, Math.max(0, steps - kept.from))];
    const frame = { step: steps, shares: cloths.map((s) => s.share), at, centre: [cx / n, cy / n + 0.1, cz / n], heading, solved: cloths.map((s) => Float64Array.from(s.cloth.x)) };
    kept.frames.push(frame);
    if (!shots.includes(kept.frames.length - 1)) return;
    for (const [view, angle] of Object.entries(views)) {
      const t = new B.Vector3(...frame.centre);
      camera.position = t.add(new B.Vector3(Math.sin(heading + angle) * distance, rise, Math.cos(heading + angle) * distance));
      camera.setTarget(t);
      kept.shots.push(B.Tools.CreateScreenshotUsingRenderTargetAsync(scene.getEngine(), camera, { width: 1280, height: 720 }).then((data) => ({ frame: kept.frames.length - 1, view, data })));
    }
  });
  playTape({ start: { position: c.at, heading: c.heading }, frames });
}, [TAPES[TAPE], VIEWS, DISTANCE, RISE, FOV, SHOTS]);
await page.waitForTimeout(TAPES[TAPE].reduce((s, l) => s + l[0], 0) * 1000 + 500);
step('collecting');
const got = await page.evaluate(async () => {
  const logs = await globalThis.__store, kept = globalThis.__kept, scene = globalThis.BABYLON.EngineStore.LastCreatedScene;
  // (the shots first: the page goes on stepping while they render, so the scene and its numbers are taken after)
  const shots = await Promise.all(kept.shots);
  scene.onAfterRenderObservable.remove(globalThis.__watch);
  const cloths = globalThis.aya.face.model().geometry.applied.filter((x) => x.kind.kind === 'cloth'), world = cloths[0].state.cloth.body.pool.points, log = logs.get(world);
  const added = (({ calls }) => calls.slice(0, calls.findLastIndex((c) => c[0] === 'add')).filter((c) => c[0] === 'step').length)(log.scene());
  const partOf = ({ name, state: s }) => {
    const d = s.asset.drawing, points = Array.from(world.pointsOf(s.cloth.id)), raw = Array.from(s.part.getIndices()), uv = s.part.getVerticesData('uv');
    // (the part's triangles as the mesh winds them: a mirrored part's were turned)
    const triangles = s.mirrored ? raw.map((_, k) => raw[k - (k % 3) + [0, 2, 1][k % 3]]) : raw;
    return {
      name, mesh: s.mesh.name, owner: s.cloth.body.owner ?? 0, sign: s.mirrored ? -1 : 1, points: Array.from(d.vertices, (v) => points[d.vertexParticle[v]]), pins: Array.from(d.vertices, (v) => s.asset.pin[d.vertexParticle[v]]),
      triangles, indices: raw, uvs: uv ? Array.from(uv) : null, added,
      check: { share: s.share, x: Array.from(s.cloth.x), target: Array.from(s.cloth.anchors), normal: Array.from(s.cloth.normals), particles: Array.from(d.vertices, (v) => d.vertexParticle[v]), positions: Array.from(s.positions), normals: Array.from(s.normalsDrawn) },
    };
  };
  const bytes = (f) => { const u = new Uint8Array(f.buffer, f.byteOffset, f.byteLength); let t = ''; for (let i = 0; i < u.length; i += 0x8000) t += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(t); };
  const frames = kept.frames.filter((f) => f.step > kept.from);
  return {
    scene: log.scene(), data: bytes(log.data()),
    parts: cloths.map(partOf),
    solved: frames.map((f) => f.solved.map(bytes)),
    body: { meshes: kept.meshes, steps: frames.map((f) => f.step), shares: frames.map((f) => f.shares), centres: frames.map((f) => f.centre), headings: frames.map((f) => f.heading), at: frames.map((f) => f.at.map(bytes)) },
    shots: shots.map((s) => ({ ...s, frame: s.frame - kept.frames.indexOf(frames[0]) })),
  };
});
await context.close(); await browser.close();
const name = `${WHO}-${TAPE}`, data = numbersOf(Buffer.from(got.data, 'base64'));
save(name, got.scene, data);
const out = fileURLToPath(new URL(`./scenes/${name}`, import.meta.url));

// (triangles wound so cross(b - a, c - a) follows the normals: the front face in Aya's world, as Unity's and Babylon's)
const outward = (indices, p, q) => {
  let agree = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => 3 * indices[t + k]), u = [0, 1, 2].map((k) => p[b + k] - p[a + k]), v = [0, 1, 2].map((k) => p[c + k] - p[a + k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    agree += [0, 1, 2].reduce((s, k) => s + n[k] * (q[a + k] + q[b + k] + q[c + k]), 0);
  }
  return agree >= 0 ? indices : indices.map((_, k) => indices[k - (k % 3) + [0, 2, 1][k % 3]]);
};
const floatsOf = (b) => { const u = Buffer.from(b, 'base64'); return new Float32Array(u.buffer, u.byteOffset, u.length / 4); };
writeFileSync(`${out}.draw.json`, JSON.stringify({ parts: got.parts.map((p) => ({ ...p, indices: outward(p.indices, p.check.positions, p.check.normals) })) }));
got.body.meshes = got.body.meshes.map((m, k) => { const f = floatsOf(got.body.at[0][k]); return { ...m, indices: outward(m.indices, f.subarray(0, f.length / 2), f.subarray(f.length / 2)) }; });
const body = got.body, n = body.at.length, sizes = body.meshes.map((_, k) => Buffer.from(body.at[0][k], 'base64').length);
writeFileSync(`${out}.body.json`, JSON.stringify({ meshes: body.meshes.map((m, k) => ({ ...m, floats: sizes[k] / 8 })), steps: body.steps, shares: body.shares, centres: body.centres, headings: body.headings, views: VIEWS, distance: DISTANCE, rise: RISE, fov: FOV }));
writeFileSync(`${out}.body.bin`, Buffer.concat(body.at.flatMap((f) => f.map((b) => Buffer.from(b, 'base64')))));
// (the app's own solved cloths each frame, one after another: their particles, 3 f64 each, to set a replay against)
writeFileSync(`${out}.solved.bin`, Buffer.concat(got.solved.flat().map((b) => Buffer.from(b, 'base64'))));
const shots = fileURLToPath(new URL(`../../data/exports/store/pictures/app-${name}/`, import.meta.url));
mkdirSync(shots, { recursive: true });
for (const s of got.shots) writeFileSync(`${shots}${s.view}-${String(s.frame).padStart(4, '0')}.png`, Buffer.from(s.data.split(',')[1], 'base64'));
step(`${name}: ${got.parts.map((p) => `${p.name} ${p.points.length}`).join(', ')} vertices drawn, ${body.meshes.length} body meshes over ${n} frames`);
