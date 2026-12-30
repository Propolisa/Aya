// The geometry kind that has a model follow the build of its Body: turned by Aya's controls in the Body workspace, the model that plays is as broad and heavy as the Body under it.
import { z } from 'zod';
import { FITTING, defineGeometry } from './registry.js';
import { isBuilt } from './model-build.js';
import { hasNeck } from './aya/neck.js';

const B = () => globalThis.BABYLON, KINDS = () => [B().VertexBuffer.PositionKind, B().VertexBuffer.NormalKind];
let worker = null, next = 0; const waits = new Map(), made = new WeakMap();
const asked = (told) => new Promise((done, fail) => {
  worker ??= Object.assign(new Worker(new URL('./build.worker.js', import.meta.url), { type: 'module' }), { onmessage: ({ data: { id, built, error } }) => { const { done, fail } = waits.get(id); waits.delete(id); if (error) fail(new Error(error)); else done(built); } });
  const id = next++; waits.set(id, { done, fail }); worker.postMessage({ id, ...told });
});
/** a model's `meshes` ({ name, positions, normals, indices }) with the neck its Body has by `settings`: as they are where that has no muscles of its own */
export async function neckedMeshes(settings, meshes) {
  if (!hasNeck(settings.scene)) return meshes; const on = meshes.filter((m) => isBuilt(m.name)), built = await asked({ settings: JSON.parse(JSON.stringify(settings)), from: settings.aya.controls, neck: true, meshes: on.map(({ positions, normals, indices }) => ({ positions, normals, indices })) });
  return meshes.map((m) => { const b = built[on.indexOf(m)]; return b ? { ...m, positions: b.positions, normals: b.normals } : m; });
}
/** a mesh's own places and ways as its file has them, whatever build is on it */
export const madeOf = (mesh) => made.get(mesh) ?? KINDS().map((k) => mesh.getVerticesData(k));
const bodyOf = (ctx) => ctx.edits.find((e) => e.kind === 'collider' && e.enabled !== false && e.settings?.aya)?.settings, meshesOf = (ctx) => ctx.bound.model.meshes.filter((m) => m.skeleton && m.getTotalVertices() > 0 && isBuilt(m.name));
const turned = (body, { from, neck }) => { if (neck) return true; const { controls } = body.aya; return [...new Set([...Object.keys(controls), ...Object.keys(from)])].some((k) => (controls[k] ?? 0) !== (from[k] ?? 0)); };
const put = (mesh, all) => KINDS().forEach((k, i) => mesh.setVerticesData(k, all[i], true));
const jobs = new WeakMap(), shows = new WeakMap();
/** which build a bound model has on, for what is fitted to it: '' as it was made */
export const buildOn = (bound) => shows.get(bound) ?? '';

defineGeometry({
  kind: 'build', label: 'Body Build',
  describe: "The model takes on its Body's build: what Aya's controls are turned by since this was added fills it out or slims it, clothes and all. Its file stays as it is, and so does its head",
  settings: z.object({ from: z.record(z.string(), z.number()).default({}).meta({ title: 'From', description: 'Where the controls stood when the model began to follow them: that is the model as it is' }),
    neck: z.boolean().default(false).meta({ title: 'Neck Muscles', description: "The model takes on the muscles its Body has at the neck and up to the shoulders, which it may have been made without" }) }),
  issue(ctx) { const body = bodyOf(ctx); if (!body) return 'Its Body has no Collider fitted with Aya: Fit Collider makes one'; const job = jobs.get(ctx.bound); return job?.failed ?? (job && !job.built && turned(body, ctx.settings) ? FITTING : null); },
  parts(ctx) {
    shows.delete(ctx.bound); const body = bodyOf(ctx), { from, neck } = ctx.settings; if (!body || !turned(body, ctx.settings)) return []; const meshes = meshesOf(ctx), key = JSON.stringify([body.scene, body.aya.controls, from, neck]), { bound } = ctx; let job = jobs.get(bound);
    if (job?.key !== key) {
      const mine = { key, built: null, failed: null, was: job?.built && job.meshes.length === meshes.length ? job : null }; mine.meshes = meshes; job = mine; jobs.set(bound, job);
      asked({ settings: JSON.parse(JSON.stringify(body)), from, neck, meshes: meshes.map((m) => { const [positions, normals] = madeOf(m); return { positions: Float32Array.from(positions), normals: Float32Array.from(normals), indices: Uint32Array.from(m.getIndices()) }; }) })
        .then((built) => { mine.built = built; mine.was = null; }, (e) => { mine.failed = e.message; }).finally(() => { if (jobs.get(bound) === mine && bound.geometry) bound.geometry.stale = true; });
    }
    // (till it is made, as it last was)
    const shown = job.built ? job : job.was; if (shown) { shows.set(bound, shown.key); ctx.state = { on: meshes, bound }; meshes.forEach((m, i) => { if (!made.has(m)) { m.makeGeometryUnique(); made.set(m, KINDS().map((k) => Float32Array.from(m.getVerticesData(k)))); } put(m, [shown.built[i].positions, shown.built[i].normals]); }); } return [];
  },
  dispose: ({ state }) => { shows.delete(state?.bound); state?.on.forEach((m) => { if (!m.isDisposed() && made.has(m)) { put(m, made.get(m)); made.delete(m); } }); },
});
