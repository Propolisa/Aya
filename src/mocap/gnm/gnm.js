// GNM's head at GLR's landmark vertices, as gnm/shape/gnm_common.py poses it. Ported from local_GNM_facial_capture's
// web/gnm.js.

export const EXPRESSIONS = 383, JOINTS = 4, FEATURES = JOINTS * 9;

// GNM's head model (gnm/gnm.json, gnm/gnm.bin), each opened by `open(path)` (a Response)
export async function loadGnm(open) {
  const [meta, buffer] = await Promise.all([open('gnm/gnm.json').then((r) => r.json()), open('gnm/gnm.bin').then((r) => r.arrayBuffer())]);
  const arrays = Object.fromEntries(Object.entries(meta.arrays).map(([name, { offset, shape }]) =>
    [name, new Float32Array(buffer, offset, shape.reduce((a, b) => a * b, 1))]));
  return { ...meta, arrays, numVertices: meta.arrays.template.shape[0] };
}

// GNM is y-up; the camera is y-down looking +z. Points map to the camera by (x, -y, -z).
export const UPRIGHT = [1, -1, -1];

function axisAngleToMatrix(x, y, z) {
  const angle = Math.sqrt(Math.max(x * x + y * y + z * z, 1e-8));
  const [ax, ay, az] = [x / angle, y / angle, z / angle];
  const s = Math.sin(angle), c = 1 - Math.cos(angle);
  const k = [0, -az, ay, az, 0, -ax, -ay, ax, 0];
  const r = new Float64Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    let kk = 0;
    for (let m = 0; m < 3; m++) kk += k[i * 3 + m] * k[m * 3 + j];
    r[i * 3 + j] = (i === j ? 1 : 0) + s * k[i * 3 + j] + c * kk;
  }
  return r;
}

// Per-joint world rotations, bind-to-world translations and pose-corrective features.
export function poseState(gnm, rotations, translation, joints) {
  const orient = gnm.arrays.joint_orientations, parents = gnm.joint_parents;
  const features = new Float64Array(FEATURES), rw = [], tw = [], tb = new Float64Array(JOINTS * 3);
  for (let j = 0; j < JOINTS; j++) {
    const world = [0, 1, 2].map(m => [0, 1, 2].reduce((sum, n) => sum + orient[j * 9 + m * 3 + n] * rotations[j * 3 + n], 0));
    const r = axisAngleToMatrix(...world);
    for (let i = 0; i < 9; i++) features[j * 9 + i] = r[i] - (i % 4 === 0 ? 1 : 0);
    const p = parents[j];
    const local = [0, 1, 2].map(d => j === 0 ? joints[d] + translation[d] : joints[j * 3 + d] - joints[p * 3 + d]);
    if (j === 0) { rw.push(r); tw.push(local); }
    else {
      const rp = rw[p], tp = tw[p], out = new Float64Array(9);
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++)
        out[a * 3 + b] = rp[a * 3] * r[b] + rp[a * 3 + 1] * r[3 + b] + rp[a * 3 + 2] * r[6 + b];
      rw.push(out);
      tw.push([0, 1, 2].map(a => rp[a * 3] * local[0] + rp[a * 3 + 1] * local[1] + rp[a * 3 + 2] * local[2] + tp[a]));
    }
    for (let a = 0; a < 3; a++)
      tb[j * 3 + a] = tw[j][a] - (rw[j][a * 3] * joints[j * 3] + rw[j][a * 3 + 1] * joints[j * 3 + 1] + rw[j][a * 3 + 2] * joints[j * 3 + 2]);
  }
  return { features, rotations: rw, translations: tb };
}

// The GNM evaluated only at the landmark vertices, with bases laid out for fast dot products.
export class LandmarkModel {
  constructor(gnm) {
    const { expression_basis, pose_correctives, skinning_weights, template, template_joints } = gnm.arrays;
    // Detected landmarks first, then eyelid and lip contact vertices.
    const indices = [...gnm.landmark_indices, ...gnm.contact.flatMap(c => [...c.upper, ...c.lower])];
    const n = indices.length, v3 = gnm.numVertices * 3;
    Object.assign(this, { gnm, indices, landmarks: gnm.landmark_indices.length });
    this.count = n;
    this.basis = new Float32Array(n * 3 * EXPRESSIONS);
    this.correctives = new Float32Array(n * 3 * FEATURES);
    this.weights = new Float32Array(n * JOINTS);
    indices.forEach((v, l) => {
      for (let d = 0; d < 3; d++) {
        for (let k = 0; k < EXPRESSIONS; k++) this.basis[(l * 3 + d) * EXPRESSIONS + k] = expression_basis[k * v3 + v * 3 + d];
        for (let f = 0; f < FEATURES; f++) this.correctives[(l * 3 + d) * FEATURES + f] = pose_correctives[f * v3 + v * 3 + d];
      }
      for (let j = 0; j < JOINTS; j++) this.weights[l * JOINTS + j] = skinning_weights[j * gnm.numVertices + v];
    });
    this.setIdentity(template, template_joints);
  }

  setIdentity(restVertices, joints) {
    this.rest = Float64Array.from(this.indices.flatMap(v => [0, 1, 2].map(d => restVertices[v * 3 + d])));
    this.joints = Float64Array.from(joints);
  }

  // Bind-pose landmark positions with identity and expression applied (n*3).
  expressionBind(expression, out = new Float64Array(this.count * 3)) {
    const { basis, rest } = this;
    for (let row = 0; row < out.length; row++) {
      let sum = rest[row];
      for (let k = 0, o = row * EXPRESSIONS; k < EXPRESSIONS; k++) sum += basis[o + k] * expression[k];
      out[row] = sum;
    }
    return out;
  }

  // Writes world landmark positions to out (n*3) and per-landmark blended rotations to blend (n*9) if given.
  world(expressionBind, pose, out, blend = null) {
    const { correctives, weights, count } = this;
    const bind = new Float64Array(3), a = new Float64Array(9), t = new Float64Array(3);
    for (let l = 0; l < count; l++) {
      for (let d = 0; d < 3; d++) {
        const row = l * 3 + d;
        let sum = expressionBind[row];
        for (let f = 0, o = row * FEATURES; f < FEATURES; f++) sum += correctives[o + f] * pose.features[f];
        bind[d] = sum;
      }
      a.fill(0); t.fill(0);
      for (let j = 0; j < JOINTS; j++) {
        const w = weights[l * JOINTS + j];
        if (!w) continue;
        for (let i = 0; i < 9; i++) a[i] += w * pose.rotations[j][i];
        for (let d = 0; d < 3; d++) t[d] += w * pose.translations[j * 3 + d];
      }
      for (let i = 0; i < 9; i++) a[i] *= UPRIGHT[Math.floor(i / 3)];
      for (let d = 0; d < 3; d++) out[l * 3 + d] = a[d * 3] * bind[0] + a[d * 3 + 1] * bind[1] + a[d * 3 + 2] * bind[2] + UPRIGHT[d] * t[d];
      if (blend) blend.set(a, l * 9);
    }
  }
}
