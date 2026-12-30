// The corpus: every clip of the sets asked for, as training reads them and the motions page shows them: { name, set,
// file, style, take, cut (100STYLE's frame cuts), prompt (a description, where a set gives one) }. Training picks
// (`pick`: a few runners per runner set, none the owner turned down); the page shows them all.
import { holdStyle } from './holdstyles.js';

// the runner sets (tools/datasets/dijon_bvh.py, bath_bvh.py, dorn_bvh.py): their labels
export const RUNNER_SETS = { dijon: 'Dijon', bath: 'Bath', dorn: 'Dorn' };
const TAKES = ['FW', 'BW', 'SW', 'FR', 'BR', 'SR', 'ID', 'TR1', 'TR2', 'TR3', 'TR4'];
// ---- the corpus: every 100STYLE style and take the frame cuts table lists that is on the server; with ?sets=100style,hold
// also HOLD's takes (retargeted onto 100STYLE's skeleton in the workers), named `HOLD <take>`, their style as their take
export const SETS = new URLSearchParams(location.search).get('sets')?.split(',') ?? ['100style', 'hold', 'cmu', 'parkour', 'parc', 'abm', 'abmlegs', 'accad', 'generated', 'dijon', 'bath', 'dorn']; // (HOLD by default: its sprints are the fast running)
export async function corpus(sets, { pick = true } = {}) {
  const out = [];
  if (sets.includes('100style')) {
    const rows = (await (await fetch('/data/100style/Frame_Cuts.csv')).text()).trim().split(/\r?\n/).map((l) => l.split(','));
    const head = rows[0], have = new Set(await (await fetch('/data/100style/')).json());
    for (const r of rows.slice(1)) for (const take of TAKES) {
      const name = `${r[0]}_${take}`, a = r[head.indexOf(`${take}_START`)], b = r[head.indexOf(`${take}_STOP`)];
      if (a !== undefined && a !== 'N/A' && have.has(`${name}.bvh`)) out.push({ name, style: r[0], take, cut: [+a, +b] });
    }
  }
  if (sets.includes('hold')) for (const file of await (await fetch('/data/hold/')).json()) {
    const style = holdStyle(file.replace('.bvh', '')); if (file.endsWith('.bvh') && style) out.push({ name: `HOLD ${file.replace('.bvh', '')}`, set: 'hold', file, style, take: style });
  }
  if (sets.includes('cmu')) { // (CMU: every take, named with its description from the index, so words find it)
    const about = Object.fromEntries([...(await (await fetch('/data/cmu/index.txt')).text()).matchAll(/^(\d+_\d+)\t(.*)$/gm)].map((m) => [m[1], m[2].trim()]));
    for (const file of await (await fetch('/data/cmu/')).json()) if (file.endsWith('.bvh')) { const take = file.replace('.bvh', ''), style = CMU_RUNS.test(take) ? 'CMU run' : CMU_WALKS.test(take) && /walk/.test(about[take] ?? '') ? 'CMU walk' : 'CMU'; out.push({ name: `CMU ${take} ${about[take] ?? ''}`.trim(), set: 'cmu', file, style, take: style }); }
  }
  // (ACCAD: each take filed by its session's category letter: A actions, B walking, C running; Female1's D gestures,
  // Male2's D, E and G fighting; a walk or run that skips, hops, leaps, jumps, crouches or carries a box is an action,
  // not the gait)
  if (sets.includes('accad')) for (const file of await (await fetch('/data/accad/')).json()) if (file.endsWith('.bvh')) {
    const take = file.replace('.bvh', ''), [, who, letter] = /^(\w+?\d)_([A-Z])/.exec(take) ?? [];
    const style = TRICK.test(take) && 'BC'.includes(letter ?? '-') ? 'ACCAD actions' : { A: 'ACCAD actions', B: 'ACCAD walk', C: 'ACCAD run' }[letter] ?? (who === 'Female1' && letter === 'D' ? 'ACCAD gestures' : who === 'Male2' && 'DEG'.includes(letter ?? '-') ? 'ACCAD fighting' : 'ACCAD');
    out.push({ name: `ACCAD ${take}`, set: 'accad', file, style, take: style });
  }
  // (generated motions: their own set, under their own licence (tools/datasets/generated_bvh.py), left out by dropping 'generated'
  // from SETS; each filed by its category)
  // (the runners, tools/datasets/dijon_bvh.py and tools/datasets/bath_bvh.py on a belt, put back over ground, tools/datasets/dorn_bvh.py overground; picked,
  // RUNNERS of each set's faster runs, spread over its speeds, each a pace of its own: all sixty of Dijon's, near alike,
  // had navigation hop between bodies)
  for (const [set, label] of Object.entries(RUNNER_SETS)) if (sets.includes(set)) {
    const runs = (await (await fetch(`/data/${set}/index.json`)).json()).runs, faster = runs.filter((x) => x.speed === 'fast' || x.speed === 'overground').sort((a, b) => a.belt - b.belt);
    for (const r of pick ? spread(faster, RUNNERS) : runs) out.push({ name: `${label} ${r.file.replace('.bvh', '')}`, set, file: r.file, style: `${label} run`, take: `${label} run`, prompt: `${r.subject}, ${r.speed}, ${r.belt} m/s` });
  }
  // (swimmers from game footage, tools/datasets/swim_bvh.py: not in SETS, as they swim, so asked for by ?sets=...,swim;
  // each a clean span with its measurements)
  if (sets.includes('swim')) for (const m of (await (await fetch('/data/swim/index.json')).json()).motions) out.push({ name: `Swim ${m.file.replace('.bvh', '')}`, set: 'swim', file: m.file, style: 'Swim', take: 'Swim', certainty: m });
  if (sets.includes('generated')) for (const m of (await (await fetch('/data/generated/index.json')).json()).motions) out.push({ name: `Generated ${m.file.replace('.bvh', '')}`, set: 'generated', file: m.file, style: `Generated ${m.category}`, take: `Generated ${m.category}`, prompt: m.prompt });
  for (const [set, label, style] of [['parkour', 'Parkour', 'Parkour'], ['parc', 'PARC', 'Parkour'], ['abm', 'ABM', 'Biomechanics'], ['abmlegs', 'ABM', 'Biomechanics']]) if (sets.includes(set)) for (const file of await (await fetch(`/data/${set}/`)).json()) if (file.endsWith('.bvh')) out.push({ name: `${label} ${file.replace('.bvh', '').replace('D0429_', '')}`, set, file, style, take: style });
  // (training leaves out what the owner turned down on the motions page, and reads a clip as the owner decided, where
  // they did: src/checks/clips.js Decision)
  const down = pick ? await (await fetch('/feedback', { cache: 'no-store' })).json() : {}, decided = (c) => down[keyOf(c)]?.decision;
  return out.filter((c) => !(down[keyOf(c)]?.rating < 0)).map((c) => (decided(c) ? { ...c, decision: { ...decided(c), by: 'owner' } } : c)).sort((x, y) => x.name.localeCompare(y.name));
}

