// The page's colour tokens for canvas drawing, read again when the colour scheme changes.
const FALLBACK = { ink: '#e6e6e6', muted: '#9a9a9a', track: '#3a3a3a', accent: '#4772b3', card: '#1f1f22' };
// (a token as an opaque hex colour: a translucent one, as glass themes have, laid over the window behind it)
const pixel = globalThis.document?.createElement('canvas').getContext('2d', { willReadFrequently: true });
const solid = (color, under) => {
  if (!pixel) return color;
  pixel.fillStyle = under; pixel.fillRect(0, 0, 1, 1); pixel.fillStyle = color; pixel.fillRect(0, 0, 1, 1);
  return `#${[...pixel.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
};
const read = () => {
  const s = getComputedStyle(document.documentElement), under = s.getPropertyValue('--window').trim() || '#000000';
  const v = (name, k) => solid(s.getPropertyValue(name).trim() || FALLBACK[k], under);
  return { ink: v('--foreground', 'ink'), muted: v('--muted-foreground', 'muted'), track: v('--secondary', 'track'), accent: v('--ring', 'accent'), card: v('--card', 'card') };
};
export let theme = read();
new MutationObserver(() => { theme = read(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-scheme'] });
export const alpha = (hex, a) => { const n = parseInt(hex.slice(1).replace(/^(.)(.)(.)$/, '$1$1$2$2$3$3'), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
