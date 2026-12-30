// The body store on WebGL 2, in a context it is given (a renderer's own, so what it draws can read the store's textures
// with no readback): the standard GPGPU technique. Each field lies in lanes of RGBA float or int texture pages
// (gl-layout.js), a texel a row; each kernel is a fragment pass over the table it writes (kernels.glsl.js), into a second
// copy of the pages it writes, which then become current. The point grid, built with atomics elsewhere, is drawn here:
// each layer a pass of the points as GL_POINTS onto their cells, the smallest index kept by the depth test. It sets the
// GL state it needs and leaves the context with no framebuffer, program or vertex array bound; a renderer that caches
// GL state resets its cache after a step.
import { STORE_GLSL, STORE_GLSL_STUBS } from "./kernels.glsl.js";
import { glLayout, TEXELS as WIDTH } from "./gl-layout.js";
import { FIELDS, SCALARS, DISPATCH } from "./layout.js";
import { SLOTS } from "./kernels.js";
import { keyOf } from "./colliders.js";
import { DRAW_GLSL } from "./draw.glsl.js";
import { DRAW_FIELDS, DRAW_SCALARS } from "./draw-layout.js";

const NONE = 2147483647;
// (the grid's left-out queries in flight at most: a step asks a pair while fewer are)
const ASKED = 8;
// The cells' depth the points ask for where they lie: half again the most in a cell, to a power of two, so cloth as
// laid out (layers, folds) fills no cell, never more than MOST_DEEP. It follows the points as they move: twice as deep
// once a full cell leaves a point out, half as deep once SETTLED answers in a row say half the depth would leave none
// out. (the cells by their places, before kernels.js cellOf hashes them; a point not yet placed lies far off)
const MOST_DEEP = 64, SETTLED = 240;
function capacityFor(W) {
  const counts = new Map();
  let most = 0;
  for (let i = 0; i < W.pointCount; i++) {
    const p = [0, 1, 2].map((e) => W.x[3 * i + e]), set = W.instance[i];
    if (!p.every((v) => Math.abs(v) < 1e30)) continue;
    const key = `${p.map((v) => Math.floor(v / W.instanceContactRange[set])).join()},${set}`, n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    most = Math.max(most, n);
  }
  return Math.min(MOST_DEEP, 2 ** Math.ceil(Math.log2(Math.max(1, 1.5 * most))));
}
const LAYOUT = glLayout();
const LANES = new Map(LAYOUT.fields);
const WIDTHS = new Map(FIELDS.map(([name, , , width]) => [name, width]));
const DRAW_LAYOUT = glLayout(DRAW_FIELDS.map(([name, array, table, width]) => [name, array === "DI" ? "I" : "F", table, width]));
const DRAW_LANES = new Map(DRAW_LAYOUT.fields);
const WRITTEN = new Set(["pointsF", "slotsF", "cellPlacesI", "verticesF"]);
const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;
// The grid without atomics: each cell keeps its cellCapacity smallest point indices, a layer a pass. (the cell a point
// lies in, as kernels.js cellOf)
const GRID = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp isampler2D;
uniform sampler2D t_x, t_instanceContactRange;
uniform isampler2D t_cells, t_instance;
uniform int u_width, u_height, u_layer, u_cellCapacity, u_cells, u_pointCount, u_lane;
flat out int v_point;
ivec2 at(int row) { return ivec2(row % u_width, row / u_width); }
int cellOf(vec3 p, int n) {
  float h = 1.0 / texelFetch(t_instanceContactRange, at(n), 0)[${LANES.get("instanceContactRange").lane & 3}];
  ivec3 c = ivec3(floor(p * h));
  int hashed = (c.x * 73856093) ^ (c.y * 19349663) ^ (c.z * 83492791) ^ (n * 50331653);
  int m = hashed - u_cells * (hashed / u_cells);
  return m < 0 ? m + u_cells : m;
}
int cellOfPoint(int i) {
  vec4 texel = texelFetch(t_x, at(i), 0);
  int n = texelFetch(t_instance, at(i), 0)[${LANES.get("instance").lane & 3}];
  return cellOf(u_lane == 0 ? texel.xyz : texel.yzw, n);
}
`;
// (a point's place in the layer drawn, behind the points kept below it)
const LAYER_VERTEX = `${GRID}
void main() {
  int i = gl_VertexID;
  int row = u_cellCapacity * cellOfPoint(i) + u_layer;
  int below = u_layer > 0 ? texelFetch(t_cells, at(row - 1), 0).x : -1;
  v_point = i;
  gl_PointSize = 1.0;
  if (i <= below) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec2 t = (vec2(at(row)) + 0.5) / vec2(float(u_width), float(u_height));
  gl_Position = vec4(t * 2.0 - 1.0, float(i) / float(u_pointCount) * 2.0 - 1.0, 1.0);
}
`;
const LAYER_FRAGMENT = `#version 300 es
precision highp int;
flat in int v_point;
layout(location = 0) out ivec4 cell;
layout(location = 1) out ivec4 spare;
void main() { cell = spare = ivec4(v_point); }
`;
// (a point its cell would leave out were it u_layer + 1 deep, drawn onto a single texel an occlusion query counts)
const LEFT_OUT_VERTEX = `${GRID}
void main() {
  int i = gl_VertexID;
  int last = texelFetch(t_cells, at(u_cellCapacity * cellOfPoint(i) + u_layer), 0).x;
  gl_PointSize = 1.0;
  v_point = i;
  gl_Position = last != ${NONE} && i > last ? vec4(0.0, 0.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}
`;
const LEFT_OUT_FRAGMENT = `#version 300 es
precision highp float;
out vec4 f;
void main() { f = vec4(1.0); }
`;

// A set's points as GL_POINTS (gl_VertexID a point), those of other sets and those failing `keep` drawn off screen
const POINTS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp isampler2D;
uniform sampler2D t_x, t_calm;
uniform isampler2D t_instance;
uniform int u_width, u_lane, u_instanceIndex, u_mode;
uniform float u_quiet;
ivec2 at(int row) { return ivec2(row % u_width, row / u_width); }
vec3 lanes(vec4 t) { return u_lane == 0 ? t.xyz : t.yzw; }
bool mine(int i) { return texelFetch(t_instance, at(i), 0)[${LANES.get("instance").lane & 3}] == u_instanceIndex; }
`;
// (its positions onto its texels of the calm texture: where it was when it last moved)
const CALM_VERTEX = `${POINTS}
flat out vec4 v_x;
void main() {
  int i = gl_VertexID;
  v_x = texelFetch(t_x, at(i), 0);
  gl_PointSize = 1.0;
  vec2 t = (vec2(at(i)) + 0.5) / vec2(textureSize(t_x, 0));
  gl_Position = mine(i) ? vec4(t * 2.0 - 1.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}
`;
const CALM_FRAGMENT = `#version 300 es
precision highp float;
flat in vec4 v_x;
out vec4 f;
void main() { f = v_x; }
`;
// (a point onto the single texel an occlusion query counts when it has no place (mode 0) or has moved further than
// u_quiet from its calm place on an axis (mode 1); comparisons, not isnan, which a fast-math driver may drop)
const WATCH_VERTEX = `${POINTS}
void main() {
  int i = gl_VertexID;
  vec3 p = lanes(texelFetch(t_x, at(i), 0)), d = abs(p - lanes(texelFetch(t_calm, at(i), 0)));
  bool placed = abs(p.x) < 1e30 && abs(p.y) < 1e30 && abs(p.z) < 1e30;
  bool hit = u_mode == 0 ? !placed : (d.x > u_quiet || d.y > u_quiet || d.z > u_quiet);
  gl_PointSize = 1.0;
  gl_Position = mine(i) && hit ? vec4(0.0, 0.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}
`;
const WATCH_FRAGMENT = LEFT_OUT_FRAGMENT;

export class GlStore {
  /** @param {WebGL2RenderingContext} gl */
  constructor(gl) {
    this.gl = gl;
    this.strideless = true;
    if (!gl.getExtension("EXT_color_buffer_float"))
      throw new Error("this WebGL 2 cannot draw into float textures");
    this.vao = gl.createVertexArray();
    this.framebuffer = gl.createFramebuffer();
    this.reading = gl.createFramebuffer();
    // (the kernels calling the colliders' externals wait for compile, so none is deleted while the driver builds it)
    this.programs = new Map(
      Object.entries(STORE_GLSL)
        .filter(([, p]) => !p.external)
        .map(([kernel, p]) => [kernel, this.program(VERTEX, p.code, p)]),
    );
    this.laid = null;
    const grid = { samplers: ["x", "cells", "instance", "instanceContactRange"], outputs: [] };
    this.grid = this.program(LAYER_VERTEX, LAYER_FRAGMENT, grid);
    this.leftOut = this.program(LEFT_OUT_VERTEX, LEFT_OUT_FRAGMENT, grid);
    this.drawPrep = this.program(VERTEX, DRAW_GLSL.drawPrep.code, DRAW_GLSL.drawPrep);
    const points = { samplers: ["x", "calm", "instance"], outputs: [] };
    this.calming = this.program(CALM_VERTEX, CALM_FRAGMENT, points);
    this.watching = this.program(WATCH_VERTEX, WATCH_FRAGMENT, points);
    this.watches = new Map();
    this.steps = 0;
    this.counted = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.counted);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, 1, 1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.leftOutQueries = [];
    this.settled = 0;
    this.pending = new Map();
  }

  // (compiled and linked with no status asked, so the driver builds them all at once, off the page's thread where it can)
  program(vertex, fragment, { samplers, outputs }) {
    const gl = this.gl;
    const shader = (type, code) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, code);
      gl.compileShader(s);
      return s;
    };
    const program = gl.createProgram();
    const shaders = [shader(gl.VERTEX_SHADER, vertex), shader(gl.FRAGMENT_SHADER, fragment)];
    for (const s of shaders) gl.attachShader(program, s);
    gl.linkProgram(program);
    return { program, shaders, samplers, outputs };
  }

  // the kernels calling the colliders' externals made again with the world's (its host's, for its programs as laid)
  // when those change; checked by check() or, once the rest are, at once
  compile(world) {
    const programs = world.colliderPrograms, key = keyOf(programs);
    if (key === this.laid) return;
    const externals = programs.length && world.host?.glsl ? world.host.glsl(programs) : STORE_GLSL_STUBS;
    for (const [kernel, p] of Object.entries(STORE_GLSL))
      if (p.external) {
        const made = this.program(VERTEX, `${p.code}\n${externals}`, p);
        if (this.checked) this.linked(made);
        if (this.programs.has(kernel)) this.gl.deleteProgram(this.programs.get(kernel).program);
        this.programs.set(kernel, made);
      }
    this.laid = key;
  }

  /** Its programs built: waits, polling, while the driver compiles them (KHR_parallel_shader_compile), then checks them. */
  async prepare(world) {
    if (world) this.compile(world);
    const gl = this.gl;
    const parallel = gl.getExtension("KHR_parallel_shader_compile");
    while (parallel && !this.all().every((p) => gl.getProgramParameter(p.program, parallel.COMPLETION_STATUS_KHR)))
      await new Promise((next) => setTimeout(next, 16));
    this.check();
  }

  all() {
    return [...this.programs.values(), this.grid, this.leftOut, this.drawPrep, this.calming, this.watching];
  }

  // (each program linked or why not, once; load asks too, for a store taken without prepare)
  check() {
    if (this.checked) return;
    for (const p of this.all()) this.linked(p);
    this.checked = true;
  }

  linked(p) {
    const gl = this.gl;
    const { program, shaders, samplers } = p;
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(shaders.map((s) => gl.getShaderInfoLog(s)).join("") || gl.getProgramInfoLog(program) || "program");
    const uniform = (name) => gl.getUniformLocation(program, name);
    Object.assign(p, {
      samplers: samplers.map((name) => [name, uniform(`t_${name}`)]),
      scalars: [
        ...SCALARS,
        ...DISPATCH,
        ...DRAW_SCALARS,
        ["width", "i32"],
        ["height", "i32"],
        ["lane", "i32"],
        ["layer", "i32"],
        ["cellCapacity", "i32"],
        ["instanceIndex", "i32"],
        ["mode", "i32"],
        ["quiet", "f32"],
      ].map(([name, type]) => [name, type, uniform(`u_${name}`)]),
    });
  }

  /** Take the world's whole store (on build, or when the world moves here). */
  load(world) {
    const gl = this.gl;
    this.compile(world);
    this.check();
    // (the writes it holds go to the store in use first, so the points it keeps are as the host left them)
    let kept = null;
    if (world.carry && this.pages?.pointsF_0) {
      this.flush({ W: this.W });
      kept = this.held();
    } else this.release();
    this.W = world.W;
    world.cellCapacity = Math.max(world.cellCapacity, capacityFor(world.W));
    this.pages = {};
    for (const [group, { pages, type, table }] of Object.entries(
      LAYOUT.groups,
    )) {
      const field = LAYOUT.fields.find(([, l]) => l.group === group)[0];
      // (the cells' places as deep as the world's cellCapacity, which may have grown since its arrays were laid out)
      const rows = Math.max(
        Math.ceil(world.W[field].length / WIDTHS.get(field)),
        group === "cellPlacesI" ? world.W.cells * world.cellCapacity : 0,
      );
      this.makePages(group, pages, type, table, rows);
    }
    const cells = this.pages.cellPlacesI_0;
    cells.spare = this.texture(cells.type, cells.height);
    this.depth = this.depthOf(cells.height);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.pending = new Map();
    for (const [name] of FIELDS)
      this.pack(
        world,
        name,
        0,
        Math.ceil(world.W[name].length / WIDTHS.get(name)),
      );
    this.cellStarts(world);
    for (const page of Object.keys(this.pages)) this.upload(page, 0, Infinity);
    if (kept) {
      this.keep(kept.pages, world.carry.runs);
      this.release(kept);
    }
    // (a new store's calm places are unknown: each set watched is calmed again before it is watched)
    this.calmPlaces = this.texture("f32", this.pages[this.positions().page].height);
    for (const w of this.watches.values()) this.restart(w);
    this.was = Float32Array.from(world.W.aimTo);
    this.drawPages = [];
    this.loadDraw(world);
  }

  makePages(group, pages, type, table, rows) {
    const height = Math.max(1, Math.ceil(rows / WIDTH));
    const make = () => this.texture(type, height);
    const Data = type === "f32" ? Float32Array : Int32Array;
    for (let k = 0; k < pages; k++)
      this.pages[`${group}_${k}`] = {
        group,
        table,
        type,
        height,
        front: make(),
        back: WRITTEN.has(group) ? make() : null,
        data: new Data(4 * WIDTH * height),
      };
  }

  // ---- the draw prep: its tables on pages of their own beside the store's, its vertices drawn into the renderer's
  // buffer by copying their two pages there (positions, then normals)
  loadDraw(world) {
    for (const name of this.drawPages ?? []) {
      const page = this.pages[name];
      for (const t of [page.front, page.back]) if (t) this.gl.deleteTexture(t);
      delete this.pages[name];
    }
    this.drawPages = [];
    if (!world.drawing) return;
    const views = world.drawing.runner.W;
    const before = new Set(Object.keys(this.pages));
    for (const [group, { pages, type, table }] of Object.entries(DRAW_LAYOUT.groups)) {
      const [field, { width }] = DRAW_LAYOUT.fields.find(([, l]) => l.group === group);
      this.makePages(group, pages, type, table, Math.ceil(views[field].length / width));
    }
    this.drawPages = Object.keys(this.pages).filter((name) => !before.has(name));
    for (const [name] of DRAW_FIELDS) this.packDraw(world, name);
    for (const page of this.drawPages) this.upload(page, 0, Infinity);
  }

  packDraw(world, name) {
    const { group, lane, width } = DRAW_LANES.get(name);
    const values = world.drawing.runner.W[name];
    for (let c = 0; c < width; c++) {
      const { data } = this.pages[`${group}_${(lane + c) >> 2}`];
      for (let r = 0; r < values.length / width; r++) data[4 * r + ((lane + c) & 3)] = values[width * r + c];
    }
  }

  drawFormat(vertices) {
    const block = 16 * WIDTH * Math.max(1, Math.ceil(vertices / WIDTH));
    return { bytes: 2 * block, stride: 16, position: 0, normal: block };
  }

  draw(world, into) {
    const gl = this.gl;
    const { counts } = world.drawing.tables.layout;
    for (const name of ["partShare", "partAim", "partThick"]) this.packDraw(world, name);
    this.upload("partsF_0", 0, Infinity);
    gl.bindVertexArray(this.vao);
    for (const cap of [gl.BLEND, gl.DEPTH_TEST, gl.CULL_FACE, gl.SCISSOR_TEST, gl.STENCIL_TEST]) gl.disable(cap);
    gl.colorMask(true, true, true, true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    this.pass(world, { colourOffset: 0, count: counts.vertices, drawDt: world.drawing.runner.W.drawDt, drawAlpha: world.drawing.runner.W.drawAlpha }, this.drawPrep);
    const { normal } = this.drawFormat(counts.vertices);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.reading);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, into);
    for (const [page, at] of [["verticesF_0", 0], ["verticesF_1", normal]]) {
      const { front, height } = this.pages[page];
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, front, 0);
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      gl.readPixels(0, 0, WIDTH, height, gl.RGBA, gl.FLOAT, at);
    }
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.unbind();
  }

  texture(type, height) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(
      gl.TEXTURE_2D,
      1,
      type === "f32" ? gl.RGBA32F : gl.RGBA32I,
      WIDTH,
      height,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return t;
  }

  depthOf(height) {
    const gl = this.gl;
    const depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT32F, WIDTH, height);
    return depth;
  }

  // (its cells' places fixed: cellCapacity a cell)
  cellStarts(world) {
    const { data } = this.pages.cellsI_0;
    for (let c = 0; c < world.W.cells; c++) {
      data[4 * c] = world.cellCapacity * c;
      data[4 * c + 1] = world.cellCapacity * (c + 1);
    }
  }

  // (the cells' places made room for the world's cellCapacity)
  cellsFor(world) {
    const gl = this.gl;
    const cells = this.pages.cellPlacesI_0;
    for (const t of [cells.front, cells.back, cells.spare]) gl.deleteTexture(t);
    gl.deleteRenderbuffer(this.depth);
    cells.height = Math.ceil((world.W.cells * world.cellCapacity) / WIDTH);
    cells.data = new Int32Array(4 * WIDTH * cells.height);
    for (const k of ["front", "back", "spare"]) cells[k] = this.texture(cells.type, cells.height);
    this.depth = this.depthOf(cells.height);
    this.cellStarts(world);
    this.upload("cellsI_0", 0, Infinity);
  }

  replan() {}

  /** A host write to a view of the store, uploaded before the next step (one span a view, so many sets' writes are one upload). */
  touched(view, from = 0, to = view.length) {
    const span = this.pending.get(view);
    this.pending.set(view, span ? [Math.min(span[0], from), Math.max(span[1], to)] : [from, to]);
  }

  // rows a to b of a field into its pages' host copies; the pages touched
  pack(world, name, a, b) {
    const { group, lane } = LANES.get(name);
    const width = WIDTHS.get(name);
    const values = world.W[name];
    const touched = new Set();
    for (let c = 0; c < width; c++) {
      const page = `${group}_${(lane + c) >> 2}`;
      const { data } = this.pages[page];
      const at = (lane + c) & 3;
      for (let r = a; r < b; r++) data[4 * r + at] = values[width * r + c];
      touched.add(page);
    }
    return touched;
  }

  upload(page, a, b) {
    const gl = this.gl;
    const { front, type, height, data } = this.pages[page];
    const y0 = Math.floor(a / WIDTH);
    const y1 = Math.min(height, Math.ceil(Math.min(b, WIDTH * height) / WIDTH));
    if (y1 <= y0) return;
    gl.bindTexture(gl.TEXTURE_2D, front);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      y0,
      WIDTH,
      y1 - y0,
      type === "f32" ? gl.RGBA : gl.RGBA_INTEGER,
      type === "f32" ? gl.FLOAT : gl.INT,
      data,
      4 * WIDTH * y0,
    );
  }

  flush(world) {
    const spans = new Map();
    for (const [view, [from, to]] of this.pending) {
      const name = FIELDS.find(([n]) => world.W[n] === view)?.[0];
      if (!name) continue;
      const width = WIDTHS.get(name);
      const a = Math.floor(from / width);
      const b = Math.ceil(to / width);
      for (const page of this.pack(world, name, a, b)) {
        const span = spans.get(page) ?? [Infinity, -Infinity];
        spans.set(page, [Math.min(span[0], a), Math.max(span[1], b)]);
      }
    }
    this.pending.clear();
    for (const [page, [a, b]] of spans) this.upload(page, a, b);
  }

  step(world) {
    this.flush(world);
    this.begin();
    for (const s of world.steps) {
      if (s.when && !world.W[s.when]) continue;
      if (s.kernel === "gridFill") this.fullGrid(world, s);
      else if (!s.kernel.startsWith("grid"))
        this.pass(world, s, this.programs.get(s.kernel));
    }
    this.steps++;
    if (!world.readBack) return this.unbind();
    this.follow(world);
    this.watch(world);
    this.unbind();
  }

  begin() {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    for (const cap of [
      gl.BLEND,
      gl.DEPTH_TEST,
      gl.CULL_FACE,
      gl.SCISSOR_TEST,
      gl.STENCIL_TEST,
    ])
      gl.disable(cap);
    gl.colorMask(true, true, true, true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
  }

  /**
   * Draw each program of a step that writes more than one page once, over one row and changing nothing, each when the
   * last is done: ANGLE on D3D11 links a program as if it wrote its first output alone and builds it again at its first
   * draw, on the thread that shows a browser's frames, so they are shown between. handBack: after each, the GL state let go.
   */
  async warm(world, handBack = () => {}) {
    const gl = this.gl, next = () => new Promise((done) => setTimeout(done, 16));
    for (const kernel of new Set(world.steps.map((s) => s.kernel))) {
      const P = this.programs.get(kernel);
      if (!(P?.outputs.length > 1)) continue;
      this.begin();
      this.pass(world, { colourOffset: 0, count: 0 }, P, 1);
      this.unbind();
      handBack();
      const done = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      do await next(); while (gl.getSyncParameter(done, gl.SYNC_STATUS) === gl.UNSIGNALED && !gl.isContextLost());
      gl.deleteSync(done);
    }
  }

  // (the host's positions move with their targets: WebGL 2 reads nothing back as it plays, so a read never waits on
  // the GPU; what the host must know of the points comes from watch)
  follow(world) {
    const { x, aimTo: target } = world.W;
    for (let k = 0; k < x.length; k++) x[k] += target[k] - this.was[k];
    this.was.set(target);
  }

  /**
   * What the GPU last said of a set's points, a few steps late: `nan`, a point has no place; `moved`, a point has moved
   * further than `quiet` on an axis from its calm place; `since`, the steps from its calming to the step said of. Null
   * until something lands. Watching starts at the first ask; calm() sets the calm places at the next step.
   */
  watched(id, quiet) {
    const w = this.watches.get(id) ?? this.restart({ id });
    this.watches.set(id, w);
    w.quiet = quiet;
    const said = w.said;
    w.said = null;
    return said;
  }

  calm(id) {
    const w = this.watches.get(id);
    if (w) this.restart(w);
  }

  restart(w) {
    for (const q of w.queries ?? []) this.gl.deleteQuery(q);
    return Object.assign(w, { calmAt: null, queries: null, said: null });
  }

  // (each set watched: its answers taken once both queries have landed, then asked again of this step's positions)
  watch(world) {
    const gl = this.gl;
    for (const [id, w] of this.watches) {
      const s = world.sets.get(id);
      if (!s?.inStore) {
        this.restart(w);
        this.watches.delete(id);
        continue;
      }
      if (w.calmAt === null) {
        this.points(world, this.calming, s.index, this.calmPlaces, WIDTH, this.pages[this.positions().page].height);
        w.calmAt = this.steps;
      }
      if (w.queries) {
        if (!w.queries.every((q) => gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE))) continue;
        const [nan, moved] = w.queries.map((q) => gl.getQueryParameter(q, gl.QUERY_RESULT) > 0);
        w.said = { nan, moved, since: w.askedAt - w.calmAt };
        for (const q of w.queries) gl.deleteQuery(q);
      }
      w.askedAt = this.steps;
      w.queries = [0, 1].map((mode) => {
        const q = gl.createQuery();
        gl.beginQuery(gl.ANY_SAMPLES_PASSED, q);
        this.points(world, this.watching, s.index, this.counted, 1, 1, { mode, quiet: w.quiet });
        gl.endQuery(gl.ANY_SAMPLES_PASSED);
        return q;
      });
    }
  }

  // (a point program over every point, onto `target` of w by h texels)
  points(world, P, index, target, w, h, extra = {}) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    this.attach([target]);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(P.program);
    this.uniforms(P, world, {}, { lane: LANES.get("x").lane & 3, instanceIndex: index, mode: 0, quiet: 0, ...extra });
    this.bindSamplers(P, (p) => (p === "calm" ? this.calmPlaces : this.page(p)));
    gl.drawArrays(gl.POINTS, 0, world.W.pointCount);
  }

  unbind() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
    gl.useProgram(null);
    gl.disable(gl.DEPTH_TEST);
  }

  uniforms(P, world, s, extra = {}) {
    const gl = this.gl;
    for (const [name, type, at] of P.scalars) {
      if (!at) continue;
      const value =
        extra[name] ?? (name === "width" ? WIDTH : (s[name] ?? world.W[name]));
      type === "f32" ? gl.uniform1f(at, value) : gl.uniform1i(at, value);
    }
  }

  bindSamplers(P, pick = (p) => this.pages[p].front) {
    const gl = this.gl;
    P.samplers.forEach(([page, at], k) => {
      gl.activeTexture(gl.TEXTURE0 + k);
      gl.bindTexture(gl.TEXTURE_2D, pick(page));
      gl.uniform1i(at, k);
    });
  }

  attach(textures) {
    const gl = this.gl;
    textures.forEach((t, k) =>
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0 + k,
        gl.TEXTURE_2D,
        t,
        0,
      ),
    );
    for (let k = textures.length; k < 4; k++)
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0 + k,
        gl.TEXTURE_2D,
        null,
        0,
      );
    gl.drawBuffers(textures.map((_, k) => gl.COLOR_ATTACHMENT0 + k));
  }

  // (a kernel drawn into the second copy of the pages it writes, over the texel rows its dispatch covers, then those
  // rows copied back: the pages a renderer samples stay the same textures; rows: how many at least)
  pass(world, s, P, rows = 0) {
    const gl = this.gl;
    const outputs = P.outputs.map((p) => this.pages[p]);
    const y0 = Math.floor(s.colourOffset / WIDTH);
    const y1 = Math.min(
      outputs[0].height,
      Math.max(y0 + rows, Math.ceil((s.colourOffset + s.count) / WIDTH)),
    );
    if (y1 <= y0) return;
    gl.useProgram(P.program);
    this.attach(outputs.map((o) => o.back));
    gl.framebufferRenderbuffer(
      gl.FRAMEBUFFER,
      gl.DEPTH_ATTACHMENT,
      gl.RENDERBUFFER,
      null,
    );
    gl.viewport(0, 0, WIDTH, outputs[0].height);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, y0, WIDTH, y1 - y0);
    this.uniforms(P, world, s);
    this.bindSamplers(P);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    for (const o of outputs) this.copy(o.back, o.front, y0, y1);
  }

  copy(from, to, y0, y1) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.reading);
    gl.framebufferTexture2D(
      gl.READ_FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      from,
      0,
    );
    this.attach([to]);
    gl.blitFramebuffer(
      0,
      y0,
      WIDTH,
      y1,
      0,
      y0,
      WIDTH,
      y1,
      gl.COLOR_BUFFER_BIT,
      gl.NEAREST,
    );
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.framebuffer);
  }

  // (the grid filled, occlusion queries asking whether a full cell left a point out and whether a cell half as deep
  // would have, read when they land, never waited on: the cells grow or shrink as they answer (MOST_DEEP) before the
  // next fill. A point a full cell left out finds no neighbours through it while it stays out, as a cell's places are
  // the smallest indices in it)
  fullGrid(world, s) {
    const gl = this.gl;
    const landed = this.leftOutQueries.filter(({ query }) => gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE));
    let depth = world.cellCapacity;
    for (const { query, full } of landed) {
      const left = gl.getQueryParameter(query, gl.QUERY_RESULT);
      gl.deleteQuery(query);
      if (full && left && depth < MOST_DEEP) depth *= 2;
      if (!full) this.settled = left ? 0 : this.settled + 1;
    }
    this.leftOutQueries = this.leftOutQueries.filter((q) => !landed.includes(q));
    if (depth === world.cellCapacity && this.settled >= SETTLED && depth > 1) depth /= 2;
    if (depth !== world.cellCapacity) {
      // (those still in flight asked of the cells as they were)
      for (const { query } of this.leftOutQueries) gl.deleteQuery(query);
      this.leftOutQueries = [];
      this.settled = 0;
      world.cellCapacity = depth;
      this.cellsFor(world);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    }
    this.fillGrid(world, s);
  }

  // (the page a field's lanes lie in)
  page(field) {
    const { group, lane } = LANES.get(field);
    return this.pages[`${group}_${lane >> 2}`].front;
  }

  // (the cells' places filled a layer a pass, with no copy: each pass draws its layer into the cells and into a spare
  // page that the next pass reads the layer under it from, the two spares taking turns; a place is drawn in its own
  // layer's pass alone, so one clear of the depth keeps the smallest index in every place)
  fillGrid(world, s) {
    const gl = this.gl;
    const cells = this.pages.cellPlacesI_0, depth = world.cellCapacity, spares = [cells.front, cells.spare];
    for (const t of [cells.back, ...spares]) {
      this.attach([t]);
      gl.clearBufferiv(gl.COLOR, 0, [NONE, NONE, NONE, NONE]);
    }
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depth);
    gl.clearBufferfv(gl.DEPTH, 0, [1]);
    gl.viewport(0, 0, WIDTH, cells.height);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
    const P = this.grid;
    gl.useProgram(P.program);
    for (let layer = 0; layer < depth; layer++) {
      this.attach([cells.back, spares[layer % 2]]);
      this.uniforms(P, world, s, { height: cells.height, lane: LANES.get("x").lane & 3, layer, cellCapacity: depth });
      this.bindSamplers(P, (p) => (p === "cells" ? spares[(layer + 1) % 2] : this.page(p)));
      gl.drawArrays(gl.POINTS, 0, world.W.pointCount);
    }
    gl.disable(gl.DEPTH_TEST);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, null);
    [cells.front, cells.back] = [cells.back, cells.front];
    if (this.leftOutQueries.length >= ASKED) return;
    this.attach([this.counted]);
    gl.viewport(0, 0, 1, 1);
    const L = this.leftOut;
    gl.useProgram(L.program);
    this.bindSamplers(L, (p) => (p === "cells" ? cells.front : this.page(p)));
    for (const full of depth > 1 ? [true, false] : [true]) {
      this.uniforms(L, world, s, {
        height: cells.height,
        lane: LANES.get("x").lane & 3,
        cellCapacity: depth,
        layer: (full ? depth : depth / 2) - 1,
      });
      const query = gl.createQuery();
      gl.beginQuery(gl.ANY_SAMPLES_PASSED, query);
      gl.drawArrays(gl.POINTS, 0, world.W.pointCount);
      gl.endQuery(gl.ANY_SAMPLES_PASSED);
      this.leftOutQueries.push({ query, full });
    }
  }

  /** The whole store back into the host's arrays (to move the world to the CPU, or for tests). */
  /** The measured field as measure left it (the whole store read, so it waits on the GPU: WebGL 2 has no other read). */
  async measured(world) {
    await this.sync(world);
    return { values: world.W.measured.slice(), away: world.W.away.slice() };
  }

  async sync(world) {
    const gl = this.gl;
    this.flush(world);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    for (const page of Object.values(this.pages)) {
      this.attach([page.front]);
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      gl.readPixels(
        0,
        0,
        WIDTH,
        page.height,
        page.type === "f32" ? gl.RGBA : gl.RGBA_INTEGER,
        page.type === "f32" ? gl.FLOAT : gl.INT,
        page.data,
      );
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    for (const [name] of FIELDS) {
      const { group, lane } = LANES.get(name);
      const width = WIDTHS.get(name);
      const values = world.W[name];
      for (let c = 0; c < width; c++) {
        const { data } = this.pages[`${group}_${(lane + c) >> 2}`];
        const at = (lane + c) & 3;
        for (let r = 0; r < values.length / width; r++)
          values[width * r + c] = data[4 * r + at];
      }
    }
  }

  /** The texture page positions lie in now (lanes 0 to 2, or 1 to 3, by `lane`), a texel a point, WIDTH texels a row. */
  positions() {
    const { group, lane } = LANES.get("x");
    const page = `${group}_${lane >> 2}`;
    return {
      page,
      texture: this.pages[page].front,
      lane: lane & 3,
      width: WIDTH,
    };
  }

  // its pages and what reads them, let go of together once a new store has kept what it needs from them
  held() {
    return { pages: this.pages, depth: this.depth, calmPlaces: this.calmPlaces };
  }

  release(old = this.held()) {
    const gl = this.gl;
    for (const page of Object.values(old.pages ?? {})) {
      gl.deleteTexture(page.front);
      if (page.back) gl.deleteTexture(page.back);
      if (page.spare) gl.deleteTexture(page.spare);
    }
    if (old.depth) gl.deleteRenderbuffer(old.depth);
    if (old.calmPlaces) gl.deleteTexture(old.calmPlaces);
    if (old.pages === this.pages) this.pages = {};
  }

  // each run of rows kept from the old pages (from, to, count each: points, and SLOTS slots a point), the points' and
  // slots' floats, copied a texel row's stretch at a time
  keep(old, runs) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    for (const [name, page] of Object.entries(old)) {
      if (page.group !== "pointsF" && page.group !== "slotsF") continue;
      const per = page.group === "slotsF" ? SLOTS : 1;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.reading);
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, page.front, 0);
      this.attach([this.pages[name].front]);
      for (let k = 0; k < runs.length; k += 3)
        for (let a = per * runs[k], b = per * runs[k + 1], n = per * runs[k + 2]; n > 0; ) {
          const m = Math.min(n, WIDTH - (a % WIDTH), WIDTH - (b % WIDTH)),
            [ax, ay, bx, by] = [a % WIDTH, Math.floor(a / WIDTH), b % WIDTH, Math.floor(b / WIDTH)];
          gl.blitFramebuffer(ax, ay, ax + m, ay + 1, bx, by, bx + m, by + 1, gl.COLOR_BUFFER_BIT, gl.NEAREST);
          a += m;
          b += m;
          n -= m;
        }
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.framebuffer);
    this.unbind();
  }

  destroy() {
    const gl = this.gl;
    this.release();
    for (const w of this.watches.values()) this.restart(w);
    gl.deleteTexture(this.counted);
    for (const { query } of this.leftOutQueries) gl.deleteQuery(query);
    for (const P of this.all()) {
      gl.deleteProgram(P.program);
      for (const s of P.shaders) gl.deleteShader(s);
    }
    gl.deleteFramebuffer(this.framebuffer);
    gl.deleteFramebuffer(this.reading);
    gl.deleteVertexArray(this.vao);
  }
}
