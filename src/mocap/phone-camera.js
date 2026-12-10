// A device as a camera for Aya, over WebRTC on this network only (host candidates, no STUN or TURN), encrypted, and
// checked against the fingerprint the relay passed. camera.html#<pairing code> sends one camera to the desktop that
// showed the code; camera.html#share offers this device's cameras, each switched on, to the computer that
// accepts it in Mocap > Cameras. A camera whose link breaks offers itself again, and the computer that had it takes it
// back on its own, and a camera the phone let go while its screen was off opens again when it is back. It ends when
// Stop is tapped, the page is closed, or the computer disconnects it.
import { signalling, hostOnly, fingerprintOf, verified } from './phone-link.js';
import { readQr } from './qr-read.js';
import { pref, setPref } from '@/store/device.js';
import { followTheme } from '@/ui/preferences/themes.js';
import '@/style.css';

// (XBokkes, unless this device picked a theme in Aya)
followTheme('xbokkes');

const POLL = 700, AGAIN = 2000, GRACE = 4000, $ = (id) => document.getElementById(id);
let token = location.hash.slice(1), scanning = null, wake = null, main = null, sent = false;
history.replaceState(null, '', location.pathname);
const sharing = token === 'share', kept = new Set();
// (this device's own secret: the computer that had a camera knows it again by it)
const DEVICE = pref('aya:camera-device') ?? (setPref('aya:camera-device', crypto.randomUUID()), pref('aya:camera-device'));

// this device's name as the computer shows it: the one given it here, else its model
const NAME = 'aya:camera-name';
const nameOf = async () => pref(NAME) || modelOf();
async function modelOf() {
  const ua = navigator.userAgent, model = await navigator.userAgentData?.getHighEntropyValues?.(['model']).then((v) => v.model, () => '');
  if (model) return model;
  if (/iPhone|iPad/.test(ua)) return /iPhone/.test(ua) ? 'iPhone' : 'iPad';
  if (/Android|Mobi/.test(ua)) return 'Phone';
  return `${navigator.userAgentData?.platform || (/Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Linux')} computer`;
}
// (a camera at 720 lines, by facing or device, its detail kept over its frame rate when the network is short)
const cameraOf = async (pick) => {
  const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, ...pick }, audio: false });
  s.getVideoTracks().forEach((t) => { t.contentHint = 'detail'; });
  return s;
};
// (the screen kept on always, taken again whenever the browser lets it go, as it does on hiding)
const awake = async () => {
  if (wake && !wake.released || document.hidden) return;
  wake = await navigator.wakeLock?.request('screen').catch(() => null);
  wake?.addEventListener('release', () => setTimeout(awake, 1000));
};

