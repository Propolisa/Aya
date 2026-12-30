// The body store on WebGPU: the same arrays as buffers, the same stages as dispatches of the kernels' generated WGSL
// (kernels.wgsl.js, from kernels.js). Host writes reach the GPU as ranges before the next step; positions come back a
// step later while the world reads back, or by sync().
import { STORE_WGSL, STORE_WGSL_STUBS, STORE_PARAMS } from "./kernels.wgsl.js";
import { DISPATCH } from "./layout.js";
import { keyOf } from "./colliders.js";
import { DRAW_WGSL, DRAW_PARAMS } from "./draw.wgsl.js";

const BUFFERS = ["F", "I", "A"];
const SIZE = 64;
// (a dynamic uniform offset steps by at least this)
const STRIDE = 256;

export class GpuStore {
  /** @param {GPUDevice} device */
  constructor(device) {
    this.device = device;
    const storage = { type: "storage" };
    this.layout = device.createBindGroupLayout({
      entries: [
        ...BUFFERS.map((_, k) => ({
          binding: k,
          visibility: GPUShaderStage.COMPUTE,
          buffer: storage,
        })),
        {
          binding: 3,
          visibility: GPUShaderStage.COMPUTE,
          buffer: { type: "uniform" },
        },
        {
          binding: 4,
          visibility: GPUShaderStage.COMPUTE,
          buffer: { type: "uniform", hasDynamicOffset: true },
        },
      ],
    });
    const layout = device.createPipelineLayout({
      bindGroupLayouts: [this.layout],
    });
    this.pipelineLayout = layout;
    this.underWay = new Set();
    this.pending = new Map();
    this.reading = null;
  }

  // the kernels with the world's colliders' externals (its host's, for its programs as laid), made again when those
  // change
  compile(world) {
    const key = keyOf(world.colliderPrograms);
    if (this.module && key === this.laid) return;
    const { module, pipelines } = this.next?.key === key ? this.next : { module: this.moduleOf(world.colliderPrograms, world.host), pipelines: new Map() };
    Object.assign(this, { module, pipelines, laid: key, next: null });
  }

  moduleOf(programs, host) {
    // (with subgroups, lanes evaluating a collider together walk its program together)
    const subgroups = this.device.features.has("subgroups");
    const externals = programs.length && host?.wgsl ? host.wgsl(programs, { subgroups }) : STORE_WGSL_STUBS;
    const enable = subgroups ? "enable subgroups;\ndiagnostic(off, subgroup_uniformity);\n" : "";
    return this.device.createShaderModule({ code: `${enable}${STORE_WGSL}\n${externals}` });
  }

  /** Whether the pipelines of a store to come (its colliders' programs, its steps) are there; those that are not are built
   * while the one in use steps on. One that cannot be built ahead is built as it is first used. */
  ahead(programs, steps, host, draws = false) {
    const key = keyOf(programs), kernels = [...new Set(steps.map((s) => s.kernel))];
    const to = this.module && key === this.laid ? this : this.next?.key === key ? this.next : (this.next = { key, module: this.moduleOf(programs, host), pipelines: new Map() });
    const asked = (this.asked ??= new WeakMap()).get(to.pipelines) ?? new Map();
    this.asked.set(to.pipelines, asked);
    for (const kernel of kernels) {
      if (to.pipelines.has(kernel) || asked.has(kernel)) continue;
      asked.set(kernel, false);
      this.await({ layout: this.pipelineLayout, compute: { module: to.module, entryPoint: kernel } }, (built) => to.pipelines.set(kernel, built), () => asked.set(kernel, true));
    }
    if (draws && !this.drawPipeline && this.drawAsked === undefined) {
      this.drawAsked = false;
      this.await(this.drawProgram(), (built) => (this.drawPipeline ??= built), () => (this.drawAsked = true));
    }
    return kernels.every((kernel) => to.pipelines.has(kernel) || asked.get(kernel)) && (!draws || !!this.drawPipeline || this.drawAsked);
  }

  /** Its pipelines built for every stage the world steps, the driver compiling them while the page goes on: asked again
   * till they are there for the world as it is by then, whatever joined it meanwhile. */
  async prepare(world) {
    while (!this.ahead(world.colliderPrograms, world.steps, world.host, !!world.drawing)) await Promise.all(this.underWay);
  }

  pipeline(kernel) {
    if (!this.pipelines.has(kernel))
      this.pipelines.set(
        kernel,
        this.device.createComputePipeline({
          layout: this.pipelineLayout,
          compute: { module: this.module, entryPoint: kernel },
        }),
      );
    return this.pipelines.get(kernel);
  }

