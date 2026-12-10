// Calibrated cameras watched for moves, one at a time. Each camera's view of the room (scene.js) is kept with the rig and
// compared every look, and each is checked against the others on the person's joints; one whose room slid or that no
// longer agrees is set aside, the others placing the person meanwhile. Once still it is placed again afresh
// (relocate.js) from the marker sheets it sees and the joints the other cameras place, wherever it was put, and kept
// once its place is surely known across the space the person moves in.
import { reactive } from 'vue';
import { matchOf, sceneFrom, sceneText, detailed } from './scene.js';
import { placedAfresh, pairedFit, sampson, turnedBy } from './relocate.js';
import { triangulate, seesJoint, projected, fromCentre } from './triangulate.js';

// (matches: under MOVED the room has moved in a camera's picture, a still camera's views match over STILL, and a moved
// one shows the same room again at BACK; looks a move must last; the joints kept, and the least a camera's agreement
// is judged on; the least a placing's miss and uncertainty may come to (picture heights), and how many times the
// joints' own disagreement they may come to; s a "placed again" note shows)
const MOVED = 0.55, STILL = 0.9, BACK = 0.8, LASTS = 2, PAIRS = 400, JUDGED = 40, FITS = 0.015, NOISY = 3, NOTED = 4;
// (the least landmarks a round's miss is judged on; rounds a camera's usual miss is learnt over; the least that miss may be)
const MARKS = 12, HELD_ROUNDS = 3, MARK_FLOOR = 0.006;
// (the joints a placing reads: sharp points on the body)
const JOINTS = [0, 2, 5, 7, 8, 13, 14, 15, 16, 25, 26, 27, 28];

// each camera's state by id: { state: moved (moving still), placing, placed (just now), or out (left out until the
// cameras are calibrated again), label, at (ms it began) }
export const moves = reactive({});
const watched = new Map(), watch = (id, cam) => watched.get(id) ?? watched.set(id, { ref: cam?.scene ? sceneFrom(cam.scene) : null, count: 0, last: null, pairs: [], misses: [], usual: [], noise: [], volume: [], twos: [], twoNoise: [], marked: [] }).get(id);
const median = (values) => (values.length ? [...values].sort((a, b) => a - b)[values.length >> 1] : 0);
// whether a camera no longer agrees with the others on the joints: missing them past NOISY times what it usually does
// (the pose model's error and the cameras' clocks are in that), and most of all the cameras, as a moved one throws every
// other's check off too, but its own most
const missNow = (w) => median(w.misses.slice(-JUDGED));
const disagreeing = (w) => w.misses.length >= JUDGED && w.usual.length >= HELD_ROUNDS && missNow(w) > Math.max(FITS, NOISY * median(w.usual));
function disagrees(w) {
  const off = disagreeing(w) && [...watched.values()].every((o) => o === w || !disagreeing(o) || missNow(o) <= missNow(w));
  if (!off && w.misses.length >= JUDGED) keepLast(w.usual, missNow(w), 20);
  return off;
}
// whether a still camera misses the landmarks it sighted (MARKS or more) past NOISY times what it did while still; each
// round's median kept as what it does
function missesMarks(w, marks) {
  if (!(marks?.length >= MARKS)) return false;
  const now = median(marks.map((s) => s.miss)), usual = w.marked.length >= HELD_ROUNDS ? median(w.marked) : null;
  const off = usual != null && now > Math.max(MARK_FLOOR, NOISY * usual);
  if (!off) keepLast(w.marked, now, 20);
  return off;
}
// the most a placing, or a camera's agreement with the others, may miss by: FITS, or NOISY times the joints' own disagreement
const allowed = (w) => Math.max(FITS, NOISY * median(w.noise));

