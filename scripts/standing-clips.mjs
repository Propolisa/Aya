// The Clips Aya's people stand in (src/clips/built-in.json), from recorded people standing: aya/idle, a man of 100STYLE
// at ease who changes from leg to leg, and aya/idle-upright, a woman of ACCAD. Each is one take's mean posture with calm
// stretches of life about it, joined into a loop, its feet held flat where they stand.
// Usage, with both sets in data/mocap: node --import ./scripts/node-vite.mjs scripts/standing-clips.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import '../src/training/pipeline/page.mjs';
import { readClip } from '../src/corpus/clip.js';
import { targetSkeleton } from '../src/corpus/retarget.js';
import { qmul, qconj, qexp, qlog, qrot } from '../src/corpus/analysis.js';
import { ClipBody } from '../src/clips/clip.js';
import { smoothed } from '../src/clips/reduce.js';

const FILE = 'src/clips/built-in.json', FPS = 30, SIDES = ['Left', 'Right'], UPPER = /Chest|Neck|Head|Collar|Shoulder|Elbow|Wrist/;
// (a toe's height planted, m, as methods/ground.js has it; how far of its length a leg stretches at most, short of straight,
// where a millimetre of the hips would throw the knee by centimetres, and over how many m of height one leg takes over from the other;
// the hands' m/s under which a stretch is calm; what the takes shake faster
// than is left out, Hz, and the frames a second kept)
const TOE = 0.02, STRETCH = 0.9988, CORNER = 0.003, CALM = 0.14, SHAKE = 4, KEPT = 15;

const skeleton = await targetSkeleton(), names = skeleton.names, bone = (n) => names.indexOf(n);
const add = (a, b, k = 1) => a.map((v, e) => v + k * b[e]), sub = (a, b) => add(a, b, -1), dot = (a, b) => a.reduce((s, v, e) => s + v * b[e], 0), len = (a) => Math.hypot(...a);
const unit = (a) => a.map((v) => v / (len(a) || 1)), average = (list) => list.reduce((s, v) => add(s, v, 1 / list.length), list[0].map(() => 0));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], about = (yaw) => [Math.cos(yaw / 2), 0, Math.sin(yaw / 2), 0];
// (the shortest turn from one direction to another)
const arc = (from, to) => { const u = unit(from), v = unit(to); return unit([1 + dot(u, v), ...cross(u, v)]); };
const yawOf = (v) => Math.atan2(v[0], v[2]);

// a frame ({ root, q }) in the world: each bone's place and turn
function world({ root, q }) {
  const at = [], turn = [];
  names.forEach((_, b) => { const p = skeleton.parents[b]; turn[b] = p < 0 ? q[b] : qmul(turn[p], q[b]); at[b] = p < 0 ? root : add(at[p], qrot(turn[p], skeleton.offsets[b])); });
  return { at, turn };
}
// a stretch of a take, `from` to `to` s, faced ahead with its feet about the origin
async function stretch(set, name, from, to) {
  const read = await readClip({ set, file: `${name}.bvh`, name, key: `${set}/${name}` });
  const frames = (read.frames ?? read).slice(Math.round(from * FPS), Math.round(to * FPS)).map((f) => ({ root: [...f.root], q: names.map((_, b) => [...f.q[b]]) }));
  const { at } = world(frames[frames.length >> 1]), hips = sub(at[bone('LeftHip')], at[bone('RightHip')]), turn = about(Math.atan2(hips[2], hips[0]));
  const [x, , z] = average(SIDES.map((s) => at[bone(`${s}Ankle`)])), toes = frames.map((f) => { const w = world(f); return Math.min(...SIDES.map((s) => w.at[bone(`${s}Toe`)][1])); }).sort((a, b) => a - b);
  return frames.map(({ root, q }) => ({ root: add(qrot(turn, sub(root, [x, 0, z])), [0, TOE - toes[toes.length >> 1], 0]), q: q.map((v, b) => (b ? v : qmul(turn, v))) }));
}
// (its longest run with the hands calm, without its ends)
function calm(frames) {
  const w = frames.map(world), hands = SIDES.map((s) => bone(`${s}Wrist`)); let start = 0, best = [0, 0];
  w.forEach((a, i) => { const b = w[Math.min(w.length - 1, i + 3)]; if (Math.max(...hands.map((h) => len(sub(b.at[h], a.at[h])))) * FPS / 3 >= CALM) start = i + 1; else if (i - start > best[1] - best[0]) best = [start, i]; });
  return frames.slice(best[0] + 8, best[1] - 8);
}

