// Phones as cameras, the desktop's side: a pairing (a random token, one phone, 5 minutes) shown as a code and a QR code,
// the phone's WebRTC offer taken through the dev server's relay (server/camera-relay.js) and answered, and its video
// kept in memory as a camera for the Cameras list. Host candidates only, no STUN or TURN; the call is refused unless its
// media is encrypted (DTLS-SRTP) and the phone's certificate matches the fingerprint the relay passed. A device can
// also offer its cameras (Share My Camera): each offer is listed to accept, and a device this computer had is taken
// back on its own whenever it offers itself again, as its link broke, in its entry, so its calibration holds.
import { reactive, markRaw, watch } from 'vue';
import { prefJson, setPref } from '@/store/device.js';
import { DEV_SERVER } from '@/core/dev-server.js';
import { signalling, hostOnly, fingerprintOf, verified } from './phone-link.js';

const POLL = 700, OFFERS = 1500, KNOWN = 'aya:mocap-phones';
// `pairing` the code waiting for a phone ({ token, url, expires }); `list` each phone ({ id, name, device, state,
// stream }), the ones known kept on this device; state: waiting, connecting, connected, failed or closed; `offers`
// cameras offered by devices not known here ({ id, name, device }); `error` why the last pairing could not start
export const phones = reactive({ pairing: null, list: prefJson(KNOWN, []).map((p) => ({ ...p, state: 'closed', stream: null })), offers: [], error: '' });
const links = new Map();
watch(() => phones.list.filter((p) => p.device).map(({ id, name, device }) => ({ id, name, device })), (known) => setPref(KNOWN, known), { deep: true });

// (the server's phone details, asked once, again only after a failure)
let asked = null;
const info = () => (!DEV_SERVER ? Promise.resolve(null) : asked ??= fetch('/api/phone').then((r) => r.json()).catch(() => { asked = null; return null; }));
const LOCAL = /^(localhost|127\.|\[?::1\]?$)/;
// Aya's HTTPS address; for a phone, by this machine's name on the network (its router's name for it, else name.local)
// when this page is on localhost
const httpsBase = async (phone) => {
  const i = await info();
  if (!i) return `${location.origin}/`;
  const host = phone && LOCAL.test(location.hostname) ? i.names?.[0] ?? `${i.machine}.local` : location.hostname;
  return `https://${host}:${i.httpsPort}/`;
};
// this device's cameras offered to another computer: the page that shares them
export const shareCameras = async () => window.open(`${await httpsBase()}camera.html#share`, '_blank', 'noopener');
// this page over HTTPS
export const secureHere = async () => `${(await httpsBase()).slice(0, -1)}${location.pathname}${location.search}`;

// a new pairing: its code and link for the phone, in the place of the closed phone `again` names if any; any older one
// waiting is dropped
export async function pair(again) {
  unpair();
  phones.error = '';
  // (the https server's relay, the one the phone's page reaches, even from http Aya)
  const relay = signalling(await httpsBase());
  const started = await relay.call('pair', { label: (await info())?.machine ?? location.hostname }).catch((e) => {
    phones.error = location.protocol === 'https:' ? e.message : 'This browser does not trust Aya over HTTPS yet.';
  });
  if (!started) return;
  const { token, key, expires } = started;
  const id = `phone:${key.slice(0, 8)}`, entry = { id, name: entryOf(again)?.name ?? '', state: 'waiting', stream: null };
  phones.pairing = { token, url: `${await httpsBase(true)}camera.html#${token}`, expires: Date.now() + expires };
  const at = phones.list.findIndex((p) => p.id === again);
  if (at < 0) phones.list.push(entry); else phones.list.splice(at, 1, entry);
  follow(id, relay.session(token, key));
}
// a session's messages followed for the entry `id`
function follow(id, session) {
  const link = { relay: session, pc: null, timer: 0, fingerprint: '' };
  links.set(id, link);
  link.timer = setInterval(() => poll(link).catch(() => close(link.id, 'closed')), POLL);
  link.id = id;
}
// an offered camera taken: into the entry of the device it comes from, if this computer had it, else a new one
export async function accept(offer) {
  phones.offers = phones.offers.filter((o) => o.id !== offer.id);
  const relay = signalling(await httpsBase());
  const taken = await relay.call('claim', { id: offer.id, label: (await info())?.machine ?? location.hostname }).catch(() => null);
  if (!taken) return;
  const id = taken.device ? `phone:${taken.device}` : `phone:${taken.key.slice(0, 8)}`;
  const entry = entryOf(id) ?? phones.list[phones.list.push({ id, name: taken.name, device: taken.device, state: 'connecting', stream: null }) - 1];
  close(id, 'connecting');
  Object.assign(entry, { name: taken.name, state: 'connecting' });
  follow(id, relay.session(taken.token, taken.key));
}
// the offers on the network: those from devices known here taken at once, the rest listed
async function offered() {
  if (document.hidden) return;
  const answer = await signalling(await httpsBase()).call('volunteers', {}).catch(() => null);
  if (!answer) return;
  const known = (o) => o.device && phones.list.some((p) => p.device === o.device && p.state !== 'waiting');
  for (const o of answer.offers.filter(known)) if (!['connected', 'connecting'].includes(phones.list.find((p) => p.device === o.device).state)) accept(o);
  phones.offers = answer.offers.filter((o) => !known(o));
}
// Offers looked for while something shows them (the Mocap workspace); returns the stop
let watching = 0, timer = 0;
export function watchOffers() {
  if (!watching++) { offered(); timer = setInterval(offered, OFFERS); }
  return () => { if (!--watching) clearInterval(timer); };
}
export function unpair() {
  // (a phone shown again keeps its entry, closed)
  const waiting = phones.list.find((p) => p.state === 'waiting');
  if (waiting?.name) close(waiting.id, 'closed'); else if (waiting) disconnect(waiting.id);
  phones.pairing = null;
}

