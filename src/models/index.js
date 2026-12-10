// the characters: Mixamo's (Adobe) on Mixamo's skeleton, X Bot as the main demo's default, made from Mixamo's FBX files by
// tools/fbx2glb.py; Quaternius' mannequins, male and female, on the Unreal rig of his second animation library (and the first's on its Rigify rig). Head portraits by scripts/model-thumbs.mjs.
export const MODELS = {
  xbot: { name: 'X Bot', file: 'Xbot.glb' }, ybot: { name: 'Y Bot', file: 'Ybot.glb' },
  adam: { name: 'Adam', file: 'Adam.glb' }, akai: { name: 'Akai E Espiritu', file: 'Akai.glb' },
  leonard: { name: 'Leonard', file: 'Leonard.glb' }, mannequin: { name: 'Mannequin', file: 'Mannequin.glb' },
  michelle: { name: 'Michelle', file: 'Michelle.glb' }, olivia: { name: 'Olivia', file: 'Olivia.glb' },
  sophie: { name: 'Sophie', file: 'Sophie.glb' }, swatguy: { name: 'Swat Guy', file: 'SwatGuy.glb' },
  quaternius2: { name: 'Quaternius Mannequin', file: 'Quaternius2.glb' }, quaternius2f: { name: 'Quaternius Mannequin F', file: 'Quaternius2F.glb' },
  quaternius: { name: 'Quaternius Mannequin (Rigify)', file: 'Quaternius.glb' },
};
export const thumbOf = (key, size = 128) => `models/thumbs/${key}-${size}.png`;
// a sweep's results as a table: each model's { model, passed, failed: [names], reach: { foot, hand } m missed } of `total`
const cm = (m) => `${(m * 100).toFixed(1)} cm`.padEnd(9);
export const modelTable = (rows, total) => `model      passed  ${rows[0].reach ? 'feet     hands    ' : ''}failed\n${rows.map((t) => `${t.model.padEnd(10)} ${`${t.passed}/${total}`.padEnd(7)} ${t.reach ? cm(t.reach.foot) + cm(t.reach.hand) : ''}${t.failed.join(', ') || '-'}`).join('\n')}`;
