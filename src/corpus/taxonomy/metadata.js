// Labels from what a clip's set says of it: 100STYLE's style and take, HOLD's and ACCAD's styles, a runner's belt speed,
// a generated clip's category and prompt, CMU's description and any file name; each with its source and a confidence
// by how direct the field is (a category or a take code is meant as a label, a file name only hints).
import { TAXONOMY, words } from './taxonomy.js';
import { gaitOf } from './detectors.js';

// (100STYLE's takes: forward, backward and sideways walks and runs, idle; TR are transitions)
const TAKES = { FW: ['walk'], BW: ['walk', 'backward'], SW: ['walk', 'strafe'], FR: ['run'], BR: ['run', 'backward'], SR: ['run', 'strafe'], ID: ['idle'] };
const CONFIDENCE = { take: 0.9, speed: 0.9, category: 0.9, style: 0.85, prompt: 0.75, description: 0.75, name: 0.6 };
const compiled = new WeakMap();
const matchers = (taxonomy) => compiled.get(taxonomy) ?? compiled.set(taxonomy, taxonomy.types.filter((t) => t.words).map((t) => ({ t, re: new RegExp(t.words) }))).get(taxonomy);

// a clip's fields to read: [source, text]
function fieldsOf(clip) {
  const name = clip.file ?? clip.name, out = [];
  if (clip.category) out.push(['category', clip.category]);
  if (clip.prompt) out.push([clip.set === 'cmu' ? 'description' : 'prompt', clip.prompt]);
  if (clip.style && !/^(CMU|Parkour|Biomechanics)$/.test(clip.style)) out.push(['style', clip.style.replace(/^(HOLD|ACCAD|Generated) /, '')]);
  if (clip.set === 'cmu') out.push(['description', clip.name.replace(/^CMU \S+/, '')]);
  else out.push(['name', name.replace(/\.bvh$/, '')]);
  return out;
}

// [{ type, source, confidence, why }], one per type (its most direct source); a parent type only when no child matched
export function metadataLabels(clip, taxonomy = TAXONOMY) {
  const found = new Map(), add = (type, source, confidence, why) => { if (!found.has(type) || found.get(type).confidence < confidence) found.set(type, { type, source: `metadata:${source}`, confidence, why }); };
  if (!clip.set || clip.set === '100style') {
    add(`style:${clip.style}`, 'style', 1, clip.style);
    for (const t of TAKES[clip.take] ?? []) add(t, 'take', CONFIDENCE.take, `take ${clip.take}`);
  }
  const belt = /([\d.]+) m\/s/.exec(clip.prompt ?? '');
  if (belt) add(gaitOf(+belt[1], 0.3).type, 'speed', CONFIDENCE.speed, `${belt[1]} m/s on the belt`);
  for (const [source, text] of fieldsOf(clip)) {
    const w = words(text);
    for (const { t, re } of matchers(taxonomy)) { const m = re.exec(w); if (m && !(belt && t.group === 'locomotion' && ['walk', 'jog', 'run', 'sprint'].includes(t.id))) add(t.id, source, CONFIDENCE[source], `"${m[0].trim()}" in its ${source}`); }
  }
  const children = new Set([...found.keys()].map((id) => taxonomy.types.find((t) => t.id === id)?.parent).filter(Boolean));
  return [...found.values()].filter((l) => !children.has(l.type) && taxonomy.types.some((t) => t.id === l.type));
}
