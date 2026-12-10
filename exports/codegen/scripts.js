// A project's scripts as modules the generator takes with the runtime: scripts/<package>/<id>.js, each script's source
// as it is, and scripts/index.js, which gives the runtime's compile (runtime/shims/compile.js) each module by its source.
// entry.js imports the index. scripts.node.mjs writes them to disk; an export in the browser lays them over the bundle.
import { sourceOf } from '../../src/scripts/script.js';

export const SCRIPTS = 'exports/codegen/scripts';

// a package's scripts with a source, from its character.json data: [package, id, source]
export const scriptsOf = (name, data) => Object.entries(data.scripts ?? {}).map(([id, s]) => [name, id, sourceOf(s)]).filter(([, , source]) => source);

// [package, id, source] -> path from the repository's root -> text
export function scriptModules(scripts) {
  const files = {}, seen = new Set(), lines = ["import { built } from '../../runtime/shims/compile.js';"];
  scripts.forEach(([name, id, source], k) => {
    files[`${SCRIPTS}/${name}/${id}.js`] = source;
    if (seen.has(source)) return;
    seen.add(source);
    lines.push(`import * as m${k} from './${name}/${id}.js';`, `built.set(${JSON.stringify(source)}, m${k});`);
  });
  files[`${SCRIPTS}/index.js`] = lines.join('\n') + '\n';
  return files;
}

// the scripts a generation's report could not make whole: each with its error or the constructs it blocks on
export const unmade = (report) => report.filter((r) => r.module.startsWith(`${SCRIPTS}/`) && (!r.generated || Object.keys(r.blockers).length))
  .map((r) => `${r.module}: ${r.error ?? Object.keys(r.blockers).join(', ')}`);
