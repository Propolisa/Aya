// Wearing on Babylon: a geometry kind that puts a Wearable on the model. It is fitted to the model in its bind pose in a
// worker (jobs.js) the first time it is worn, the model's pieces under it are hidden, and it is drawn as a part of its
// own, simulated as Cloth of its Fabric over the body under it, in its look baked from what it covers.
import { defineGeometry, FITTING } from '../geometry/registry.js';
import { buildOn } from '../geometry/build.js';
import { geometryBlocks } from '../geometry/blocks.js';
import { regionPart, regionDrawing } from '../geometry/cloth/stack.js';
import { drawCloth } from '../geometry/cloth/solver.js';
import { plainMeshes, partOf, stateOf, clothMotion } from '../geometry/cloth/kinds.js';
import { litAsSeen, upload } from '../geometry/cloth/babylon.js';
import { knitted } from '../geometry/cloth/knit.js';
import { builtIn } from '../core/doc.js';
import { state } from '../aya.js';
import { wornFor } from './jobs.js';
import { wornAsset } from './worn.js';
import { wearableFileOf } from './index.js';
import { WearSettings } from './wearable.js';
import { fittedOf, shapeOf } from './kept.js';
import { inputOf, shownPixels } from './input.js';
import { rigidState, stepRigid, settleRigid, rigidPart } from './rigid.js';
import { beneathOf } from './beneath.js';
import { layered, unlayered } from '../engines/babylon/layers.js';

const B = () => globalThis.BABYLON;
const wearableOf = (id) => state.value.wearables?.[id] ?? builtIn('wearables', id);

const lasts = new WeakMap();
const fileOf = async (key) => (await fetch(wearableFileOf(key))).arrayBuffer();

// the entry's Wearable on this model: { out } once made, { error }, or pending (its job started), with the Wearable
const wornOf = (ctx, entry = null) => {
  const wearable = wearableOf((entry ? WearSettings.parse(entry.settings ?? {}) : ctx.settings).wearable); if (!wearable?.mesh && !wearable?.source?.mesh) return { wearable, error: 'Its Wearable has no mesh' };
  const meshes = plainMeshes(ctx), fitted = fittedOf(wearable, shapeOf(ctx.edits)), build = buildOn(ctx.bound), key = JSON.stringify(fitted);
  const worn = { wearable, ...wornFor(meshes[0].mesh, fitted, `${ctx.model}${build && ` built ${build}`}`, { input: async () => inputOf(meshes, fitted, fileOf, shownPixels) }, () => { ctx.bound.geometry && (ctx.bound.geometry.stale = true); }, build) };
  // (the model filled out or slimmed, it wears it as it last was till it is fitted anew)
  const all = lasts.get(ctx.bound) ?? lasts.set(ctx.bound, new Map()).get(ctx.bound); if (worn.out) all.set(key, worn.out); return worn.pending && all.has(key) ? { wearable, out: all.get(key), refits: true } : worn;
};

// what it wears once every Wearable of the stack is fitted: till then the model is drawn as it is
const dressedIn = (ctx) => (ctx.edits.some((e) => e.kind === 'wear' && e.enabled !== false && wornOf(ctx, e).pending) ? null : wornOf(ctx).out);

// its look: the covered mesh's material with the baked maps, else that material as it is
function materialOf(name, like, look, scene) {
  if (!look || !like) return like;
  const map = (data) => Object.assign(B().RawTexture.CreateRGBATexture(data, look.size, look.size, scene, true, false, B().Texture.TRILINEAR_SAMPLINGMODE), { wrapU: 0, wrapV: 0 });
  const m = like.clone(name);
  if ('albedoTexture' in m) m.albedoTexture = map(look.albedo); else m.diffuseTexture = map(look.albedo);
  m.bumpTexture = map(look.normal);
  return litAsSeen(m);
}

