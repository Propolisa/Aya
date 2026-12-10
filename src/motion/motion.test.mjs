// node src/motion/motion.test.mjs
import assert from 'node:assert/strict';
import { z } from 'zod';
import { defineMethod, methodFor } from './stages.js';
import { Intent, included } from './contracts.js';

defineMethod('latent', { name: 'pca', describe: 'Principal components of the atoms', settings: z.object({ dims: z.number().int().default(2) }), make: ({ dims }) => (atoms) => ({ dims, atoms }) });
defineMethod('latent', { name: 'fixed', describe: 'For tests: every atom at the origin', make: () => () => ({ dims: 0 }) });
assert.equal(methodFor({}, 'latent')([1]).dims, 2);
assert.equal(methodFor({ stages: { latent: { method: 'pca', settings: { dims: 8 } } } }, 'latent')([]).dims, 8);
assert.equal(methodFor({ stages: { latent: { method: 'fixed' } } }, 'latent')().dims, 0);
assert.throws(() => methodFor({}, 'balance'), /no method registered/);
assert.deepEqual(Intent.parse({ velocity: [1, 0] }).style, {});
assert.equal(included('fail', 3), true);
assert.equal(included('excellent', -1), false);
assert.equal(included('fail'), false);
assert.equal(included('weak'), true);
console.log('motion: all passed');
