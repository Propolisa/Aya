// The capture backend (docs/mocap-engines.md): engines spoken to over a WebSocket as a Worker is, and its state as the dev
// server sees it. With no dev server or no backend running, every choice reads in the browser.
import { reactive } from 'vue';

const LOCAL = ['localhost', '127.0.0.1', '[::1]'];
// a backend on this machine is local, and Aya starts it; any other is shared
export const kindOf = (url) => (LOCAL.includes(new URL(url).hostname) ? 'local' : 'shared');

// a message with a picture as one binary message: a 4-byte little-endian length, that many bytes of JSON header, the picture
export function packFrame(header, picture) {
  const head = new TextEncoder().encode(JSON.stringify(header)), bytes = new Uint8Array(4 + head.length + picture.length);
  new DataView(bytes.buffer).setUint32(0, head.length, true);
  bytes.set(head, 4); bytes.set(picture, 4 + head.length);
  return bytes;
}
export function unpackFrame(bytes) {
  const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true);
  return { header: JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + length))), picture: bytes.subarray(4 + length) };
}

// (`url`, `kind`, `running`, `engines` as GET /api/engines lists them, `starting` while the dev server starts it)
export const backend = reactive({ url: '', kind: 'local', running: false, engines: [], starting: false });
const said = (r) => (r.ok ? r.json().then((state) => Object.assign(backend, state)) : null);
export const refreshBackend = () => fetch('/api/mocap/backend').then(said, () => null);
export const startBackend = () => { backend.starting = true; return fetch('/api/mocap/backend/start', { method: 'POST' }).then(said, () => null).finally(() => { backend.starting = false; }); };
// the state polled while something shows it; the returned function stops
let watching = 0, timer = null;
export function watchBackend(every = 5000) {
  if (!watching++) { refreshBackend(); timer = setInterval(refreshBackend, every); }
  return () => { if (!--watching) clearInterval(timer); };
}

// where a choice reads: on the backend where it runs there and the backend offers its model, else in the browser
export const whereOf = (choice) => (choice.runs?.includes('backend') && backend.running
  && backend.engines.some((e) => e.engine === choice.engine && e.models.includes(choice.model)) ? 'backend' : 'browser');

// a picture as the backend takes it: RGBA rows on this machine, JPEG to a shared one
async function pictureOf(source) {
  const { width, height } = source.visibleRect ?? source, size = [width, height];
  if (backend.kind === 'local' && source.copyTo) {
    const rgba = new Uint8Array(width * height * 4);
    await source.copyTo(rgba, { format: 'RGBA' });
    return { size, format: 'rgba', picture: rgba };
  }
  const canvas = new OffscreenCanvas(width, height), context = canvas.getContext('2d');
  context.drawImage(source, 0, 0);
  if (backend.kind === 'local') return { size, format: 'rgba', picture: new Uint8Array(context.getImageData(0, 0, width, height).data.buffer) };
  return { size, format: 'jpeg', picture: new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer()) };
}

// An engine on the backend, as engineWorker gives it: control messages as JSON, a frame or a read's bitmap as one binary
// message, answers routed to onmessage. Its load is said again on reconnecting; pictures owed when the socket drops are
// each answered with an error, so the camera sends the next
export function remoteWorker(engine, onmessage) {
  const handle = { onmessage }, say = (data) => handle.onmessage({ data });
  let socket = null, load = null, ended = false, tries = 0, owed = 0;
  const open = () => {
    socket = new WebSocket(`${backend.url.replace(/^http/, 'ws')}/api/engines/${engine}`);
    socket.onopen = () => { tries = 0; if (load) socket.send(JSON.stringify(load)); };
    socket.onmessage = ({ data }) => { const answer = JSON.parse(data); if (['found', 'read', 'skipped', 'error'].includes(answer.kind)) owed = Math.max(0, owed - 1); say(answer); };
    socket.onclose = () => {
      for (; owed > 0; owed--) say({ kind: 'error', message: 'The capture backend went away' });
      if (!ended) setTimeout(open, Math.min(5000, 250 * 2 ** tries++));
    };
  };
  open();
  async function send(message) {
    const { frame, bitmap, frames, ...rest } = message, source = frame ?? bitmap;
    frames?.forEach((f) => f.close());
    if (!source) return socket.readyState === WebSocket.OPEN && socket.send(JSON.stringify(rest));
    try {
      if (socket.readyState !== WebSocket.OPEN) return say({ kind: 'error', cam: rest.cam, message: 'Connecting to the capture backend' });
      const { picture, ...header } = await pictureOf(source);
      owed++; socket.send(packFrame({ ...rest, ...header }, picture));
    } finally { source.close(); }
  }
  return Object.assign(handle, {
    postMessage(message) { if (message.kind === 'load') load = message; send(message).catch((e) => say({ kind: 'error', cam: message.cam, message: e.message })); },
    terminate() { ended = true; socket.close(); },
  });
}
