// node src/timeline/ruler.test.mjs
import assert from 'node:assert/strict';
import { clock, edgePan, tickLabel, tickStep, ticks } from './ruler.js';

assert.equal(clock(0), '0:00.0');
assert.equal(clock(59.96), '1:00.0', 'rounding carries into the minutes');
assert.equal(clock(125, false), '2:05');
assert.deepEqual(ticks(-3, 5, 2), [0, 2, 4], 'no ticks before play starts');
for (const zoom of [0.2, 3, 40, 300, 2000]) {
  const step = tickStep(zoom, 64), labels = ticks(0, 1000 / zoom, step).map((t) => tickLabel(t, step));
  assert.ok(step * zoom >= 64 || step === 3600, `ticks leave room at ${zoom} px/s`);
  assert.ok(labels.every((l, i) => i === 0 || l !== labels[i - 1]), `neighbouring labels differ at ${zoom} px/s: ${labels.join(' ')}`);
}

// a drag near the view's edges pans it: none inside the edge zone, rising to the most at the edge and past it
{
  const width = 1000, most = 800, pan = (x) => edgePan(x, width, { most });
  assert.equal(pan(500), 0, 'no pan in the middle');
  assert.equal(pan(100), 0, 'none at the zone edge');
  assert.ok(pan(950) > 0 && pan(50) < 0, 'forward at the right, back at the left');
  assert.ok(pan(980) > pan(950) && pan(960) > pan(930), 'faster nearer the edge');
  assert.equal(pan(1000), most, 'the most at the edge');
  assert.equal(pan(1200), most, 'and past it, while held there');
  assert.equal(pan(-50), -most);
}
console.log('ruler: all passed');
