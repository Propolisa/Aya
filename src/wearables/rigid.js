// A rigid Wearable worn (region.js makes one): no simulation, its vertices skinned as bound each frame and its items
// past those shown drawn as none (each folded onto its first vertex), so every engine draws it as it draws a cloth's part
export function rigidState(mesh, wearable, items, own) {
  const count = mesh.positions.length / 3;
  return { rigid: true, wearable, items, rest: mesh.positions, normals: mesh.normals, joints: mesh.joints, weights: mesh.weights, share: 1,
    positions: new Float32Array(3 * count), normalsDrawn: new Float32Array(3 * count), ...own };
}
// frame: { skin (column-major, bind space to the world, a joint each), worn (items shown, by Wearable) }
export function stepRigid(s, { skin, worn }) {
  const { rest, normals, joints, weights, positions: P, normalsDrawn: N } = s;
  for (let v = 0; v < rest.length / 3; v++) {
    const px = rest[3 * v], py = rest[3 * v + 1], pz = rest[3 * v + 2], qx = normals[3 * v], qy = normals[3 * v + 1], qz = normals[3 * v + 2];
    let x = 0, y = 0, z = 0, nx = 0, ny = 0, nz = 0;
    for (let c = 0; c < 4; c++) {
      const w = weights[4 * v + c]; if (w === 0) continue;
      const o = 16 * joints[4 * v + c], a = skin[o], b = skin[o + 1], d = skin[o + 2], e = skin[o + 4], f = skin[o + 5], g = skin[o + 6], h = skin[o + 8], i = skin[o + 9], j = skin[o + 10];
      x += w * (a * px + e * py + h * pz + skin[o + 12]); y += w * (b * px + f * py + i * pz + skin[o + 13]); z += w * (d * px + g * py + j * pz + skin[o + 14]);
      nx += w * (a * qx + e * qy + h * qz); ny += w * (b * qx + f * qy + i * qz); nz += w * (d * qx + g * qy + j * qz);
    }
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    P[3 * v] = x; P[3 * v + 1] = y; P[3 * v + 2] = z; N[3 * v] = nx / l; N[3 * v + 1] = ny / l; N[3 * v + 2] = nz / l;
  }
  const shown = worn?.[s.wearable] ?? s.items.length;
  for (let k = Math.max(0, shown); k < s.items.length; k++) { const [first] = s.items[k]; for (const v of s.items[k]) for (let e = 0; e < 3; e++) P[3 * v + e] = P[3 * first + e]; }
}
export const settleRigid = (s, frame) => { s.share = frame.aim; return 0; };
// the part it is drawn as: every vertex, its triangles turned where its mesh is mirrored
export const rigidPart = (mesh, mirrored) => ({ vertices: mesh.positions.length / 3, uvs: Array.from(mesh.uvs),
  indices: Array.from(mesh.indices, (v, i) => (mirrored && i % 3 ? mesh.indices[i % 3 === 1 ? i + 1 : i - 1] : v)) });
