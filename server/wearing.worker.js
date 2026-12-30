// wornFrom (src/wearables/worn.js) on a worker thread: its input in, { out } or { error } back
import { parentPort, workerData } from 'node:worker_threads';
import { wornFrom } from '../src/wearables/worn.js';

try { parentPort.postMessage({ out: wornFrom(workerData) }); } catch (error) { parentPort.postMessage({ error: error.message }); }
