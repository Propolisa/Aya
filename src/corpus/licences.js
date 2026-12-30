// The licence of each clip set (corpus.js SETS): whether a game may ship a model trained on it, and how to credit it.
// `credit` is a line or lines; `text` names a licence text in licences/ that ships with the credit; `weight`, how much
// its joints count as real data in training (corpus/weights.js; 1 when absent); `source`, where to get it
// (scripts/datasets.mjs lists them).
const CC_BY_4 = { licence: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/', commercial: true };
const ABM = { ...CC_BY_4, name: 'AddBiomechanics', source: 'https://addbiomechanics.org/download_data.html', credit: 'Werling et al. 2024, AddBiomechanics (https://addbiomechanics.org), and its source studies' };
export const LICENCES = {
  '100style': { ...CC_BY_4, name: '100STYLE', source: 'https://www.ianxmason.com/100style/', credit: 'The 100STYLE Dataset - Ian Mason (https://www.ianxmason.com/100style/)' },
  cmu: { name: 'CMU', source: 'http://mocap.cs.cmu.edu', licence: 'CMU terms', url: 'http://mocap.cs.cmu.edu/faqs.php', commercial: true, credit: 'The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.' },
  hold: { ...CC_BY_4, name: 'HOLD', credit: 'HOLD: Humanoid Omniskill Loco-manipulation Dataset, RAI Institute and Boston Dynamics, CC BY 4.0' },
  parc: { name: 'PARC', source: 'https://huggingface.co/datasets/mxucg/PARC', licence: 'MIT', url: 'https://huggingface.co/datasets/mxucg/PARC', commercial: true, credit: 'PARC: Xu, Shi, Yin and Peng, SIGGRAPH 2025; motion capture by Beyond Capture Studios', text: 'MIT-parc.txt' },
  parkour: { name: 'hhtools Parkour Mocap', source: 'https://huggingface.co/datasets/YaojieShen/hhtools_parkour_mocap', licence: 'Apache-2.0', url: 'https://huggingface.co/datasets/YaojieShen/hhtools_parkour_mocap', commercial: true, credit: 'hhtools Parkour Mocap (https://huggingface.co/datasets/YaojieShen/hhtools_parkour_mocap)', text: 'Apache-2.0.txt' },
  abm: ABM,
  abmlegs: ABM,
  accad: { name: 'ACCAD', licence: 'CC BY 3.0', url: 'https://creativecommons.org/licenses/by/3.0/', commercial: true, credit: 'Open Motion Project by ACCAD/The Ohio State University, licensed under CC BY 3.0' },
  bath: { ...CC_BY_4, name: 'Bath', credit: 'Carter et al. 2024, University of Bath' },
  dijon: { name: 'Dijon', licence: 'CC0', url: 'https://creativecommons.org/publicdomain/zero/1.0/', commercial: true, credit: null },
  dorn: { name: 'Dorn', source: 'https://simtk.org/projects/runningspeeds', licence: 'MIT', url: 'https://simtk.org/projects/runningspeeds', commercial: true, credit: 'Dorn, Schache and Pandy 2012, Copyright (c) 2012 Stanford University', text: 'MIT-dorn.txt' },
  generated: { weight: 0.5, name: 'Generated (Kimodo)', licence: 'NVIDIA Open Model License, Llama 3 Community License', url: 'https://www.nvidia.com/en-us/agreements/enterprise-software/nvidia-open-model-license/', commercial: true, credit: ['Motions generated with NVIDIA Kimodo (NVIDIA Open Model License, https://www.nvidia.com/en-us/agreements/enterprise-software/nvidia-open-model-license/)', 'Built with Meta Llama 3 (Llama 3 Community License, https://www.llama.com/llama3/license/)'] },
  // (swimmers read from underwater game footage by GEM-X: monocular, so counted as half real; no pixels, faces or shapes kept)
  swim: { weight: 0.5, name: 'Swim (GEM-X)', licence: 'NVIDIA Open Model License', url: 'https://www.nvidia.com/en-us/agreements/enterprise-software/nvidia-open-model-license/', commercial: true, credit: 'Swimming motion read from video with NVIDIA GEM-X (NVIDIA Open Model License, https://www.nvidia.com/en-us/agreements/enterprise-software/nvidia-open-model-license/)' },
  motionpatches: { name: 'MotionPatches', licence: 'CC BY-NC', url: 'https://creativecommons.org/licenses/by-nc/4.0/', commercial: false, credit: null },
};

// a clip's set from its name, as corpus.js names clips (100STYLE's carry no prefix), for models built before clips kept their set
const PREFIXES = { ACCAD: 'accad', HOLD: 'hold', CMU: 'cmu', PARC: 'parc', Parkour: 'parkour', ABM: 'abm', Bath: 'bath', Dijon: 'dijon', Dorn: 'dorn', Generated: 'generated', Swim: 'swim' };
export const setOfName = (name) => PREFIXES[name.split(' ')[0]] ?? '100style';

const licenceOf = (set) => LICENCES[set] ?? (() => { throw new Error(`no licence recorded for clip set "${set}"`); })();
// the sets the Clips Aya ships are from (src/clips/built-in.json), credited with every package
export const SHIPPED_SETS = ['100style', 'accad'];
// each licence once, in set order (abm and abmlegs share one)
const distinct = (sets) => [...new Set(sets.map(licenceOf))];

// the sets' licences, or an error naming the first a game may not ship
export function shippable(sets) {
  const banned = sets.find((s) => !licenceOf(s).commercial);
  if (banned) throw new Error(`the model holds clips of ${LICENCES[banned].name} (${LICENCES[banned].licence}), which may not ship in a game: train without the "${banned}" set`);
  return distinct(sets);
}

// one line: each set and its licence
export const licenceLine = (sets) => distinct(sets).map((l) => `${l.name} (${l.licence})`).join(', ');

// CREDITS.txt: each set's credit and licence, then the licence texts they ask to ship; `read` reads a file in licences/
export function creditsOf(sets, read) {
  const licences = distinct(sets), credit = (l) => [`${l.name}: ${l.licence}, ${l.url}`, ...[l.credit ?? []].flat().map((c) => `  ${c}`)].join('\n');
  const text = (l) => ['', `---- ${l.name} licence`, '', read(l.text).trim()];
  return ['Motion data credits', '', ...licences.map(credit), ...licences.filter((l) => l.text).flatMap(text), ''].join('\n');
}
