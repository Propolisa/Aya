// Draws Aya's heads (src/geometry/aya/faces.js and people.js) by settling its shapes on people's as any character's settles on
// its mesh (settling, src/geometry/aya/head.js). The average grown one and how people differ from it are GNM's
// (scripts/gnm-head.mjs); Female A and Male B are two more of its people. GNM knows no ages and no sexes, so the old, the ten year old, the woman, the man and
// the year-old are the average's shapes taken where the skin of MakeHuman's grown head goes as it is such a one (scripts/makehuman.mjs).
// node scripts/aya-faces.mjs [--who adult,femaleA,maleB], half a minute (the average first: the others are drawn with its blends)
// node scripts/aya-faces.mjs --ages, the old, the young, the woman and the man of the average as it is, some seconds
// node scripts/aya-faces.mjs --places, each drawn head's proportions and its GNM head (src/geometry/aya/drawn.js)
// node scripts/aya-faces.mjs --people 48, how people differ, about four minutes
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { boneNamed } from '../src/motion/bones.js';
import { measuredBody } from '../src/geometry/aya/index.js';
import { faceOf, headOf, provedFace, settling, SOFTS } from '../src/geometry/aya/head.js';
import { FACES, SOFT } from '../src/geometry/aya/faces.js';
import { gnmModel, gnmPerson } from './gnm-head.mjs';
import { person } from './makehuman.mjs';

const args = process.argv.slice(2), option = (n) => args[args.indexOf(`--${n}`) + 1], VARIED = 0.85, STEPS = 45, KEPT = /Teeth|Tongue|Cavity|Ear|Cornea/;
const kept = (who) => { const f = `data/cache/aya/${who}.json`; return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; }, grown = { female: { young: 0.5 }, male: { young: 0.5 } };
// a person of GNM's no one is, by a seed: each of its coefficients as people's lie
const anyone = async (seed) => { let s = 7919 * seed + 13; const rand = () => (s = (s * 16807) % 2147483647) / 2147483647, gauss = () => Math.sqrt(-2 * Math.log(rand())) * Math.cos(2 * Math.PI * rand()); for (let i = 0; i < 9; i++) rand(); await gnmModel(); return gnmPerson(await person({ [seed % 2 ? 'female' : 'male']: { young: 1 } }), Array.from({ length: 253 }, () => VARIED * gauss())); };
const PEOPLE = { adult: async () => gnmPerson(await person(grown), new Array(253).fill(0)), femaleA: async () => gnmPerson(await person({ female: { young: 1 } }), kept('female-a')), maleB: async () => gnmPerson(await person({ male: { young: 1 } }), kept('male-b')) };