// A camera's look at its room (`scene`, null for no picture) with the rig's camera `cam` (null: none calibrated):
// `keep(text)` keeps a first view of its room with the rig; `place(cam)` puts it in the rig placed again; `sheets` the
// known sheets it sees, each { corners in the rig, at: in the picture }; `marks` the landmarks it sighted this round
// (landmarks.js), each { mark, at, miss }, if any. A camera has moved when its room slid in its picture, it misses the
// landmarks past what it did when still, or it no longer agrees with the other cameras on the person; it is placed
// again once still.
export function looked(id, label, scene, cam, { keep, place, sheets = [], marks, now = Date.now() }) {
  if (!scene || !cam) return;
  const w = watch(id, cam);
  // (a view too plain to tell a move by, such as a bare wall, is never kept to judge by; one with detail is, once seen)
  if ((!w.ref || !detailed(w.ref)) && detailed(scene)) { w.ref = scene; keep(sceneText(scene)); return; }
  const m = moves[id], last = w.last, plain = !w.ref || !detailed(w.ref); w.last = scene;
  if (m?.state === 'out') return;
  if (m?.state === 'placed' && now - m.at > NOTED * 1000) delete moves[id];
  if (!m || m.state === 'placed') {
    // (each sign counted over its own looks, as landmarks come every few)
    // (a picture with no detail, covered or dark, is a camera that cannot see now, not one that moved)
    const slid = !plain && slidFrom(w.ref, scene), apart = disagrees(w);
    w.count = slid || apart ? w.count + 1 : 0;
    if (marks?.length >= MARKS) w.offCount = missesMarks(w, marks) ? (w.offCount ?? 0) + 1 : 0;
    if (Math.max(w.count, w.offCount ?? 0) >= LASTS && !Object.values(moves).some(busy)) { moves[id] = { state: 'moved', label, at: now }; Object.assign(w, { pairs: [], twos: [], sighted: null, from: null }); judgeAfresh(); }
    return;
  }
  const still = plain || !detailed(scene) || (last && settled(last, scene));
  if (m.state === 'moved') {
    if (!still) return;
    w.from = plain ? null : turnedBack(cam, w.ref, scene);
    Object.assign(moves[id], { state: 'placing', at: now, back: !!w.from });
    return;
  }
  if (!still) { Object.assign(moves[id], { state: 'moved', at: now }); w.pairs = []; w.twos = []; return; }
  if (marks?.length) w.sighted = marks.map((s) => ({ X: s.mark.X, at: s.at }));
  const placed = placingOf(cam, { sheets, pairs: [...w.pairs, ...(w.sighted ?? [])], twos: w.twos, from: w.from, noise: w.noise, twoNoise: w.twoNoise, volume: w.volume });
  if (placed) done(id, w, placed, scene, place, now);
}
// A view of the room's: whether `scene` shows it slid from `ref`; whether two views in a row show it settled; the camera
// turned back by the slide where it shows the same room (null where it does not)
export const slidFrom = (ref, scene) => detailed(scene) && matchOf(ref, scene, { search: false }).still < MOVED;
export const settled = (a, b) => matchOf(a, b, { search: false }).still >= STILL;
export function turnedBack(cam, ref, scene) { const back = matchOf(ref, scene); return back.best >= BACK ? turnedBy(cam, back.shift) : null; }
// The camera placed again (null for not yet), afresh from the sheets it sees and the joint `pairs` other cameras place
// (`noise` their disagreement on them), kept once surely known across the person's `volume`; else, with one other
// camera for the person (`twos`, `twoNoise` how well the two agreed before), fitted to the joints both see, all but its
// distance from the other, which two cameras cannot tell and is kept as it was. `from`: where it is turned back to.
export function placingOf(cam, { sheets = [], pairs = [], twos = [], from = null, noise = [], twoNoise = [], volume = [] }) {
  const limit = Math.max(FITS, NOISY * median(noise));
  const fit = placedAfresh(cam, { sheets, pairs, starts: [from, cam].filter(Boolean), volume: volume.length ? volume : undefined });
  if (fit && fit.miss < limit && fit.spread < limit) return fit.cam;
  const paired = !sheets.length && pairedFit(from ?? cam, twos);
  return paired && paired.miss < Math.max(FITS / 5, NOISY * median(twoNoise)) ? paired.cam : null;
}
function done(id, w, cam, scene, place, now) {
  if (scene && detailed(scene)) w.ref = scene;
  Object.assign(w, { pairs: [], twos: [], sighted: null, marked: [], count: 0, offCount: 0 }); judgeAfresh();
  place({ ...cam, scene: w.ref ? sceneText(w.ref) : cam.scene });
  Object.assign(moves[id], { state: 'placed', at: now });
}

// whether a camera is being placed again (one left out is not)
const busy = (o) => o.state === 'moved' || o.state === 'placing';
// whether a camera is set aside while it moves or is placed again, or left out
export const aside = (id) => !!moves[id] && moves[id].state !== 'placed';

