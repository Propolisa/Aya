// A person's identity for GNM, as GNM's same-person fitter finds it: GMR seeds one from frames of the face at several
// angles, then Gauss-Newton refines it against every frame's landmarks, alternating with each frame's expression and
// pose fitted on the GPU solver. Ported from local_GNM_facial_capture's web/calibrate.js, without its guide.
import { EXPRESSIONS, poseState } from './gnm.js';
import { landmarkWeights } from './solver.js';
import { around } from './glr.js';

// (GMR's identity among its outputs; rounds of identity and frame fits; a Gauss-Newton step on the joints; how far a seed goes any one way where it is held to, in people's own spread)
const GMR_IDENTITY_OUTPUT = 3, MAX_IDENTITY_RMS = 1.5, ROUNDS = 3, FIT_ITERATIONS = 30, JOINT_STEP = 1e-4, FAR = 3;
// GNM's identity prior (1e-3 on the mean square) against its landmark term (2.0 on the mean weighted square).
const PRIOR = 1e-3 / 2;

export const GMR = { outputs: [GMR_IDENTITY_OUTPUT] };

// packed RGB of GMR's face crop: round the landmarks, black outside the frame
function gmrCrop(frame, result, size) {
  const roi = around(result), canvas = new OffscreenCanvas(size, size), context = canvas.getContext('2d', { willReadFrequently: true });
  context.imageSmoothingQuality = 'high';
  context.drawImage(frame, roi.x, roi.y, roi.size, roi.size, 0, 0, size, size);
  const rgba = context.getImageData(0, 0, size, size).data, rgb = new Uint8Array(size * size * 3);
  for (let i = 0; i < size * size; i++) rgb.set(rgba.subarray(4 * i, 4 * i + 3), 3 * i);
  return rgb;
}

// Rest vertices and joints of an identity (GNM's linear identity bases).
export function bindPose(gnm, identity) {
  const { template, identity_basis, template_joints, joint_identity_basis } = gnm.arrays;
  const rest = Float32Array.from(template), joints = Float64Array.from(template_joints);
  identity.forEach((c, k) => {
    if (!c) return;
    for (let i = 0, o = k * rest.length; i < rest.length; i++) rest[i] += c * identity_basis[o + i];
    for (let i = 0, o = k * joints.length; i < joints.length; i++) joints[i] += c * joint_identity_basis[o + i];
  });
  return { rest, joints };
}

// One Gauss-Newton step on the shared identity over all frames, with fixed per-frame expression and pose.
// A landmark moves by blend * B_l (its identity basis rows) plus d(world)/d(joints) * joint basis, so the
// normal equations are summed per landmark over frames first and projected through the bases once.
// `held` { to, by } keeps it near an identity, by so much more than GNM's own prior keeps it near the mean face.
export function identityStep(gnm, model, camera, identity, joints, frames, held = null) {
  const I = identity.length, L = model.landmarks, V3 = gnm.numVertices * 3, J = joints.length;
  const { identity_basis: B, joint_identity_basis: JB } = gnm.arrays;
  const nbb = new Float64Array(L * 9), nbj = new Float64Array(L * 3 * J), njj = new Float64Array(J * J);
  const gb = new Float64Array(L * 3), gj = new Float64Array(J);
  const world = new Float64Array(model.count * 3), blend = new Float64Array(model.count * 9), shifted = new Float64Array(model.count * 3);
  const dJoints = Array.from({ length: J }, () => new Float64Array(model.count * 3)), cb = new Float64Array(3), cj = new Float64Array(J);
  let entries = 0;
  for (const { x, result } of frames) {
    const rotations = x.subarray(EXPRESSIONS, EXPRESSIONS + 12), translation = x.subarray(EXPRESSIONS + 12);
    const bind = model.expressionBind(x.subarray(0, EXPRESSIONS));
    model.world(bind, poseState(gnm, rotations, translation, joints), world, blend);
    for (let k = 0; k < J; k++) {
      const moved = Float64Array.from(joints);
      moved[k] += JOINT_STEP;
      model.world(bind, poseState(gnm, rotations, translation, moved), shifted);
      for (let i = 0; i < shifted.length; i++) dJoints[k][i] = (shifted[i] - world[i]) / JOINT_STEP;
    }
    for (let l = 0; l < L; l++) {
      const sigma = result.sigmas[l] * result.roi.size;
      if (!result.inside[l] || !(sigma > 0)) continue;
      const w = 0.5 / Math.max(sigma, 1e-3) ** 2, [px, py, pz] = world.subarray(l * 3, l * 3 + 3);
      for (let c = 0; c < 2; c++) {
        const p = c ? py : px, q = [c ? 0 : camera.focal / pz, c ? camera.focal / pz : 0, -camera.focal * p / (pz * pz)];
        const r = camera.focal * p / pz + (c ? camera.cy : camera.cx) - result.points[2 * l + c];
        for (let e = 0; e < 3; e++) cb[e] = q[0] * blend[l * 9 + e] + q[1] * blend[l * 9 + 3 + e] + q[2] * blend[l * 9 + 6 + e];
        for (let j = 0; j < J; j++) cj[j] = q[0] * dJoints[j][l * 3] + q[1] * dJoints[j][l * 3 + 1] + q[2] * dJoints[j][l * 3 + 2];
        for (let e = 0; e < 3; e++) {
          gb[l * 3 + e] += w * cb[e] * r;
          for (let f = 0; f < 3; f++) nbb[l * 9 + e * 3 + f] += w * cb[e] * cb[f];
          for (let j = 0; j < J; j++) nbj[(l * 3 + e) * J + j] += w * cb[e] * cj[j];
        }
        for (let j = 0; j < J; j++) {
          gj[j] += w * cj[j] * r;
          for (let k = 0; k < J; k++) njj[j * J + k] += w * cj[j] * cj[k];
        }
        entries++;
      }
    }
  }
  // H = sum_l B_l' Nbb B_l + (sum_l B_l' Nbj) JB + transpose + JB' Njj JB; g likewise.
  const H = new Float64Array(I * I), g = new Float64Array(I), bl = new Float64Array(3 * I), mbl = new Float64Array(3 * I);
  const cross = new Float64Array(I * J);
  for (let l = 0; l < L; l++) {
    if (!nbb[l * 9] && !nbb[l * 9 + 4] && !nbb[l * 9 + 8]) continue;
    const v = model.indices[l];
    for (let e = 0; e < 3; e++) for (let k = 0; k < I; k++) bl[e * I + k] = B[k * V3 + v * 3 + e];
    for (let e = 0; e < 3; e++) for (let k = 0; k < I; k++) mbl[e * I + k] = nbb[l * 9 + e * 3] * bl[k] + nbb[l * 9 + e * 3 + 1] * bl[I + k] + nbb[l * 9 + e * 3 + 2] * bl[2 * I + k];
    for (let a = 0; a < I; a++) {
      const b0 = bl[a], b1 = bl[I + a], b2 = bl[2 * I + a];
      g[a] += b0 * gb[l * 3] + b1 * gb[l * 3 + 1] + b2 * gb[l * 3 + 2];
      for (let j = 0; j < J; j++) cross[a * J + j] += b0 * nbj[l * 3 * J + j] + b1 * nbj[(l * 3 + 1) * J + j] + b2 * nbj[(l * 3 + 2) * J + j];
      for (let b = a; b < I; b++) H[a * I + b] += b0 * mbl[b] + b1 * mbl[I + b] + b2 * mbl[2 * I + b];
    }
  }
  for (let a = 0; a < I; a++) {
    for (let j = 0; j < J; j++) g[a] += JB[a * J + j] * gj[j];
    for (let b = a; b < I; b++) {
      let sum = 0;
      for (let j = 0; j < J; j++) {
        sum += cross[a * J + j] * JB[b * J + j] + cross[b * J + j] * JB[a * J + j];
        for (let k = 0; k < J; k++) sum += JB[a * J + j] * njj[j * J + k] * JB[b * J + k];
      }
      H[a * I + b] += sum;
    }
  }
  const lambda = held?.by ?? PRIOR * entries / I;
  for (let a = 0; a < I; a++) {
    g[a] += lambda * (identity[a] - (held?.to[a] ?? 0));
    H[a * I + a] += lambda;
    for (let b = 0; b < a; b++) H[a * I + b] = H[b * I + a];
  }
  const step = solve(H, g, I);
  return identity.map((c, k) => c - step[k]);
}

