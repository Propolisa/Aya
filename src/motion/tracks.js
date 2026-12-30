// The tracks synthesis: one recorded cycle at a time, played as it was recorded, then warped into the next. A cycle is left
// once it has played `plays` times, or fits what is asked (asks.js) less than `tolerance` as well as the best does. Of those
// that fit and go on well from it, their pose nearest where they are entered, the one played longest ago comes next, so every
// cycle near an ask comes round.
//
// A medium a body moves in (swimming.js) adds what is its own there: how fast a cycle goes, how it fits beyond its pace, and,
// where it can work out what would come of one, a trial. The likeliest few, by the learned ranking (rank.js) or a fit made by
// hand, are then each tried from the body as it is, and those that go best as asked are what may come next.
import { CONTACT_RANGES } from './model.js';
import { ROOT, rotationOf } from './body.js';
import { WIDTH } from './target.js';
import { TIPS, wrap } from './asks.js';
import { situationOf, rankerOf } from './rank.js';
import { runner } from './learned/networks.js';
import { evaluate } from './methods/synthesis.js';
import { qconj, qexp, qlog, qmul, qrot } from '../corpus/analysis.js';

const TAU = 2 * Math.PI, HIPS = rotationOf(0);
// (places round its loop a cycle may be entered; how well one must go on, as a share of the best; s between looks at
// whether the playing cycle still fits; how many times longer a body at rest (an ask's `rest`, 0 to 1)
// keeps to one, and takes to go over to the next, as limbs that hurry push it about)
const ENTRIES = 16, GOES_ON = 0.25, LOOKS = 0.2, RESTS = 12, SLOW = 3;
// (the trials: how many of the likeliest, how many to begin with, how many a frame, how many s ahead, how soon before the playing one ends, in loops,
// and how near the best one must come)
const TRIAL = { most: 12, first: 1, frame: 2, ahead: 1, lead: 0.35, near: 0.12 };
const eased = (t) => t * t * (3 - 2 * t), quantile = (a, p) => [...a].sort((x, y) => x - y)[Math.floor(p * (a.length - 1))] ?? 0;

