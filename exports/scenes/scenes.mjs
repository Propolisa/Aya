// Aya's levels as glTF, so every engine is tested on the same vertices: a level laid by the app's own code (buildLevel)
// in a NullEngine scene, written by Babylon's glTF serializer to exports/scenes/<level>.glb. Each node with markup keeps
// it in its extras: { tags, collider }, collider when the World collides with it. A file is written again only when what
// lays it changes (its hash: the level, src/scenes, the Babylon adapter, this file and the serializer's version).
// Its look (scenes/look.js) goes beside it as <level>.look.json: what glTF leaves out (sky, fog, lights, shadows and how
// each material is shaded, by its name), the sun in canonical axes (handedness.js). Its glTF materials carry the base
// colours, linear as glTF keeps them, so any viewer shows them. sceneWorld loads one into a NullEngine scene and answers
// the World from it.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { useBabylon, buildLevel, babylonWorld } from '../../src/engines/babylon/index.js';
import { sceneOf } from '../../src/scenes/index.js';
import { lookOf, toLinear } from '../../src/scenes/look.js';
import { fromEngine } from '../../src/motion/handedness.js';
import { laid } from './laid.js';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
// each level, and the region its World is tested over (x, z, and y m over its ground) around what it offers
export const SCENES = {
  park: { level: { world: 'park' }, region: { x: [-8, 14], z: [-4, 12], y: [0, 2] } },
  studio: { level: { world: 'studio' }, region: { x: [-11, 3], z: [0, 20], y: [0, 2] } },
  town: { level: { world: 'town' }, region: { x: [-20, 20], z: [-10, 20], y: [0, 2] } },
};
export const scenePath = (name) => at(`./${name}.glb`), lookPath = (name) => at(`./${name}.look.json`);

const sources = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(join(dir, e.name)) : e.name.endsWith('.js') ? [join(dir, e.name)] : []));
const LAYERS = [...sources(at('../../src/scenes/')), at('../../src/engines/babylon/index.js'), at('./scenes.mjs')];
const hashOf = (level) => {
  const h = createHash('sha256').update(JSON.stringify(level)).update(JSON.parse(readFileSync(at('../../node_modules/babylonjs-serializers/package.json'), 'utf8')).version);
  for (const f of LAYERS) h.update(readFileSync(f));
  return h.digest('hex').slice(0, 16);
};
const hashFile = (name) => at(`./${name}.hash`);

// a node's extras: its markup tags, whether the World collides with it (a pickable node the level laid) and, for a
// ground mesh, its grid ({ size: [width, depth] m, cells: [x, z] }), as the World meets it as a heightfield
const gridOf = (m) => m.getHeightAtCoordinates && { size: [m._width, m._height], cells: [m._subdivisionsX, m._subdivisionsY] };
const extrasOf = (m) => m.metadata?.tags && { tags: m.metadata.tags, collider: m.isPickable, ...(gridOf(m) && { heightfield: gridOf(m) }) };

// the level `name` as exports/scenes/<name>.glb, written when its hash changed: { path, hash, written }
export async function exportScene(name, level = SCENES[name].level) {
  const path = scenePath(name), hash = hashOf(level);
  if ([path, hashFile(name), lookPath(name)].every(existsSync) && readFileSync(hashFile(name), 'utf8') === hash) return { path, hash, written: false };
  const B = await useBabylon(), { GLTF2Export } = (await import('babylonjs-serializers')).default, engine = new B.NullEngine(), scene = new B.Scene(engine);
  buildLevel(scene, level);
  const look = lookOf(sceneOf(level.world));
  writeFileSync(lookPath(name), JSON.stringify(lookJson(scene, look), null, 1).replace(/\[[^[\]{}]*\]/g, (list) => list.replace(/\s+/g, ' ')));
  dress(B, scene, look);
  const extras = new Map(scene.meshes.map((m) => [m.metadata, extrasOf(m)]));
  const { files } = await GLTF2Export.GLBAsync(scene, name, { metadataSelector: (metadata) => extras.get(metadata) });
  writeFileSync(path, new Uint8Array(await Object.values(files)[0].arrayBuffer()));
  writeFileSync(hashFile(name), hash);
  engine.dispose();
  return { path, hash, written: true };
}

// the look as written beside the glTF: the sun in canonical axes, only the materials the level draws in
const lookJson = (scene, look) => {
  const drawn = new Set(scene.meshes.map((m) => m.metadata?.look).filter((n) => look.materials[n]));
  return { ...look, sun: look.sun && { ...look.sun, direction: fromEngine(look.sun.direction) }, materials: Object.fromEntries([...drawn].sort().map((n) => [n, look.materials[n]])) };
};
// each mesh given its look's glTF material by name, its base colour and vertex colours made linear
function dress(B, scene, look) {
  const linear = (c) => B.Color3.FromArray(typeof c === 'number' ? [c, c, c] : c.map(toLinear)), made = {};
  const materialOf = (name, { colour = [1, 1, 1], alpha = 1, emissive, unlit, twoSided, vertexColours }) => Object.assign(new B.PBRMaterial(name, scene), {
    albedoColor: linear(vertexColours ? 1 : colour), emissiveColor: linear(emissive ?? 0), metallic: 0, roughness: 1, alpha, unlit: !!unlit, backFaceCulling: !twoSided });
  for (const m of scene.meshes) {
    const name = m.metadata?.look, entry = look.materials[name];
    if (!entry) continue;
    m.material = made[name] ??= materialOf(name, entry);
    const colours = m.getVerticesData(B.VertexBuffer.ColorKind);
    if (colours) m.setVerticesData(B.VertexBuffer.ColorKind, colours.map((c, i) => (i % 4 === 3 ? c : toLinear(c))));
  }
}

// a .glb loaded into a NullEngine scene, each node colliding as its extras say, as its World; let go with dispose()
export async function sceneWorld(path) {
  const B = await useBabylon(), engine = new B.NullEngine(), scene = new B.Scene(engine);
  (await B.LoadAssetContainerAsync(new Uint8Array(readFileSync(path)), scene, { pluginExtension: '.glb' })).addAllToScene();
  laid(B, scene);
  return { ...babylonWorld(scene), scene, dispose: () => engine.dispose() };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const name of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SCENES)) {
    const t = performance.now(), { path, hash, written } = await exportScene(name);
    console.log(`${name}: ${written ? 'written' : 'as cached'} ${hash}, ${(readFileSync(path).length / 1e6).toFixed(2)} MB, ${(performance.now() - t).toFixed(0)} ms`);
  }
}
