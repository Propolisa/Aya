// Labels for the ranking of what to play next (motion/rank.js): what really comes of a moment of a track, played from a body as
// it is toward what is asked, as its medium works it out (motion/tracks.js trial). Characters are driven at random, every way
// and speed, turning sharply and gently, rolling, stopping, with plans and poses ahead; as one nears the end of a track, many
// are tried from there: the likeliest by the hand-made fit, those the model's own ranking (if it has one) would play, and others
// entered anywhere. Nothing is labelled by hand.
//
// Writes <out>.<seed>.bin, float32: how many numbers a situation has, tries a situation and moments a track; then a row a
// situation: its numbers, then for each try its cycle, the moment it was entered at and its score.
// Usage: node src/training/rank/label.mjs <project> <character> <out> <seed> <situations>
import { writeFileSync } from 'node:fs';
import { readProject, projectRoot } from '../../../server/blocks.js';
import { setupOf } from '../../../scripts/recordings.mjs';
import { tracksOfSetup } from './tracks-for.mjs';
import { situationOf, MOMENTS } from '../../motion/rank.js';
import { TIPS } from '../../motion/asks.js';
import { toEngine } from '../../motion/handedness.js';

// (s ahead a label looks, further than play can afford to)
const AHEAD = +(process.env.AHEAD ?? 2);
const TRIED = 32;
const [project, character, out, seed, states] = process.argv.slice(2), count = +states;
let r = (+seed * 7919 + 17) >>> 0; const random = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 4294967296; }, pick = (a) => a[Math.floor(random() * a.length)];
const data = readProject(projectRoot(project)), setup = await setupOf({ version: 'play', data }, `character:${character}`, 'pool');
const queries = [], items = [];

const tracks = tracksOfSetup(setup);
// (what a planner might see coming: one to three moments, each a bend of the way, some with a new speed or roll, some with a
// pose, a real one from anywhere in the tracks, told by some of its joints)
const unit = (way, pitch) => [Math.cos(pitch) * Math.sin(way), Math.sin(pitch), Math.cos(pitch) * Math.cos(way)];
function planned(way, pitch, speed) {
  if (!speed) return null; let at = 0; const list = [];
  for (let n = 1 + Math.floor(3 * random()); n; n--) {
    at += 0.3 + 1.2 * random(); way += 1.6 * (random() - 0.5) * 2; pitch = Math.max(-1.4, Math.min(1.4, pitch + 1.6 * (random() - 0.5)));
    const tips = random() < 0.6 && tracks.tips(pick(tracks.cycles), 6.28 * random()), pose = tips && Object.fromEntries(TIPS.flatMap((joint, i) => (random() < 0.7 ? [[joint, toEngine(tips.slice(3 * i, 3 * i + 3))]] : [])));
    list.push({ at, way: unit(way, pitch), ...(random() < 0.3 && { speed: pick([0.4, 0.9, 1.6]) }), ...(random() < 0.2 && { roll: pick([Math.PI, Math.PI / 2, -Math.PI / 2, 0]) }), ...(pose && { pose }) });
  }
  return list;
}
function label({ track: k, phase, sea: state, ask: asked }) {
  const ask = { ...asked, q: tracks.carries(k, phase, state.q).lies, state, phase }, tried = new Map(), add = (list) => { for (const t of list) if (tried.size < TRIED) tried.set(t.j, t); };
  if (tracks.likeliest) add(tracks.likeliest(k, ask).slice(0, 10)); add(tracks.begun(k, ask).slice(0, 10));
  while (tried.size < TRIED) { const j = pick(tracks.cycles); if (j !== k.at) tried.set(j, { j, lead: random() < 0.6 ? tracks.entryOf(k, j) : 2 * Math.PI * Math.floor(random() * MOMENTS) / MOMENTS }); }
  queries.push(situationOf(tracks, k, ask));
  for (const { j, lead } of tried.values()) items.push(j, Math.round(((phase + lead) / (2 * Math.PI) % 1 + 1) * MOMENTS) % MOMENTS, tracks.medium.trial(k, { j, lead, leap: tracks.leapOf(k, j, lead) }, ask, AHEAD));
}

while (queries.length < count) {
  const b = setup.make([45 + 10 * (random() - 0.5), -5, 10 * (random() - 0.5)], random() * 6.28), dt = 1 / 30; let seen = -1, left = 0, intent = {}, swing = 0, way = random() * 6.28;
  for (let t = 0; t < 40 && queries.length < count; t += dt) {
    if ((left -= dt) <= 0) {
      left = 0.6 + 4 * random() ** 2; way += pick([0, 0.4, -0.4, 1.57, -1.57, 3.14, 6.28 * random()]); swing = random() < 0.3 ? 2 * (random() - 0.5) : 0;
      const speed = pick([0, 0.4, 0.8, 1.2, 1.6, 2.4]), pitch = random() < 0.5 ? 0 : (random() - 0.5) * Math.PI; intent = { speed, pitch, roll: random() < 0.85 ? null : pick([Math.PI, Math.PI / 2, -Math.PI / 2, 0]), rolling: random() < 0.8 ? 0 : pick([-1, 1]), plan: random() < 0.4 ? planned(way, pitch, speed) : null };
    }
    way += swing * dt; const plan = intent.plan?.map((w) => ({ ...w, at: w.at - (intent.age ?? 0) })).filter((w) => w.at > 0); intent.age = (intent.age ?? 0) + dt; const flat = intent.speed * Math.cos(intent.pitch);
    b.update(dt, { intent: { velocity: [flat * Math.sin(way), flat * Math.cos(way)], rise: intent.speed * Math.sin(intent.pitch), ...(intent.rolling && { rates: { roll: intent.rolling } }), wants: [...(intent.roll !== null && !intent.rolling ? [{ at: 0, roll: intent.roll }] : []), ...(plan ?? [])], style: {} }, world: setup.world });
    const k = b.inspect().track; if (t > 1 && k.next === null && k.at !== seen && k.loops > 0.65) { seen = k.at; label(b.save()); }
  }
}
const width = queries[0].length, row = width + 3 * TRIED, all = new Float32Array(3 + count * row); all.set([width, TRIED, MOMENTS]);
queries.forEach((q, i) => { all.set(q, 3 + i * row); all.set(items.slice(3 * TRIED * i, 3 * TRIED * (i + 1)), 3 + i * row + width); });
writeFileSync(`${out}.${seed}.bin`, all); console.log(`${count} situations of ${width} numbers, ${count * TRIED} trials`);
