// A package played on a level, as the engines load it: the level's GLB and look, the demo model (Akai) and its rig,
// the package's folder
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { exportScene, lookPath } from '../scenes/scenes.mjs';
import { modelFiles } from '../models.mjs';
import { PACKAGES } from '../equivalence/packages.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url)), MODEL = 'akai';

export async function filesOf(pkg, scene, drawn = MODEL, shoulders = null) {
  if (!PACKAGES[pkg]) throw new Error(`no package ${pkg}: ${Object.keys(PACKAGES).join(', ')}`);
  const dir = join(ROOT, `data/exports/packages/${PACKAGES[pkg].dir}/`), data = JSON.parse(readFileSync(join(dir, 'character.json'), 'utf8'));
  const { path: level } = await exportScene(scene), { glb: model, rig } = modelFiles(drawn, data.skeleton?.model);
  if (shoulders) {
    const out = join(ROOT, 'data/exports/showcase/'), file = join(out, `rig-${drawn}-${shoulders}.json`); mkdirSync(out, { recursive: true });
    writeFileSync(file, JSON.stringify({ ...(rig ? JSON.parse(readFileSync(rig, 'utf8')) : data.skeleton), shoulders: +shoulders }));
    return { level, look: lookPath(scene), model, rig: file, pkg: dir };
  }
  return { level, look: lookPath(scene), model, rig, pkg: dir };
}