const entryOf = (id) => phones.list.find((p) => p.id === id);
async function poll(link) {
  const entry = entryOf(link.id);
  if (links.get(link.id) !== link || !entry) return;
  if (entry.state === 'waiting' && phones.pairing && Date.now() > phones.pairing.expires) return disconnect(link.id);
  const answer = await link.relay.receive();
  if (links.get(link.id) !== link) return;
  if (!answer) return close(link.id, 'closed');
  for (const message of answer.messages) {
    if (message.kind === 'joined') { joined(link, message); phones.pairing = null; }
    if (message.kind === 'offer') await answerOffer(link.id, message.sdp);
    if (message.kind === 'bye') return close(link.id, 'closed');
  }
}
// a phone that scanned the code: named, and known by its device, in the entry of that device if this computer had it
function joined(link, { name, device }) {
  const entry = entryOf(link.id), id = device ? `phone:${device}` : link.id;
  Object.assign(entry, { name: name || 'Phone', device, state: 'connecting' });
  if (id === link.id) return;
  const had = entryOf(id);
  if (had) { close(id, 'closed'); phones.list.splice(phones.list.indexOf(had), 1); }
  links.delete(link.id); entry.id = link.id = id; links.set(id, link);
}
async function answerOffer(id, sdp) {
  const link = links.get(id), entry = entryOf(id), fingerprint = fingerprintOf(sdp);
  if (!fingerprint) return fail(id);
  link.fingerprint = fingerprint;
  const pc = link.pc = new RTCPeerConnection({ iceServers: [] });
  pc.ontrack = ({ streams: [stream] }) => { entry.stream = markRaw(stream); };
  // (the device tells its name as it is given there)
  pc.ondatachannel = ({ channel }) => {
    link.channel = channel; channel.onopen = () => said(id);
    channel.onmessage = ({ data }) => { try { const m = JSON.parse(data); if (m.kind === 'name' && typeof m.name === 'string' && m.name.trim()) entry.name = m.name.trim().slice(0, 60); } catch { /* not ours */ } };
  };
  pc.onconnectionstatechange = async () => {
    if (pc.connectionState === 'connected') { entry.state = await verified(pc, link.fingerprint) ? 'connected' : fail(id); }
    if (['failed', 'closed'].includes(pc.connectionState)) close(id, entry.state === 'failed' ? 'failed' : 'closed');
  };
  await pc.setRemoteDescription({ type: 'offer', sdp: hostOnly(sdp) });
  await pc.setLocalDescription(await pc.createAnswer());
  await new Promise((done) => { if (pc.iceGatheringState === 'complete') done(); pc.onicegatheringstatechange = () => pc.iceGatheringState === 'complete' && done(); setTimeout(done, 3000); });
  await link.relay.send({ kind: 'answer', sdp: hostOnly(pc.localDescription.sdp) });
}
function fail(id) { close(id, 'failed'); return 'failed'; }
function close(id, state) {
  const link = links.get(id), entry = entryOf(id);
  if (link) { clearInterval(link.timer); link.pc?.close(); link.relay.close(); links.delete(id); }
  if (entry) { entry.stream?.getTracks().forEach((t) => t.stop()); Object.assign(entry, { state, stream: null }); }
}
// the desktop ends a phone's stream and forgets it: the phone hears bye and stops
export function disconnect(id) {
  const link = links.get(id), entry = entryOf(id);
  // (the bye ends the relay's session once the phone has heard it, so it stops rather than rejoining)
  if (link) { links.delete(id); clearInterval(link.timer); link.pc?.close(); link.relay.send({ kind: 'bye' }).catch(() => link.relay.close()); }
  entry?.stream?.getTracks().forEach((t) => t.stop());
  const at = phones.list.findIndex((p) => p.id === id);
  if (at >= 0) phones.list.splice(at, 1);
}
// what a device is told (the room's guide, guide.js): sent over its link's channel now and as it opens
const told = new Map();
const said = (id) => { const channel = links.get(id)?.channel; if (channel?.readyState === 'open') channel.send(JSON.stringify({ kind: 'guide', guide: told.get(id) ?? null })); };
export function tell(id, message) {
  if (JSON.stringify(told.get(id) ?? null) === JSON.stringify(message)) return;
  told.set(id, message); said(id);
}
export const phoneStream = (id) => entryOf(id)?.state === 'connected' ? entryOf(id).stream : null;
globalThis.addEventListener?.('pagehide', () => [...links.keys()].forEach((id) => close(id, 'closed')));
