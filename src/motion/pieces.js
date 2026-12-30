// A model's mesh pieces, engine-neutral (contracts.js NodeContext pieces): each mesh's connected parts (its triangles
// joined through shared corners, vertices at one place welded), as a quiver's arrows or a belt's buckle are pieces of
// their own. Each: its id ("<mesh>:<n>"), how many vertices, its centre as the model file has it, and the canonical bone
// that moves most of it. A host draws each mesh by left(k), its triangles without the pieces hidden, and a piece prop by
// geometry(ids), once measure() has seen the model drawn.
// meshes: [{ positions, indices, joints, weights, uvs, bone(joint) (the canonical bone a skin joint moves with, or null) }]
export function meshPieces(meshes) {
  const byMesh = meshes.map((m, k) => {
    const { positions, indices, joints, weights } = m, n = positions.length / 3, root = Array.from({ length: n }, (_, i) => i);
    const find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
    const join = (a, b) => { a = find(a); b = find(b); if (a !== b) root[a] = b; };
    const at = new Map();
    for (let i = 0; i < n; i++) { const key = `${positions[3 * i].toFixed(5)},${positions[3 * i + 1].toFixed(5)},${positions[3 * i + 2].toFixed(5)}`; if (at.has(key)) join(i, at.get(key)); else at.set(key, i); }
    for (let t = 0; t < indices.length; t += 3) { join(indices[t], indices[t + 1]); join(indices[t], indices[t + 2]); }
    const islands = new Map();
    for (let i = 0; i < n; i++) {
      const r = find(i), p = islands.get(r) ?? islands.set(r, { vertices: [], sum: [0, 0, 0], bones: new Map() }).get(r);
      p.vertices.push(i); for (let c = 0; c < 3; c++) p.sum[c] += positions[3 * i + c];
      if (joints && weights) { let best = 0; for (let c = 1; c < 4; c++) if (weights[4 * i + c] > weights[4 * i + best]) best = c; const b = joints[4 * i + best]; p.bones.set(b, (p.bones.get(b) ?? 0) + 1); }
    }
    const pieces = [...islands.values()].map((p, j) => ({ id: `${k}:${j}`, vertices: p.vertices.length, centre: p.sum.map((v) => v / p.vertices.length),
      bone: p.bones.size ? m.bone([...p.bones].sort((a, b) => b[1] - a[1])[0][0]) : null, members: p.vertices }));
    return { mesh: m, base: Array.from(indices), pieces };
  });
  const list = byMesh.flatMap((m) => m.pieces.map(({ members, ...p }) => p)), local = new Map();
  let gone = new Set();
  return {
    list,
    // the pieces hidden now, by id: whether that changed
    hide(ids) {
      let same = ids.length === gone.size;
      for (let i = 0; same && i < ids.length; i++) same = gone.has(ids[i]);
      if (same) return false;
      gone = new Set(ids);
      return true;
    },
    // mesh k's triangles without the pieces hidden, from its base: its own, or those a geometry stack gives it (rebase)
    left(k) {
      const m = byMesh[k], out = new Set(m.pieces.filter((p) => gone.has(p.id)).flatMap((p) => p.members)), kept = [];
      for (let t = 0; t < m.base.length; t += 3) if (!out.has(m.base[t])) kept.push(m.base[t], m.base[t + 1], m.base[t + 2]);
      return kept;
    },
    rebase(k, indices) { byMesh[k].base = Array.from(indices ?? byMesh[k].mesh.indices); },
    // a piece's vertices in its mesh, by id
    members(id) { const [k, j] = id.split(':').map(Number); return byMesh[k]?.pieces[j]?.members ?? []; },
    // the pieces as the model draws them now (drawn(k): mesh k's { positions, normals } in the world), each vertex in the
    // frame of the piece's own bone (frameOf(bone): { at, turn [x, y, z, w] } in the engine's axes): each piece's `ends`,
    // its two vertices farthest apart along its longest side, for nodes to place it by
    measure(drawn, frameOf) {
      for (const [k, { pieces }] of byMesh.entries()) {
        const { positions: pos, normals: nor } = drawn(k);
        for (const p of pieces) {
          const f = p.bone && frameOf(p.bone); if (!f) continue;
          const back = [-f.turn[0], -f.turn[1], -f.turn[2], f.turn[3]];
          const points = p.members.map((i) => turned(back, [pos[3 * i] - f.at[0], pos[3 * i + 1] - f.at[1], pos[3 * i + 2] - f.at[2]]));
          const normals = p.members.map((i) => unit(turned(back, [nor[3 * i], nor[3 * i + 1], nor[3 * i + 2]])));
          p.members.forEach((i, j) => local.set(`${k}:${i}`, [points[j], normals[j]]));
          const span = (c) => Math.max(...points.map((q) => q[c])) - Math.min(...points.map((q) => q[c]));
          const side = [0, 1, 2].reduce((best, c) => (span(c) > span(best) ? c : best), 0);
          const ends = [points.reduce((a, q) => (q[side] < a[side] ? q : a)), points.reduce((a, q) => (q[side] > a[side] ? q : a))];
          list.find((l) => l.id === p.id).ends = ends;
        }
      }
      list.measured = true;
    },
    // those pieces' triangles in their bone's frame, for a prop of them, and the first mesh they are of (its material);
    // stretched longer along `along` from its first point by `stretch`
    geometry(ids, along = null, stretch = 1) {
      const want = new Set(ids), positions = [], normals = [], uvs = [], indices = [];
      let mesh = -1;
      for (const [k, { mesh: m, pieces }] of byMesh.entries()) {
        const members = new Set(pieces.filter((p) => want.has(p.id)).flatMap((p) => p.members)); if (!members.size) continue;
        const at = new Map(), all = m.indices;
        if (mesh < 0) mesh = k;
        const add = (i) => {
          if (at.has(i)) return at.get(i);
          const [q, n] = local.get(`${k}:${i}`) ?? [[0, 0, 0], [0, 1, 0]];
          at.set(i, positions.length / 3); positions.push(q[0], q[1], q[2]); normals.push(n[0], n[1], n[2]); uvs.push(m.uvs?.[2 * i] ?? 0, m.uvs?.[2 * i + 1] ?? 0);
          return at.get(i);
        };
        for (let t = 0; t < all.length; t += 3) if (members.has(all[t])) indices.push(add(all[t]), add(all[t + 1]), add(all[t + 2]));
      }
      if (along && stretch !== 1) {
        const [a, z] = along, u = unit([z[0] - a[0], z[1] - a[1], z[2] - a[2]]);
        for (let i = 0; i < positions.length; i += 3) {
          const t = (stretch - 1) * ((positions[i] - a[0]) * u[0] + (positions[i + 1] - a[1]) * u[1] + (positions[i + 2] - a[2]) * u[2]);
          for (let c = 0; c < 3; c++) positions[i + c] += t * u[c];
        }
      }
      return { positions, normals, uvs, indices, mesh };
    },
  };
}

const unit = (v) => { const n = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / n, v[1] / n, v[2] / n]; };
// v turned by q [x, y, z, w]
function turned(q, v) {
  const [x, y, z, w] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
}
