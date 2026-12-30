// Procedural Lashes: a strip of lashes grown along each lid's margin on the skin (clips/lids.js), in place of the model's
// own, leaving the lid a little toward the other and curling away, and moved whole with the margin it grows from: carried
// with it as the face cage moves it and turned about the eyeball as its lid shuts. The lashes are drawn in the strip's
// texture, so its mipmaps keep them soft however far off.
import { z } from 'zod';
import { heightAbout } from '../clips/lids.js';
import { defineGeometry } from './registry.js';

const B = () => globalThis.BABYLON;
const Colour = (title, description) => z.string().regex(/^#[0-9a-f]{6}$/i).meta({ title, description, subtype: 'color' });
// (each lid's lashes, lower then upper: how many, their longest and their root's width in eyeball radii, the way they leave
// and end, radians away from the other lid; the strip's points along a lash and between two margin points; its texture)
const LIDS = [{ count: 60, length: 0.32, width: 0.006, curl: [-0.1, 0.7] }, { count: 110, length: 0.55, width: 0.009, curl: [-0.35, 0.65] }], STEPS = 6, BETWEEN = 3, TEXTURE = [2048, 256];

// (how much the lashes fan out toward the eye's corners)
const FAN = 0.45;
const add = (a, b, s = 1) => a.map((v, k) => v + s * b[k]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => a.map((v) => v / Math.hypot(...a)), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const turned = (d, k, a) => { const c = Math.cos(a), s = Math.sin(a), x = cross(k, d), kd = dot(k, d); return d.map((v, i) => v * c + x[i] * s + k[i] * kd * (1 - c)); };
// (a fixed scatter, so the lashes look the same each time they grow)
const jitter = (i) => { const x = Math.sin(i * 12.9898) * 43758.5453; return 2 * (x - Math.floor(x)) - 1; };

// The skin's lids ({ mesh, eyes }, own) as the face rig has them, with where its points lie in the model
export function skinOf(rig) {
  const l = rig?.lids?.find((x) => x.own); if (!l) return null;
  const { into } = l.mesh, inv = l.inv, model = (p) => { const g = p.map((v, k) => v - l.mg[k]); return [0, 1, 2].map((r) => l.mr[r] + inv[3 * r] * g[0] + inv[3 * r + 1] * g[1] + inv[3 * r + 2] * g[2]); };
  return { l, into, model, point: (a, v) => model([a[3 * v], a[3 * v + 1], a[3 * v + 2]]) };
}

// The lashes' coverage (RGBA, white): each lid's half of the texture, the roots along its outer edges, the tips between
export function lashTexture([w, h] = TEXTURE) {
  const data = new Uint8Array(w * h * 4).fill(255), half = h / 2, RIM = 2.3;
  for (let i = 3; i < data.length; i += 4) data[i] = 0;
  LIDS.forEach(({ count, width }, lid) => {
    for (let i = 0; i < count; i++) {
      const root = ((i + 0.5 + 0.35 * jitter(i + 97 * lid)) / count) * w, long = half * (0.82 + 0.16 * jitter(i * 3 + 11 * lid)), bend = (1.6 * jitter(i * 7 + lid) * w) / count, wide = (width / RIM) * w * (1 + 0.25 * jitter(i * 5 + lid));
      for (let y = 0; y < long; y++) {
        const f = y / long, x = root + bend * f * f, r = (wide / 2) * (1 - f) ** 0.7, row = lid ? y : h - 1 - y;
        for (let c = Math.floor(x - r - 1); c <= x + r + 1; c++) { const at = 4 * (row * w + ((c % w) + w) % w) + 3; data[at] = Math.max(data[at], 255 * Math.min(1, Math.max(0, r + 0.5 - Math.abs(c + 0.5 - x)))); }
      }
    }
  });
  return data;
}

// Each lid's strip at rest, by columns: its root between two margin points (a, b, t), its points about that root, its
// place along the lid, and which eye and lid it is on
export function grown(skin) {
  const { l } = skin, k = l.across, columns = [];
  l.eyes.forEach((e, eye) => {
    const centre = skin.model(e.centre);
    e.shared.rims.forEach((rim, lid) => {
      const { length, curl } = LIDS[lid], rest = l.mesh.rest, at = rim.map((v) => [rest[3 * v], rest[3 * v + 1], rest[3 * v + 2]]), n = (rim.length - 1) * BETWEEN;
      const radius = at.reduce((s, p) => s + Math.hypot(...add(p, centre, -1)), 0) / at.length, lengths = at.slice(1).map((p, i) => Math.hypot(...add(p, at[i], -1))), total = lengths.reduce((a, b) => a + b, 0);
      for (let i = 0; i <= n; i++) {
        const j = Math.min(rim.length - 2, Math.floor(i / BETWEEN)), t = i / BETWEEN - j, u = (lengths.slice(0, j).reduce((a, b) => a + b, 0) + t * lengths[j]) / total;
        const root = add(at[j], add(at[j + 1], at[j], -1), t), out = unit(add(root, centre, -1)), away = unit(cross(out, k).map((v) => (lid ? v : -v))), along = cross(out, away).map((v) => (lid ? v : -v));
        const len = length * radius * (0.2 + 0.8 * Math.sin(Math.PI * u) ** 0.7), points = []; let p = add(root, out, 0.01 * radius);
        for (let q = 0; q < STEPS; q++) { points.push(add(p, root, -1)); p = add(p, unit(add(turned(out, unit(cross(out, away)), curl[0] + (curl[1] - curl[0]) * (q / (STEPS - 1))), along, FAN * (2 * u - 1))), len / (STEPS - 1)); }
        columns.push({ eye, lid, a: rim[j], b: rim[j + 1], t, u, points, last: i === n });
      }
    });
  });
  return columns;
}
// The strips' texture coordinates and triangles
export function stripsOf(columns) {
  const uvs = columns.flatMap(({ lid, u }) => Array.from({ length: STEPS }, (_, q) => [u, lid ? (0.5 * q) / (STEPS - 1) : 1 - (0.5 * q) / (STEPS - 1)])).flat();
  const indices = columns.flatMap(({ last }, i) => (last ? [] : Array.from({ length: STEPS - 1 }, (_, q) => { const o = i * STEPS + q; return [o, o + 1, o + STEPS, o + 1, o + STEPS + 1, o + STEPS]; }))).flat();
  return { uvs, indices };
}
// The strips' points as the skin is now (out: its positions), each column turned as far as the margin under it has
export function positionsOf(skin, columns, out) {
  const { l, point } = skin, k = l.across, geom = l.mesh.geom, turn = (e, v) => heightAbout(l, l.eyes[e], geom, v) - heightAbout(l, l.eyes[e], out, v);
  return columns.flatMap(({ eye, a, b, t, points }) => {
    const root = add(point(out, a), add(point(out, b), point(out, a), -1), t), angle = turn(eye, a) * (1 - t) + turn(eye, b) * t;
    return points.flatMap((d) => add(root, turned(d, k, angle)));
  });
}

defineGeometry({
  kind: 'lashes', label: 'Procedural Lashes', cage: true,
  describe: "Grow lashes along each lid's margin in place of the model's own, moved whole with the lid as it shuts",
  settings: z.object({ colour: Colour('Colour', 'The lashes colour').default('#1b1512') }),
  dispose: ({ parts }) => { const p = parts[0]; p?.mesh.material?.opacityTexture?.dispose(); if (p?.hidden) for (const m of p.hidden) m.isVisible = true; p?.rig?.after.delete(p.follow); },
  parts({ scene, place, bound, settings }) {
    const mesh = new (B().Mesh)('lashes', scene), material = new (B().StandardMaterial)('lashes', scene);
    Object.assign(material, { diffuseColor: B().Color3.FromHexString(settings.colour), specularColor: B().Color3.Black(), backFaceCulling: false });
    material.opacityTexture = B().RawTexture.CreateRGBATexture(lashTexture(), ...TEXTURE, scene, true, false, B().Texture.TRILINEAR_SAMPLINGMODE);
    Object.assign(material.opacityTexture, { anisotropicFilteringLevel: 8, wrapV: B().Texture.CLAMP_ADDRESSMODE });
    Object.assign(mesh, { material, isPickable: false, alwaysSelectAsActiveMesh: true, isVisible: false });
    place(mesh, { at: [0, 0, 0], across: [1, 0, 0], up: [0, 1, 0], ahead: [0, 0, 1], size: 1 });
    return [{ mesh, bound, lids: null }];
  },
  // (grown again as the rig binds the skin again; the model's own lashes hidden, the meshes that turn with lids but the skin)
  draw({ parts }, look) {
    const p = parts[0], rig = p?.bound?.faceRig;
    if (p && rig?.lids && p.lids !== rig.lids) {
      p.lids = rig.lids; p.skin = skinOf(rig); rig.after.delete(p.follow);
      if (!p.skin) return look.face;
      p.lashes = grown(p.skin);
      for (const m of p.hidden ?? []) m.isVisible = true;
      p.hidden = rig.lids.filter((x) => !x.own).map((x) => x.mesh.mesh); for (const m of p.hidden) m.isVisible = false;
      Object.assign(new (B().VertexData)(), { positions: positionsOf(p.skin, p.lashes, p.skin.l.mesh.geom), ...stripsOf(p.lashes) }).applyToMesh(p.mesh, true);
      p.mesh.isVisible = p.lashes.length > 0;
      p.rig = rig; p.follow = () => p.mesh.updateVerticesData('position', positionsOf(p.skin, p.lashes, p.skin.l.mesh.out)); rig.after.add(p.follow);
    }
    return look.face;
  },
});
