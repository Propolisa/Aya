// Phone cameras' signalling: a desktop page pairs (a random token, good for 5 minutes and one phone), the phone presents
// it, and the two pages pass their WebRTC offer, answer and candidates through here, nothing else. Only over https, only
// from private network addresses, small messages, a few a second. Tokens are never logged; a session ends when either
// page says bye or goes quiet, and its token with it. A device can also offer its camera (volunteer): the computers on
// the network see the offer, and one claims it, for 5 minutes.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

// (ms a token waits for its phone, ms a paired session lives without a word from both pages, bytes a message may take,
// requests an address may make a second, messages a page may have waiting)
export const LIMITS = { pairing: 5 * 60e3, quiet: 20e3, bytes: 16 * 1024, perSecond: 20, waiting: 64 };
const KINDS = ['offer', 'answer', 'candidate', 'bye'];
const PRIVATE = [/^10\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^127\./, /^169\.254\./, /^::1$/, /^f[cd][0-9a-f]{2}:/i, /^fe80:/i];
export const isPrivate = (ip) => !!ip && PRIVATE.some((r) => r.test(ip.replace(/^::ffff:/, '')));
const same = (a, b) => typeof a === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const secret = () => randomBytes(18).toString('base64url');
// (a device's own secret, as the computers see it: a hash they match a returning device by, which no one can present)
const deviceOf = (device) => (typeof device === 'string' && device ? createHash('sha256').update(device).digest('hex').slice(0, 16) : '');

// The relay's state and rules, its clock `now` (ms): each call answers { status, body }
export function createRelay({ now = Date.now } = {}) {
  const sessions = new Map(), rates = new Map();
  const refused = (status, error) => ({ status, body: { error } });
  const sweep = () => { for (const [token, s] of sessions) if (now() > s.ends || s.offer && now() > s.offer.until) sessions.delete(token); };
  // the session a token and key open, and which page the key is; a refusal where they open none
  const opened = (token, key) => {
    sweep();
    const s = sessions.get(token), role = s && (same(key, s.desk) ? 'desk' : s.phone && same(key, s.phone) ? 'phone' : null);
    if (!role) return refused(403, 'This pairing is not valid. Pair again.');
    s.ends = s.phone ? now() + LIMITS.quiet : s.ends;
    return { s, role };
  };
  return {
    // every request first: from a private address, at most perSecond a second
    admit(ip) {
      if (!isPrivate(ip)) return refused(403, 'Only devices on this network can pair.');
      const r = rates.get(ip) ?? rates.set(ip, { at: now(), count: 0 }).get(ip);
      if (now() - r.at >= 1000) Object.assign(r, { at: now(), count: 0 });
      return ++r.count > LIMITS.perSecond ? refused(429, 'Too many requests.') : null;
    },
    // a desktop page pairs: its token for the phone and its own key
    pair(label) {
      sweep();
      const token = secret(), key = secret();
      sessions.set(token, { desk: key, phone: null, label: String(label).slice(0, 60), name: '', ends: now() + LIMITS.pairing, waiting: { desk: [], phone: [] } });
      return { status: 200, body: { token, key, expires: LIMITS.pairing } };
    },
    // the phone presents the token, once: its key and the desktop's name
    join(token, name, device) {
      sweep();
      const s = typeof token === 'string' && sessions.get(token);
      if (!s) return refused(403, 'This pairing code is not valid or has expired. Pair again.');
      if (s.phone) return refused(409, 'This pairing code was already used. Pair again.');
      s.phone = secret(); s.name = String(name).slice(0, 60); s.device = deviceOf(device); s.ends = now() + LIMITS.quiet;
      s.waiting.desk.push({ kind: 'joined', name: s.name, device: s.device });
      return { status: 200, body: { key: s.phone, label: s.label } };
    },
    // a device offers its camera, joined at once: its token and key, as join gives them once a computer claims it
    volunteer(name, device) {
      const { token, key } = this.pair('').body, s = sessions.get(token);
      s.offer = { id: secret().slice(0, 12), until: now() + LIMITS.pairing };
      s.phone = secret(); s.name = String(name).slice(0, 60); s.device = deviceOf(device); s.ends = now() + LIMITS.quiet;
      s.waiting.desk.push({ kind: 'joined', name: s.name, device: s.device });
      s.desk = key;
      return { status: 200, body: { token, key: s.phone, expires: LIMITS.pairing } };
    },
    // the cameras offered and not yet claimed: { id, name, device }
    volunteers() {
      sweep();
      return { status: 200, body: { offers: [...sessions.values()].filter((s) => s.offer).map((s) => ({ id: s.offer.id, name: s.name, device: s.device })) } };
    },
    // a computer takes an offered camera, once: the session's token and the desktop's key; the device hears its name
    claim(id, label) {
      sweep();
      const at = [...sessions].find(([, s]) => s.offer && typeof id === 'string' && same(id, s.offer.id));
      if (!at) return refused(403, 'This camera is no longer offered.');
      const [token, s] = at;
      s.offer = null; s.label = String(label).slice(0, 60);
      s.waiting.phone.push({ kind: 'claimed', label: s.label });
      return { status: 200, body: { token, key: s.desk, name: s.name, device: s.device } };
    },
    // a message for the other page: an offer, answer, candidate or bye, as text of at most `bytes`
    send(token, key, text) {
      if (typeof text !== 'string' || Buffer.byteLength(text) > LIMITS.bytes) return refused(413, 'Message too large.');
      const at = opened(token, key); if (at.status) return at;
      let message; try { message = JSON.parse(text); } catch { return refused(400, 'Not a message.'); }
      if (!KINDS.includes(message?.kind)) return refused(400, 'Not a message.');
      const to = at.s.waiting[at.role === 'desk' ? 'phone' : 'desk'];
      if (to.length >= LIMITS.waiting) return refused(429, 'Too many messages waiting.');
      to.push(message);
      // (a bye ends the session once the other page has heard it)
      if (message.kind === 'bye') at.s.bye = at.role;
      return { status: 200, body: { ok: true } };
    },
    // the messages waiting for a page
    receive(token, key) {
      const at = opened(token, key); if (at.status) return at;
      const waiting = at.s.waiting[at.role].splice(0);
      if (at.s.bye && at.s.bye !== at.role) sessions.delete(token);
      return { status: 200, body: { messages: waiting, paired: !!at.s.phone } };
    },
    // either page ends the session; the other hears bye
    close(token, key) {
      const at = opened(token, key); if (at.status) return at;
      sessions.delete(token);
      return { status: 200, body: { ok: true } };
    },
    get size() { sweep(); return sessions.size; },
  };
}

