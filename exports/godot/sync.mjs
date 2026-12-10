// node exports/godot/sync.mjs [project] [character] [model]: the demo's package from Aya's packages (package.mjs writes
// them) and the model it draws, from public/models. A model other than the Character's Skeleton's goes with its own rig,
// a Skeleton block for it found among the projects.
import { cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { modelFiles } from '../models.mjs';

const [project = 'try-godot', id = 'mannequin', model = 'akai'] = process.argv.slice(2), at = (p) => fileURLToPath(new URL(p, import.meta.url));
const from = at(`../../data/exports/packages/${project}/${id}/`), data = JSON.parse(readFileSync(`${from}character.json`, 'utf8'));
const { glb, file, rig } = modelFiles(model, data.skeleton?.model);
mkdirSync(at('./demo/models/'), { recursive: true });
cpSync(from, at('./demo/package/'), { recursive: true });
cpSync(glb, at('./demo/models/character.glb'));
rmSync(at('./demo/models/rig.json'), { force: true });
if (rig) cpSync(rig, at('./demo/models/rig.json'));
console.log(`demo: ${project}/${id}, model ${file}${rig ? `, rig ${rig}` : ''}`);
