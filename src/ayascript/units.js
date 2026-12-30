// Units a number carries in a command line, each a factor of its kind's base unit. A number is converted to the unit its
// field declares (meta unit), so `90deg`, `2.4m` and `30cm` read as the command takes them.
const UNITS = {
  mm: ['length', 1e-3], cm: ['length', 1e-2], m: ['length', 1], km: ['length', 1e3],
  ms: ['time', 1e-3], s: ['time', 1], min: ['time', 60],
  deg: ['angle', Math.PI / 180], rad: ['angle', 1],
  f: ['frames', 1], frames: ['frames', 1], px: ['pixels', 1], '%': ['share', 0.01],
};

export const unitNames = Object.keys(UNITS);
export const isUnit = (unit) => Object.hasOwn(UNITS, unit);
export const kindOf = (unit) => UNITS[unit]?.[0] ?? null;

// the factor taking a number in `from` to `to` (a field's unit; none: a share of 1), or why it cannot
export function factor(from, to) {
  if (!to && from === '%') return { factor: 0.01 };
  if (!to) return { error: `takes a plain number, not ${from}` };
  if (!isUnit(to)) return { error: `takes ${to}, not ${from}` };
  const [kind, scale] = UNITS[from], [want, wanted] = UNITS[to];
  return kind === want ? { factor: scale / wanted } : { error: `takes ${to}, not ${from}` };
}
