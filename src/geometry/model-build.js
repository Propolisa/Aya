// A model filled out as its Body is: each point of its skin and clothes goes as far as the Body under it has since its controls stood at `from`,
// the same points, bones and parts; its head as it was.
import { compile, distanceOf } from '@propolisa/sdf';
import { tuned } from './aya/index.js';
import { MUSCLES, ontoNeck } from './aya/neck.js';

// (metres: a gradient's step, nothing to do, near enough; how far under the neck a head's own begins and over how much)
const H = 1e-3, STILL = 2e-5, NEAR = 1e-5, HEAD = [0.005, 0.045], STEPS = 6;
/** whether a model's mesh goes with its body: its hair, lashes, brows and eyes go with its head */
export const isBuilt = (name) => !/hair|lash|brow|eye/i.test(name ?? '');
const facing = (P, I) => { const N = new Float32Array(P.length); for (let t = 0; t < I.length; t += 3) { const [a, b, c] = [3 * I[t], 3 * I[t + 1], 3 * I[t + 2]], u = [0, 1, 2].map((e) => P[b + e] - P[a + e]), w = [0, 1, 2].map((e) => P[c + e] - P[a + e]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; for (const v of [a, b, c]) for (let e = 0; e < 3; e++) N[v + e] += n[e]; } for (let v = 0; v < N.length; v += 3) { const l = Math.hypot(N[v], N[v + 1], N[v + 2]) || 1; for (let e = 0; e < 3; e++) N[v + e] /= l; } return N; };

/** the `meshes` ({ positions, normals, indices }) of a model by its Body's `settings` (a Collider fitted with Aya) and where the controls stood when it began to follow them: [{ positions, normals, most }], most how far any went, m */
export function builtBy(settings, from, meshes, muscled = false) {
  // (`muscled`, it takes on the muscles Aya gives a neck too: as it was made it has none of them)
  const { scene } = tuned(settings, from), slim = distanceOf(compile({ ...scene, children: scene.children.filter((n) => !muscled || n.name !== MUSCLES) })), full = distanceOf(compile(settings.scene)), neck = settings.aya.frame.joints.Head[1];
  const way = ([x, y, z]) => { const g = [full(x + H, y, z) - full(x - H, y, z), full(x, y + H, z) - full(x, y - H, z), full(x, y, z + H) - full(x, y, z - H)], l = Math.hypot(...g) || 1; return g.map((v) => v / l); };
  // (as far from the body as it lay from the slim one; where that would take it across to another part, as between two thighs, only as far as the body went there)
  const moved = (p) => {
    const goal = slim(...p), first = full(...p) - goal; if (Math.abs(first) < STILL) return p; const out = way(p); let q = p;
    for (let i = 0; i < STEPS; i++) { const d = full(...q) - goal; if (Math.abs(d) < NEAR) break; const g = i ? way(q) : out; q = q.map((v, e) => v - d * g[e]); }
    return Math.hypot(...q.map((v, e) => v - p[e])) > 2 * Math.abs(first) + 0.002 ? p.map((v, e) => v - first * out[e]) : q;
  };
  // (its own neck lies on its Body's, by the one way skin side by side stays so)
  const onto = muscled ? ontoNeck(settings, full) : () => null;
  return meshes.map(({ positions, normals, indices }) => {
    const P = Float32Array.from(positions), N = Float32Array.from(normals); let most = 0;
    for (let v = 0; v < P.length; v += 3) { const p = [positions[v], positions[v + 1], positions[v + 2]], share = Math.max(0, Math.min(1, (neck - HEAD[0] - p[1]) / HEAD[1])); if (!share) continue; const own = onto(p), went = moved(p), q = own ? went.map((v, e) => v + own.share * (own.at[e] - v)) : went; if (q === p) continue; for (let e = 0; e < 3; e++) P[v + e] += share * (q[e] - p[e]); most = Math.max(most, share * Math.hypot(...q.map((x, e) => x - p[e]))); }
    if (most) { const was = facing(positions, indices), now = facing(P, indices); for (let v = 0; v < N.length; v += 3) { for (let e = 0; e < 3; e++) N[v + e] += now[v + e] - was[v + e]; const l = Math.hypot(N[v], N[v + 1], N[v + 2]) || 1; for (let e = 0; e < 3; e++) N[v + e] /= l; } }
    return { positions: P, normals: N, most };
  });
}
