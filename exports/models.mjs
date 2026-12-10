// A model a demo draws, from public/models, and its rig: a Skeleton block for it found among the projects, needed when
// it is not the Character's own Skeleton's model
import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));

export function modelFiles(model, skeletonModel = null) {
  const file = readdirSync(at('../public/models/')).find((f) => f.toLowerCase() === `${model}.glb`);
  const rigs = ['../data/project/', ...['../data/projects/', '../projects/'].flatMap((d) => readdirSync(at(d)).map((p) => `${d}${p}/`))].map((d) => at(`${d}skeletons/${model}.json`));
  const rig = skeletonModel === model ? null : rigs.find(existsSync) ?? null;
  if (!file || (skeletonModel !== model && !rig)) throw new Error(`no model or Skeleton block for ${model}`);
  return { glb: at(`../public/models/${file}`), file, rig };
}
