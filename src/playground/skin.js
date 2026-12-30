// A Character's skinned meshes as they are drawn this frame, as Babylon's SkeletonViewer bone weight view shows them but
// on WebGL and WebGPU alike: the bone under the pointer, by the weights of the triangle it hits on any of its meshes
// (skinned on the CPU, as Babylon picks the rest pose), and a heat map of how much each vertex follows a set of bones
// (or of any weight per vertex), painted as vertex colours under an unlit material and taken off again as it was.
const B = () => window.BABYLON;

// the heat ramp, none to all: Babylon's bone weight colours
const RAMP = [[0, [0.04, 0.05, 0.25]], [0.25, [0, 0.45, 1]], [0.5, [0.1, 0.85, 0.25]], [0.75, [1, 0.85, 0]], [1, [1, 0.1, 0.05]]];
export function heat(v, out, at) {
  const i = Math.max(1, RAMP.findIndex(([edge]) => edge >= v)), [a, ca] = RAMP[i - 1], [b, cb] = RAMP[i], t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  for (let k = 0; k < 3; k++) out[at + k] = ca[k] + (cb[k] - ca[k]) * t;
  out[at + 3] = 1;
}

// each vertex's bones and weights (up to 8), as the mesh holds them
function influencesOf(m) {
  const V = B().VertexBuffer, sets = [[V.MatricesIndicesKind, V.MatricesWeightsKind], [V.MatricesIndicesExtraKind, V.MatricesWeightsExtraKind]];
  return sets.map(([i, w]) => [m.getVerticesData(i), m.getVerticesData(w)]).filter(([i, w]) => i && w);
}

// (Moller and Trumbore) where a ray (origin o, direction d) meets triangle a b c of `p`: [t, u, v] or null
function hit(o, d, p, a, b, c) {
  const e1 = [p[3 * b] - p[3 * a], p[3 * b + 1] - p[3 * a + 1], p[3 * b + 2] - p[3 * a + 2]], e2 = [p[3 * c] - p[3 * a], p[3 * c + 1] - p[3 * a + 1], p[3 * c + 2] - p[3 * a + 2]];
  const h = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]], det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2];
  if (Math.abs(det) < 1e-12) return null;
  const s = [o[0] - p[3 * a], o[1] - p[3 * a + 1], o[2] - p[3 * a + 2]], u = (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]) / det;
  if (u < 0 || u > 1) return null;
  const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]], v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det;
  if (v < 0 || u + v > 1) return null;
  const t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det;
  return t > 0 ? [t, u, v] : null;
}

export function skinOf(meshes) {
  const skinned = meshes.filter((m) => m.skeleton && m.getTotalVertices?.() > 0 && influencesOf(m).length);
  const kept = new Map();
  let material = null, painted = '';

  // the bone (by name) the ray (in the world) meets first on any mesh, the one weighing most at the point it meets
  function pick(ray) {
    let best = null;
    for (const m of skinned) {
      if (!m.isEnabled() || !m.isVisible) continue;
      const world = m.getWorldMatrix(), local = B().Ray.Transform(ray, world.clone().invert()), p = m.getPositionData(true, true), ix = m.getIndices();
      if (!p || !ix) continue;
      const o = local.origin.asArray(), d = local.direction.asArray();
      for (let f = 0; f < ix.length; f += 3) {
        const h = hit(o, d, p, ix[f], ix[f + 1], ix[f + 2]); if (!h) continue;
        const at = B().Vector3.TransformCoordinates(local.origin.add(local.direction.scale(h[0])), world), far = B().Vector3.Distance(ray.origin, at);
        if (!best || far < best.far) best = { far, m, corners: [ix[f], ix[f + 1], ix[f + 2]], share: [1 - h[1] - h[2], h[1], h[2]] };
      }
    }
    if (!best) return null;
    const weigh = new Map();
    for (const [indices, weights] of influencesOf(best.m)) best.corners.forEach((v, k) => {
      for (let j = 0; j < 4; j++) if (weights[4 * v + j] > 0) weigh.set(indices[4 * v + j], (weigh.get(indices[4 * v + j]) ?? 0) + weights[4 * v + j] * best.share[k]);
    });
    const [bone] = [...weigh].reduce((a, b) => (b[1] > a[1] ? b : a), [-1, 0]);
    return bone >= 0 ? best.m.skeleton.bones[bone]?.name ?? null : null;
  }

  // every mesh coloured by how much each vertex follows the bones `weightOf(name)` (0 to 1) asks; `key` names the
  // painting so the same one isn't painted again; null takes the colours off
  function paint(weightOf, key = '') {
    if (!weightOf) return clear();
    colour((m) => {
      const n = m.getTotalVertices(), value = new Float32Array(n), by = m.skeleton.bones.map((b) => weightOf(b.name));
      for (const [indices, weights] of influencesOf(m)) for (let v = 0; v < n; v++) for (let j = 0; j < 4; j++) value[v] += weights[4 * v + j] * (by[indices[4 * v + j]] ?? 0);
      return value;
    }, key);
  }
  // the meshes `valueOf(mesh)` gives a weight per vertex (0 to 1) coloured by them, the rest as they are
  function colour(valueOf, key = '') {
    if (key && key === painted) return;
    painted = key;
    material ??= Object.assign(new (B().StandardMaterial)('bone weights', skinned[0]?.getScene()), { disableLighting: true, emissiveColor: B().Color3.White(), diffuseColor: B().Color3.Black(), specularColor: B().Color3.Black() });
    for (const m of skinned) {
      const value = valueOf(m); if (!value) continue;
      const colours = new Float32Array(4 * value.length);
      for (let v = 0; v < value.length; v++) heat(value[v], colours, 4 * v);
      if (!kept.has(m)) kept.set(m, { material: m.material, colours: m.getVerticesData(B().VertexBuffer.ColorKind) });
      m.setVerticesData(B().VertexBuffer.ColorKind, colours, true, 4);
      m.material = material;
    }
  }
  function clear() {
    for (const [m, was] of kept) {
      m.material = was.material;
      if (was.colours) m.setVerticesData(B().VertexBuffer.ColorKind, was.colours); else m.removeVerticesData(B().VertexBuffer.ColorKind);
    }
    kept.clear(); painted = '';
  }
  const dispose = () => { clear(); material?.dispose(); material = null; };
  return { pick, paint, colour, dispose, meshes: skinned };
}
