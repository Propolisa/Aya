// How an onion skin ghost is shaded by its distance in time: its opacity and colour fall off along a curve from the
// nearest ghost to the farthest, and a track's tone sets it apart from the other tracks: a hue turn of the past and
// future colours, or a colour of its own, darker before and lighter after. Colours are [r, g, b] in 0..1.

// a falloff's weight at d (0 nearest, 1 farthest): 1 down to 0, as Blender's proportional editing falloffs
export const FALLOFF_CURVES = {
  constant: () => 1,
  linear: (d) => 1 - d,
  smooth: (d) => 1 - d * d * (3 - 2 * d),
  sphere: (d) => Math.sqrt(1 - d * d),
  root: (d) => Math.sqrt(1 - d),
  sharp: (d) => (1 - d) ** 2,
};
export const weight = (curve, d) => FALLOFF_CURVES[curve](Math.min(1, Math.max(0, d)));

export const mix = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);

// a colour turned around the hue circle by `degrees`, its lightness kept (a rotation about the grey axis)
export function hueTurn([r, g, b], degrees) {
  const a = (degrees * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a) / Math.sqrt(3), o = (1 - c) / 3;
  const turned = [r * (c + o) + g * (o - s) + b * (o + s), r * (o + s) + g * (c + o) + b * (o - s), r * (o - s) + g * (o + s) + b * (c + o)];
  return turned.map((v) => Math.min(1, Math.max(0, v)));
}

// a track's tone on a colour: a hue turn in degrees, or a colour it takes half of
export const toned = (colour, tone) => (typeof tone === 'number' ? hueTurn(colour, tone) : tone ? mix(colour, tone, 0.5) : colour);

// a side's colour on a track: its own turned by a hue tone, or the track's colour, darker before and lighter after
const SHADE = 0.3;
export const sideColour = (side, { past, future }, tone) => (Array.isArray(tone) ? mix(tone, side < 0 ? [0, 0, 0] : [1, 1, 1], SHADE) : hueTurn(side < 0 ? past : future, tone ?? 0));

// A ghost's colour and opacity at d: its side's colour on its track going toward the neutral or the sides' blend by
// colourFade, and its opacity toward 1 - fade, both along the falloff
export function ghostShade({ side, d, tone }, palette, { opacity, fade, falloff, colourFade, colourTo }) {
  const far = 1 - weight(falloff, d), own = sideColour(side, palette, tone);
  const toward = colourTo === 'blend' ? mix(sideColour(-1, palette, tone), sideColour(1, palette, tone), 0.5) : palette.neutral;
  return { colour: mix(own, toward, colourFade * far), alpha: opacity * (1 - fade * far) };
}

// a colour as a multiply blend draws it: white where the ghost is clear, so it darkens only as much as it shows
export const multiplied = (colour, alpha) => colour.map((v) => 1 - alpha * (1 - v));
