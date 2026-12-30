// A project exported for an engine, wherever Aya runs: its Characters' packages, the runtime and Aya's code for the
// engine, laid out as the game's project takes them. A host gives what differs by place (host.browser.js, host.node.mjs):
//   sources(engine)            Aya's code for the engine, by path below the code folder (engines.node.mjs)
//   runtime(scripts, progress) the runtime generated as C# with the project's scripts: { files: class -> C#, report }
//   model(file)                a model's glTF from Aya's public/models, as bytes
import { ENGINES, PLAY_MODEL, readme, settled } from './engines.js';
import { BUILT } from './built-model.js';
import { MODELS } from '../models/index.js';
import { scriptsOf, unmade } from '../../exports/codegen/scripts.js';
import { FILES, bodied, playsFace, unplayable } from '../motion/game/package.js';

const json = (value) => new TextEncoder().encode(JSON.stringify(value, null, 1));
const dataOf = (p) => bodied(JSON.parse(new TextDecoder().decode(p.files[FILES.data])));

// { files: path -> bytes or text, setup: [{ path, make(text) }], warnings } for packages [{ id, files, manifest }] (package.js
// packageOf); progress(stage, done, total)
export async function buildExport({ project, settings, packages }, host, progress = () => {}) {
  const s = settled(settings), e = ENGINES[s.engine], files = {}, warnings = [];
  for (const p of packages) { const missing = unplayable(p.id, dataOf(p)); if (missing) throw new Error(missing); }
  if (s.runtime) {
    progress(`${e.label} code`, 0, 1);
    for (const [path, text] of Object.entries(await host.sources(s.engine))) files[`${s.code}/${path}`] = text;
    if (e.generated) {
      const made = await host.runtime(packages.flatMap((p) => scriptsOf(p.id, dataOf(p))), (done, total) => progress('Runtime', done, total));
      for (const [cls, cs] of Object.entries(made.files)) files[`${s.code}/Runtime/gen/${cls}.cs`] = cs;
      warnings.push(...unmade(made.report).map((w) => `A script did not generate: ${w}`));
    }
  }
  for (const d of packages.map(dataOf).filter(playsFace)) {
    if (e.generated) warnings.push(`${d.id}'s face Clips play in its Frames (shapes, face), which ${e.label} does not draw yet: Babylon.js does`);
    else if (!d.body?.face?.cage?.length) warnings.push(`${d.id}'s face Clips have no face to play on: run Fit to Face in Aya's Face editor, then export again`);
  }
  // (each package's manifest last, so a game watching it reads only whole packages)
  for (const p of packages) Object.assign(files, ...Object.entries(p.files).map(([name, bytes]) => ({ [`${s.packages}/${p.id}/${name}`]: bytes })), { [`${s.packages}/${p.id}/${FILES.manifest}`]: json(p.manifest) });
  if (s.ready === 'play') Object.assign(files, await playable(s, project, packages, host, warnings));
  files[`${s.code}/AYA-EXPORT.md`] = readme(s, project, packages.map((p) => p.id), warnings);
  return { files, setup: s.runtime ? e.setup ?? [] : [], warnings };
}

// the game a Ready to play export writes around the packages, with the glTF of the first Character's Body; none, and
// the export ready to import, when the engine has no such game or the Body no model
async function playable(s, project, packages, host, warnings) {
  const e = ENGINES[s.engine], [first] = packages, model = first && dataOf(first).body?.model, file = MODELS[model]?.file;
  const missing = !e.play ? `Ready to play makes no ${e.label} game yet` : !first ? 'Ready to play has no Character to play' : !file && `${first.id}'s Body is drawn as no model Aya has (${model || 'its bones alone'})`;
  if (missing) { warnings.push(`${missing}: exported ready to import`); s.ready = 'import'; return {}; }
  return { ...e.play.files(s, project, packages.map((p) => p.id), PLAY_MODEL), [`${s.packages}/${first.id}/${PLAY_MODEL}`]: first.files[BUILT] ?? await host.model(file) };
}
