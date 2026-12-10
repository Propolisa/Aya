// The shapes a prop is (contracts.js Prop asset), each a unit mesh about its centre as every engine draws it and its World
// meets it: points [x, y, z, ...] and triangles [i, j, k, ...], each wound as Babylon's front faces: (k - i) x (j - i) faces out.
const TURN = 2 * Math.PI;

// a grid of points (rows by columns, the last column the first again) and the triangles between them, those with two
// points at a pole left out
function grid(rows, columns, at) {
  const points = [], triangles = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= columns; i++) points.push(...at(j / rows, i / columns));
  const index = (j, i) => j * (columns + 1) + i, same = (a, b) => [0, 1, 2].every((k) => points[3 * a + k] === points[3 * b + k]);
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
    const [a, b, c, d] = [index(j, i), index(j, i + 1), index(j + 1, i + 1), index(j + 1, i)];
    for (const t of [[a, b, c], [a, c, d]]) if (!same(t[0], t[1]) && !same(t[1], t[2]) && !same(t[0], t[2])) triangles.push(...t);
  }
  return { points, triangles };
}
// meshes as one
function joined(...meshes) {
  const points = [], triangles = [];
  for (const m of meshes) { const base = points.length / 3; points.push(...m.points); triangles.push(...m.triangles.map((i) => base + i)); }
  return { points, triangles };
}
// a flat polygon of `n` sides about (0, y, 0), radius r, facing up or down
function disc(n, r, y, up) {
  const points = [0, y, 0], triangles = [];
  for (let i = 0; i < n; i++) points.push(r * Math.cos((TURN * i) / n), y, r * Math.sin((TURN * i) / n));
  for (let i = 0; i < n; i++) { const a = 1 + i, b = 1 + ((i + 1) % n); triangles.push(...(up ? [0, a, b] : [0, b, a])); }
  return { points, triangles };
}
// a square face at `along` (the axis k, side s), each of its corners half a metre off
function face(k, s) {
  const [u, v] = [(k + 1) % 3, (k + 2) % 3], points = [];
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = [0, 0, 0]; p[k] = s / 2; p[u] = a / 2; p[v] = b / 2; points.push(...p); }
  return { points, triangles: s > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3] };
}

export const SHAPES = {
  box: joined(...[0, 1, 2].flatMap((k) => [face(k, 1), face(k, -1)])),
  sphere: grid(12, 24, (v, u) => { const a = Math.PI * v, b = TURN * u, s = Math.sin(Math.PI * Math.min(v, 1 - v)); return [0.5 * s * Math.cos(b), 0.5 * Math.cos(a), -0.5 * s * Math.sin(b)]; }),
  cylinder: joined(grid(1, 8, (v, u) => [0.5 * Math.cos(TURN * u), 0.5 - v, -0.5 * Math.sin(TURN * u)]), disc(8, 0.5, 0.5, true), disc(8, 0.5, -0.5, false)),
  torus: grid(32, 32, (v, u) => { const a = TURN * u, b = TURN * v, r = 0.5 + 0.075 * Math.cos(b); return [r * Math.cos(a), 0.075 * Math.sin(b), r * Math.sin(a)]; }),
};

// the props a frame lays in the scene, as a World's props() takes them: those with tags, a shape standing in the world
const NONE = [];
export const laidProps = (props) => (!props?.length ? NONE : props.filter((p) => p.tags?.length && SHAPES[p.asset] && p.bone == null && p.on == null)
  .map((p, i) => ({ id: String(p.id ?? i), name: p.name ?? 'prop', tags: p.tags, data: p.data ?? null, shape: SHAPES[p.asset], at: p.at ?? [0, 0, 0], rotation: p.rotation ?? [1, 0, 0, 0], scale: p.scale ?? [1, 1, 1] })));
