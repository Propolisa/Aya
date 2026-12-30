// The light a photo of a head was taken in, solved from the head itself: its shape is known, so how bright each way it faces is tells
// what came from there. As nine numbers for each of red, green and blue (spherical harmonics), which a matt surface tells no more than.
const Y = ([x, y, z]) => [0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x, 1.092548 * x * y, 1.092548 * y * z, 0.315392 * (3 * z * z - 1), 1.092548 * x * z, 0.546274 * (x * x - y * y)];
// (how much of each a matt surface shows of what comes in)
const SHOWN = [1, 2 / 3, 2 / 3, 2 / 3, 1 / 4, 1 / 4, 1 / 4, 1 / 4, 1 / 4];
/** how lit a surface that faces `n` is, red, green and blue: 1 shows its own colour */
export const shadeOf = (light, n) => { const y = Y(n); return light.map((c) => Math.max(0.02, c.reduce((s, v, i) => s + v * y[i], 0))); };
/** what comes from the way `d`, red, green and blue */
export const comesFrom = (light, d) => { const y = Y(d); return light.map((c) => Math.max(0, c.reduce((s, v, i) => s + (v * y[i]) / SHOWN[i], 0))); };
function solved(A, b) { const n = b.length, M = A.map((r, i) => [...r, b[i]]); for (let i = 0; i < n; i++) { let t = i; for (let j = i + 1; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[t][i])) t = j; [M[i], M[t]] = [M[t], M[i]]; for (let j = 0; j < n; j++) if (j !== i) { const f = M[j][i] / M[i][i]; for (let k = i; k <= n; k++) M[j][k] -= f * M[i][k]; } } return M.map((r, i) => r[n] / r[i]); }
// (a face shows the front of a room and little of what is behind it, which nothing here may make up: so its light has one shape in all three
// colours, held to a plain one the finer its terms are, and each colour goes its own way from that only a little)
const PLAIN = [1e-6, 1e-3, 1e-3, 1e-3, 1e-2, 1e-2, 1e-2, 1e-2, 1e-2], TINT = [1e-6, 0.01, 0.03, 0.01, 0.1, 0.1, 0.1, 0.1, 0.1];
/** the light on `places` { n: the way it faces, colour: linear as the picture has it }, all of a skin of `own` colour: three times nine numbers. What no light accounts for, brows, shine and marks, counts for less each time over */
export function lightOn(given, own) {
  // (what is behind a face is not told by it: taken for half as bright as what is, in the same colours)
  const usual = own.map((_, c) => given.map((q) => q.colour[c]).sort((a, b) => a - b)[given.length >> 1]), behind = Array.from({ length: 80 }, (_, i) => { const z = -0.15 - (0.85 * (i + 0.5)) / 80, a = i * 2.39996, r = Math.sqrt(1 - z * z); return { n: [r * Math.cos(a), r * Math.sin(a), z], colour: usual.map((v) => 0.5 * v), fixed: (0.3 * given.length) / 80 }; }), places = [...given, ...behind];
  const rows = places.map(({ n }) => Y(n)), weight = places.map((q) => q.fixed ?? 1), seen = places.map(({ colour }) => colour.map((v, c) => v / own[c])), grey = seen.map((s) => (s[0] + s[1] + s[2]) / 3); let light = null;
  for (let turn = 0; turn < 8; turn++) {
    const A = Array.from({ length: 9 }, () => new Float64Array(9)); let all = 0; rows.forEach((y, i) => { all += weight[i]; for (let a = 0; a < 9; a++) for (let b = 0; b < 9; b++) A[a][b] += weight[i] * y[a] * y[b]; });
    const fit = (values, held, to) => solved(A.map((r, a) => r.map((v, b) => v + (a === b ? all * held[a] : 0))), Array.from({ length: 9 }, (_, a) => rows.reduce((s, y, i) => s + weight[i] * y[a] * values[i], all * held[a] * to[a])));
    const shape = fit(grey, PLAIN, Array(9).fill(0)), many = rows.reduce((s, _, i) => s + weight[i] * grey[i], 0); light = [0, 1, 2].map((c) => { const tint = rows.reduce((s, _, i) => s + weight[i] * seen[i][c], 0) / many; return fit(seen.map((s) => s[c]), TINT, shape.map((v) => v * tint)); });
    places.forEach(({ n, fixed }, i) => { if (fixed) return; const s = shadeOf(light, n), off = Math.max(...seen[i].map((v, c) => Math.abs(Math.log(Math.max(0.002, v) / s[c])))); weight[i] = 1 / (1 + (off / 0.18) ** 2); });
  }
  return light.map((c) => c.map((v) => +v.toFixed(4)));
}
