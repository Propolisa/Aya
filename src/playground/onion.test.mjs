// Onion skin shading: falloff curves, a ghost's colour and opacity by its distance, and tracks' tones
import assert from 'node:assert/strict';
import { FALLOFF_CURVES, weight, hueTurn, sideColour, ghostShade, multiplied } from './ghost-shade.js';

const near = (a, b, why) => assert.ok(a.every((v, k) => Math.abs(v - b[k]) < 1e-6), `${why}: ${a} vs ${b}`);

// every falloff starts at 1 by the nearest ghost and falls without rising (constant stays 1), clamped outside 0..1
for (const curve of Object.keys(FALLOFF_CURVES)) {
  assert.equal(weight(curve, 0), 1, `${curve} starts at 1`);
  assert.equal(weight(curve, 1), curve === 'constant' ? 1 : 0, `${curve} ends at ${curve === 'constant' ? 1 : 0}`);
  for (let d = 0.1; d <= 1; d += 0.1) assert.ok(weight(curve, d) <= weight(curve, d - 0.1) + 1e-12, `${curve} never rises`);
  assert.equal(weight(curve, 2), weight(curve, 1), `${curve} clamped past the farthest`);
}
assert.ok(weight('sharp', 0.5) < weight('linear', 0.5) && weight('linear', 0.5) < weight('root', 0.5), 'sharp falls first, root last');

const palette = { past: [1, 0.5, 0], future: [0, 0.4, 1], neutral: [0.5, 0.5, 0.5] };
const settings = { opacity: 0.8, fade: 0.75, falloff: 'linear', colourFade: 0.5, colourTo: 'neutral' };

// the nearest ghost keeps its side's colour at full opacity; the farthest fades by Fade and its colour by Colour Fade
{
  const nearest = ghostShade({ side: -1, d: 0, tone: 0 }, palette, settings), farthest = ghostShade({ side: -1, d: 1, tone: 0 }, palette, settings);
  near(nearest.colour, palette.past, 'nearest in the past colour');
  assert.ok(Math.abs(nearest.alpha - 0.8) < 1e-9 && Math.abs(farthest.alpha - 0.2) < 1e-9, 'opacity from Opacity down to Opacity x (1 - Fade)');
  near(farthest.colour, [0.75, 0.5, 0.25], 'farthest halfway to the neutral');
  near(ghostShade({ side: 1, d: 1, tone: 0 }, palette, { ...settings, colourFade: 1, colourTo: 'blend' }).colour, [0.5, 0.45, 0.5], 'toward each other: the sides blended');
  assert.equal(ghostShade({ side: 1, d: 1, tone: 0 }, palette, { ...settings, falloff: 'constant' }).alpha, 0.8, 'constant: no fade');
}

// tracks: a hue turn keeps lightness and 0 changes nothing; a colour tone is darker before and lighter after
{
  near(hueTurn([1, 0, 0], 0), [1, 0, 0], 'no turn');
  near(hueTurn([1, 0, 0], 120), [0, 1, 0], 'red turned a third is green');
  near(sideColour(-1, palette, 0), palette.past, 'the shown track keeps the past colour');
  const tone = [0.2, 0.8, 0.6], past = sideColour(-1, palette, tone), future = sideColour(1, palette, tone);
  assert.ok(past.every((v, k) => v < tone[k]) && future.every((v, k) => v > tone[k]), 'a colour track: past darker, future lighter');
  assert.notDeepEqual(sideColour(1, palette, 90), sideColour(1, palette, 0), 'tracks told apart by their tone');
}

// multiply: white where clear, the colour where opaque
near(multiplied([0.2, 0.4, 1], 0), [1, 1, 1], 'clear multiplies by white');
near(multiplied([0.2, 0.4, 1], 1), [0.2, 0.4, 1], 'opaque multiplies by its colour');
console.log('onion skin shading ok');
