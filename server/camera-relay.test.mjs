// node server/camera-relay.test.mjs: phone cameras' signalling refuses what it should. A bad, expired or used token, a
// public address, plain http and an oversize message are all refused; a paired phone and desktop pass messages. A
// description with unencrypted media or a changed fingerprint is refused, and only host candidates on this network pass.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRelay, cameraRelay, isPrivate, LIMITS } from './camera-relay.js';
import { fingerprintOf, hostOnly } from '../src/mocap/phone-link.js';

let clock = 0;
const relay = createRelay({ now: () => clock });

// ---- a desktop pairs, its phone joins once, and they pass an offer and an answer
const { token, key: desk } = relay.pair('Studio PC').body;
const joined = relay.join(token, 'Pixel');
assert.equal(joined.status, 200);
assert.equal(joined.body.label, 'Studio PC');
const phone = joined.body.key;
assert.equal(relay.send(token, phone, JSON.stringify({ kind: 'offer', sdp: 'v=0' })).status, 200);
assert.deepEqual(relay.receive(token, desk).body.messages.map((m) => m.kind), ['joined', 'offer']);
assert.equal(relay.send(token, desk, JSON.stringify({ kind: 'answer', sdp: 'v=0' })).status, 200);
assert.deepEqual(relay.receive(token, phone).body.messages.map((m) => m.kind), ['answer']);

// ---- a device offers its camera: listed until one computer claims it, then paired as a phone is, and gone after 5 minutes
const shared = createRelay({ now: () => clock });
const offered = shared.volunteer('Laptop', 'its secret').body;
const [offer] = shared.volunteers().body.offers;
assert.equal(offer.name, 'Laptop');
assert.ok(/^[0-9a-f]{16}$/.test(offer.device) && !offer.device.includes('secret'), 'a device is known by a hash of its secret');
assert.equal(shared.volunteer('Laptop', 'its secret').body && shared.volunteers().body.offers[1].device, offer.device, 'the same device each time');
assert.equal(shared.send(offered.token, offered.key, JSON.stringify({ kind: 'offer', sdp: 'v=0' })).status, 200);
const claimed = shared.claim(offer.id, 'Studio PC');
assert.equal(claimed.status, 200);
assert.equal(shared.claim(offer.id, 'Another PC').status, 403, 'claimed once');
assert.equal(shared.volunteers().body.offers.length, 1);
assert.deepEqual(shared.receive(claimed.body.token, claimed.body.key).body.messages.map((m) => m.kind), ['joined', 'offer']);
assert.deepEqual(shared.receive(offered.token, offered.key).body.messages, [{ kind: 'claimed', label: 'Studio PC' }]);
assert.equal(shared.claim('guess', 'x').status, 403);
const lapsed = shared.volunteer('Old laptop').body;
clock += LIMITS.pairing + 1;
assert.ok(!shared.volunteers().body.offers.length && shared.receive(lapsed.token, lapsed.key).status === 403, 'an offer lapses');
clock -= LIMITS.pairing + 1;

// ---- refused: a bad token, a second device with the same token, a wrong key, a message of another kind, oversize
assert.equal(relay.join('not-a-token', 'Other').status, 403);
assert.equal(relay.join(token, 'Second phone').status, 409, 'one phone per token');
assert.equal(relay.receive(token, 'guess').status, 403);
assert.equal(relay.send(token, phone, JSON.stringify({ kind: 'video', data: 'x' })).status, 400);
assert.equal(relay.send(token, phone, JSON.stringify({ kind: 'candidate', c: 'x'.repeat(LIMITS.bytes) })).status, 413);

// ---- expired: a token no phone presented within the pairing time, and a session both pages left quiet
const late = relay.pair('Studio PC').body.token;
clock += LIMITS.pairing + 1;
assert.equal(relay.join(late, 'Pixel').status, 403, 'an expired token is refused');
assert.equal(relay.receive(token, desk).status, 403, 'a quiet session ends');
// ---- a bye ends the session once the other page hears it, and its token cannot be used again
const again = relay.pair('Studio PC').body, phone2 = relay.join(again.token, 'Pixel').body.key;
assert.equal(relay.send(again.token, phone2, JSON.stringify({ kind: 'bye' })).status, 200);
assert.deepEqual(relay.receive(again.token, again.key).body.messages.map((m) => m.kind), ['joined', 'bye']);
assert.equal(relay.receive(again.token, again.key).status, 403);
assert.equal(relay.join(again.token, 'Pixel').status, 403);
assert.equal(relay.size, 0);