  /** Take the world's whole store (on build, or when the world moves here). */
  load(world) {
    // (what a batch holds for the store in use is submitted to it first)
    if (this.batch && this.buffers) {
      this.upload();
      this.submit(this.batch);
      this.batch = { ...this.batch, used: 0, copies: [], passes: [] };
    }
    const { device } = this,
      kept = world.carry && this.buffers;
    // (the writes it holds go to the store in use first, so the points it keeps are as the host left them)
    if (kept) this.upload();
    else for (const b of this.buffers ?? []) b.destroy();
    this.compile(world);
    this.arrays = world.arrays;
    this.params?.destroy();
    this.uploads?.destroy();
    this.uploads = null;
    this.staging?.destroy();
    const usage =
      GPUBufferUsage.STORAGE |
      GPUBufferUsage.COPY_DST |
      GPUBufferUsage.COPY_SRC;
    this.buffers = BUFFERS.map((name) => {
      const array = world.arrays[name];
      const buffer = device.createBuffer({
        size: Math.max(16, array.byteLength),
        usage,
      });
      device.queue.writeBuffer(buffer, 0, array);
      return buffer;
    });
    if (kept) {
      const encoder = device.createCommandEncoder(), { spans } = world.carry;
      for (let k = 0; k < spans.length; k += 3) encoder.copyBufferToBuffer(kept[0], 4 * spans[k], this.buffers[0], 4 * spans[k + 1], 4 * spans[k + 2]);
      device.queue.submit([encoder.finish()]);
      for (const b of kept) b.destroy();
    }
    this.paramBytes = new ArrayBuffer(
      Math.ceil((4 * STORE_PARAMS.length) / 16) * 16,
    );
    this.params = device.createBuffer({
      size: this.paramBytes.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.replan(world);
    this.xRange = [world.layout.offsets.x * 4, world.W.x.byteLength];
    this.staging = device.createBuffer({
      size: Math.max(16, this.xRange[1]),
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    this.reading = null;
    this.pending = new Map();
    this.copied = new Float32Array(world.W.aimTo.length);
    this.was = Float32Array.from(world.W.aimTo);
    this.loadDraw(world);
  }

  await(program, built, failed) {
    const under = this.device.createComputePipelineAsync(program).then(built, failed).finally(() => this.underWay.delete(under));
    this.underWay.add(under);
  }

  drawProgram() {
    const { device } = this, buffer = (type) => ({ visibility: GPUShaderStage.COMPUTE, buffer: { type } });
    this.drawLayout ??= device.createBindGroupLayout({
      entries: ["storage", "storage", "storage", "storage", "uniform", "uniform"].map((type, binding) => ({ binding, ...buffer(type) })),
    });
    return { layout: device.createPipelineLayout({ bindGroupLayouts: [this.drawLayout] }), compute: { module: device.createShaderModule({ code: DRAW_WGSL }), entryPoint: "drawPrep" } };
  }

  // ---- the draw prep: its tables in buffers of their own, its vertices written into the renderer's storage buffer
  loadDraw(world) {
    const { device } = this;
    for (const b of this.drawTables ?? []) b.destroy();
    this.drawTables = null;
    if (!world.drawing) return;
    this.drawPipeline ??= device.createComputePipeline(this.drawProgram());
    const { arrays, layout } = world.drawing.tables;
    const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
    this.drawTables = [arrays.DF, arrays.DI].map((array) => {
      const buffer = device.createBuffer({ size: Math.max(16, array.byteLength), usage });
      device.queue.writeBuffer(buffer, 0, array);
      return buffer;
    });
    const params = new ArrayBuffer(Math.ceil((4 * DRAW_PARAMS.length) / 16) * 16);
    const ints = new Int32Array(params);
    DRAW_PARAMS.forEach(([name], k) => {
      if (!name.startsWith("o_")) return;
      const field = name.slice(2);
      ints[k] = layout.offsets[field] ?? world.layout.offsets[field];
    });
    this.drawParams = params;
    this.drawUniforms = [params.byteLength, 16].map((size) => device.createBuffer({ size, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }));
    this.drawTables.push(...this.drawUniforms);
    device.queue.writeBuffer(this.drawUniforms[1], 0, Int32Array.of(layout.counts.vertices, 0, 0, 0));
    this.drawInto = null;
  }

  draw(world, into) {
    const { device } = this;
    // (points put elsewhere since the last step, as a reset does, are drawn where they are now)
    this.upload();
    const { arrays, layout } = world.drawing.tables;
    const shares = layout.offsets.partShare, last = layout.offsets.partThick + layout.counts.parts;
    device.queue.writeBuffer(this.drawTables[0], 4 * shares, arrays.DF, shares, last - shares);
    const floats = new Float32Array(this.drawParams);
    for (const name of ["drawDt", "drawAlpha"]) floats[DRAW_PARAMS.findIndex(([n]) => n === name)] = world.drawing.runner.W[name];
    device.queue.writeBuffer(this.drawUniforms[0], 0, this.drawParams);
    if (this.drawInto !== into) {
      this.drawInto = into;
      const [DF, DI, P, D] = this.drawTables;
      this.drawGroup = device.createBindGroup({
        layout: this.drawLayout,
        entries: [this.buffers[0], DF, DI, into, P, D].map((buffer, binding) => ({ binding, resource: { buffer } })),
      });
    }
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.drawPipeline);
    pass.setBindGroup(0, this.drawGroup);
    pass.dispatchWorkgroups(Math.ceil(layout.counts.vertices / SIZE));
    pass.end();
    device.queue.submit([encoder.finish()]);
  }

  /** The world's dispatches (its plan) taken up, its state on the GPU kept. */
  replan(world) {
    const { device } = this;
    this.dispatches?.destroy();
    this.steps = world.steps;
    const table = new ArrayBuffer(Math.max(1, this.steps.length) * STRIDE);
    this.steps.forEach((s, k) => {
      const ints = new Int32Array(table, k * STRIDE, DISPATCH.length);
      DISPATCH.forEach(([name], m) => (ints[m] = s[name]));
    });
    this.dispatches = device.createBuffer({
      size: table.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(this.dispatches, 0, table);
    this.group = device.createBindGroup({
      layout: this.layout,
      entries: [
        ...this.buffers.map((buffer, k) => ({
          binding: k,
          resource: { buffer },
        })),
        { binding: 3, resource: { buffer: this.params } },
        {
          binding: 4,
          resource: { buffer: this.dispatches, size: 4 * DISPATCH.length },
        },
      ],
    });
  }

  /** A host write to a view of the store, uploaded before the next step (one span a view, so many sets' writes are one upload). */
  touched(view, from = 0, to = view.length) {
    const span = this.pending.get(view);
    this.pending.set(view, span ? [Math.min(span[0], from), Math.max(span[1], to)] : [from, to]);
  }

  // the host's writes since the last step put in the store: written now, or, in a batch, kept to be copied in before
  // the step that follows them
  upload() {
    const { device } = this;
    for (const [view, [from, to]] of this.pending) {
      const k = BUFFERS.findIndex(
        (name) => this.arrays[name].buffer === view.buffer,
      );
      const at = view.byteOffset + 4 * from, size = 4 * (to - from);
      if (this.batch) this.batch.copies.push(this.kept(view.buffer, at, size), this.buffers[k], at, size);
      else device.queue.writeBuffer(this.buffers[k], at, view.buffer, at, size);
    }
    this.pending.clear();
  }

  // (bytes put in the batch's upload, answering where)
  kept(buffer, at, size) {
    const b = this.batch;
    if (b.used + size > b.bytes.length) {
      const grown = new Uint8Array(Math.max(2 * b.bytes.length, b.used + size));
      grown.set(b.bytes.subarray(0, b.used));
      b.bytes = this.gathered = grown;
    }
    b.bytes.set(new Uint8Array(buffer, at, size), b.used);
    return (b.used += size) - size;
  }

  /** Every step run inside one submit: their uploads written at once and copied in before each step's pass. */
  batched(run) {
    // (the bytes it gathers stay from one to the next, as many as the most needed)
    this.batch = { bytes: (this.gathered ??= new Uint8Array(1 << 16)), used: 0, copies: [], passes: [] };
    try {
      run();
    } finally {
      const b = this.batch;
      this.batch = null;
      this.submit(b);
    }
  }

  submit(b) {
    const { device } = this;
    const passes = b.passes;
    if (!passes.length && !b.copies.length) return;
    if (!this.uploads || this.uploads.size < b.used) {
      this.uploads?.destroy();
      this.uploads = device.createBuffer({ size: Math.ceil(b.bytes.length / 4) * 4, usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
    }
    device.queue.writeBuffer(this.uploads, 0, b.bytes.buffer, 0, Math.ceil(b.used / 4) * 4);
    const encoder = device.createCommandEncoder();
    const copy = (copies) => { for (let k = 0; k < copies.length; k += 4) encoder.copyBufferToBuffer(this.uploads, copies[k], copies[k + 1], copies[k + 2], copies[k + 3]); };
    for (const { copies, dispatches } of passes) copy(copies), this.encode(encoder, dispatches);
    copy(b.copies);
    if (passes.length) this.finish(encoder, b.world);
    else device.queue.submit([encoder.finish()]);
  }

  // the steps' dispatches in one pass
  encode(encoder, dispatches) {
    const pass = encoder.beginComputePass();
    for (const k of dispatches) {
      const s = this.steps[k];
      pass.setPipeline(this.pipeline(s.kernel));
      pass.setBindGroup(0, this.group, [k * STRIDE]);
      pass.dispatchWorkgroups(Math.ceil(s.count / SIZE));
    }
    pass.end();
  }

  step(world) {
    const W = world.W;
    this.upload();
    const ints = new Int32Array(this.paramBytes);
    const floats = new Float32Array(this.paramBytes);
    STORE_PARAMS.forEach(([name, type], k) => {
      const value = name.startsWith("o_")
        ? world.layout.offsets[name.slice(2)]
        : W[name];
      if (type === "i32") ints[k] = value;
      else floats[k] = value;
    });
    const dispatches = [];
    this.steps.forEach((s, k) => {
      if (s.count && !(s.when && !W[s.when])) dispatches.push(k);
    });
    const b = this.batch;
    if (b) {
      b.copies.push(this.kept(this.paramBytes, 0, this.paramBytes.byteLength), this.params, 0, this.paramBytes.byteLength);
      b.passes.push({ copies: b.copies, dispatches });
      b.copies = [];
      b.world = world;
      return;
    }
    this.device.queue.writeBuffer(this.params, 0, this.paramBytes);
    const encoder = this.device.createCommandEncoder();
    this.encode(encoder, dispatches);
    this.finish(encoder, world);
  }

  /** The measured field as the step measure ran in ends, read back when it lands. */
  measured(world) {
    return new Promise((resolve) => (this.measuring ??= []).push(resolve));
  }

  // (measured copied out after what is encoded, and handed on once mapped)
  readMeasured(encoder, world) {
    const waiting = this.measuring;
    if (!waiting) return;
    this.measuring = null;
    const n = world.W.pointCount, { offsets } = world.layout;
    const staging = this.device.createBuffer({ size: Math.max(16, 16 * n), usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    if (n) {
      encoder.copyBufferToBuffer(this.buffers[0], 4 * offsets.measured, staging, 0, 12 * n);
      encoder.copyBufferToBuffer(this.buffers[0], 4 * offsets.away, staging, 12 * n, 4 * n);
    }
    return async () => {
      await staging.mapAsync(GPUMapMode.READ);
      const read = staging.getMappedRange().slice(0);
      staging.destroy();
      const answer = { values: new Float32Array(read, 0, 3 * n), away: new Float32Array(read, 12 * n, n) };
      for (const resolve of waiting) resolve(answer);
    };
  }

  // submitted, with the positions' copy back when the world reads back and none is under way
  finish(encoder, world) {
    const W = world.W;
    const measured = this.readMeasured(encoder, world);
    if (!world.readBack) {
      this.device.queue.submit([encoder.finish()]);
      return measured?.();
    }
    if (!this.reading)
      encoder.copyBufferToBuffer(
        this.buffers[0],
        this.xRange[0],
        this.staging,
        0,
        this.xRange[1],
      );
    this.device.queue.submit([encoder.finish()]);
    measured?.();
    // (until the copy lands, the host's positions move with their targets, so a slow readback draws the cloth on its
    // body, not left behind)
    const { x, aimTo: target } = W;
    for (let k = 0; k < x.length; k++) x[k] += target[k] - this.was[k];
    this.was.set(target);
    if (!this.reading) {
      this.copied.set(target);
      this.reading = this.read(world);
    }
  }

  // positions back into the host's view of x when the copy lands, moved on with their targets since (none when the
  // store was taken anew meanwhile)
  async read(world) {
    const staging = this.staging;
    try {
      await staging.mapAsync(GPUMapMode.READ);
    } catch {
      return;
    }
    if (staging === this.staging) {
      const landed = new Float32Array(staging.getMappedRange());
      const { x, aimTo: target } = world.W;
      for (let k = 0; k < x.length; k++)
        x[k] = landed[k] + target[k] - this.copied[k];
    }
    staging.unmap();
    if (staging === this.staging) this.reading = null;
  }

  /** The whole store back into the host's arrays (to move the world to the CPU, or for tests). */
  async sync(world) {
    await this.reading;
    const { device } = this;
    const copies = BUFFERS.map((name, k) => {
      const buffer = device.createBuffer({
        size: this.buffers[k].size,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      });
      return [name, buffer, k];
    });
    const encoder = device.createCommandEncoder();
    for (const [, buffer, k] of copies)
      encoder.copyBufferToBuffer(this.buffers[k], 0, buffer, 0, buffer.size);
    device.queue.submit([encoder.finish()]);
    for (const [name, buffer] of copies) {
      await buffer.mapAsync(GPUMapMode.READ);
      const array = world.arrays[name];
      array.set(
        new array.constructor(buffer.getMappedRange(), 0, array.length),
      );
      buffer.destroy();
    }
  }

  destroy() {
    for (const b of [...(this.buffers ?? []), ...(this.drawTables ?? [])]) b.destroy();
    this.params?.destroy();
    this.uploads?.destroy();
    this.staging?.destroy();
  }
}