/** a person's rows, a FACES row's four a shape, and its blends: the average's own settle too, all others keep them */
async function drawn(who) {
  const { meshes, skeleton } = await (PEOPLE[who] ?? (() => anyone(+who)))(), { m } = measuredBody(meshes, skeleton, (n) => boneNamed({ names: skeleton.names, parents: skeleton.parent }, n));
  if (!m.facing) throw new Error(`no face found on ${who}`);
  const r = headOf(m, (name, bone, a, b, r1, r2) => ({ name, bone, a, b, r1, r2 })).next().value, { at, right, up, forward } = r.frame, into = (p) => [right, up, forward].map((w) => w.reduce((s, v, e) => s + v * (p[e] - at[e]), 0)), under = { ...r.neck, a: into(r.neck.a), b: into(r.neck.b) };
  const go = settling(m.facing, r.place, r.traits, under, who === 'adult' ? {} : { blending: 0 }); let last; for (let i = 0; i < STEPS; i++) last = go.step();
  const { off, slope, gain, ...settled } = last, traits = { ...r.traits, ...settled }; traits.own = provedFace(r.known, r.place, traits, [under]);
  const by = new Map(faceOf(traits).filter((s) => s.side >= 0).map((s) => [s.name, [s.a, s.b, s.r1, s.r2]]));
  return { rows: FACES.map(([n]) => by.get(n)), soft: settled.soft, place: r.place, traits, report: `${who}: half within ${(1000 * off[0]).toFixed(2)} mm, 90% within ${(1000 * off[1]).toFixed(2)}, slopes ${(57.3 * slope[0]).toFixed(1)} and ${(57.3 * slope[1]).toFixed(1)} degrees` };
}
const num = (v) => +v.toFixed(4), text = ([a, b, r1, r2]) => `[[${a.map(num).join(', ')}], [${b.map(num).join(', ')}], ${num(r1)}, ${num(r2)}]`;
const each = (list, at, work) => Promise.all(Array.from({ length: at }, async () => { while (list.length) await work(list.shift()); }));
// (a process a head, as each takes a core)
const apart = (who) => new Promise((done) => { let out = ''; const p = spawn(process.execPath, [process.argv[1], '--one', String(who)], { stdio: ['ignore', 'pipe', 'inherit'] }); p.stdout.on('data', (d) => (out += d)); p.on('close', () => { const at = out.indexOf('{"rows"'); if (at < 0) { console.log(`lost ${who}`); return done(null); } const got = JSON.parse(out.slice(at)); console.log(got.report); done(got); }); });
// how people's heads vary together, each way a whole one's worth of change (src/geometry/aya/people.js): the main ones among them
function learned(heads) {
  const K = 16, D = 8 * FACES.length, all = heads.map((h) => h.flat(3)), median = Array.from({ length: D }, (_, i) => all.map((h) => h[i]).sort((a, b) => a - b)[all.length >> 1]), stray = all.map((h) => Math.hypot(...h.map((v, i) => v - median[i])) / Math.sqrt(D)), cut = 1.7 * [...stray].sort((a, b) => a - b)[all.length >> 1];
  // (a head whose shapes strayed far from everyone's is a fit gone wrong, and left out)
  const X = all.filter((_, i) => stray[i] < cut), n = X.length, mean = Array.from({ length: D }, (_, i) => X.reduce((s, h) => s + h[i], 0) / n); X.forEach((h, k) => (X[k] = h.map((v, i) => v - mean[i])));
  const G = X.map((a) => X.map((b) => a.reduce((s, v, i) => s + v * b[i], 0) / (n - 1))), V = G.map((_, i) => G.map((__, j) => +(i === j))); for (let sweep = 0; sweep < 30; sweep++) for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) { if (Math.abs(G[p][q]) < 1e-14) continue; const t0 = (G[q][q] - G[p][p]) / (2 * G[p][q]), t = Math.sign(t0 || 1) / (Math.abs(t0) + Math.sqrt(t0 * t0 + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c; for (let i = 0; i < n; i++) { const [a, b] = [G[i][p], G[i][q]]; G[i][p] = c * a - s * b; G[i][q] = s * a + c * b; } for (let i = 0; i < n; i++) { const [a, b] = [G[p][i], G[q][i]]; G[p][i] = c * a - s * b; G[q][i] = s * a + c * b; const [u, v] = [V[i][p], V[i][q]]; V[i][p] = c * u - s * v; V[i][q] = s * u + c * v; } }
  const order = G.map((_, i) => i).sort((a, b) => G[b][b] - G[a][a]), whole = order.reduce((s, i) => s + G[i][i], 0), ways = order.slice(0, K).map((i) => { const w = Array.from({ length: D }, (_, d) => X.reduce((s, h, k) => s + V[k][i] * h[d], 0)), l = Math.hypot(...w), sd = Math.sqrt(G[i][i]); return w.map((v) => (v / l) * sd); });
  console.log(`${n} of ${all.length} heads; the first ${K} ways hold ${(100 * order.slice(0, K).reduce((s, i) => s + G[i][i], 0) / whole).toFixed(0)}% of how they differ`);
  writeFileSync('src/geometry/aya/people.js', `// SPDX-License-Identifier: Apache-2.0\n// How grown people's heads differ, each way one person in three goes further than, of every shape of FACES at once: the main\n// ones among ${n} of GNM's people (GNM Head, Google LLC, Apache 2.0) with Aya's shapes fitted to them (scripts/aya-faces.mjs)\nexport const WAYS = [\n${ways.map((w) => `  [${FACES.map((_, i) => { const v = w.slice(8 * i, 8 * i + 8).map(num); return `[[${v.slice(0, 3)}], [${v.slice(3, 6)}], ${v[6]}, ${v[7]}]`; }).join(', ')}],\n`).join('')}];\n`);
}
// how wide and deep each drawn head is for its height, and where its own GNM head lies on it (src/geometry/aya/drawn.js)
async function places() {
  const out = []; for (const who of ['adult', 'femaleA', 'maleB']) { const p = await PEOPLE[who](), sk = p.skeleton, { m } = measuredBody(p.meshes, sk, (n) => boneNamed({ names: sk.names, parents: sk.parent }, n)), { frame: { at, right, up, forward }, place: { chin, tall, wide, ear, deep } } = headOf(m, (name, bone, a, b, r1, r2) => ({ name, bone, a, b, r1, r2 })).next().value, by = { femaleA: kept('female-a'), maleB: kept('male-b') }[who];
    const into = [[right, wide * tall, 0], [up, tall, chin], [forward, deep * tall, ear]].map(([w, s, o]) => [...w.map((v) => v / s), (w.reduce((q, v, e) => q + v * (p.to[e] - at[e]), 0) - o) / s]); out.push(`  ${who}: { wide: ${num(wide)}, deep: ${num(deep)}${by ? `, into: ${JSON.stringify(into.map((r) => r.map((v) => +v.toFixed(5))))}, by: ${JSON.stringify(by.map((v) => +v.toFixed(4)))}` : ''} },`); }
  writeFileSync('src/geometry/aya/drawn.js', `// SPDX-License-Identifier: Apache-2.0\n// The drawn heads of faces.js: how wide and deep each is for its height, and the GNM head it is of (GNM Head, Google LLC, Apache\n// 2.0), \`by\` its identity's coefficients and \`into\` the rows that lay GNM's points in heads from its chin. Made by\n// scripts/aya-faces.mjs --places.\nexport const DRAWN = {\n${out.join('\n')}\n};\n`);
}
// the average grown head's shapes as it grows old or was young (src/geometry/aya/faces.js): each end taken where the skin of MakeHuman's head goes there, its radii by how that spreads
async function ages() {
  const AGES = { grown: { young: 0.5 }, ten: { child: 0.5 }, old: { old: 0.5 }, child: { baby: 0.45, child: 0.05 } }, SEXES = { woman: { female: { young: 1 } }, man: { male: { young: 1 } } }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  // (knowing no ages while it is measured, or each run would measure it by the last one's)
  for (const [, , r] of FACES) Object.assign(r, { old: r.adult, ten: r.adult, child: r.adult, woman: r.adult, man: r.adult });
  // (measured on the grown one as any head is; the others by the same points of the mesh: its chin, its crown and what lies by its ears)
  const skins = {}; for (const [who, mix] of Object.entries(AGES)) skins[who] = await person({ female: mix, male: mix }); for (const [who, mix] of Object.entries(SEXES)) skins[who] = await person(mix); const sk = skins.grown.skeleton, { m } = measuredBody(skins.grown.meshes, sk, (n) => boneNamed({ names: sk.names, parents: sk.parent }, n)), { frame: { at, right, up, forward }, place } = headOf(m, (name, bone, a, b, r1, r2) => ({ name, bone, a, b, r1, r2 })).next().value;
  const plain = (who) => skins[who].meshes.flatMap(({ positions: P }) => Array.from({ length: P.length / 3 }, (_, i) => { const d = [P[3 * i] - at[0], P[3 * i + 1], P[3 * i + 2]]; return [dot(d, right), dot(d, up), dot(d, forward)]; })), G = plain('grown'), base = [dot([0, at[1], at[2]], up), dot([0, at[1], at[2]], forward)], heads = G.map(([x, y, z]) => [x / (place.tall * place.wide), (y - base[0] - place.chin) / place.tall, (z - base[1] - place.ear) / (place.tall * place.deep)]), best = (f) => heads.reduce((k, p, i) => (f(p) < f(heads[k]) ? i : k), 0), chinAt = best((p) => (Math.abs(p[0]) > 0.02 || Math.abs(p[1]) > 0.15 ? 9 : 0) + p[1] - p[2]), crownAt = best((p) => -p[1]), earAt = best((p) => Math.hypot(p[0] - 0.42, p[1] - 0.42, p[2]));
  const seen = {}; for (const who of Object.keys(skins)) { const S = plain(who), k = (S[crownAt][1] - S[chinAt][1]) / (G[crownAt][1] - G[chinAt][1]), tall = k * place.tall; seen[who] = S.map(([x, y, z]) => [x / (tall * place.wide), heads[chinAt][1] + (y - S[chinAt][1]) / tall, heads[earAt][2] + (z - S[earAt][2]) / (tall * place.deep)]); console.log(who, 'tall', tall.toFixed(3)); }
  const of = seen.grown.flatMap((p, i) => (p[1] > -0.12 && p[1] < 1.2 && Math.hypot(...p.map((v, e) => v - [0, 0.5, 0][e])) < 0.85 ? [i] : [])), picked = [of[0]], near = of.map((i) => Math.hypot(...seen.grown[i].map((v, e) => v - seen.grown[of[0]][e]))); while (picked.length < 420) { let k = 0; near.forEach((d, j) => { if (d > near[k]) k = j; }); picked.push(of[k]); of.forEach((i, j) => { near[j] = Math.min(near[j], Math.hypot(...seen.grown[i].map((v, e) => v - seen.grown[of[k]][e]))); }); }
  // (thin plates through the picked points: where any place about the head goes)
  function field(who) { const P = picked.map((i) => seen.grown[i]), n = P.length, m = n + 4, A = Array.from({ length: m }, () => new Float64Array(m + 3)); P.forEach((p, i) => { P.forEach((q, j) => { A[i][j] = i === j ? -0.01 : Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); }); [1, ...p].forEach((v, k) => { A[i][n + k] = A[n + k][i] = v; }); seen[who][picked[i]].forEach((v, e) => { A[i][m + e] = v - p[e]; }); }); for (let c = 0; c < m; c++) { let b = c; for (let k = c + 1; k < m; k++) if (Math.abs(A[k][c]) > Math.abs(A[b][c])) b = k; [A[c], A[b]] = [A[b], A[c]]; for (let k = 0; k < m; k++) if (k !== c && A[k][c]) { const f = A[k][c] / A[c][c]; for (let j = c; j < m + 3; j++) A[k][j] -= f * A[c][j]; } } const W = A.map((r, i) => [0, 1, 2].map((e) => r[m + e] / r[i])); return (p) => [0, 1, 2].map((e) => { let v = p[e] + W[n][e] + p[0] * W[n + 1][e] + p[1] * W[n + 2][e] + p[2] * W[n + 3][e]; for (let i = 0; i < n; i++) v += W[i][e] * Math.hypot(p[0] - P[i][0], p[1] - P[i][1], p[2] - P[i][2]); return v; }); }
  const out = {}; for (const who of ['ten', 'old', 'child', 'woman', 'man']) { const go = field(who), miss = of.map((i) => Math.hypot(...go(seen.grown[i]).map((v, e) => v - seen[who][i][e]))).sort((a, b) => a - b); console.log(who, 'the field misses the skin, in heads: half', miss[miss.length >> 1].toFixed(4), '95%', miss[Math.floor(0.95 * miss.length)].toFixed(4));
    out[who] = FACES.map(([name, , rows]) => { if (/Teeth|Tongue|Cavity|Ear Plate|Cornea/.test(name)) return null; const [a, b, r1, r2] = rows.adult, open = /Opening/.test(name), wider = (p, r) => { if (!r) return r; const c = go(p), dirs = open ? [[0, 1, 0], [0, -1, 0]] : [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], s = Math.max(Math.abs(r), 0.02); return r * dirs.reduce((q, d) => q + Math.hypot(...go(p.map((v, e) => v + s * d[e])).map((v, e) => v - c[e])) / s, 0) / dirs.length; }; const mid = open ? a.map((v, e) => (v + b[e]) / 2) : null, A = go(a), Bn = go(b); if (a[0] === 0) A[0] = 0; if (b[0] === 0) Bn[0] = 0; return [A, Bn, wider(mid ?? a, r1), wider(mid ?? b, r2)]; }); }
  const f = 'src/geometry/aya/faces.js', lines = readFileSync(f, 'utf8').split('\n'), row = '\\[\\[[^\\]]*\\], \\[[^\\]]*\\], [-\\d.e]+, [-\\d.e]+\\]';
  FACES.forEach(([name], i) => { if (!out.child[i]) return; const at = lines.findIndex((l) => l.trimStart().startsWith(`['${name}'`)); lines[at] = lines[at].replace(new RegExp(`(?:old: ${row}, ten: ${row}, )?child: ${row}(?:, woman: ${row}, man: ${row})?`), `old: ${text(out.old[i])}, ten: ${text(out.ten[i])}, child: ${text(out.child[i])}, woman: ${text(out.woman[i])}, man: ${text(out.man[i])}`); }); writeFileSync(f, lines.join('\n'));
}
if (args.includes('--places')) await places();
else if (args.includes('--ages')) await ages();
else if (args.includes('--one')) console.log(JSON.stringify(await drawn(option('one'))));
else if (args.includes('--people')) { const heads = []; await each(Array.from({ length: +option('people') }, (_, i) => 101 + i), 6, async (seed) => { const got = await apart(seed); if (got) heads.push(got.rows.map((row, i) => (KEPT.test(FACES[i][0]) ? [[0, 0, 0], [0, 0, 0], 0, 0] : row))); }); learned(heads); }
else {
  const f = 'src/geometry/aya/faces.js', lines = readFileSync(f, 'utf8').split('\n');
  await each((args.includes('--who') ? option('who') : 'adult,femaleA,maleB').split(','), 4, async (who) => {
    const got = await apart(who); if (!got) return; if (who === 'adult') lines[lines.findIndex((l) => l.startsWith('export const SOFT'))] = `export const SOFT = { ${SOFTS.map((n, i) => `${/ /.test(n) ? `'${n}'` : n}: ${num(SOFT[n] * got.soft[i])}`).join(', ')} };`;
    FACES.forEach(([name], i) => { if (KEPT.test(name)) return; const at = lines.findIndex((l) => l.trimStart().startsWith(`['${name}'`)); lines[at] = lines[at].replace(new RegExp(`${who}: \\[\\[[^\\]]*\\], \\[[^\\]]*\\], [-\\d.]+, [-\\d.]+\\]`), `${who}: ${text(got.rows[i])}`); });
    writeFileSync(`data/cache/aya/drawn-${who}.json`, JSON.stringify(got));
  });
  writeFileSync(f, lines.join('\n'));
}
