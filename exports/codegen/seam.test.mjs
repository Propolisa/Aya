// The generator's seam (host.js): what the browser's worker reaches imports nothing of Node's, so an export generates
// the runtime with no server. node exports/codegen/seam.test.mjs
import assert from 'node:assert/strict';
import './host.node.mjs';
import { moduleOrder, rel } from './graph.mjs';

const { order, external } = moduleOrder('exports/codegen/generate-worker.browser.js');
const nodeOnly = external.filter((s) => s.startsWith('node:')), nodeFiles = order.map(rel).filter((f) => /\.node\.mjs$/.test(f));
assert.deepEqual(nodeOnly, [], `the browser's generator imports ${nodeOnly.join(', ')}`);
assert.deepEqual(nodeFiles, [], `the browser's generator imports ${nodeFiles.join(', ')}`);
console.log(`seam: the browser's generator reaches ${order.length} modules, none of Node's`);
