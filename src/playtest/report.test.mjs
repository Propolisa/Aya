// node src/playtest/report.test.mjs
import assert from 'node:assert/strict';
import { lastSeconds, reportText, toggled } from './report.js';

assert.deepEqual(lastSeconds(42, 0), { from: 32, to: 42 }, 'the last 10 s by default');
assert.deepEqual(lastSeconds(4, 0.5), { from: 0.5, to: 4 }, 'no earlier than the history kept');
assert.deepEqual(lastSeconds(42, 0, 5), { from: 37, to: 42 });

assert.deepEqual(toggled(['glitch'], 'feel'), ['glitch', 'feel']);
assert.deepEqual(toggled(['glitch', 'feel'], 'glitch'), ['feel']);
assert.equal(reportText(['feel', 'glitch'], '  fell through the ledge '), '#glitch #feel fell through the ledge', 'tags first, in their order');
assert.equal(reportText([], 'just text'), 'just text');
assert.equal(reportText(['stuck'], ''), '#stuck', 'tags alone are a report');
assert.equal(reportText([], '  '), '');

console.log('playtest report: ok');
