import { commands } from '../../core/commands.js';
import { schemaAt } from '../../core/doc.js';
import { formatPath, parsePath } from '../../core/paths.js';
import { humanize, labelOf } from '../props/schema.js';

// A step as Blender names it in Undo History: a field edit by its field's label ("Height", "Enabled, Loop"), any other
// command by its label and its plain values ("Label as Action: mantle"). The Info editor shows the exact call.
const fieldLabel = (path) => {
  const keys = parsePath(path), at = keys.findLastIndex((k) => typeof k === 'string');
  return labelOf(keys[at], schemaAt(formatPath(keys.slice(0, at + 1))));
};
const FIELD_EDITS = { 'data.set': ({ path }) => [path], 'data.set_many': ({ edits }) => edits.map((e) => e.path) };
const shownValue = (v) => (typeof v === 'string' && v.includes('["') ? parsePath(v).at(-1) : v);
export function stepTitle(label) {
  const at = label.indexOf(' '), name = at < 0 ? label : label.slice(0, at);
  let input = {};
  try { input = JSON.parse(label.slice(at + 1)); } catch { /* a label that is not a command run shows by its name */ }
  if (FIELD_EDITS[name]) return [...new Set(FIELD_EDITS[name](input).map(fieldLabel))].join(', ');
  const values = Object.values(input).filter((v) => typeof v === 'string' || typeof v === 'number').map(shownValue).join(', ');
  return `${commands.get(name)?.label ?? humanize(name.split('.').at(-1))}${values ? `: ${values}` : ''}`;
}
