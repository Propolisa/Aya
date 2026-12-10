// Procedural eyes on a model (Adam by default): the geometry stack's eyes added, the face playing, then removed with the model's own triangles
// back. Pictures to <out>/eyes-*.png. Usage: node scripts/eyes-check.mjs <out folder> [model]
import { rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { realBrowser, ayaUrl } from './browser.mjs';

const OUT = process.argv[2] ?? '.', MODEL = process.argv[3] ?? 'adam';
rmSync(fileURLToPath(new URL('../data/projects/try-eyes', import.meta.url)), { recursive: true, force: true });
const { browser, page } = await realBrowser({ headless: true, viewport: { width: 1400, height: 900 } });
page.on('pageerror', (e) => console.log('page error:', e.stack.split(/\n/).slice(0, 5).join(' / ')));
page.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text().slice(0, 300)); });
await page.goto(`${ayaUrl()}/?project=try-eyes&workspace=character`);
await page.waitForFunction(() => globalThis.aya?.cast?.().length > 0, null, { timeout: 120000, polling: 500 });
const run = (name, input) => page.evaluate(([n, i]) => globalThis.aya.clips.run(n, i).then((r) => r ?? null, (e) => `error: ${e.message}`), [name, input]);
const id = await page.evaluate(() => globalThis.aya.defaultCharacter());
console.log('local:', await run('data.make_local', { path: `characters["${id}"]` }));
console.log('model:', await run('data.set', { path: `characters["${id}"].model`, value: MODEL }));
await page.waitForTimeout(8000); await page.waitForFunction(() => globalThis.aya.face?.model?.()?.loaded, null, { timeout: 120000, polling: 500 });
const indices = () => page.evaluate(() => globalThis.aya.face.model().model.meshes.map((m) => m.getTotalIndices?.() ?? 0).reduce((a, b) => a + b, 0));
await page.waitForTimeout(4000);
await page.evaluate(() => globalThis.aya.face.frameHead());
await page.waitForTimeout(1500);
const before = await indices();
await page.screenshot({ path: `${OUT}/eyes-before.png` });
console.log('add:', await run('geometry.add', { character: id, kind: 'eyes' }));
await page.waitForFunction(() => globalThis.aya.face.model().geometry?.applied.length, null, { timeout: 60000, polling: 500 });
await page.evaluate(() => globalThis.aya.face.frameHead()); await page.waitForTimeout(1000);
console.log('stencil:', await page.evaluate(() => globalThis.BABYLON.EngineStore.LastCreatedEngine.isStencilEnable), 'found:', await page.evaluate(() => globalThis.aya.face.model().geometry?.applied[0]?.parts.filter((p) => p.side).map((p) => { const f = (p.mesh.material.albedoTexture ?? p.mesh.material.diffuseTexture).found; return f && { iris: +f.iris.toFixed(4), pupil: +f.pupil.toFixed(4), reach: +f.reach.toFixed(4), uv: f.uv.map((v) => +v.toFixed(3)), texture: f.mesh, contrast: Math.round(f.contrast), sclera: f.sclera.map(Math.round) }; })));
console.log('indices', before, '->', await indices(), 'parts:', await page.evaluate(() => globalThis.aya.face.model().geometry?.applied.map((a) => a.parts.length)));
await page.screenshot({ path: `${OUT}/eyes-on.png` });
// face on in the Face Cage editor's result, and each eyeball's texture
console.log('edit:', await run('face.edit', {}), await run('face.result', { on: true }));
await page.waitForTimeout(5000);
await page.screenshot({ path: `${OUT}/eyes-result.png` });
const textures = await page.evaluate(() => globalThis.aya.face.model().geometry.applied[0].parts.filter((p) => p.side).map((p) => (p.mesh.material.albedoTexture ?? p.mesh.material.diffuseTexture).getContext().canvas.toDataURL()));
textures.forEach((url, i) => writeFileSync(`${OUT}/eyes-texture-${i}.png`, Buffer.from(url.split(',')[1], 'base64')));
console.log('done:', await run('face.done', {}));
console.log('blue:', await run('data.set', { path: `characters["${id}"].geometry[0].settings`, value: { colour: '#2d6fb5', size: 1.05 } }));
await page.waitForTimeout(1500); await page.evaluate(() => globalThis.aya.face.frameHead()); await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/eyes-blue.png` });
console.log('remove:', await run('geometry.remove', { character: id, index: 0 }));
await page.waitForTimeout(1500);
console.log('indices back:', await indices(), 'scene meshes named eyeball:', await page.evaluate(() => globalThis.BABYLON.EngineStore.LastCreatedScene.meshes.filter((m) => /eyeball/.test(m.name)).length));
await browser.close();