// A moment the cameras saw (`samples`, the rig's cameras `cams` and their ids, aside ones included): each joint two or
// more other cameras place, as each camera sees it. A camera being placed again gathers the pairs; the others are
// judged on how far they miss it, beside how far those cameras disagree on it.
export function seen(ids, samples, cams) {
  for (const j of JOINTS) {
    const views = samples.flatMap((s, n) => (cams[n] && s?.body && seesJoint(s.body, j) ? [{ n, cam: cams[n], at: s.body.image[j], w: s.body.seen[j] }] : []));
    for (const v of views) {
      const others = views.filter((o) => o !== v && !aside(ids[o.n]));
      if (others.length === 1) {
        const w = watch(ids[v.n], cams[v.n]);
        if (moves[ids[v.n]]?.state === 'placing') keepLast(w.twos, { other: others[0], at: v.at }, PAIRS);
        else if (!aside(ids[v.n])) keepLast(w.twoNoise, Math.abs(sampson(others[0].cam, others[0].at, v.cam, v.at) * v.cam.f), PAIRS);
      }
      if (others.length < 2) continue;
      const r = triangulate(others); if (!r) continue;
      const w = watch(ids[v.n], cams[v.n]);
      keepLast(w.noise, r.error, PAIRS); keepLast(w.volume, r.X, PAIRS);
      if (moves[ids[v.n]]?.state === 'placing') keepLast(w.pairs, { X: r.X, at: v.at }, PAIRS);
      else if (!aside(ids[v.n])) { const p = projected(v.cam, r.X), o = fromCentre(v.cam, v.at); if (p) keepLast(w.misses, Math.hypot(p[0] - o[0], p[1] - o[1]), PAIRS); }
    }
  }
}
// (every camera's agreement judged afresh once the rig changes, as what it was judged against has)
const judgeAfresh = () => { for (const o of watched.values()) o.misses = []; };
const keepLast = (list, item, most) => { list.push(item); if (list.length > most) list.splice(0, list.length - most); };

// The rig's sheets (`places`, each { id, corners }) with any sheet two placed cameras see (`seen` by camera id, each
// { id, corners in the picture }; `cams` the rig's cameras) placed: one new to the rig added, one moved past SHIFTED (m)
// placed again; null when none changed
const SHIFTED = 0.03;
export function sheetsPlaced(places, seen, cams) {
  const ids = new Set(Object.values(seen).flat().map((m) => m.id)), now = [...places];
  let changed = false;
  for (const sheet of ids) {
    const views = cams.filter((c) => !aside(c.id)).flatMap((cam) => { const m = seen[cam.id]?.find((o) => o.id === sheet); return m ? [{ cam, corners: m.corners }] : []; });
    if (views.length < 2) continue;
    const corners = [0, 1, 2, 3].map((c) => triangulate(views.map((v) => ({ cam: v.cam, at: v.corners[c], w: 1 })))?.X);
    if (corners.some((X) => !X)) continue;
    const k = now.findIndex((p) => p.id === sheet), shift = k < 0 ? Infinity : Math.max(...corners.map((X, c) => Math.hypot(...X.map((v, i) => v - now[k].corners[c][i]))));
    if (shift < SHIFTED) continue;
    const place = { id: sheet, corners: corners.map((X) => X.map((v) => +v.toFixed(4))) };
    if (k < 0) now.push(place); else now[k] = place;
    changed = true;
  }
  return changed ? now : null;
}

// a camera being placed again left out, until the cameras are calibrated again
export const leaveOut = (id) => { if (moves[id]) Object.assign(moves[id], { state: 'out', at: Date.now() }); };
// every camera watched afresh, as a new calibration places them all
export function watchAfresh() { for (const id of Object.keys(moves)) delete moves[id]; watched.clear(); }

// what to tell the person about a camera that moved: { title, detail, tone, camera }; null for none
export function moveGuide(cameras) {
  const [id, m] = Object.entries(moves).find(([, o]) => busy(o)) ?? Object.entries(moves).find(([, o]) => o.state === 'placed') ?? [];
  if (!m) return null;
  // (titled by the camera's name, and as its own device shows it, `yours`)
  const told = (title, detail, tone) => ({ title: title(m.label), yours: title('this camera').replace(/^t/, 'T'), detail, tone, camera: id });
  if (m.state === 'placed') return told((n) => `${n} is placed again`, 'Capture goes on with every camera.', 'good');
  if (m.state === 'moved') return told((n) => `${n} moved`, 'Hold it still, or put it back where it was. The other cameras carry on meanwhile.', 'warn');
  const detail = cameras >= 3 ? `${m.back ? 'It shows the same room. ' : ''}Walk where it and two other cameras see you, or show it a marker sheet.`
    : m.back ? 'It shows the same room. Walk where both cameras see you, or show it a marker sheet.' : 'Put it back where it was, show it a marker sheet, or calibrate again.';
  return told((n) => `Placing ${n} again`, detail, 'busy');
}
