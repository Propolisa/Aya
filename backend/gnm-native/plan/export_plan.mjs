// Records the GPU work loadVit + run would issue, as a plan the native runner replays.
// Usage: node export_plan.mjs <model dir> [size] [--coop]  ->  <model dir>/plan[-size][-coop].json + .bin
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';

const [dir, sizeArg] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const coop = process.argv.includes('--coop');
const size = sizeArg ? Number(sizeArg) : undefined;
const graph = JSON.parse(fs.readFileSync(path.join(dir, 'graph.json'), 'utf8'));

const bin = [];
let binBytes = 0;
const plan = { shards: graph.shards, buffers: [], pipelines: [], groups: [], init: [], run: [] };
let phase = plan.init;

const keep = (bytes) => {
  const at = binBytes;
  bin.push(Buffer.from(bytes));
  binBytes += bytes.byteLength;
  while (binBytes % 4) { bin.push(Buffer.alloc(1)); binBytes++; }
  return [at, bytes.byteLength];
};
const view = (data, offset = 0, length) => {
  const unit = data.BYTES_PER_ELEMENT ?? 1;
  const bytes = ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data);
  return bytes.subarray(offset * unit, length === undefined ? undefined : (offset + length) * unit);
};

class MockBuffer {
  constructor({ size, usage }) { Object.assign(this, { id: plan.buffers.length, size, usage }); plan.buffers.push({ size, usage }); }
  bytes() { return (this.data ??= new Uint8Array(this.size)); }
  async mapAsync() {}
  getMappedRange() { return this.bytes().buffer; }
  unmap() {}
  destroy() {}
}

const execute = (commands) => commands.forEach((c) => {
  if (c.op === 'copy' && c.source.data) c.target.bytes().set(c.source.data.subarray(c.srcOffset, c.srcOffset + c.size), c.dstOffset);
  phase.push(c.op === 'copy' ? { op: 'copy', src: c.source.id, srcOffset: c.srcOffset, dst: c.target.id, dstOffset: c.dstOffset, size: c.size } : c);
});

const device = {
  features: new Set(['subgroups', 'shader-f16']),
  limits: { maxComputeWorkgroupStorageSize: 32768, maxBufferSize: 2 ** 32, maxStorageBufferBindingSize: 2 ** 31 },
  createBuffer: (desc) => new MockBuffer(desc),
  createShaderModule: ({ code }) => ({ code }),
  createComputePipeline: ({ label, compute }) => {
    plan.pipelines.push({ label, code: compute.module.code });
    const id = plan.pipelines.length - 1;
    return { id, getBindGroupLayout: () => ({ pipeline: id }) };
  },
  createBindGroup: ({ layout, entries }) => {
    plan.groups.push({ pipeline: layout.pipeline, entries: entries.map(({ binding, resource: r }) =>
      ({ binding, buffer: r.buffer.id, offset: r.offset ?? 0, size: r.size ?? r.buffer.size - (r.offset ?? 0) })) });
    return { id: plan.groups.length - 1 };
  },
  createCommandEncoder: () => {
    const commands = [];
    return {
      copyBufferToBuffer: (source, srcOffset, target, dstOffset, size) => commands.push({ op: 'copy', source, srcOffset, target, dstOffset, size }),
      beginComputePass: () => {
        const pass = { op: 'pass', dispatches: [] };
        let current = {};
        commands.push(pass);
        return {
          setPipeline: (p) => { current.pipeline = p.id; },
          setBindGroup: (_, g) => { current.group = g.id; },
          dispatchWorkgroups: (x, y = 1, z = 1) => { pass.dispatches.push({ ...current, workgroups: [x, y, z] }); },
          end: () => {},
        };
      },
      finish: () => commands,
    };
  },
  queue: {
    writeBuffer: (buffer, offset, data, dataOffset, length) => {
      const bytes = view(data, dataOffset, length);
      buffer.bytes().set(bytes, offset);
      if (phase === plan.run) plan.input = { buffer: buffer.id, offset, size: bytes.byteLength };
      else if (buffer.id >= graph.shards.length) phase.push({ op: 'write', buffer: buffer.id, offset, bin: keep(bytes) });
    },
    submit: (list) => list.forEach(execute),
    onSubmittedWorkDone: async () => {},
  },
};

globalThis.GPUBufferUsage = { MAP_READ: 1, MAP_WRITE: 2, COPY_SRC: 4, COPY_DST: 8, INDEX: 16, VERTEX: 32, UNIFORM: 64, STORAGE: 128, INDIRECT: 256, QUERY_RESOLVE: 512 };
globalThis.GPUMapMode = { READ: 1, WRITE: 2 };
globalThis.GPUBuffer = MockBuffer;
globalThis.fetch = async (file) => ({
  json: async () => JSON.parse(fs.readFileSync(file, 'utf8')),
  body: Readable.toWeb(fs.createReadStream(file, { highWaterMark: 1 << 24 })),
});

const { loadVit } = await import('./engine.js');
const vit = await loadVit(device, dir, () => {}, { size, coop });
const side = size ?? graph.tensors[graph.inputs[0]].shape[1];
phase = plan.run;
await vit.run(new Uint8Array(side * side * 3));
plan.size = side;
plan.outputs = plan.run.filter((c) => c.op === 'copy').map((c) => ({ buffer: c.dst, size: c.size }));

const name = path.join(dir, `plan${size ? `-${size}` : ''}${coop ? '-coop' : ''}`);
fs.writeFileSync(`${name}.json`, JSON.stringify(plan));
fs.writeFileSync(`${name}.bin`, Buffer.concat(bin));
const dispatches = plan.run.filter((c) => c.op === 'pass').reduce((n, c) => n + c.dispatches.length, 0);
console.log(`${name}: ${plan.buffers.length} buffers, ${plan.pipelines.length} pipelines, ${dispatches} dispatches, ${binBytes} side bytes`);
