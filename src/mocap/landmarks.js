// The rig's landmarks: corners of whatever surrounds the person (features.js) that two calibrated cameras agree on, in
// descriptor and in where they lie, placed in 3D and kept once they stay put over several looks. No shape is assumed
// of the space; anything that moves (a screen, a pet, leaves) stops agreeing and is dropped. Each look, every camera's
// corners are matched to them: how far the camera misses them tells whether it moved, and a camera set aside is
// placed again from them, needing no person and no sheet.
import { matches } from './features.js';
import { triangulate, projected, fromCentre, inPicture } from './triangulate.js';
import { sampson } from './relocate.js';

// (picture heights two cameras' views of a corner may miss its ray pair, and a landmark its corner, by; looks a
// landmark must be found in to be kept, and may be missed in a row before it is dropped; the most kept; m within which
// a new corner is one already kept)
const AGREE = 0.006, HELD = 3, LOST = 4, MOST = 800, SAME = 0.03;

// A rig's landmarks from kept text (none for none): each { X, bits, found (looks it was found in), lost (missed in a row) }
export const landmarksFrom = (kept) => (kept ?? []).map(({ X, d }) => ({ X, bits: Uint32Array.from(atob(d).match(/.{4}/gs).map((s) => s.charCodeAt(0) | s.charCodeAt(1) << 8 | s.charCodeAt(2) << 16 | s.charCodeAt(3) << 24)), found: HELD, lost: 0 }));
// the landmarks kept (those held) as text
export const landmarksText = (marks) => marks.filter((m) => m.found >= HELD).map((m) => ({ X: m.X.map((v) => +v.toFixed(4)), d: btoa(String.fromCharCode(...new Uint8Array(m.bits.buffer))) }));
export const held = (m) => m.found >= HELD;

// Each camera's corners matched to the landmarks (`views`: each { id, cam, features }): { id: [{ mark, at, miss }] },
// miss the picture heights the camera misses the landmark by (Infinity behind it)
export function sightings(marks, views) {
  const out = {};
  for (const { id, cam, features } of views) {
    const ms = matches(features.map((f) => f.bits), marks.map((m) => m.bits));
    out[id] = ms.map(([i, j]) => { const p = projected(cam, marks[j].X), o = fromCentre(cam, features[i].at); return { mark: marks[j], at: features[i].at, miss: p ? Math.hypot(p[0] - o[0], p[1] - o[1]) : Infinity }; });
  }
  return out;
}

// The landmarks after a look by cameras standing still (`views`, aside ones left out), and what each saw
// (sightings): those found where they lie are held; those a camera should see and doesn't, in a row, dropped; new
// corners two cameras agree on, added
export function looked(marks, views) {
  const seen = sightings(marks, views), now = new Set();
  for (const list of Object.values(seen)) for (const s of list) if (s.miss < AGREE) now.add(s.mark);
  for (const m of marks) {
    if (now.has(m)) { m.found++; m.lost = 0; continue; }
    const expected = views.some(({ cam }) => { const p = projected(cam, m.X); return p && inPicture([p[0] / cam.aspect + 0.5, p[1] + 0.5]); });
    if (expected) m.lost++;
  }
  const kept = marks.filter((m) => m.lost < LOST);
  // (new: corners not matched already, mutual between two cameras, on each other's ray, in front of both)
  const used = new Map(views.map((v) => [v.id, new Set(seen[v.id].filter((s) => s.miss < AGREE).map((s) => s.at))]));
  for (let a = 0; a < views.length; a++) for (let b = a + 1; b < views.length; b++) {
    const A = views[a], B = views[b], fa = A.features.filter((f) => !used.get(A.id).has(f.at)), fb = B.features.filter((f) => !used.get(B.id).has(f.at));
    const ab = matches(fa.map((f) => f.bits), fb.map((f) => f.bits)), ba = new Map(matches(fb.map((f) => f.bits), fa.map((f) => f.bits)));
    for (const [i, j] of ab) {
      if (ba.get(j) !== i || Math.abs(sampson(A.cam, fa[i].at, B.cam, fb[j].at) * B.cam.f) > AGREE) continue;
      const r = triangulate([{ cam: A.cam, at: fa[i].at, w: 1 }, { cam: B.cam, at: fb[j].at, w: 1 }], AGREE);
      if (!r) continue;
      // (one already where it lies is the same corner, read afresh)
      const same = kept.find((m) => Math.hypot(...m.X.map((v, k) => v - r.X[k])) < SAME);
      if (same) { same.bits = fa[i].bits; continue; }
      kept.push({ X: r.X, bits: fa[i].bits, found: 1, lost: 0 });
    }
  }
  return { marks: kept.sort((x, y) => y.found - x.found).slice(0, MOST), seen };
}
