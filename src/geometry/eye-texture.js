// An eyeball's texture, face on (the ball's radius 0.5 of it, up at the top): drawn from settings, or in the model's own
// eye's colours. For the latter its eye is found where a ray through the eye's middle first meets an opaque, textured
// triangle; a radial sweep of that texture about it measures the iris (where it turns to the sclera) and their colours.
const B = () => globalThis.BABYLON;
const SIZE = 256, RINGS = 48, TURNS = 96;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

// ---- drawn: the sclera, the iris (`share` of the ball's radius) streaked and darker at its rim, the pupil
function drawn(g, s, share) {
  const c = SIZE / 2, iris = c * share, pupil = iris * s.pupil;
  g.fillStyle = s.sclera; g.fillRect(0, 0, SIZE, SIZE);
  const fill = g.createRadialGradient(c, c, pupil, c, c, iris);
  fill.addColorStop(0, s.colour); fill.addColorStop(0.75, s.colour); fill.addColorStop(1, '#00000099');
  g.fillStyle = fill; g.beginPath(); g.arc(c, c, iris, 0, 2 * Math.PI); g.fill();
  g.strokeStyle = '#ffffff22'; g.lineWidth = 1;
  for (let k = 0; k < 90; k++) { const a = (k / 90) * 2 * Math.PI + Math.sin(k * 7.3) * 0.05; g.beginPath(); g.moveTo(c + Math.cos(a) * pupil, c + Math.sin(a) * pupil); g.lineTo(c + Math.cos(a) * iris * 0.92, c + Math.sin(a) * iris * 0.92); g.stroke(); }
  g.fillStyle = '#050505'; g.beginPath(); g.arc(c, c, pupil, 0, 2 * Math.PI); g.fill();
}

