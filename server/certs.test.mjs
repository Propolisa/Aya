// The local authority: made once, its server certificate naming every address and made again for a new one.
import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, connect } from 'node:tls';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { localCertificates } from './certs.js';

const dir = mkdtempSync(join(tmpdir(), 'aya-certs-'));
const first = localCertificates(dir, ['localhost', 'pc', 'pc.local', '127.0.0.1', '10.0.0.5']);
const ca = new X509Certificate(first.ca), cert = new X509Certificate(first.cert);
assert.ok(ca.ca && cert.checkIssued(ca) && cert.verify(ca.publicKey));
assert.equal(cert.subjectAltName, 'DNS:localhost, DNS:pc, DNS:pc.local, IP Address:127.0.0.1, IP Address:10.0.0.5');
assert.equal(localCertificates(dir, ['localhost', '10.0.0.5']).cert, first.cert, 'kept while it names every address');
const moved = localCertificates(dir, ['localhost', '10.0.0.9']);
assert.equal(moved.ca, first.ca, 'the authority stays');
assert.notEqual(moved.cert, first.cert, 'a new address gets a new certificate');

// a client trusting only the authority accepts the server
const server = createServer({ key: moved.key, cert: moved.cert }, (s) => s.end()).listen(0);
await new Promise((r) => server.once('listening', r));
await new Promise((done, fail) => connect({ host: '127.0.0.1', port: server.address().port, ca: moved.ca, servername: 'localhost' }, function () { assert.ok(this.authorized); this.end(); done(); }).on('error', fail));
server.close();
rmSync(dir, { recursive: true });
console.log('certs ok');
