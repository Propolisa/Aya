// The dev server's package writer end to end, as PUT /api/package runs it: a Character whose Body wears a Wearable, in a
// project with no fit kept, gets its package with the Wearable fitted in Node and shipped beside its data.
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { packageWriter } from './package.js';
import { characterData } from '../src/motion/game/package.js';
import { readWorn } from '../src/wearables/shipped.js';

const root = mkdtempSync(join(tmpdir(), 'aya-package-')), sent = [];
const project = { characters: { hero: { body: { id: 'sophie' }, pipeline: 'p', detail: 'high', layers: [], rules: [] } }, pipelines: { p: { stages: { synthesis: { method: 'rest' } } } },
  bodies: { sophie: { model: 'sophie', geometry: [{ kind: 'cloth', name: 'Skirt', enabled: false }, { kind: 'wear', name: 'Sweater', settings: { wearable: 'fisherman_sweater' } }] } } };
try {
  const manifest = await packageWriter((e) => sent.push(e), root).write('no-such-project', 'hero', characterData(project, 'hero'));
  const dir = join(root, 'no-such-project', 'hero');
  assert.deepEqual(readdirSync(join(dir, 'worn')).sort(), ['1-albedo.png', '1-normal.png', '1.bin'], 'the Wearable by its place in the stack, its look as PNGs');
  assert.ok(['worn/1.bin', 'worn/1-albedo.png'].every((n) => manifest.files[n]), 'listed in the manifest');
  const worn = readWorn(new Uint8Array(readFileSync(join(dir, 'worn', '1.bin'))));
  assert.ok(worn.mesh.indices.length > 3000 && worn.mesh.positions.length / 3 === worn.mesh.pins.length && worn.look, 'a fitted mesh with its holds and look');
  assert.ok(Object.values(worn.hidden).some((h) => h.some(Boolean)), 'what it hides of the Body');
  assert.equal(sent.length, 1, 'the page told of the new package');
  console.log('server package: ok');
} finally { rmSync(root, { recursive: true, force: true }); }