defineGeometry({
  kind: 'wear', label: 'Wearable', fades: true, settings: WearSettings, uses: 'wearables',
  describe: 'Wear a Wearable: fitted to the model, the pieces under it hidden, and simulated as cloth of its Fabric',
  // what it applies as: its Wearable's cloth values over its own
  resolved: (settings) => ({ ...settings, ...wearableOf(settings.wearable)?.cloth }),
  issue(ctx) { const w = wornOf(ctx); return w.error ?? (w.pending || w.refits ? FITTING : null); },
  under(ctx, entry) { const { out } = wornOf(ctx, entry); return out ? { hidden: out.hidden, under: out.under, colliders: out.colliders, body: out.body, sleeves: out.sleeves } : null; },
  // the model's triangles under it taken out
  edit(ctx) {
    const out = dressedIn(ctx); if (!out) return [];
    const { LeaveOutBlock } = geometryBlocks();
    return plainMeshes(ctx).filter((m) => out.hidden[m.name]?.some(Boolean)).map(({ mesh, name }) => {
      const own = ctx.own(mesh), hidden = out.hidden[name], left = [];
      for (let t = 0; t < own.length; t += 3) if (hidden[own[t]] && hidden[own[t + 1]] && hidden[own[t + 2]]) left.push(own[t], own[t + 1], own[t + 2]);
      const graph = new (B().NodeGeometry)(`wear ${ctx.name}`), source = new (B().MeshBlock)('model'), cut = new LeaveOutBlock('worn over'), sink = new (B().GeometryOutputBlock)('out');
      Object.assign(source, { mesh }); cut.left = left;
      source.geometry.connectTo(cut.geometry); cut.output.connectTo(sink.geometry); graph.outputBlock = sink;
      return { mesh, graph };
    });
  },
  // it as a part of its own, every vertex a particle, free but for its holds
  parts(ctx) {
    const out = dressedIn(ctx); if (!out) return [];
    const meshes = plainMeshes(ctx), covered = meshes.reduce((a, b) => (count(out.hidden[b.name]) > count(out.hidden[a.name]) ? b : a)), worn = { ...out.mesh, mirrored: covered.mirrored };
    if (out.rigid) {
      const { mesh, mirrored } = meshes.find((m) => m.name === out.like) ?? covered, drawn = rigidPart(out.mesh, mirrored), part = partOf(`wear ${ctx.name}`, mesh, ctx.scene, drawn.vertices, drawn.indices, drawn.uvs);
      Object.assign(part, { material: materialOf(`wear ${ctx.name}`, mesh.material, out.look, ctx.scene), sideOrientation: mesh.sideOrientation });
      ctx.state = rigidState(out.mesh, ctx.settings.wearable, out.items, { mesh, part, bodyPart: out.body ? out : null });
      return [{ mesh: part, shared: !out.look }];
    }
    const asset = wornAsset(worn, out.sleeves), drawn = regionPart(worn, asset);
    const part = partOf(`wear ${ctx.name}`, covered.mesh, ctx.scene, drawn.vertices, drawn.indices, drawn.uvs);
    Object.assign(part, { material: materialOf(`wear ${ctx.name}`, covered.mesh.material, out.look, ctx.scene), sideOrientation: covered.mesh.sideOrientation });
    if (out.look) knitted(part, (state.value.fabrics?.[ctx.settings.fabric] ?? builtIn('fabrics', ctx.settings.fabric))?.stitch, drawn);
    ctx.state = stateOf(ctx, asset, { mesh: covered.mesh, part, mirrored: covered.mirrored, vertices: drawn.vertices });
    drawCloth(ctx.state.cloth, regionDrawing(worn, asset));
    if (out.look) ctx.state.over = meshes.map(({ mesh, positions }) => { layered(mesh, beneathOf({ positions: drawn.rest, indices: drawn.indices, faces: drawn.faces }, positions)); return mesh; });
    return [{ mesh: part, shared: !out.look }];
  },
  // (a rigid one skinned here as bound, the rest stepped as cloth)
  step: (s, frame, settings) => (s.rigid ? stepRigid(s, frame) : clothMotion.step(s, frame, settings)),
  solve: (states) => clothMotion.solve(states.filter((s) => !s.rigid)),
  settle: (s, frame) => (s.rigid ? settleRigid(s, frame) : clothMotion.settle(s, frame)),
  draw(a, look) {
    if (!a.state?.rigid) return clothMotion.draw(a, look);
    upload(a.state); a.state.part.isVisible = a.state.mesh.isVisible; a.state.part.visibility = a.state.mesh.visibility;
    return look.face;
  },
  dispose(a) { a.state?.over?.forEach(unlayered); if (!a.state?.rigid) clothMotion.dispose(a); if (a.parts[0] && !a.parts[0].shared) a.parts[0].mesh.material?.bumpTexture?.dispose(); },
});
const count = (a) => (a ? a.reduce((s, x) => s + x, 0) : 0);
