// node src/mocap/backend.test.mjs: the capture backend's contract (docs/mocap-engines.md). A frame packed as one binary
// message comes back whole, through the backend's own WebSocket too; a backend on this machine is local, any other
// shared; a choice reads on the backend only where it runs there and the backend offers its model.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { backend, kindOf, packFrame, unpackFrame, whereOf } from './backend.js';
import { CHOICES } from './engines.js';
import { upgrade } from '../../backend/ws.mjs';

const header = { cam: 2, time: 1.25, size: [640, 360], boxes: { face: [0.4, 0.1, 0.2, 0.3] }, format: 'rgba' };
const picture = Uint8Array.from({ length: 640 * 360 * 4 }, (_, i) => (i * 7) & 255);
const round = unpackFrame(packFrame(header, picture));
assert.deepEqual(round.header, header);
assert.deepEqual(round.picture, picture);

// (through the backend's WebSocket: a large binary frame, and text, each echoed back as text)
const server = createServer().on('upgrade', (req, socket) => {
  const conn = upgrade(req, socket);
  const echo = ({ header: h, picture: p }) => JSON.stringify({ ...h, bytes: p.length, sum: p.reduce((a, b) => a + b, 0) });
  conn.onmessage = (data, binary) => conn.send(binary ? echo(unpackFrame(data)) : data);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}/api/engines/test`), heard = [];
await new Promise((r) => { socket.onopen = r; });
const answered = new Promise((r) => { socket.onmessage = ({ data }) => { heard.push(JSON.parse(data)); if (heard.length === 2) r(); }; });
socket.send(packFrame(header, picture)); socket.send(JSON.stringify({ kind: 'load', task: 'face' }));
await answered;
assert.deepEqual(heard[0], { ...header, bytes: picture.length, sum: picture.reduce((a, b) => a + b, 0) });
assert.deepEqual(heard[1], { kind: 'load', task: 'face' });
socket.close(); server.close();

for (const url of ['http://127.0.0.1:5590', 'http://localhost:5590', 'http://[::1]:5590']) assert.equal(kindOf(url), 'local', url);
for (const url of ['http://192.168.1.20:5590', 'http://studio.local:5590']) assert.equal(kindOf(url), 'shared', url);

const gnm = CHOICES.face.find((c) => c.id === 'gnm-vit_large'), light = CHOICES.face.find((c) => c.id === 'gnm-edge_xxs'), mediapipe = CHOICES.face.find((c) => c.id === 'mediapipe');
assert.equal(whereOf(gnm), 'browser', 'no backend running');
Object.assign(backend, { running: true, engines: [{ engine: 'gnm', models: ['vit_large'] }] });
assert.equal(whereOf(gnm), 'backend');
assert.equal(whereOf(light), 'browser', 'the backend does not offer edge_xxs');
assert.equal(whereOf(mediapipe), 'browser', 'MediaPipe runs only in the browser');
console.log('backend: frame packing, its WebSocket, local and shared, where a choice reads');
