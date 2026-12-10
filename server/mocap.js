// The Mocap workspace's files over HTTP:
//   GET /api/mocap/models/<name>.task  a MediaPipe model, fetched once from Hugging Face into data/cache/mocap
//   GET /api/mocap/models/<name>.onnx  an RTMPose model, fetched once from OpenMMLab (its package's end2end.onnx)
//   GET /api/mocap/fetching/<name>     how much of a model is fetched so far: { got, total } bytes
//   GET /api/mocap/wasm/<file>         MediaPipe's WASM fileset, from the pinned package
//   GET /api/mocap/ort/<file>          onnxruntime-web, loaded only when an RTMPose model runs
//   PUT|GET /api/mocap/media/<file>    a take's source video in the project's media/ folder (x-aya-project, else ?project)
import { createReadStream, existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { projectRoot } from './blocks.js';
import { MODELS as RTM } from '../src/mocap/engines.js';

const CACHE = fileURLToPath(new URL('../data/cache/mocap/', import.meta.url));
const WASM = fileURLToPath(new URL('../node_modules/@mediapipe/tasks-vision/wasm/', import.meta.url));
const ORT = fileURLToPath(new URL('../node_modules/onnxruntime-web/dist/', import.meta.url));
const MODELS = {
  'pose_landmarker_lite.task': 'MediaPipe-PoseLandmarker-Lite', 'pose_landmarker_full.task': 'MediaPipe-PoseLandmarker-Full',
  'pose_landmarker_heavy.task': 'MediaPipe-PoseLandmarker-Heavy', 'hand_landmarker.task': 'MediaPipe-HandLandmarker-Full',
  'face_landmarker.task': 'MediaPipe-FaceLandmarker',
};
const TYPES = { '.task': 'application/octet-stream', '.onnx': 'application/octet-stream', '.wasm': 'application/wasm', '.js': 'text/javascript', '.mjs': 'text/javascript', '.webm': 'video/webm', '.mp4': 'video/mp4' };
const FILE = /^[\w.-]+$/;

const typeOf = (name) => TYPES[name.slice(name.lastIndexOf('.'))] ?? 'application/octet-stream';
function sendFile(res, file) {
  res.writeHead(200, { 'content-type': typeOf(file), 'content-length': statSync(file).size, 'cache-control': 'max-age=86400' });
  createReadStream(file).pipe(res);
}
const fail = (res, status, text) => { res.writeHead(status); res.end(text); };
const rtmOf = (name) => name.endsWith('.onnx') && RTM[name.slice(0, -5)];
const sourceOf = (name) => rtmOf(name)?.url ?? `https://huggingface.co/litert-community/${MODELS[name]}/resolve/main/${name}`;
// models being fetched: their bytes so far and in all, and the one fetch each waits on
const fetching = new Map();
async function fetched(url, progress) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  progress.total = +r.headers.get('content-length') || 0;
  const parts = [];
  for await (const part of r.body) { parts.push(part); progress.got += part.length; }
  return Buffer.concat(parts);
}
// a zip's file whose name ends with `end`, read from its central directory
function unzipped(zip, end) {
  const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  for (let at = zip.readUInt32LE(eocd + 16), n = zip.readUInt16LE(eocd + 10); n > 0; n--) {
    const method = zip.readUInt16LE(at + 10), size = zip.readUInt32LE(at + 20), nameLength = zip.readUInt16LE(at + 28), local = zip.readUInt32LE(at + 42);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    if (name.endsWith(end)) {
      const from = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28), data = zip.subarray(from, from + size);
      return method === 8 ? inflateRawSync(data) : data;
    }
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  throw new Error(`no ${end} in the package`);
}
function model(name) {
  const file = join(CACHE, name);
  if (existsSync(file)) return file;
  if (!fetching.has(name)) {
    const progress = { got: 0, total: 0 };
    progress.done = (async () => {
      const bytes = await fetched(sourceOf(name), progress), part = `${file}.part`;
      mkdirSync(CACHE, { recursive: true }); writeFileSync(part, rtmOf(name) ? unzipped(bytes, 'end2end.onnx') : bytes); renameSync(part, file);
      return file;
    })().finally(() => fetching.delete(name));
    fetching.set(name, progress);
  }
  return fetching.get(name).done;
}
const body = (req) => new Promise((done) => { const parts = []; req.on('data', (d) => parts.push(d)); req.on('end', () => done(Buffer.concat(parts))); });

export const mocapServer = () => ({
  name: 'aya-mocap',
  configureServer(server) {
    server.middlewares.use('/api/mocap', async (req, res) => {
      const [, kind, name] = req.url.split('?')[0].split('/').map(decodeURIComponent);
      if (!FILE.test(name ?? '')) return fail(res, 400, 'a file name is letters, digits, dots, _ and -');
      try {
        if (kind === 'models' && (MODELS[name] || rtmOf(name))) return sendFile(res, await model(name));
        if (kind === 'fetching') { const p = fetching.get(name), done = +existsSync(join(CACHE, name)); res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(p ? { got: p.got, total: p.total } : { got: done, total: done })); }
        if (kind === 'wasm' && existsSync(join(WASM, name))) return sendFile(res, join(WASM, name));
        if (kind === 'ort' && existsSync(join(ORT, name))) return sendFile(res, join(ORT, name));
        if (kind !== 'media') return fail(res, 404, `no ${kind} ${name}`);
        const project = req.headers['x-aya-project'] || new URLSearchParams(req.url.split('?')[1]).get('project'), root = projectRoot(project);
        if (!root) return fail(res, 400, 'a project name is letters, digits, _ and -');
        const file = join(root, 'media', name);
        if (req.method === 'PUT') { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, await body(req)); res.writeHead(204); return res.end(); }
        return existsSync(file) ? sendFile(res, file) : fail(res, 404, `no media ${name}`);
      } catch (e) { fail(res, 500, e.message); }
    });
  },
});
