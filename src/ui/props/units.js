// Values that span decades, shown and typed as Blender's unit system does: three significant digits and an SI prefix
// on the unit (12.4 kN/m, 10.8 µN·m). Typing takes a prefix with or without its unit ("10.8 µ", "10.8u", "1e-5").
import { evaluate } from './expression.js';

const PREFIXES = [['G', 1e9], ['M', 1e6], ['k', 1e3], ['', 1], ['m', 1e-3], ['µ', 1e-6], ['n', 1e-9]];
const TYPED = { ...Object.fromEntries(PREFIXES.filter(([p]) => p)), u: 1e-6 };

export function prefixed(value, unit = '') {
  if (!value) return `0${unit ? ` ${unit}` : ''}`;
  const [p, f] = PREFIXES.find(([, f]) => Math.abs(value) >= f * 0.9995) ?? PREFIXES.at(-1);
  return `${+(value / f).toPrecision(3)} ${p}${unit}`.trimEnd();
}
export function unprefixed(text, unit = '') {
  const bare = String(text).trim().replace(unit, '').trim(), last = bare.at(-1);
  return TYPED[last] && /[\d.)]\s*$/.test(bare.slice(0, -1)) ? evaluate(bare.slice(0, -1)) * TYPED[last] : evaluate(bare);
}
// a drag of `pixels` across a log value: a decade every 200 pixels
export const scrubbed = (value, pixels) => value * 10 ** (pixels / 200);
export const significant = (v) => +v.toPrecision(4);
