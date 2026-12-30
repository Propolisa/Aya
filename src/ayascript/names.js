// Names as a script writes them, resolved to what they run: a word of the language, a shorthand or a command. A command
// is found by its full name or any unique part of it, its words read alike in camelCase, snake_case or dot.case and in
// either order (setFps, fps_set, time.fps_set). A name two things answer to is an error, never a guess.
import { commands } from '../core/commands.js';
import { shorthands } from './shorthands.js';
import { builtins } from './builtins.js';

const words = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split(/[._\-\s]+/).filter(Boolean);
const bag = (list) => [...list].sort().join(' ');

function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, k) => k);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0]; row[0] = i;
    for (let k = 1; k <= b.length; k++) { const above = row[k]; row[k] = Math.min(row[k] + 1, row[k - 1] + 1, diagonal + (a[i - 1] === b[k - 1] ? 0 : 1)); diagonal = above; }
  }
  return row[b.length];
}
// the names nearest one written wrongly, for an error to offer
export const nearest = (written, names, most = 3) => names.map((n) => [n, distance(written.toLowerCase(), n.toLowerCase())])
  .filter(([n, d]) => d <= Math.max(2, n.length / 3)).sort((a, b) => a[1] - b[1]).slice(0, most).map(([n]) => n);

// { kind: 'builtin' | 'shorthand' | 'command', name, def } or { error }
export function resolve(written) {
  const own = words(written).join('_');
  if (builtins.has(own)) return { kind: 'builtin', name: own, def: builtins.get(own) };
  if (shorthands.has(own)) {
    const def = shorthands.get(own);
    return commands.has(def.to) ? { kind: 'shorthand', name: own, def } : { error: `${own} runs ${def.to}, which is not loaded here` };
  }
  if (commands.has(written)) return { kind: 'command', name: written, def: commands.get(written) };
  const asked = words(written), whole = bag(asked);
  const found = [...commands.keys()].filter((name) => {
    const [, ...rest] = name.split('.'), last = words(rest.join('.')), all = words(name);
    return bag(last) === whole || bag(all) === whole;
  });
  if (found.length === 1) return { kind: 'command', name: found[0], def: commands.get(found[0]) };
  if (found.length > 1) return { error: `${written} could be ${found.slice(0, 6).join(', ')}: write which` };
  const near = nearest(written, [...builtins.keys(), ...shorthands.keys(), ...commands.keys()]);
  return { error: `no command ${written}${near.length ? `: did you mean ${near.join(', ')}?` : ''}` };
}
