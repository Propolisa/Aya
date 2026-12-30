// A Character's Wearables as its package ships them: each Wearable its Body wears, fitted to its model, as
// worn/<entry>.bin (wearables/shipped.js) with its Cloth values, and its baked look as worn/<entry>-albedo.png and
// -normal.png; <entry> is its place in the Body's stack. A fit is read from the project's derived area ({ read(name),
// write(name, bytes) }) by the name the app keeps it under (wearables/kept.js), else made by fit(model, fitted, built) (the
// export's host: in a worker or in Node) and kept there, so the app finds it too.
import { builtIn } from '../core/doc.js';
import { Wearable, WearSettings } from '../wearables/wearable.js';
import { fittedOf, shapeOf, keptName, packed, unpacked } from '../wearables/kept.js';
import { MESH, WORN } from '../wearables/shipped.js';
import { writeContainer } from '../motion/model.js';
import { pngOf } from './png.js';
import { buildIn, builtGlb } from './built-model.js';

// its container: the mesh's arrays, each mesh's vertices it hides (of those it hides any of), the rest in the header
const capsules = ({ joints, ends, radii }) => ({ joints: Array.from(joints), ends: Array.from(ends), radii: Array.from(radii) });
function wornFile({ mesh, hidden, under, colliders = under, cloth, look, like, rigid = false, body = false, items = [], sleeves = null }) {
  const names = Object.keys(hidden).filter((n) => hidden[n].some((h) => h));
  const arrays = Object.fromEntries([...MESH.map((k) => [k, mesh[k]]), ...names.map((n, i) => [`hidden${i}`, Uint8Array.from(hidden[n])])]);
  return writeContainer({ hidden: names, cloth, look: !!look, like, rigid, body, items, under: capsules(under), ...(sleeves && { sleeves: { arms: Array.from(sleeves.arms), passed: Array.from(sleeves.passed) } }), ...(colliders !== under && { colliders: capsules(colliders) }) }, arrays, WORN);
}
const wearableOf = (d, id) => Wearable.schema.parse(d.wearables?.[id] ?? builtIn('wearables', id) ?? {});

// (each fit being made, by its name, so packages written together make it once)
const making = new Map();
async function fittedFor(area, name, make) {
  const kept = unpacked(await area.read(name));
  if (kept) return kept;
  if (!making.has(name)) making.set(name, make().then(async (out) => { await area.write(name, packed(out)); return out; }).finally(() => making.delete(name)));
  return making.get(name);
}

export async function wornFiles(d, area, fit) {
  const files = {}, build = buildIn(d.body?.geometry);
  for (const [k, e] of (d.body?.geometry ?? []).entries()) {
    if (e.kind !== 'wear' || e.enabled === false) continue;
    const wearable = wearableOf(d, WearSettings.parse(e.settings ?? {}).wearable), fitted = fittedOf(wearable, shapeOf(d.body.geometry));
    if (!wearable.mesh && !wearable.source.mesh) continue;
    const out = await fittedFor(area, await keptName(fitted, `${d.body.model}${build ? ` built ${build.key}` : ''}`), () => fit(d.body.model, fitted, build ? (bytes) => builtGlb(bytes, build) : undefined));
    files[`worn/${k}.bin`] = wornFile({ ...out, cloth: wearable.cloth });
    if (out.look) for (const map of ['albedo', 'normal']) files[`worn/${k}-${map}.png`] = await pngOf(out.look[map], out.look.size, out.look.size);
  }
  return files;
}