const meanTurn = (list) => { let m = list[0]; for (let k = 0; k < 4; k++) m = unit(qmul(m, qexp(average(list.map((q) => qlog(qmul(qconj(m), q))))))); return m; };
const postureOf = (frames) => ({ root: average(frames.map((f) => f.root)), q: names.map((_, b) => meanTurn(frames.map((f) => f.q[b]))) });
// what a body does about a posture, as { root, turns }, and a posture doing it
const lifeOf = (frames, posture = postureOf(frames)) => frames.map((f) => ({ root: sub(f.root, posture.root), turns: f.q.map((q, b) => qlog(qmul(qconj(posture.q[b]), q))) }));
const living = (posture, life) => life.map((f) => ({ root: add(posture.root, f.root), q: posture.q.map((q, b) => unit(qmul(q, qexp(f.turns[b])))) }));
// lives one after another, each eased into the next over `tie` s, the last into the first
function joined(lives, tie) {
  const T = Math.round(tie * FPS), ease = (u) => u * u * u * (u * (6 * u - 15) + 10), mix = (a, b, u) => add(a, sub(b, a), u);
  return lives.flatMap((life, k) => {
    const next = lives[(k + 1) % lives.length], u = (i) => ease((i + 1) / (T + 1));
    return [...life.slice(T, -T), ...life.slice(-T).map((a, i) => ({ root: mix(a.root, next[i].root, u(i)), turns: a.turns.map((t, b) => mix(t, next[i].turns[b], u(i))) }))];
  });
}
// how far a body leans ahead from its ankles to its hips, and a stretch stood up about its ankles by such an angle
const middle = (w, joint) => average(SIDES.map((s) => w.at[bone(s + joint)]));
const leanOf = (posture) => { const w = world(posture), [, y, z] = sub(middle(w, 'Hip'), middle(w, 'Ankle')); return Math.atan2(z, y); };
function stoodUp(frames, by) {
  const turn = [Math.cos(by / 2), -Math.sin(by / 2), 0, 0];
  return frames.map((f) => { const pivot = middle(world(f), 'Ankle'); return { root: add(pivot, qrot(turn, sub(f.root, pivot))), q: f.q.map((q, b) => (b ? q : qmul(turn, q))) }; });
}
// feet that stand held where they are on the whole, flat and turned out as the person has them, the hips as high as both
// legs reach them, the knees answering over the toes
function planted(frames) {
  const w = frames.map(world);
  const feet = SIDES.map((s) => {
    const [hip, knee, ankle, toe] = ['Hip', 'Knee', 'Ankle', 'Toe'].map((n) => bone(s + n)), along = skeleton.offsets[toe], [x, , z] = average(w.map((p) => p.at[ankle]));
    return { hip, knee, ankle, toe, at: [x, TOE - along[1], z], turn: about(yawOf(qrot(meanTurn(w.map((p) => p.turn[ankle])), along)) - yawOf(along)) };
  });
  // (how high each leg reaches the hips, and the lower of the two, going over from one to the other without a corner)
  const height = w.map(({ at }) => {
    const [l, r] = feet.map(({ hip, knee, ankle, at: goal }) => {
      const [x, y, z] = sub(goal, at[hip]), reach = STRETCH * (len(sub(at[knee], at[hip])) + len(sub(at[ankle], at[knee])));
      return y + Math.sqrt(reach * reach - x * x - z * z);
    });
    return (l + r - Math.hypot(l - r, CORNER)) / 2;
  });
  return frames.map((f, i) => {
    const q = [...f.q], { turn } = w[i], at = w[i].at.map((v) => add(v, [0, height[i], 0]));
    for (const { hip, knee, ankle, toe, at: goal, turn: flat } of feet) {
      const thigh = sub(at[knee], at[hip]), shin = sub(at[ankle], at[knee]), [a, b] = [len(thigh), len(shin)], way = unit(sub(goal, at[hip])), reach = len(sub(goal, at[hip]));
      const along = (a * a - b * b + reach * reach) / (2 * reach), toes = qrot(flat, [0, 0, 1]), pole = unit(add(toes, way, -dot(toes, way))), bent = add(way.map((v) => v * along), pole, Math.sqrt(Math.max(0, a * a - along * along)));
      const upper = qmul(arc(thigh, bent), turn[hip]), lower = qmul(arc(shin, add(way.map((v) => v * reach), bent, -1)), turn[knee]);
      q[hip] = unit(qmul(qconj(turn[skeleton.parents[hip]]), upper)); q[knee] = unit(qmul(qconj(upper), lower)); q[ankle] = unit(qmul(qconj(lower), flat)); q[toe] = [1, 0, 0, 0];
    }
    return { root: at[0], q };
  });
}

