// A face's drawing for a game, written anew from Aya's own formulas: node exports/face/write.mjs <who-face folder> ... [--light]. Each folder gets
// face-materials.js, the four materials as one module, and face.js, its loader; a character's data beside them stays as it is. The tables by which light is handed on
// over its head and jaws (<who>/<part>.handed) are worked out where they are missing, or anew with --light.
import { rolldown } from 'rolldown';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { withWays } from '../../src/geometry/creator/rest-way.js';
import { packedLists, partLists, partTies, unpackedLists } from '../../src/geometry/creator/handed-lists.js';

const FROM = { 'skin-shade': '*', 'eye-shade': '{ eyeMaterial }', 'hair-shade': '{ hairMaterial, STRAND }', 'hair-band': '{ bandOf }', 'mouth-shade': '{ mouthMaterial, MOUTH_IS, MOUTH_LIES, THROUGH }', 'field-march': '{ FIELDS, PLACES, SIZE }', 'light-room': '{ lit, lamps }', 'handed-light': '{ handedLight, LAMPS }', 'handed-lists': '{ unpackedLists }' };
const at = (n) => resolve(import.meta.dirname, '../../src/geometry/creator', `${n}.js`).replaceAll('\\', '/');
// (Babylon is a game's own, a global or a module it hands over)
const HELD = 'aya:babylon', BABYLON = 'let held = null;\nexport const useBabylon = (B) => { held = B; }, babylon = () => held ?? globalThis.BABYLON;';
const entry = [`export { useBabylon, babylon } from '${HELD}';`, ...Object.entries(FROM).map(([n, what]) => `export ${what} from '${at(n)}';`)].join('\n');
const plugin = {
  name: 'face',
  resolveId: (id) => (id === 'face' || id === HELD ? id : null),
  load: (id) => ({ face: entry, [HELD]: BABYLON })[id] ?? null,
  transform: (code, id) => (id !== HELD && code.includes('globalThis.BABYLON') ? `import { babylon } from '${HELD}';\n${code.replaceAll('globalThis.BABYLON', 'babylon()')}` : null),
};
const bundle = await rolldown({ input: 'face', resolve: { alias: { '@': resolve(import.meta.dirname, '../../src') } }, plugins: [plugin] }), { output } = await bundle.generate({ format: 'esm', minify: true });
if (output.length !== 1 || output[0].imports.length) throw new Error(`not one file: ${output.map((o) => o.fileName)} ${output[0].imports}`);
const loader = readFileSync(join(import.meta.dirname, 'face.js'), 'utf8');
const floats = (file) => { const b = readFileSync(file); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
function light(at, part) {
  const file = join(at, `${part}.handed`); if (!existsSync(join(at, `${part}.index.u32`))) return; let made = existsSync(file) && !process.argv.includes('--light') ? unpackedLists(floats(file).buffer) : null; if (made?.about) return; const mesh = [floats(join(at, `${part}.position.f32`)), floats(join(at, `${part}.normal.f32`)), new Uint32Array(floats(join(at, `${part}.index.u32`)).buffer)], since = Date.now();
  const is = /^mouth/.test(part) ? floats(join(at, `${part}.moIs.f32`)) : null; made ??= partLists(part, ...mesh, is); Object.assign(made, partTies(part, made, mesh[0], mesh[1], undefined, is));
  const bytes = packedLists(made); writeFileSync(file, new Uint8Array(bytes)); console.log(file, made.points, 'points', (bytes.byteLength / 1e6).toFixed(1), 'MB', ((Date.now() - since) / 1000).toFixed(0), 's');
}
// (a part written before its skin kept which way it faces at rest: told from its normals, by which its fine lines lie)
function faced(at) {
  const [rest, places, normals] = ['skinRest', 'position', 'normal'].map((n) => join(at, `head.${n}.f32`)); if (![rest, places, normals].every(existsSync)) return; const was = floats(rest); if (was.some((v, i) => i % 4 === 3 && v > 1)) return;
  writeFileSync(rest, new Uint8Array(withWays(was, floats(places), floats(normals)).buffer)); console.log(rest, 'keeps which way its skin faces');
}
for (const folder of process.argv.slice(2).filter((a) => !a.startsWith('--'))) { faced(join(folder, basename(folder).replace(/-face$/, ''))); for (const part of ['head', 'mouth_upper', 'mouth_lower', 'mouth_inside']) light(join(folder, basename(folder).replace(/-face$/, '')), part); writeFileSync(join(folder, 'face-materials.js'), output[0].code); writeFileSync(join(folder, 'face.js'), loader); console.log(folder, Math.round(output[0].code.length / 1024), 'kB'); }
