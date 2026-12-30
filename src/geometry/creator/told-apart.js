// The followed Character's model told apart: which of its triangles are skin, hair or clothes, where one mesh holds them all (aya/apart.js).
import { viewHere } from '@/viewport/instances.js';
import { KIND, isSkin, plainSkin, those } from '../aya/apart.js';
import { isBodyMesh } from '../aya/index.js';
import { restCopies } from '../collider-rest.js';
import { modelOf } from '../colliders.commands.js';
import { sampler } from '../eye-texture.js';
import { derivedArea } from '@/store/storage.js';
import { digested, packed, unpacked } from '@/wearables/kept.js';
import { ayaOf, creator } from './creator.js';

// (see-through or not: a whole outfit is often marked so for the sake of its lashes)
const paintOf = ({ material: m }) => m?.albedoTexture ?? m?.diffuseTexture ?? null, kept = new WeakMap(), LOOKED_BY = 1;
let worker = null;
const asked = (input) => new Promise((done, fail) => { worker ??= new Worker(new URL('./apart.worker.js', import.meta.url), { type: 'module' }); worker.onmessage = ({ data }) => (data.error ? fail(new Error(data.error)) : done(data.kinds)); worker.onerror = (e) => { worker = null; fail(new Error(e.message ?? 'the segmenter stopped')); }; worker.postMessage(input); });
// (what each triangle is of every mesh a body could be made of, by the mesh's name; none where the segmenter is not to be had)
async function found() {
  const copies = restCopies().filter((c) => isBodyMesh(c) && c.isVerticesDataPresent('uv') && paintOf(c)), key = copies[0]?.geometry; if (!key) return new Map(); if (kept.has(key)) return kept.get(key);
  const job = (async () => {
    const { skeleton } = modelOf(viewHere()?.followed()) ?? {}, head = skeleton?.names.findIndex((n) => /head$/i.test(n)) ?? -1; if (head < 0) return new Map(); const [x, y, z] = skeleton.at[head];
    // (looked at once for each model, and kept with what else is worked out for the project)
    const shapes = copies.map((c) => ({ P: Float32Array.from(c.getVerticesData('position')), uv: Float32Array.from(c.getVerticesData('uv')), I: Uint32Array.from(c.getIndices()) })), at = [x, y + 0.03, z], area = derivedArea(), name = `apart/${await digested(packed({ shapes, at, paint: copies.map((c) => paintOf(c).name), LOOKED_BY }))}.bin`;
    let all = await area?.read(name).then((b) => unpacked(b).all).catch(() => null); if (!all) { all = await asked({ meshes: await Promise.all(copies.map(async (c, i) => ({ ...shapes[i], texture: (await sampler(paintOf(c))).picture }))), at }); area?.write(name, packed({ all })).catch((e) => console.warn('what a model is could not be kept:', e.message)); }
    return new Map(copies.map((c, i) => [c.name.replace(/ \(rest\)$/, ''), all[i]]));
  })().catch((e) => { console.warn('the model could not be told apart:', e.message); return new Map(); }); kept.set(key, job); return job;
}
/** what an artist may say a mesh is, in place of what is found: aya.parts, by the mesh's name */
export const PARTS = { skin: { label: 'Skin', kind: KIND.body }, hair: { label: 'Hair', kind: KIND.hair }, clothes: { label: 'Clothes', kind: KIND.clothes } };
/** what each triangle is of every mesh that is not plainly skin: as `parts` has it, else as found; a Map from its name to its KINDs. And told to the panel, creator.parts */
export async function kindsHere(parts = ayaOf()?.settings.aya?.parts ?? {}) {
  const all = await found(), out = new Map(); for (const [name, kinds] of all) { const said = PARTS[parts[name]]; if (said ? said.kind !== KIND.body : !plainSkin(kinds)) out.set(name, said ? new Uint8Array(kinds.length).fill(said.kind) : kinds); }
  creator.parts = [...all].map(([name, kinds]) => { const share = (of) => kinds.reduce((s, k) => s + of(k), 0) / kinds.length; return { name, skin: share((k) => k === KIND.body || k === KIND.face), hair: share((k) => k === KIND.hair), clothes: share((k) => k === KIND.clothes || k === KIND.other), apart: out.has(name) }; }); return out;
}
/** `meshes` [{ name, indices }] with only what `keeps` of those that hold more than skin, by default their skin: keeps(kind, triangle, mesh) */
export async function keptOf(meshes, keeps = isSkin) { const kinds = await kindsHere(); return meshes.map((m) => { const k = kinds.get(m.name); return k && 3 * k.length === m.indices.length ? { ...m, indices: those(m.indices, k, (kind, t) => keeps(kind, t, m)) } : m; }); }
/** what is worn about a head or neck, and hair anywhere: what hides a body's shape there */
export const hides = (above) => (kind, t, { positions: P, indices: I }) => { if (isSkin(kind)) return true; if (kind === KIND.hair) return false; const y = (P[3 * I[3 * t] + 1] + P[3 * I[3 * t + 1] + 1] + P[3 * I[3 * t + 2] + 1]) / 3; return y < above; };
