// Aya's own blocks for Babylon's Node Geometry, registered as Babylon's are so a graph holding them serializes: a cut
// that leaves out the triangles inside regions (a knife round an opening, keeping every vertex so skinning and a face
// rig bound to them hold), one that leaves out given triangles (a region another part draws: Cloth), and planar UVs
// with a bulge for a round part seen face on (an eye's iris and cornea).
const B = () => globalThis.BABYLON;
let made = null;

// A region cut out: a polygon (2D, about `centre` along `across` and `up`) and how far along `ahead` it reaches each way
// ([behind, in front]), in the space of the positions the cut reads.

// whether a 2D point lies inside a polygon (even-odd)
const inside = ([x, y], poly) => {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const regionHas = (r, p) => {
  const d = [p[0] - r.centre[0], p[1] - r.centre[1], p[2] - r.centre[2]], depth = dot(d, r.ahead);
  return depth >= -r.reach[0] && depth <= r.reach[1] && inside([dot(d, r.across), dot(d, r.up)], r.polygon);
};
// the indices without the triangles whose middle (at `at`, positions xyz per vertex) lies in a region
export function cutInside(indices, at, regions) {
  const kept = [], mid = (a, b, c, k) => (at[3 * a + k] + at[3 * b + k] + at[3 * c + k]) / 3;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]], m = [0, 1, 2].map((k) => mid(a, b, c, k));
    if (!regions.some((r) => regionHas(r, m))) kept.push(a, b, c);
  }
  return kept;
}

// the indices without the triangles whose corners (in any order) are a triangle of `left` (corners, 3 a triangle)
export function leaveOut(indices, left) {
  const key = (a, b, c) => { const lo = Math.min(a, b, c), hi = Math.max(a, b, c); return `${lo},${a + b + c - lo - hi},${hi}`; }, out = new Set(), kept = [];
  for (let t = 0; t < left.length; t += 3) out.add(key(left[t], left[t + 1], left[t + 2]));
  for (let t = 0; t < indices.length; t += 3) if (!out.has(key(indices[t], indices[t + 1], indices[t + 2]))) kept.push(indices[t], indices[t + 1], indices[t + 2]);
  return kept;
}

export function geometryBlocks() {
  if (made) return made;
  const { NodeGeometryBlock, NodeGeometryBlockConnectionPointTypes: T, RegisterClass } = B();
  // the cut: `positions` where each vertex lies (by default its own), `regions` what it leaves out
  class CutInsideBlock extends NodeGeometryBlock {
    constructor(name) { super(name); this.registerInput('geometry', T.Geometry); this.registerOutput('output', T.Geometry); this.positions = null; this.regions = []; }
    getClassName() { return 'CutInsideBlock'; }
    get geometry() { return this._inputs[0]; }
    get output() { return this._outputs[0]; }
    _buildBlock() {
      this.output._storedFunction = (state) => {
        const data = this.geometry.getConnectedValue(state)?.clone();
        if (data?.indices) data.indices = cutInside(data.indices, this.positions ?? data.positions, this.regions);
        return data;
      };
    }
  }
  // the triangles of `left` left out
  class LeaveOutBlock extends NodeGeometryBlock {
    constructor(name) { super(name); this.registerInput('geometry', T.Geometry); this.registerOutput('output', T.Geometry); this.left = []; }
    getClassName() { return 'LeaveOutBlock'; }
    get geometry() { return this._inputs[0]; }
    get output() { return this._outputs[0]; }
    _buildBlock() {
      this.output._storedFunction = (state) => {
        const data = this.geometry.getConnectedValue(state)?.clone();
        if (data?.indices) data.indices = leaveOut(data.indices, this.left);
        return data;
      };
    }
  }
  // planar UVs face on (along z, the part's radius 0.5 of the texture), the front pushed out by `bulge` within `within`
  // of the axis (a cornea over the iris)
  class FaceOnUVBlock extends NodeGeometryBlock {
    constructor(name) { super(name); this.registerInput('geometry', T.Geometry); this.registerOutput('output', T.Geometry); this.bulge = 0; this.within = 0.5; }
    getClassName() { return 'FaceOnUVBlock'; }
    get geometry() { return this._inputs[0]; }
    get output() { return this._outputs[0]; }
    _buildBlock() {
      this.output._storedFunction = (state) => {
        const data = this.geometry.getConnectedValue(state)?.clone(); if (!data) return data;
        const p = data.positions, n = p.length / 3, uvs = new Float32Array(2 * n);
        let r = 0; for (let i = 0; i < n; i++) r = Math.max(r, Math.hypot(p[3 * i], p[3 * i + 1], p[3 * i + 2]));
        for (let i = 0; i < n; i++) {
          const x = p[3 * i] / r, y = p[3 * i + 1] / r, z = p[3 * i + 2] / r, off = Math.hypot(x, y);
          uvs[2 * i] = 0.5 + x / 2; uvs[2 * i + 1] = 0.5 + y / 2;
          if (z > 0 && off < this.within) p[3 * i + 2] += r * this.bulge * (1 - (off / this.within) ** 2);
        }
        data.uvs = uvs; data.normals = new Float32Array(p.length);
        B().VertexData.ComputeNormals(p, data.indices, data.normals);
        return data;
      };
    }
  }
  RegisterClass('BABYLON.CutInsideBlock', CutInsideBlock);
  RegisterClass('BABYLON.FaceOnUVBlock', FaceOnUVBlock);
  RegisterClass('BABYLON.LeaveOutBlock', LeaveOutBlock);
  return (made = { CutInsideBlock, LeaveOutBlock, FaceOnUVBlock });
}
