// The packages the equivalence and timing tools play, light to heavy: each one's folder under data/exports/packages and
// the scenarios that fit it (scenarios.js)
const BASE = ['walk-turn-stop', 'jump', 'jump-onto-block', 'run-at-ledge', 'park-ramp', 'park-stairs', 'park-ledge', 'park-barrier', 'park-hills'];
export const PACKAGES = {
  hello: { dir: 'try-godot/mannequin', scenarios: [...BASE, 'attack'] },
  'action-pack': { dir: 'action-pack/mannequin', scenarios: [...BASE, 'attack', 'freerun-climb', 'wheel', 'sword-shield', 'vault', 'park-actions'] },
  default: { dir: 'project/default', scenarios: [...BASE, 'freerun-climb', 'run-back', 'jump-running', 'leap-gap', 'run-at-wall', 'idle', 'town-yard'] },
  archer: { dir: 'example-archer/archer', scenarios: [...BASE, 'shoot', 'walk-aimed', 'stones'] },
};
// the packages a command line picks (--packages=hello,archer), all by default
export function pickedPackages(argv = process.argv) {
  const names = argv.find((a) => a.startsWith('--packages='))?.slice(11).split(',') ?? Object.keys(PACKAGES);
  for (const name of names) if (!PACKAGES[name]) throw new Error(`no package ${name}: ${Object.keys(PACKAGES).join(', ')}`);
  return names.map((name) => ({ name, ...PACKAGES[name] }));
}
