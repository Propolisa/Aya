// People of MakeHuman's base mesh (CC0, github.com/makehumancommunity/makehuman) as skinned characters { meshes, skeleton },
// from its own files, fetched once: a mix of ages by sex, as { female: { young: 1 } }; each age a mean of its peoples
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const CACHE = 'data/cache/makehuman/', FROM = 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/', PEOPLES = ['caucasian', 'african', 'asian'];
async function file(path) {
  const at = CACHE + path.split('/').at(-1);
  if (!existsSync(at)) { const r = await fetch(FROM + path); if (!r.ok) throw new Error(`${path}: ${r.status}`); mkdirSync(CACHE, { recursive: true }); writeFileSync(at, await r.text()); }
  return readFileSync(at, 'utf8');
}
const FINGERS = { 1: 'Thumb', 2: 'Index', 3: 'Middle', 4: 'Ring', 5: 'Pinky' };
// Mixamo's bones, each the MakeHuman bone it starts at, the bones it takes the skin of and its parent
const BONES = [['Hips', 'pelvis.L', /^(root|pelvis|spine05)/, null], ['Spine', 'spine04', /^spine04/, 'Hips'], ['Spine1', 'spine03', /^spine03/, 'Spine'], ['Spine2', 'spine02', /^(spine0[12]|breast)/, 'Spine1'], ['Neck', 'neck01', /^neck/, 'Spine2'], ['Head', 'head', /^head/, 'Neck'],
  ...['Left', 'Right'].flatMap((s) => { const e = `.${s[0]}`, on = (x) => new RegExp(`^(${x}).*\\.${s[0]}$`); return [
    [`${s}Shoulder`, `clavicle${e}`, on('clavicle|shoulder'), 'Spine2'], [`${s}Arm`, `upperarm01${e}`, on('upperarm'), `${s}Shoulder`], [`${s}ForeArm`, `lowerarm01${e}`, on('lowerarm'), `${s}Arm`], [`${s}Hand`, `wrist${e}`, on('wrist|metacarpal'), `${s}ForeArm`],
    ...Object.entries(FINGERS).flatMap(([k, f]) => [1, 2, 3].map((j) => [`${s}Hand${f}${j}`, `finger${k}-${j}${e}`, on(`finger${k}-${j}`), j === 1 ? `${s}Hand` : `${s}Hand${f}${j - 1}`])),
    [`${s}UpLeg`, `upperleg01${e}`, on('upperleg'), 'Hips'], [`${s}Leg`, `lowerleg01${e}`, on('lowerleg'), `${s}UpLeg`], [`${s}Foot`, `foot${e}`, on('foot'), `${s}Leg`], [`${s}ToeBase`, `toe1-1${e}`, on('toe'), `${s}Foot`]]; })];
const NAMES = BONES.map(([n]) => n);

export async function person(mix) {
  const V = [], F = [], eyes = []; let part = '';
  for (const l of (await file('3dobjs/base.obj')).split('\n')) { const w = l.trim().split(/\s+/); if (w[0] === 'v') V.push(w.slice(1, 4).map(Number)); else if (w[0] === 'g') part = w[1]; else if (w[0] === 'f' && /^(body|helper-[lr]-eye)$/.test(part)) { const f = w.slice(1).map((x) => parseInt(x) - 1); for (let i = 2; i < f.length; i++) (part === 'body' ? F : eyes).push(f[0], f[i - 1], f[i]); } }
  for (const [sex, ages] of Object.entries(mix)) for (const [age, share] of Object.entries(ages)) for (const [target, by] of [...PEOPLES.map((p) => [`${p}-${sex}-${age}`, share / PEOPLES.length]), [`universal-${sex}-${age}-averagemuscle-averageweight`, share]]) for (const l of (await file(`targets/macrodetails/${target}.target`)).split('\n')) if (/^\d/.test(l)) { const [v, ...d] = l.trim().split(/\s+/).map(Number); d.forEach((x, e) => (V[v][e] += by * x)); }
  const rig = JSON.parse(await file('rigs/default.mhskel')), skin = JSON.parse(await file('rigs/default_weights.mhw')).weights, floor = Math.min(...F.map((v) => V[v][1])), metres = (p) => [p[0] / 10, (p[1] - floor) / 10, p[2] / 10];
  const mean = (ps) => [0, 1, 2].map((e) => ps.reduce((s, p) => s + p[e], 0) / ps.length), start = (b) => mean(rig.joints[rig.bones[b].head].map((v) => V[v])), weights = V.map(() => new Map());
  for (const [b, on] of Object.entries(skin)) { const j = NAMES.indexOf(BONES.find(([, , takes]) => takes.test(b))?.[0] ?? 'Head'); for (const [v, w] of on) weights[v].set(j, (weights[v].get(j) ?? 0) + w); }
  const mesh = (name, faces) => { const used = [...new Set(faces)].sort((a, b) => a - b), at = new Map(used.map((v, i) => [v, i]));
  const positions = used.flatMap((v) => metres(V[v])), indices = faces.map((v) => at.get(v)), normals = new Array(positions.length).fill(0), joints = [], shares = [];
  for (let t = 0; t < indices.length; t += 3) { const c = indices.slice(t, t + 3), [a, b, d] = c.map((v) => positions.slice(3 * v, 3 * v + 3)), u = b.map((v, e) => v - a[e]), w = d.map((v, e) => v - a[e]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; for (const v of c) n.forEach((x, e) => (normals[3 * v + e] += x)); }
  for (let v = 0; v < normals.length; v += 3) { const l = Math.hypot(normals[v], normals[v + 1], normals[v + 2]) || 1; for (let e = 0; e < 3; e++) normals[v + e] /= l; }
  for (const v of used) { const top = [...weights[v]].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((s, [, w]) => s + w, 0) || 1; for (let q = 0; q < 4; q++) { joints.push(top[q]?.[0] ?? 0); shares.push((top[q]?.[1] ?? 0) / sum); } }
  return { name, positions, normals, joints, weights: shares, indices }; };
  return { meshes: [mesh('Body', F), mesh('Eyes', eyes)], skeleton: { names: NAMES.map((n) => `mixamorig:${n}`), parent: BONES.map(([, , , p]) => NAMES.indexOf(p)), at: BONES.map(([n, b]) => metres(n === 'Hips' ? mean([start('upperleg01.L'), start('upperleg01.R')]) : start(b))) } };
}