// ---- the model's eye: the first opaque textured triangle along the ray, its UV there and how UV changes across and up
export const textureOf = (m) => (m?.needAlphaBlending?.() || m?.needAlphaTesting?.() ? null : m?.albedoTexture ?? m?.diffuseTexture ?? null);
// (a skin asks for up to 20 textures with these two: cards that give a page no more than 16 go without)
const ROOM = 20, roomy = (engine) => (engine._device?.limits.maxSampledTexturesPerShaderStage ?? engine.getCaps().maxTexturesImageUnits) >= ROOM;
/** the picture a model's skin is painted by, `fine` its relief and how rough it is where the model has both */
export const paintOf = (m) => { const paint = textureOf(m), { bumpTexture: relief, metallicTexture: rough } = m ?? {}; return paint && Object.assign(paint, { fine: relief && rough && m.useRoughnessFromMetallicTextureGreen && roomy(m.getScene().getEngine()) ? { relief, rough } : null }); };
function hitEye(rest, own, from, dir, across, up) {
  let best = null;
  for (const { mesh, rest: at } of rest) {
    const texture = textureOf(mesh.material), uvs = texture && mesh.getVerticesData('uv'), ix = texture && own(mesh);
    if (!uvs || !ix) continue;
    const P = (v) => [at[3 * v], at[3 * v + 1], at[3 * v + 2]];
    for (let t = 0; t < ix.length; t += 3) {
      const [a, b, c] = [ix[t], ix[t + 1], ix[t + 2]], A = P(a), e1 = sub(P(b), A), e2 = sub(P(c), A), h = cross(dir, e2), det = dot(e1, h);
      if (Math.abs(det) < 1e-12) continue;
      const s = sub(from, A), u = dot(s, h) / det; if (u < 0 || u > 1) continue;
      const q = cross(s, e1), v = dot(dir, q) / det; if (v < 0 || u + v > 1) continue;
      const d = dot(e2, q) / det; if (d <= 0 || (best && d >= best.d)) continue;
      const uv = (k) => [uvs[2 * k], uvs[2 * k + 1]], [U0, U1, U2] = [uv(a), uv(b), uv(c)];
      // (the UV map's change per model unit across and up, from the triangle's edges seen face on)
      const E = [[dot(e1, across), dot(e2, across)], [dot(e1, up), dot(e2, up)]], D = [[U1[0] - U0[0], U2[0] - U0[0]], [U1[1] - U0[1], U2[1] - U0[1]]];
      const k = E[0][0] * E[1][1] - E[0][1] * E[1][0]; if (Math.abs(k) < 1e-14) continue;
      const inv = [[E[1][1] / k, -E[0][1] / k], [-E[1][0] / k, E[0][0] / k]], M = D.map((r) => [r[0] * inv[0][0] + r[1] * inv[1][0], r[0] * inv[0][1] + r[1] * inv[1][1]]);
      best = { d, texture, uv: [U0[0] + u * (U1[0] - U0[0]) + v * (U2[0] - U0[0]), U0[1] + u * (U1[1] - U0[1]) + v * (U2[1] - U0[1])], M };
    }
  }
  return best;
}
// a texture's pixels read once, and a colour at a UV (wrapped)
const pixelsOf = new WeakMap();
export async function sampler(texture) {
  if (!pixelsOf.has(texture)) pixelsOf.set(texture, Promise.resolve(texture.readPixels()).then((data) => ({ data, ...texture.getSize() })));
  const { data, width, height } = await pixelsOf.get(texture), wrap = (x, n) => ((Math.floor(x) % n) + n) % n;
  const at = ([u, v]) => 4 * (wrap(v * height, height) * width + wrap(u * width, width)); return Object.assign((uv) => { const i = at(uv); return [data[i], data[i + 1], data[i + 2]]; }, { solid: (uv) => data[at(uv) + 3] > 127, picture: { data, width, height } });
}
// the hit moved to its iris's true middle: the centroid of the darkest of the texture about it (the pupil), within
// `reach` (model units); shift: how far it moved, across and up
function centred(hit, read, reach) {
  const N = 32, at = (x, y) => [hit.uv[0] + hit.M[0][0] * x + hit.M[0][1] * y, hit.uv[1] + hit.M[1][0] * x + hit.M[1][1] * y], cells = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const x = reach * (2 * (i + 0.5) / N - 1), y = reach * (2 * (j + 0.5) / N - 1); if (Math.hypot(x, y) <= reach) cells.push({ x, y, l: luma(read(at(x, y))) }); }
  const ls = cells.map((c) => c.l).sort((a, b) => a - b), dark = ls[0] + 0.25 * (ls[ls.length >> 1] - ls[0]);
  let w = 0, cx = 0, cy = 0; for (const c of cells) if (c.l < dark) { const k = dark - c.l; w += k; cx += k * c.x; cy += k * c.y; }
  return w ? { ...hit, uv: at(cx / w, cy / w), shift: [(hit.shift?.[0] ?? 0) + cx / w, (hit.shift?.[1] ?? 0) + cy / w] } : hit;
}
// an iris's radius against its eye opening's width, as real eyes range, where the sweep looks for its edge
const IRIS = [0.12, 0.3];
// the radial sweep about the eye's middle out to `reach` (model units, `width` the opening's): each ring's colours, and
// the pupil's and iris's radii where the light first rises from the pupil, then turns most sharply to the sclera
function sweep(hit, read, reach, width) {
  const rings = Array.from({ length: RINGS }, (_, r) => Array.from({ length: TURNS }, (_, t) => {
    const rad = (reach * (r + 0.5)) / RINGS, a = (2 * Math.PI * t) / TURNS, x = rad * Math.cos(a), y = rad * Math.sin(a);
    return read([hit.uv[0] + hit.M[0][0] * x + hit.M[0][1] * y, hit.uv[1] + hit.M[1][0] * x + hit.M[1][1] * y]);
  }));
  const mean = rings.map((ring) => [0, 1, 2].map((k) => ring.reduce((a, c) => a + c[k], 0) / TURNS)), L = mean.map(luma);
  const [lo, hi] = IRIS.map((k) => Math.round((k * width * RINGS) / reach));
  let iris = hi, rise = 0;
  for (let r = lo; r <= hi; r++) { const d = L[r + 1] - L[r - 1]; if (d > rise) { rise = d; iris = r; } }
  // (the sclera: the brightest of what lies just outside the iris, its corners, past its shadow and the lids' on it)
  const outside = rings.slice(iris + 1, Math.min(RINGS, Math.ceil((iris + 1) * 1.6)) + 1).flat().sort((a, b) => luma(b) - luma(a)), bright = outside.slice(0, Math.max(1, Math.floor(outside.length * 0.05)));
  const sclera = [0, 1, 2].map((k) => bright.reduce((a, c) => a + c[k], 0) / bright.length);
  const pupilAt = L.slice(0, iris).findIndex((l) => l > L[0] + (L[Math.max(0, iris - 2)] - L[0]) * 0.5);
  return { rings, sclera, iris: ((iris + 1) / RINGS) * reach, pupil: ((Math.max(1, pupilAt) + 0.5) / RINGS) * reach, contrast: luma(sclera) - L[0] };
}
// the iris's colour: the middle of its outer half below the middle (the upper is in the lids' painted shadow), by light
function irisColour({ rings, iris, reach }) {
  const from = Math.floor((0.5 * iris * RINGS) / reach), to = Math.max(from + 1, Math.floor((0.9 * iris * RINGS) / reach));
  const below = rings.slice(from, to).flatMap((ring) => ring.slice(TURNS / 2)).sort((a, b) => luma(a) - luma(b));
  return below[below.length >> 1];
}
const hex = (c) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;

