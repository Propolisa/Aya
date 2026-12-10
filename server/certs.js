// A local certificate authority for this checkout, as mkcert makes one: its root is installed once on a phone, and the
// server certificate it signs names every address the dev server answers on. Keys stay in .certs.
import { X509Certificate, createHash, createPrivateKey, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { hostname, networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { reverse } from 'node:dns/promises';

const DAY = 864e5;
const bytes = (p) => (Buffer.isBuffer(p) ? p : Buffer.from(p));
const length = (n) => (n < 0x80 ? [n] : n < 0x100 ? [0x81, n] : [0x82, n >> 8, n & 0xff]);
const tlv = (tag, ...parts) => { const body = Buffer.concat(parts.map(bytes)); return Buffer.concat([Buffer.from([tag, ...length(body.length)]), body]); };
const seq = (...p) => tlv(0x30, ...p);
// (DER: the fewest bytes, so no leading zero unless the next byte's high bit would make it negative)
const int = (b) => { let i = 0; while (i < b.length - 1 && b[i] === 0 && !(b[i + 1] & 0x80)) i++; b = b.subarray(i); return tlv(0x02, b[0] & 0x80 ? Buffer.concat([Buffer.from([0]), b]) : b); };
const bits = (b, unused = 0) => tlv(0x03, [unused], b);
const octets = (b) => tlv(0x04, b);
const text = (s) => tlv(0x0c, Buffer.from(s));
const yes = tlv(0x01, [0xff]);
const time = (d) => { const s = d.toISOString().replace(/[-:T]|\.\d+/g, ''); return d.getUTCFullYear() < 2050 ? tlv(0x17, s.slice(2)) : tlv(0x18, s); };
const oid = (dotted) => {
  const [a, b, ...rest] = dotted.split('.').map(Number), out = [a * 40 + b];
  for (let n of rest) { const enc = [n & 0x7f]; while ((n >>>= 7)) enc.unshift((n & 0x7f) | 0x80); out.push(...enc); }
  return tlv(0x06, out);
};
const name = (cn) => seq(tlv(0x31, seq(oid('2.5.4.3'), text(cn))));
const extension = (id, value, critical = false) => seq(oid(id), ...(critical ? [yes] : []), octets(value));
const ECDSA_SHA256 = seq(oid('1.2.840.10045.4.3.2'));
const keyId = (spki) => createHash('sha1').update(spki).digest();
const pem = (der) => `-----BEGIN CERTIFICATE-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
const altName = (n) => (/^\d+\.\d+\.\d+\.\d+$/.test(n) ? tlv(0x87, n.split('.').map(Number)) : tlv(0x82, Buffer.from(n)));

function certificate({ subject, issuer, spki, signer, days, extensions }) {
  const now = Date.now(), serial = randomBytes(16);
  serial[0] &= 0x7f;
  const tbs = seq(tlv(0xa0, int(Buffer.from([2]))), int(serial), ECDSA_SHA256, name(issuer), seq(time(new Date(now - DAY)), time(new Date(now + days * DAY))),
    name(subject), spki, tlv(0xa3, seq(...extensions)));
  return pem(seq(tbs, ECDSA_SHA256, bits(sign('sha256', tbs, signer))));
}

const keyPair = () => generateKeyPairSync('ec', { namedCurve: 'P-256' });
const spkiOf = (key) => key.export({ type: 'spki', format: 'der' });

export const machine = () => hostname().toLowerCase();

// this machine's IPv4 addresses on its networks, as a phone on the same Wi-Fi reaches it
export const lanAddresses = () => Object.values(networkInterfaces()).flat()
  .filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map((a) => a.address);

// the names the network's DNS gives those addresses (helios.home from a home router), as lookUpNames last found them
const given = new Set();
export async function lookUpNames() {
  for (const ip of lanAddresses()) for (const name of await reverse(ip).catch(() => [])) given.add(name.toLowerCase());
  return [...given];
}
export const namesFor = (ips = lanAddresses()) => [...new Set(['localhost', machine(), `${machine()}.local`, ...given, '127.0.0.1', ...ips])];

function makeAuthority(dir) {
  const { publicKey, privateKey } = keyPair(), spki = spkiOf(publicKey), cn = `Aya local CA (${machine()})`;
  writeFileSync(join(dir, 'ca-key.pem'), privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  writeFileSync(join(dir, 'ca.pem'), certificate({ subject: cn, issuer: cn, spki, signer: privateKey, days: 3650, extensions: [
    extension('2.5.29.19', seq(yes), true), extension('2.5.29.15', bits([0x86], 1), true), extension('2.5.29.14', octets(keyId(spki))),
  ] }));
}

function makeServer(dir, ca, caKey, names) {
  const { publicKey, privateKey } = keyPair(), spki = spkiOf(publicKey);
  const cert = certificate({ subject: `Aya dev server (${machine()})`, issuer: ca.subject.replace(/^CN=/, ''), spki, signer: caKey, days: 397, extensions: [
    extension('2.5.29.19', seq(), true), extension('2.5.29.15', bits([0x80], 7), true), extension('2.5.29.37', seq(oid('1.3.6.1.5.5.7.3.1'))),
    extension('2.5.29.17', seq(...names.map(altName))), extension('2.5.29.14', octets(keyId(spki))),
    extension('2.5.29.35', seq(tlv(0x80, keyId(spkiOf(ca.publicKey))))),
  ] });
  writeFileSync(join(dir, 'server-key.pem'), privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  writeFileSync(join(dir, 'server.pem'), cert);
}

const namesIn = (cert) => cert.subjectAltName.split(', ').map((n) => n.replace(/^(DNS|IP Address):/, ''));
const current = (cert, ca, names) => cert.verify(ca.publicKey) && Date.parse(cert.validTo) - Date.now() > 30 * DAY
  && names.every((n) => namesIn(cert).includes(n));

// The authority, made once, and a server certificate for these names, made again when an address is new or it nears
// its end. Returns PEM text for an https server plus the authority's certificate.
export function localCertificates(dir, names = namesFor()) {
  mkdirSync(dir, { recursive: true });
  if (!existsSync(join(dir, 'ca.pem'))) makeAuthority(dir);
  const caPem = readFileSync(join(dir, 'ca.pem'), 'utf8'), ca = new X509Certificate(caPem), caKey = createPrivateKey(readFileSync(join(dir, 'ca-key.pem')));
  const at = join(dir, 'server.pem');
  if (!existsSync(at) || !current(new X509Certificate(readFileSync(at)), ca, names)) makeServer(dir, ca, caKey, names);
  return { ca: caPem, cert: readFileSync(at, 'utf8'), key: readFileSync(join(dir, 'server-key.pem'), 'utf8') };
}