// the room's guide as the computer tells each camera sent, the one about this device's camera first, as large as fits
const guides = new Map();
function showGuide() {
  const all = [...guides.entries()].filter(([, g]) => g), [self, g] = all.find(([, x]) => x.you) ?? all[0] ?? [], box = $('guide'), ghost = $('ghost');
  box.classList.toggle('on', !!g); box.classList.toggle('compact', !!g?.picture);
  // (a moved camera's own picture shows, with where it was faint over it, to line it up by)
  const video = g?.picture && (self.video ?? $('preview'));
  ghost.classList.toggle('on', !!video);
  if (video) { if (ghost.src !== g.picture) ghost.src = g.picture; const r = video.getBoundingClientRect(); Object.assign(ghost.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` }); }
  if (!g) return;
  box.dataset.tone = g.tone ?? 'busy';
  $('guide-title').textContent = g.title; $('guide-detail').textContent = g.detail ?? ''; $('guide-note').textContent = g.note ?? '';
  $('guide-bar').hidden = g.progress == null; $('guide-bar').firstElementChild.style.width = `${Math.round((g.progress ?? 0) * 100)}%`;
}

// a link told this device's name, as the computer shows its camera
const named = async (self) => { const channel = self.current?.channel; if (channel?.readyState === 'open') channel.send(JSON.stringify({ kind: 'name', name: self.as(await nameOf()) })); };
// (the name field: kept on this device, and every camera sent renamed at once)
const nameField = $('name');
nameOf().then((name) => { nameField.value = name; });
nameField.onchange = async () => {
  const given = nameField.value.trim().slice(0, 40);
  setPref(NAME, given); nameField.value = await nameOf();
  kept.forEach(named);
};

// one link of a stream over a relay session; `on(event, label)` hears claimed, live, broken, bye or unverified
function link(session, stream, on) {
  const pc = new RTCPeerConnection({ iceServers: [] });
  let fingerprint = '', timer = 0, grace = 0, over = false;
  const close = () => { over = true; clearInterval(timer); clearTimeout(grace); pc.close(); session.close(); };
  const end = (event) => { if (!over) { close(); on(event); } };
  stream.getTracks().forEach((t) => pc.addTrack(t, stream));
  // (the computer's words for the room come back over a channel of the link's own)
  const channel = pc.createDataChannel('aya');
  channel.onmessage = ({ data }) => { try { const m = JSON.parse(data); if (m.kind === 'guide') on('guide', m.guide); } catch { /* not ours */ } };
  channel.onopen = () => on('open');
  pc.onconnectionstatechange = async () => {
    const state = pc.connectionState;
    clearTimeout(grace);
    if (state === 'connected') return (await verified(pc, fingerprint)) ? on('live') : end('unverified');
    if (state === 'failed') end('broken');
    if (state === 'disconnected') grace = setTimeout(() => end('broken'), GRACE);
  };
  (async () => {
    await pc.setLocalDescription(await pc.createOffer());
    await new Promise((ok) => { if (pc.iceGatheringState === 'complete') ok(); pc.onicegatheringstatechange = () => pc.iceGatheringState === 'complete' && ok(); setTimeout(ok, 3000); });
    await session.send({ kind: 'offer', sdp: hostOnly(pc.localDescription.sdp) });
    timer = setInterval(async () => {
      const answer = await session.receive();
      if (over) return;
      if (!answer) return end('broken');
      for (const message of answer.messages) {
        if (message.kind === 'bye') return end('bye');
        if (message.kind === 'claimed') on('claimed', message.label);
        if (message.kind === 'answer' && !pc.remoteDescription) {
          fingerprint = fingerprintOf(message.sdp);
          if (!fingerprint) return end('unverified');
          await pc.setRemoteDescription({ type: 'answer', sdp: hostOnly(message.sdp) });
        }
      }
    }, POLL);
  })().catch(() => end('broken'));
  return { pc, close, channel };
}

// a camera kept sent until stopped: over `first` (a joined session) or offered to the computers, offered again whenever
// its link breaks. told(text, state) hears waiting, connecting, live, reconnecting or ended
function keep(stream, { as = (name) => name, first, label = '', pick, device = DEVICE }, told) {
  const self = { stream, live: false, label, current: null, pick, as };
  let retry = 0, ended = false;
  const end = (text) => {
    if (ended) return; ended = true;
    clearTimeout(retry); self.current?.close(); stream.getTracks().forEach((t) => t.stop());
    self.live = false; kept.delete(self); guides.delete(self); showGuide(); told(text, 'ended');
  };
  const heard = (event, by) => {
    if (event === 'guide') { guides.set(self, by); return showGuide(); }
    if (event === 'open') return named(self);
    if (event === 'claimed') { self.label = by || 'Aya'; return told(`Connecting to ${self.label}`, 'connecting'); }
    if (event === 'live') { self.live = true; return told(`Sending to ${self.label} · encrypted`, 'live'); }
    if (event === 'bye') return end(`${self.label || 'The computer'} disconnected it`);
    if (event === 'unverified') return end("Couldn't verify the link");
    self.live = false; guides.delete(self); showGuide();
    told(self.label ? `Reconnecting to ${self.label}` : 'Waiting for a computer to accept it in Mocap > Cameras', self.label ? 'reconnecting' : 'waiting');
    retry = setTimeout(offer, AGAIN);
  };
  const connect = (session) => { self.current = link(session, stream, heard); };
  async function offer() {
    const relay = signalling(), offered = await relay.call('volunteer', { name: as(await nameOf()), device }).catch(() => null);
    if (ended) return offered && relay.session(offered.token, offered.key).close();
    if (!offered) { retry = setTimeout(offer, AGAIN); return; }
    connect(relay.session(offered.token, offered.key));
  }
  self.stop = () => end('Stopped');
  // (another camera, or this one opened again, sent in place over the same link)
  self.swap = async (next) => {
    if (ended) return next.getTracks().forEach((t) => t.stop());
    self.stream.getTracks().forEach((t) => t.stop());
    self.stream = stream = next;
    await self.current?.pc.getSenders()[0]?.replaceTrack(next.getVideoTracks()[0]);
  };
  kept.add(self);
  if (first) { connect(first); told(`Connecting to ${label}`, 'connecting'); } else { told('Waiting for a computer to accept it in Mocap > Cameras', 'waiting'); offer(); }
  return self;
}

// ---- a phone paired by a code: one camera, the preview filling the page
const show = (text, state = '') => {
  $('state').textContent = text;
  $('sending').classList.toggle('on', state === 'live' || state === 'reconnecting');
  $('sending').classList.toggle('again', state === 'reconnecting');
  $('sending-to').textContent = state === 'reconnecting' ? 'Reconnecting' : `Sending to ${main?.label ?? 'your computer'}`;
  $('turn').hidden = state !== 'live';
  $('again').hidden = sharing || !!main || !!scanning || !sent;
  $('scan').hidden = sharing || !!main || !!scanning || !PHONE;
  $('offer').hidden = sharing || !!main || !!scanning || !ready;
};
// (a camera that ended reconnects by offering itself: the computer that had it takes it back; a phone can also scan)
const PHONE = /Android|iPhone|iPad|Mobi/.test(navigator.userAgent);
let ready = false;
async function start() {
  ready = true;
  if (!token) return show(PHONE ? "Scan the QR code in Aya's Mocap > Cameras, or share without a code and accept it there." : "Open Aya's Mocap > Cameras > Share My Camera on this device.");
  const relay = signalling(), name = await nameOf();
  let joined;
  try { joined = await relay.call('join', { token, name, device: DEVICE }); } catch { return show("Couldn't verify this camera's pairing. Tap Reconnect."); }
  const session = relay.session(token, joined.key);
  const stream = await cameraOf(picked()).catch(() => null);
  if (!stream) { session.close(); return show('Aya needs the camera. Allow it, then tap Reconnect.'); }
  sendMain(stream, { first: session, label: joined.label || 'your computer' });
}
function sendMain(stream, how) {
  $('preview').srcObject = stream; sent = true;
  main = keep(stream, { ...how, pick: picked }, (text, state) => {
    if (state === 'ended') { main = null; $('preview').srcObject = null; return show(`${text}.`); }
    show(text, state);
  });
}
$('again').onclick = async () => {
  const stream = await cameraOf(picked()).catch(() => null);
  if (!stream) return show('Aya needs the camera. Allow it, then try again.');
  sendMain(stream, {});
};
// a pairing link Aya showed: its code, for this page; on another address the page opens there
const tokenOf = (text) => { try { const u = new URL(text); return u.pathname.endsWith('/camera.html') && u.hash.length > 1 ? u : null; } catch { return null; } };
// (scanning in full detail, focusing on its own where the camera can)
$('scan').onclick = async () => {
  const s = await cameraOf({ facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }).catch(() => null);
  const track = s?.getVideoTracks()[0];
  if (track?.getCapabilities?.().focusMode?.includes('continuous')) await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
  if (!s) return show('Aya needs the camera to scan. Allow it, then try again.');
  scanning = s; $('preview').srcObject = s;
  show('Point the camera at the QR code in Aya: Mocap > Cameras > Show QR Code.');
  const text = await readQr($('preview'), tokenOf, () => scanning !== s);
  if (scanning !== s) return;
  s.getTracks().forEach((t) => t.stop()); scanning = null;
  const url = tokenOf(text);
  if (url.origin !== location.origin) return location.assign(url.href);
  token = url.hash.slice(1); start();
};
// (the camera sent: the back one first, then whichever was swiped to; most phones open one camera at a time, so the
// one in use is let go first, and taken back if the next won't open)
let chosen = null;
const picked = () => (chosen ? { deviceId: { exact: chosen } } : { facingMode: 'environment' });
async function turn(step) {
  if (!main?.live || $('turn').disabled) return;
  const list = await camerasHere(true), now = main.stream.getVideoTracks()[0]?.getSettings().deviceId;
  if (list.length < 2) return;
  $('turn').disabled = true;
  const at = Math.max(0, list.findIndex((c) => c.id === now)), next = list[(at + step + list.length) % list.length];
  main.stream.getTracks().forEach((t) => t.stop());
  const opened = await cameraOf({ deviceId: { exact: next.id } }).catch(() => null);
  if (opened) chosen = next.id;
  const stream = opened ?? await cameraOf(picked()).catch(() => null);
  $('turn').disabled = false;
  if (!stream || !main) return main?.stop();
  await main.swap(stream); $('preview').srcObject = stream;
  $('hint').textContent = opened ? `${next.label}. Swipe for another camera.` : `${next.label} would not open.`;
}
$('turn').onclick = () => turn(1);
swiped($('stage'), turn);
$('offer').onclick = () => { location.hash = 'share'; location.reload(); };
// a horizontal swipe on `el`: told -1 or 1 (towards the next is leftwards)
function swiped(el, told) {
  let from = null;
  el.addEventListener('pointerdown', (e) => { from = [e.clientX, e.clientY]; });
  el.addEventListener('pointerup', (e) => {
    if (!from) return;
    const dx = e.clientX - from[0], dy = e.clientY - from[1]; from = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(dy)) told(dx < 0 ? 1 : -1);
  });
}

// ---- a device sharing its cameras: each offered, sent, previewed and stopped on its own
// (named once the camera is allowed, so one is opened first unless one is open already)
async function camerasHere(open = false) {
  if (!open) (await cameraOf({}).catch(() => null))?.getTracks().forEach((t) => t.stop());
  return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput').map((d, k) => ({ id: d.deviceId, label: d.label || `Camera ${k + 1}` }));
}
async function shareSetup() {
  document.body.classList.add('sharing');
  const list = await camerasHere(), several = list.length > 1;
  if (!list.length) return show('Aya needs the camera. Allow it, then reload this page.');
  show(several ? `${list.length} cameras on this device` : list[0].label);
  $('hint').textContent = `${several && PHONE ? 'Swipe to each camera and switch on' : 'Switch on'} the ones to share. Aya accepts each in Mocap > Cameras.`;
  const cards = list.map((c) => cardOf(c, several));
  $('tiles').replaceChildren(...cards.map((c) => c.tile));
  $('dots').replaceChildren(...cards.map(() => document.createElement('i'))); $('dots').hidden = !several;
  // (a camera previews while its card is in view, and lets go once swiped away unless shared, as phones open one at a time)
  const seen = new IntersectionObserver((entries) => entries.forEach((e) => {
    const card = cards.find((c) => c.tile === e.target), k = cards.indexOf(card);
    card.inView = e.isIntersecting; $('dots').children[k].classList.toggle('on', e.isIntersecting);
    previewed(card);
  }), { root: $('tiles'), threshold: 0.6 });
  cards.forEach((c) => seen.observe(c.tile));
}
// one camera's card: its picture, name, state and the switch that shares it
function cardOf(camera, several) {
  const tile = document.createElement('div'), video = Object.assign(document.createElement('video'), { autoplay: true, muted: true, playsInline: true });
  const footer = document.createElement('footer'), named = document.createElement('div'), status = Object.assign(document.createElement('span'), { textContent: 'Not shared' });
  const toggle = Object.assign(document.createElement('button'), { type: 'button', className: 'ui-switch', title: `Share ${camera.label}` });
  toggle.setAttribute('role', 'switch'); toggle.setAttribute('aria-checked', 'false');
  named.append(Object.assign(document.createElement('b'), { textContent: camera.label }), status); footer.append(named, toggle);
  tile.className = 'tile'; tile.append(video, footer);
  const card = { camera, tile, video, status, toggle, as: several ? (name) => `${camera.label} · ${name}` : undefined, preview: null, sent: null, inView: false };
  toggle.onclick = () => (card.sent ? card.sent.stop() : send(card));
  return card;
}
const pick = (card) => ({ deviceId: { exact: card.camera.id } });
async function previewed(card) {
  if (card.sent) return;
  if (!card.inView) { card.preview?.getTracks().forEach((t) => t.stop()); card.preview = card.video.srcObject = null; return; }
  if (card.preview) return;
  const stream = await cameraOf(pick(card)).catch(() => null);
  if (!card.inView || card.sent) return stream?.getTracks().forEach((t) => t.stop());
  card.preview = card.video.srcObject = stream;
  card.status.textContent = stream ? 'Not shared' : 'Shows once the camera in use is let go';
}
async function send(card) {
  card.toggle.disabled = true;
  const stream = card.preview ?? await cameraOf(pick(card)).catch(() => null);
  card.preview = null; card.toggle.disabled = false;
  if (!stream) { card.status.textContent = "Won't open while another camera is in use"; return; }
  card.video.srcObject = stream; card.toggle.setAttribute('aria-checked', 'true');
  card.sent = keep(stream, { as: card.as, device: `${DEVICE}:${card.camera.id}`, pick: () => pick(card) }, (text, state) => {
    card.tile.dataset.state = state; card.status.textContent = text;
    $('sending').classList.toggle('on', [...kept].some((k) => k.live)); $('sending-to').textContent = 'Sending';
    if (state !== 'ended') return;
    card.sent = null; card.video.srcObject = null; card.toggle.setAttribute('aria-checked', 'false');
    previewed(card);
  });
  card.sent.video = card.video;
}

$('stop').onclick = () => [...kept].forEach((k) => k.stop());
// (a camera the device ended while the page was hidden opens again on its return)
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) { scanning?.getTracks().forEach((t) => t.stop()); scanning = null; return; }
  awake();
  for (const k of kept) {
    if (k.stream.getVideoTracks()[0]?.readyState !== 'ended') continue;
    const next = await cameraOf(k.pick()).catch(() => null);
    if (!next) { k.stop(); continue; }
    await k.swap(next);
    (k.video ?? $('preview')).srcObject = next;
  }
});
addEventListener('pagehide', () => [...kept].forEach((k) => k.stop()));
addEventListener('pointerdown', awake);
addEventListener('resize', showGuide);
awake();
if (sharing) shareSetup(); else start();