// ---- addresses: private ones only, and a few requests a second
for (const ip of ['192.168.1.20', '10.0.0.5', '172.20.1.1', '127.0.0.1', '::1', '::ffff:192.168.0.9', 'fe80::1', 'fd12:3456::1']) assert.ok(isPrivate(ip), ip);
for (const ip of ['8.8.8.8', '172.32.0.1', '::ffff:1.1.1.1', '2001:4860::8888', '', undefined]) assert.ok(!isPrivate(ip), String(ip));
assert.equal(relay.admit('8.8.8.8').status, 403, 'a public address is refused');
for (let n = 0; n < LIMITS.perSecond; n++) assert.equal(relay.admit('192.168.1.30'), null);
assert.equal(relay.admit('192.168.1.30').status, 429, 'too many requests a second');

// ---- over http: refused before anything else; over https from a public address: refused
const call = (url, body, { encrypted = true, ip = '192.168.1.40' } = {}) => new Promise((done) => {
  const req = Object.assign(new EventEmitter(), { url, method: 'POST', socket: { encrypted, remoteAddress: ip }, destroy() { this.emit('close'); } });
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(text) { this.headersSent = true; done({ status: this.statusCode, body: JSON.parse(text) }); } };
  cameraRelay(createRelay())(req, res);
  queueMicrotask(() => { req.emit('data', body); req.emit('end'); });
});
assert.equal((await call('/pair', '{"label":"PC"}', { encrypted: false })).status, 403, 'http is refused');
assert.equal((await call('/pair', '{"label":"PC"}', { ip: '203.0.113.9' })).status, 403, 'a public address is refused');
assert.equal((await call('/pair', '{"label":"PC"}')).status, 200);
assert.equal((await call('/join', '{"token":"nope","name":"Pixel"}')).status, 403);
assert.equal((await call('/send', `{"token":"t","key":"k","message":"${'x'.repeat(3 * LIMITS.bytes)}"}`)).status, 413, 'an oversize request is refused');

// ---- descriptions: encrypted media with one SHA-256 fingerprint only; host candidates on private addresses only
const CRLF = String.fromCharCode(13, 10), FP = Array.from({ length: 32 }, (_, i) => (i * 7 % 256).toString(16).padStart(2, '0').toUpperCase()).join(':');
const sdp = (media, ...lines) => ['v=0', `m=video 9 ${media} 96`, ...lines].join(CRLF);
assert.equal(fingerprintOf(sdp('UDP/TLS/RTP/SAVPF', `a=fingerprint:sha-256 ${FP}`)), FP.replace(/:/g, '').toLowerCase());
assert.equal(fingerprintOf(sdp('RTP/AVP', `a=fingerprint:sha-256 ${FP}`)), null, 'unencrypted media is refused');
assert.equal(fingerprintOf(sdp('UDP/TLS/RTP/SAVPF')), null, 'no fingerprint is refused');
assert.equal(fingerprintOf(sdp('UDP/TLS/RTP/SAVPF', `a=fingerprint:sha-256 ${FP}`, `a=fingerprint:sha-256 ${FP.replace(/^../, 'FF')}`)), null, 'a second, changed fingerprint is refused');
assert.equal(fingerprintOf(sdp('UDP/TLS/RTP/SAVPF', `a=fingerprint:sha-1 ${FP.slice(0, 59)}`)), null, 'a weaker hash is refused');
const candidates = ['a=candidate:1 1 udp 2122260223 192.168.1.20 50000 typ host', 'a=candidate:2 1 udp 2122260223 4b1c2d3e-aaaa.local 50001 typ host',
  'a=candidate:3 1 udp 1686052607 203.0.113.9 50002 typ srflx raddr 192.168.1.20 rport 50000', 'a=candidate:4 1 udp 2122260223 8.8.8.8 50003 typ host', 'a=candidate:5 1 udp 41885439 10.0.0.9 3478 typ relay'];
assert.deepEqual(hostOnly(sdp('UDP/TLS/RTP/SAVPF', ...candidates)).split(CRLF).filter((l) => l.startsWith('a=candidate')), candidates.slice(0, 2));
console.log('camera relay ok');
