// The model catalogue: each model file Aya ships (public/models, CREDITS.md), its name and credit. Each is a built-in Body
// (body.js). Mixamo's (Adobe) on Mixamo's skeleton, made from Mixamo's FBX files by tools/fbx2glb.py; Quaternius'
// mannequins on the Unreal rig of his second animation library (and the first's on its Rigify rig). Head portraits by
// scripts/model-thumbs.mjs. Its face.identity: GNM identity components (by place) Fit to Face sets on a model's GNM cage.
const MIXAMO = 'Mixamo (Adobe), mixamo.com', QUATERNIUS = 'Quaternius, quaternius.com, CC0 1.0';
const model = (name, file, credit = MIXAMO) => ({ name, file, credit });
export const MODELS = {
  xbot: model('X Bot', 'Xbot.glb'), ybot: model('Y Bot', 'Ybot.glb'),
  adam: model('Adam', 'Adam.glb'), akai: model('Akai E Espiritu', 'Akai.glb'),
  leonard: model('Leonard', 'Leonard.glb'), mannequin: model('Mannequin', 'Mannequin.glb'),
  michelle: model('Michelle', 'Michelle.glb'), olivia: model('Olivia', 'Olivia.glb'),
  // (GNM's teeth for her, set by hand: an arch as curved as GNM's mean, the front teeth upright rather than forward)
  sophie: { ...model('Sophie', 'Sophie.glb'), face: { identity: { 173: 0.622, 174: 0.171, 175: 1.471, 176: -0.665, 177: 2.287, 178: -0.06, 179: 1.991, 180: -0.045, 183: 0.523, 184: -0.012, 186: 0.695, 187: -0.189, 188: 0.534, 190: -1.302, 191: 0.329, 192: 2.312 } } }, swatguy: model('Swat Guy', 'SwatGuy.glb'),
  quaternius2: model('Quaternius Mannequin', 'Quaternius2.glb', QUATERNIUS), quaternius2f: model('Quaternius Mannequin F', 'Quaternius2F.glb', QUATERNIUS),
  quaternius: model('Quaternius Mannequin (Rigify)', 'Quaternius.glb', QUATERNIUS),
};
// a model's file as the app serves it, X Bot's for a key the catalogue lacks
export const fileOf = (key) => `models/${(MODELS[key] ?? MODELS.xbot).file}`;
export const thumbOf = (key, size = 128) => `models/thumbs/${key}-${size}.png`;
// a sweep's results as a table: each model's { model, passed, failed: [names], reach: { foot, hand } m missed } of `total`
const cm = (m) => `${(m * 100).toFixed(1)} cm`.padEnd(9);
export const modelTable = (rows, total) => `model      passed  ${rows[0].reach ? 'feet     hands    ' : ''}failed\n${rows.map((t) => `${t.model.padEnd(10)} ${`${t.passed}/${total}`.padEnd(7)} ${t.reach ? cm(t.reach.foot) + cm(t.reach.hand) : ''}${t.failed.join(', ') || '-'}`).join('\n')}`;