// The eyeballs' textures: drawn from the settings at once, then, when settings.texture is 'model' and a model's eye is
// found and reads as one (a pupil darker than its sclera), both drawn in the colours and iris size of the clearer of the two,
// so the eyes match; textures.read: that read, once done (its shift: where the model's iris sits in its opening). Each eye: { side, centre, across, up, ahead, radius, width }, in the model's space; own(mesh)
// a mesh's own triangles (before any cut)
export function eyeTextures(eyes, s, { rest, own, scene }) {
  const textures = eyes.map((eye) => {
    const texture = new (B().DynamicTexture)(`${eye.side.toLowerCase()} eye`, { width: SIZE, height: SIZE }, scene, true);
    drawn(texture.getContext(), s, (s.iris * eye.width) / eye.radius); texture.update();
    return texture;
  });
  if (s.texture !== 'model') return textures;
  textures.read = Promise.all(eyes.map((eye) => readEye(eye, rest, own))).then((reads) => {
    reads.forEach((found, k) => { textures[k].found = found; });
    const best = reads.filter((f) => f && f.contrast >= 40).sort((a, b) => b.contrast - a.contrast)[0];
    if (!best) return null;
    eyes.forEach((eye, k) => {
      if (textures[k].isDisposed?.()) return;
      drawn(textures[k].getContext(), { ...s, colour: hex(irisColour(best)), sclera: hex(best.sclera) }, Math.min(best.iris, eye.radius * 0.8) / eye.radius); textures[k].update();
    });
    return best;
  }).catch(() => null);
  return textures;
}
// a model's eye read: its sweep, where it was found, or null
async function readEye(eye, rest, own) {
  const reach = eye.width * 0.45, from = eye.centre.map((v, k) => v + eye.ahead[k] * eye.width * 0.4), dir = eye.ahead.map((v) => -v);
  const hit = hitEye(rest, own, from, dir, eye.across, eye.up);
  if (!hit) return null;
  const read = await sampler(hit.texture), middle = centred(centred(hit, read, reach), read, reach * 0.6);
  return { ...sweep(middle, read, reach, eye.width), reach, side: eye.side, uv: middle.uv, mesh: hit.texture.name };
}