// The tracks of a model. `stand` and `top`: the speeds a stand and a run go at (m/s); `tempo`: how much quicker or slower the
// travel method may play them; `medium`: what they are played in, none on land
export function tracksOf(model, { tolerance, plays, fade, resting = [] }, { stand, top, tempo, medium: within = null }) {
  const { stride, coeffs, ranges, sources } = model.cycles, { terms, channels: C } = model, meanQ = model.skeleton.meanQ[0], HARMONICS = 1 + Math.max(-1, ...terms.map(([k]) => k));
  const period = (j) => Math.exp(coeffs[j * stride]), mean = (j, c) => coeffs[j * stride + 1 + c], turnOf = (r) => qmul(meanQ, qexp(r));
  // (what a warp leaves out of how near two poses are: the travel, and what is the medium's own)
  const OWN = new Set([ROOT.forward, ROOT.side, ROOT.turn].map((c) => 1 + c));
  const hipTerms = terms.flatMap(([k, c], t) => (c >= HIPS && c < HIPS + 3 ? [[k + 1, c - HIPS, 1 + C + 2 * t]] : []));
  // (a cycle may be played at less than its full swing, as an idle body does, the finer its motion the sooner gone: its nth
  // harmonic by the nth power of `swing`, so what is left is slow and simple)
  // (cycle j's hips at `phase` of its own loop, in the heading frame it was recorded in)
  function hipsAt(j, phase, swing = 1) {
    const r = [mean(j, HIPS), mean(j, HIPS + 1), mean(j, HIPS + 2)];
    for (const [k, c, at] of hipTerms) r[c] += swing ** k * (coeffs[j * stride + at] * Math.cos(k * phase) - coeffs[j * stride + at + 1] * Math.sin(k * phase));
    return turnOf(r);
  }
  // (cycle j `lead` rad on from the gait's phase, into `out`: each of its terms turned by its harmonic)
  const turns = new Float64Array(2 * HARMONICS), across = new Float64Array(2 * HARMONICS), leaving = new Float64Array(stride), entering = new Float64Array(stride);
  function ledBy(j, lead, out, swing = 1) {
    const o = j * stride;
    for (let k = 0; k < HARMONICS; k++) { const by = swing ** (k + 1); turns[2 * k] = by * Math.cos((k + 1) * lead); turns[2 * k + 1] = by * Math.sin((k + 1) * lead); }
    for (let c = 0; c <= C; c++) out[c] = coeffs[o + c];
    for (let t = 0; t < terms.length; t++) { const k = 2 * terms[t][0], at = 1 + C + 2 * t, re = coeffs[o + at], im = coeffs[o + at + 1]; out[at] = re * turns[k] - im * turns[k + 1]; out[at + 1] = re * turns[k + 1] + im * turns[k]; }
    return out;
  }
  // (how far cycle j's motion lies from coefficients `a`'s, entered where it lies nearest: { gap, lead })
  function entryOf(a, j) {
    const o = j * stride; let apart = 0, best = { gap: Infinity, lead: 0 };
    for (let c = 1; c <= C; c++) if (!OWN.has(c)) apart += (a[c] - coeffs[o + c]) ** 2;
    across.fill(0);
    for (let t = 0; t < terms.length; t++) { const k = 2 * terms[t][0], at = 1 + C + 2 * t, ar = a[at], ai = a[at + 1], br = coeffs[o + at], bi = coeffs[o + at + 1]; apart += ar * ar + ai * ai + br * br + bi * bi; across[k] += ar * br + ai * bi; across[k + 1] += ar * bi - ai * br; }
    for (let step = 0; step < ENTRIES; step++) {
      const w = TAU * step / ENTRIES; let gap = apart;
      for (let k = 0; k < HARMONICS; k++) gap -= 2 * (across[2 * k] * Math.cos((k + 1) * w) - across[2 * k + 1] * Math.sin((k + 1) * w));
      if (gap < best.gap) best = { gap, lead: w };
    }
    return best;
  }
  // (cycle j's channels at `phase` of its own loop)
  const swung = new Float64Array(stride), poseOf = (j, phase, swing, out) => (swing === 1 ? evaluate(model, coeffs.subarray(j * stride, (j + 1) * stride), phase, out) : evaluate(model, ledBy(j, phase, swung, swing), 0, out));
  // (where a cycle's telling joints are at `phase` of its loop, at `swing`, in the hips' frame)
  const { names, parents, offsets = model.skeleton.rest, meanQ: rests } = model.skeleton, telling = TIPS.map((n) => names.indexOf(n)), posed = new Float64Array(C);
  function tips(j, phase, swing = 1) {
    poseOf(j, phase, swing, posed); const rot = [[1, 0, 0, 0]], at = [[0, 0, 0]];
    for (let b = 1; b < names.length; b++) { const p = parents[b], o = qrot(rot[p], offsets[b]); at[b] = [at[p][0] + o[0], at[p][1] + o[1], at[p][2] + o[2]]; rot[b] = qmul(rot[p], qmul(rests[b], qexp([posed[4 + 3 * b], posed[5 + 3 * b], posed[6 + 3 * b]]))); }
    return telling.flatMap((b) => at[b]);
  }
  // (how hard a cycle works: its joints' turning over its loop, rms, rad/s)
  const workOf = (j) => { let sum = 0; terms.forEach(([k, c], t) => { if (c < HIPS + 3) return; const at = j * stride + 1 + C + 2 * t; sum += ((k + 1) * TAU / period(j)) ** 2 * (coeffs[at] ** 2 + coeffs[at + 1] ** 2) / 2; }); return Math.sqrt(sum); };
  // (how fast a cycle turns the body over its loop, at most and on average, rad/s)
  const spinOf = (j) => { let most = 0, sum = 0, was = hipsAt(j, 0); for (let i = 1; i <= 48; i++) { const q = hipsAt(j, TAU * i / 48), by = Math.hypot(...qlog(qmul(qconj(was), q))); most = Math.max(most, by); sum += by; was = q; } return { most: most * 48 / period(j), mean: sum / period(j) }; };
  // (the gait's cycles, less those whose hips spin past the far fence of their peak spins, Tukey's third quartile and three
  // interquartile ranges: a tracking slip, not a body)
  const gait = [...new Set(model.actions.flatMap((a) => a.cycles))], spins = new Map(gait.map((j) => [j, spinOf(j)]));
  const peaks = gait.map((j) => spins.get(j).most), fence = 4 * quantile(peaks, 0.75) - 3 * quantile(peaks, 0.25);
  const cycles = gait.filter((j) => spins.get(j).most <= fence), lively = Math.max(quantile(cycles.map((j) => spins.get(j).mean), 0.9), 0.1), picked = cycles.filter((j) => resting.includes(sources?.[j]?.id));
  // (how much quicker than recorded a cycle is played for what is asked, and each track's share of what plays now)
  const rateOf = (j, ask) => (ask.way ? Math.max(1 - tempo, Math.min(1 + tempo, ask.speed / Math.max(speedOf(j), 1e-3))) : ask.tempo ?? 1);
  const shares = (k) => (k.next === null ? [[k.at, k.lead, 1]] : [[k.at, k.lead, 1 - eased(k.t)], [k.next, k.nextLead, eased(k.t)]]);
  const fadeOf = (ask) => fade * (1 + (SLOW - 1) * (ask.rest ?? 0));
  const medium = within?.({ model, cycles, period, mean, hipsAt, poseOf, workOf, turnOf, tips, spins, lively, rateOf, shares, fadeOf, top }) ?? null, speedOf = medium?.speedOf ?? ((j) => Math.hypot(mean(j, ROOT.forward), mean(j, ROOT.side)));
  for (const c of medium?.own ?? []) OWN.add(1 + c);

  // how well a cycle does what is asked, 0 to 1: how far its speed must stretch to it (as a ratio, by twice what the tempo
  // stretches; past the top, to the top, under a stand, to a stand; asked no way, any will do), then as the medium has it, or on land its way and turn
  const paceOf = (v) => Math.log(Math.min(top, Math.max(stand, v))), STRETCH = 2 * Math.log(1 + tempo);
  const onLand = (j, ask) => ((ask.turn - mean(j, ROOT.turn)) / WIDTH[2]) ** 2 + (ask.speed < stand ? 0 : wrap(ask.off - Math.atan2(mean(j, ROOT.side), mean(j, ROOT.forward))) / 0.6) ** 2;
  function fitOf(j, ask) {
    const pace = ask.way === null ? 0 : ((paceOf(ask.speed) - paceOf(speedOf(j))) / STRETCH) ** 2;
    return pace > 6 ? 0 : Math.exp(-pace - (medium ? medium.fit(j, ask) : onLand(j, ask)));
  }
  const follows = (a, b) => sources?.[a] && sources?.[b] && sources[a].clip === sources[b].clip && Math.abs(sources[b].span[0] - sources[a].span[1]) < 0.1;
  // the trials of what may come next, begun shortly before it is needed and worked out a few a frame
  function begun(k, fits) {
    const playing = ledBy(k.at, k.lead, leaving), list = fits.sort((a, b) => b[1] - a[1]).slice(0, 4 * TRIAL.most).map(([j, w]) => ({ j, w, ...(follows(k.at, j) ? { gap: 0, lead: k.lead } : entryOf(playing, j)) }));
    return list.map((e) => ({ ...e, leap: e.gap / leaps })).sort((a, b) => b.w * Math.exp(-b.leap) - a.w * Math.exp(-a.leap)).slice(0, TRIAL.most);
  }
  // (how far apart two cycles' poses commonly lie where they come nearest, which a leap is measured by)
  const leaps = medium?.simulates ? quantile(Array.from({ length: 200 }, (_, i) => entryOf(ledBy(cycles[(i * 37) % cycles.length], 0, leaving), cycles[(i * 101 + 13) % cycles.length]).gap), 0.5) || 1 : 1;
  // (the likeliest by the learned ranking, each with how much less than the best it is expected to do)
  const ranker = medium?.simulates && model.rank ? rankerOf({ ...model.rank, net: runner(model.networks.situation), atoms: model.cycles.atoms }, cycles) : null;
  const leapOf = (k, j, lead) => { const a = ledBy(k.at, k.lead, leaving), b = ledBy(j, lead, entering); let d = 0; for (let c = 1; c < stride; c++) if (!OWN.has(c)) d += (a[c] - b[c]) ** 2; return d / leaps; };
  const likeliest = (k, ask) => ranker(situationOf(api, k, ask), TRIAL.most, k.at).map(({ j, phase, score }, _, all) => ({ j, lead: phase - ask.phase, leap: leapOf(k, j, phase - ask.phase), expected: score - all[0].score }));
  const chosen = (k, trials) => { const best = Math.max(...trials.map((t) => t.score)); return trials.filter((t) => t.score >= best - TRIAL.near).reduce((a, b) => ((k.last[b.j] ?? -1) < (k.last[a.j] ?? -1) ? b : a)); };
  function nextOf(k, fits) {
    if (!fits.length) return null;
    const playing = ledBy(k.at, k.lead, leaving), entries = fits.map(([j]) => (follows(k.at, j) ? { gap: 0, lead: k.lead } : entryOf(playing, j))), spread = quantile(entries.map((e) => e.gap), 0.5) || 1;
    const scores = fits.map(([, w], i) => w * Math.exp(-entries[i].gap / spread)), best = Math.max(...scores);
    return fits.map(([j], i) => ({ j, lead: entries[i].lead })).filter((_, i) => scores[i] >= best * GOES_ON).reduce((a, b) => ((k.last[b.j] ?? -1) < (k.last[a.j] ?? -1) ? b : a));
  }
  // (the track a body begins with: in a medium, one already going, the likeliest from the loop's start or its middle, by a trial of each; the rest are tried right after)
  function first(fits, best, ask) {
    if (!medium?.simulates || !ask.state) return { at: best[0] };
    const tried = [...fits].sort((a, b) => b[1] - a[1]).slice(0, TRIAL.first).flatMap(([at]) => [0, Math.PI].map((lead) => ({ at, lead, score: medium.trial({ at, lead }, { j: at, lead, leap: 0 }, ask, TRIAL.ahead) }))), { at, lead } = tried.reduce((a, b) => (b.score > a.score ? b : a));
    return { at, lead };
  }
  function goOn(k, n, ask) { if (n) { Object.assign(k, { next: n.j, nextLead: n.lead, t: 0, fade: fadeOf(ask) }); k.last[n.j] = k.played++; } }

  const api = {
    start: () => ({ at: -1, lead: 0, next: null, nextLead: 0, t: 0, loops: 0, looked: 0, trials: null, played: 0, last: {} }),
    // the track for what is asked, its coefficients into `here` (`own`: its travel too, which nothing else then sets).
    // ask: { speed, off, turn }, the way off the heading and the turn asked, or in a medium an ask (asks.js) with how the body
    // lies (`q`) and moves (`state`, null before it does) and the gait's `phase`
    follow(k, ask, here, dt, own) {
      const most = plays * (1 + (RESTS - 1) * (ask.rest ?? 0)), swing = ask.swing ?? 1; k.looked -= dt; const due = k.loops >= most, rests = ask.rest > 0 && picked.length > 0;
      if (k.at < 0 || (k.next === null && !k.trials && (due || k.looked <= 0 || (medium?.simulates && k.loops >= most - TRIAL.lead)))) {
        k.looked = LOOKS; const all = (rests ? picked : cycles).map((j) => [j, fitOf(j, ask)]), best = all.reduce((a, b) => (b[1] > a[1] ? b : a)), least = rests ? 0 : tolerance * best[1], others = all.filter(([j, w]) => j !== k.at && w >= least && w > 0);
        if (k.at < 0) { Object.assign(k, first(all, best, ask)); k.last[k.at] = k.played++; if (medium?.simulates && ask.state && others.length) k.trials = ranker && ask.way ? likeliest(k, ask) : begun(k, others.filter(([j]) => j !== k.at)); }
        else if (due || k.loops >= most - TRIAL.lead || fitOf(k.at, ask) < least || (rests && !picked.includes(k.at))) {
          if (!others.length) k.loops = 0; else if (medium?.simulates && ask.state) k.trials = ranker && ask.way ? likeliest(k, ask) : begun(k, others); else if (due || !medium?.simulates) goOn(k, nextOf(k, others), ask);
        }
      }
      // (a body gone from the medium has nothing to be tried from)
      if (!ask.state) k.trials = null;
      if (k.trials) {
        for (const t of k.trials.filter((t) => t.score === undefined).slice(0, TRIAL.frame)) t.score = medium.trial(k, t, ask, TRIAL.ahead) + (t.expected ?? 0);
        if (k.trials.every((t) => t.score !== undefined)) { goOn(k, chosen(k, k.trials), ask); k.trials = null; }
      }
      const f = k.next === null ? 0 : eased(k.t), a = ledBy(k.at, k.lead, leaving, swing), b = k.next === null ? a : ledBy(k.next, k.nextLead, entering, swing);
      for (let i = 0; i < stride; i++) if (own || i < 1 + ROOT.forward || i > 1 + ROOT.turn) here.coeffs[i] = (1 - f) * a[i] + f * b[i];
      for (let i = 0; i < CONTACT_RANGES; i++) here.ranges[i] = (1 - f) * ranges[k.at * CONTACT_RANGES + i] + f * ranges[(k.next ?? k.at) * CONTACT_RANGES + i];
    },
    // `loops` more of the gait's cycle played, a warp in among them. Each keeps its own time through a warp, its lead
    // drifting off the gait's shared phase: one hurried to the other's period would thrash
    loop(k, loops, log) {
      const own = (j) => TAU * loops * (Math.exp(log) / period(j) - 1);
      k.lead = wrap(k.lead + own(k.at)); if (k.next !== null) k.nextLead = wrap(k.nextLead + own(k.next));
      k.loops += loops;
      if (k.next !== null && (k.t += loops / k.fade) >= 1) Object.assign(k, { at: k.next, lead: k.nextLead, next: null, t: 0, loops: k.fade });
    },
    // for the ranking and its training: the cycles, where their telling joints are, what the medium tells of them, how far a pose
    // leaps from what plays into one, and the likeliest to try, by the ranking and by hand
    cycles, period, tips, rateOf, medium, leapOf, likeliest: ranker && likeliest, begun: (k, ask) => begun(k, cycles.map((j) => [j, fitOf(j, ask)]).filter(([j, w]) => j !== k.at && w > 0)), entryOf: (k, j) => entryOf(ledBy(k.at, k.lead, leaving), j).lead,
    // the cycle most of what plays is
    playing: (k) => (k.next !== null && k.t > 0.5 ? k.next : k.at),
    speed: (k) => shares(k).reduce((v, [j, , w]) => v + w * speedOf(j), 0),
    turning: medium?.turning, carries: medium?.carries,
  };
  return api;
}