// POST /api/camera/pair, join, volunteer, volunteers, claim, send, receive and close as a Connect middleware: https only, a JSON body of at most
// `bytes` ({ token, key, message, name, label })
export function cameraRelay(relay = createRelay()) {
  return (req, res) => {
    const answer = ({ status, body }) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body)); };
    if (!req.socket.encrypted) return answer({ status: 403, body: { error: 'Pairing works over HTTPS only.' } });
    const denied = relay.admit(req.socket.remoteAddress); if (denied) return answer(denied);
    if (req.method !== 'POST') return answer({ status: 405, body: { error: 'POST only.' } });
    let text = '', over = false;
    req.on('data', (chunk) => { text += chunk; if (Buffer.byteLength(text) > 2 * LIMITS.bytes) { over = true; req.destroy(); } });
    req.on('end', () => {
      if (over) return;
      let b; try { b = JSON.parse(text || '{}'); } catch { return answer({ status: 400, body: { error: 'Not JSON.' } }); }
      const route = req.url.split('?')[0].replace(/^\//, '');
      const calls = { pair: () => relay.pair(b.label), join: () => relay.join(b.token, b.name, b.device), volunteer: () => relay.volunteer(b.name, b.device), volunteers: () => relay.volunteers(), claim: () => relay.claim(b.id, b.label), send: () => relay.send(b.token, b.key, b.message), receive: () => relay.receive(b.token, b.key), close: () => relay.close(b.token, b.key) };
      answer(calls[route]?.() ?? { status: 404, body: { error: 'Unknown.' } });
    });
    req.on('close', () => { if (over && !res.headersSent) answer({ status: 413, body: { error: 'Message too large.' } }); });
  };
}