// Cholesky solve of the symmetric positive definite system H x = g.
function solve(H, g, n) {
  const c = Float64Array.from(H), x = Float64Array.from(g);
  for (let j = 0; j < n; j++) {
    for (let k = 0; k < j; k++) c[j * n + j] -= c[j * n + k] ** 2;
    c[j * n + j] = Math.sqrt(c[j * n + j]);
    for (let i = j + 1; i < n; i++) {
      for (let k = 0; k < j; k++) c[i * n + j] -= c[i * n + k] * c[j * n + k];
      c[i * n + j] /= c[j * n + j];
    }
  }
  for (let i = 0; i < n; i++) { for (let k = 0; k < i; k++) x[i] -= c[i * n + k] * x[k]; x[i] /= c[i * n + i]; }
  for (let i = n - 1; i >= 0; i--) { for (let k = i + 1; k < n; k++) x[i] -= c[k * n + i] * x[k]; x[i] /= c[i * n + i]; }
  return x;
}

// (an identity seed no further from the mean face than MAX_IDENTITY_RMS)
const clampRms = (v) => { const rms = Math.sqrt(v.reduce((s, c) => s + c * c, 0) / v.length); return v.map(c => c * Math.min(1, MAX_IDENTITY_RMS / rms)); };

// the identity GMR and the landmarks agree on over frames of one face ([{ frame, result }], `result` GLR's on it),
// fitting each frame from `start` (the solver's parameters at rest); `hold` keeps it by GMR's own, as a picture or two needs: they
// tell too little of a head to say it alone
export async function calibrated(gnm, gmr, solver, frames, start, hold = 0) {
  const seeds = [];
  for (const f of frames) seeds.push(clampRms(Array.from((await gmr.run(gmrCrop(f.frame, f.result, gmr.size)))[0])));
  let identity = seeds[0].map((_, k) => seeds.reduce((s, v) => s + v[k], 0) / seeds.length);
  if (hold) identity = identity.map((c) => Math.max(-FAR, Math.min(FAR, c)));
  const held = hold ? { to: identity, by: hold } : null;
  for (const f of frames) f.x = start;
  for (let round = 0; round < ROUNDS; round++) {
    const pose = bindPose(gnm, identity);
    solver.setIdentity(pose.rest, pose.joints);
    for (const f of frames) {
      const { points, sigmas, inside } = f.result;
      f.x = await solver.fit(f.x, points, landmarkWeights(points, sigmas, inside), FIT_ITERATIONS, 0);
    }
    identity = identityStep(gnm, solver.model, solver.camera, identity, pose.joints, frames, held);
  }
  return identity;
}