// him: how he stands in Rushed, stood up and his arms hanging as in Neutral (there he is about to leave, his head 23 cm
// before his ankles and his arms held off), and alive as in two quiet takes and one in which he changes legs: of that one only his hips'
// way to the side, as he bows and fidgets in it, the rest a quiet take's
const at100 = (name, from, to) => stretch('100style', `${name}_ID`, from, to);
const [rushed, neutral, start] = [calm(await at100('Rushed', 7.9, 25.4)), calm(await at100('Neutral', 4.6, 28.5)), calm(await at100('StartStop', 8.4, 25))].map((frames) => ({ posture: postureOf(frames), life: lifeOf(frames) }));
const change = lifeOf(await at100('CrowdAvoidance', 7.4, 21.2)), quiet = joined([start.life], 2.5);
const shift = change.map((f, i) => {
  const still = quiet[i % quiet.length];
  return { root: [f.root[0], f.root[1], still.root[2]], turns: f.turns.map((t, b) => (UPPER.test(names[b]) ? still.turns[b] : b ? t : [still.turns[b][0], t[1], t[2]])) };
});
const relaxed = { ...rushed.posture, q: rushed.posture.q.map((q, b) => (/Shoulder|Elbow|Wrist/.test(names[b]) ? neutral.posture.q[b] : q)) };
const him = stoodUp(living(relaxed, joined([neutral.life, shift, start.life.slice(0, 7 * FPS)], 2.5)), leanOf(rushed.posture) - leanOf(neutral.posture));
// her: three upright stretches, all told from the first one's posture, so her weight goes where she has it
const takes = await Promise.all([['Female1_D3_ConversationGestures', 6.5, 13.4], ['Female1_D3_ConversationGestures', 43.1, 49.5], ['Female1_D2_Wait', 33.3, 38.5]].map((t) => stretch('accad', ...t)));
const hers = postureOf(takes[0]), her = living(hers, joined(takes.map((t) => lifeOf(t, hers)), 2));

// a loop's frames as a Clip keeps them: smoothed across its seam, every other one kept, the first again at its end
function looped(frames) {
  const n = frames.length - frames.length % 2, row = (i) => { const f = frames[(i + n) % n]; return [...f.root, ...f.q.flat()]; }, size = row(0).length;
  const { values } = smoothed('body', { fps: FPS, parts: ['root', ...names], values: Array.from({ length: 3 * n }, (_, i) => row(i % n)).flat() }, SHAKE);
  const kept = Array.from({ length: n / 2 }, (_, i) => Array.from(values.slice((n + 2 * i) * size, (n + 2 * i + 1) * size), (v) => +v.toFixed(4)));
  return { fps: KEPT, parts: ['root', ...names], values: [...kept, kept[0]].flat() };
}

const built = JSON.parse(readFileSync(FILE, 'utf8'));
for (const [key, tag, frames] of [['aya/idle', 'relaxed', planted(him)], ['aya/idle-upright', 'upright', planted(her)]]) {
  built[key] = ClipBody.parse({ data: { body: looped(frames) }, tags: ['idle', 'standing', tag] });
  console.log(`${key}: ${(frames.length / FPS).toFixed(1)} s`);
}
writeFileSync(FILE, `${JSON.stringify(built)}\n`);