// (CMU's runs the gait takes: four people who swing their arms, picked by eye; 16 and 35 keep theirs tucked)
const CMU_RUNS = /^(02_03|09_(01|03|11)|127_0[678]|128_0[23])$/;
// (and its walkers: six people picked by measure, their arms hanging and swinging, the elbows bent under 35 degrees, a stride of 1.35 m or more at a walker's pace; no turns and no acting)
const CMU_WALKS = /^(07_(0[1-3]|0[6-9]|1[01])|16_(15|16|21|22|31|32|47|58)|35_(0[1-9]|1[0-6]|2[89]|3[0-4])|39_(0[1-9]|1[0-4])|82_\d+|104_\d+)$/;
// a clip's key in the owner's ratings (/feedback)
export const keyOf = (c) => `${c.set ?? '100style'}/${c.file ?? `${c.name}.bvh`}`;
const RUNNERS = 6, spread = (list, n) => (list.length <= n ? list : Array.from({ length: n }, (_, i) => list[Math.round(i * (list.length - 1) / (n - 1))]));
const TRICK = { test: (take) => /skip|hop|leap|jump|crouch|box|dog|^Female1_C03_Run$/i.test(take) || /[a-z](To|2)[A-Z]|Turn/.test(take) }; // (and ACCAD's transitions: a walk to a stand is no cycle; and Female1's run, both arms thrown up to the shoulders)
