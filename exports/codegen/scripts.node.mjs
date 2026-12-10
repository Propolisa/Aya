// The benchmark's and the Godot demo's package scripts written as the generator's modules (scripts.js):
// node exports/codegen/scripts.node.mjs, or --check <gen> to list the scripts a generation did not make whole (exit 1)
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { ROOT } from './host.node.mjs';
import { PACKAGES } from '../equivalence/packages.js';
import { SCRIPTS, scriptModules, scriptsOf, unmade } from './scripts.js';

const packages = () => [...Object.entries(PACKAGES).map(([name, { dir }]) => [name, resolve(ROOT, 'data/exports/packages', dir, 'character.json')]),
  ...[['demo', resolve(ROOT, 'exports/godot/demo/package/character.json')]].filter(([, file]) => existsSync(file))];

export function packageScripts() {
  return packages().flatMap(([name, file]) => {
    if (!existsSync(file)) throw new Error(`no package ${file}: write it from Aya (exports/godot/package.mjs)`);
    return scriptsOf(name, JSON.parse(readFileSync(file, 'utf8')));
  });
}

export function writeScripts() {
  rmSync(resolve(ROOT, SCRIPTS), { recursive: true, force: true });
  const scripts = packageScripts();
  for (const [path, text] of Object.entries(scriptModules(scripts))) {
    mkdirSync(dirname(resolve(ROOT, path)), { recursive: true });
    writeFileSync(resolve(ROOT, path), text);
  }
  return scripts;
}

if (process.argv[1] === import.meta.filename) {
  const check = process.argv.indexOf('--check');
  if (check < 0) console.log(`${writeScripts().length} scripts written to ${SCRIPTS}`);
  else {
    const bad = unmade(JSON.parse(readFileSync(resolve(process.argv[check + 1], 'generated.json'), 'utf8')));
    bad.forEach((b) => console.log(`SCRIPT NOT GENERATED ${b}`));
    process.exit(bad.length ? 1 : 0);
  }
}
