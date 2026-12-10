// A GLB with its animations left out, its binary chunk keeping only what the rest uses, as public/models' Characters
// ship: node scripts/glb-without-animations.mjs <in.glb> <out.glb>
import { readFileSync, writeFileSync } from 'node:fs';
import { readGlb } from '../src/clips/gltf-clips.js';

const [from, to] = process.argv.slice(2);
if (!to) throw new Error('usage: node scripts/glb-without-animations.mjs <in.glb> <out.glb>');
const { json, bin } = readGlb(new Uint8Array(readFileSync(from)));
delete json.animations;

const accessors = new Set(), views = new Set();
for (const mesh of json.meshes ?? []) for (const p of mesh.primitives) {
  [...Object.values(p.attributes), p.indices, ...(p.targets ?? []).flatMap(Object.values)].forEach((a) => a !== undefined && accessors.add(a));
}
for (const skin of json.skins ?? []) if (skin.inverseBindMatrices !== undefined) accessors.add(skin.inverseBindMatrices);
for (const a of accessors) if (json.accessors[a].bufferView !== undefined) views.add(json.accessors[a].bufferView);
for (const image of json.images ?? []) if (image.bufferView !== undefined) views.add(image.bufferView);

const keptAccessors = [...accessors].sort((a, b) => a - b), keptViews = [...views].sort((a, b) => a - b), parts = [];
let length = 0;
json.bufferViews = keptViews.map((v) => {
  const view = json.bufferViews[v], at = bin.byteOffset + (view.byteOffset ?? 0);
  parts.push({ at: length, bytes: new Uint8Array(bin.buffer, at, view.byteLength) });
  const out = { ...view, byteOffset: length };
  length += Math.ceil(view.byteLength / 4) * 4;
  return out;
});
json.accessors = keptAccessors.map((a) => ({ ...json.accessors[a], ...(json.accessors[a].bufferView !== undefined && { bufferView: keptViews.indexOf(json.accessors[a].bufferView) }) }));
const accessorOf = (a) => keptAccessors.indexOf(a);
for (const mesh of json.meshes ?? []) for (const p of mesh.primitives) {
  for (const k of Object.keys(p.attributes)) p.attributes[k] = accessorOf(p.attributes[k]);
  if (p.indices !== undefined) p.indices = accessorOf(p.indices);
  for (const t of p.targets ?? []) for (const k of Object.keys(t)) t[k] = accessorOf(t[k]);
}
for (const skin of json.skins ?? []) if (skin.inverseBindMatrices !== undefined) skin.inverseBindMatrices = accessorOf(skin.inverseBindMatrices);
for (const image of json.images ?? []) if (image.bufferView !== undefined) image.bufferView = keptViews.indexOf(image.bufferView);
json.buffers = [{ byteLength: length }];

const body = new Uint8Array(length); parts.forEach(({ at, bytes }) => body.set(bytes, at));
const text = new TextEncoder().encode(JSON.stringify(json)), padded = Math.ceil(text.length / 4) * 4;
const out = new Uint8Array(12 + 8 + padded + 8 + length), view = new DataView(out.buffer);
view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, out.length, true);
view.setUint32(12, padded, true); view.setUint32(16, 0x4e4f534a, true); out.fill(0x20, 20, 20 + padded); out.set(text, 20);
view.setUint32(20 + padded, length, true); view.setUint32(24 + padded, 0x004e4942, true); out.set(body, 28 + padded);
writeFileSync(to, out);
console.log(`${to}: ${out.length} bytes`);
