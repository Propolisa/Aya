// The Atlas drawn by Babylon: every point an instance of one small screen-facing quad, its centre and colour in
// instanced buffers, sized in pixels and shaded round in a shader, so any number draw in one call with no loop over them
// a frame. The selected points draw again on top, larger and ringed; the map's plane has a grid with its axes.
import { FOV, RADIUS, atlasView } from './view.js';
import { LOW_LATENCY } from '@/ui/canvas.js';

const VERTEX = `precision highp float;
attribute vec3 position;
attribute vec3 center;
attribute vec4 tint;
uniform mat4 viewProjection;
uniform vec2 viewport;
uniform float radius;
varying vec2 vPx;
varying vec4 vTint;
void main(void) {
  vec4 clip = viewProjection * vec4(center, 1.0);
  vPx = position.xy * (radius + 1.0);
  clip.xy += vPx * 2.0 / viewport * clip.w;
  gl_Position = clip;
  vTint = tint;
}`;
// a disc of `radius` px with a one pixel soft edge; ringed in `ring` when ringWidth is above 0
const FRAGMENT = `precision highp float;
varying vec2 vPx;
varying vec4 vTint;
uniform float radius;
uniform float alpha;
uniform vec4 ring;
uniform float ringWidth;
void main(void) {
  float d = length(vPx), cover = clamp(radius + 0.5 - d, 0.0, 1.0);
  if (cover <= 0.0) discard;
  float edge = ringWidth > 0.0 ? clamp(d - radius + ringWidth + 0.5, 0.0, 1.0) : 0.0;
  gl_FragColor = vec4(mix(vTint.rgb, ring.rgb, edge), cover * alpha * vTint.a);
}`;

// a token's colour as [r, g, b, a] from 0 to 1, as the page computes it (hex, rgb() or color())
export function tokenColour(name) {
  const probe = document.createElement('i'); probe.style.color = `var(--${name})`; document.body.append(probe);
  const text = getComputedStyle(probe).color; probe.remove();
  const n = text.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0];
  return text.startsWith('color(') ? [n[0], n[1], n[2], n[3] ?? 1] : [n[0] / 255, n[1] / 255, n[2] / 255, n[3] ?? 1];
}

// (px: how much larger a selected point draws, and its ring; the opacity of the rest while some are selected)
const SELECTED = 1.5, RING = 1.25, DIM = 0.28, GRID = 8;

// (view: the camera it looks through and the screen it publishes what it drew to; the Atlas's by default)
export function createScene(canvas, B, { camera, screen } = atlasView) {
  const engine = new B.Engine(canvas, true, { stencil: false, preserveDrawingBuffer: false, alpha: false, ...LOW_LATENCY }, true);
  const scene = new B.Scene(engine); scene.skipPointerMovePicking = true; scene.autoClearDepthAndStencil = true;
  const eye = new B.TargetCamera('atlas', B.Vector3.Zero(), scene); eye.fov = FOV; eye.minZ = 0.001;

  const material = (name) => new B.ShaderMaterial(name, scene, { vertexSource: VERTEX, fragmentSource: FRAGMENT },
    { attributes: ['position', 'center', 'tint'], uniforms: ['viewProjection', 'viewport', 'radius', 'alpha', 'ring', 'ringWidth'], needAlphaBlending: true });
  const quad = (name, group) => {
    const mesh = new B.Mesh(name, scene), data = new B.VertexData();
    data.positions = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]; data.indices = [0, 1, 2, 0, 2, 3]; data.applyToMesh(mesh);
    Object.assign(mesh, { material: material(name), alwaysSelectAsActiveMesh: true, isPickable: false, renderingGroupId: group, forcedInstanceCount: 0 });
    Object.assign(mesh.material, { backFaceCulling: false, disableDepthWrite: true });
    mesh.setEnabled(false);
    return mesh;
  };
  const all = quad('points', 1), selected = quad('selected', 2);
  // per point: its centre (3 floats) and colour (4), as instanced vertex buffers, written over in place while the count
  // stays (points moving every frame)
  const fill = (mesh, at, tints) => {
    const n = at.length / 3;
    for (const [kind, data, stride] of [['center', at, 3], ['tint', tints, 4]]) {
      const kept = mesh.getVertexBuffer(kind);
      if (kept && kept.getData()?.length === data.length) { kept.update(data); continue; }
      kept?.dispose();
      if (n) mesh.setVerticesBuffer(new B.VertexBuffer(engine, data, kind, true, false, stride, true));
    }
    mesh.forcedInstanceCount = n; mesh.setEnabled(n > 0);
  };

  let grid = null;
  // the map's plane: lines every 1/GRID of the bulk, its two axes in their colours, as Blender's floor
  function drawGrid(colours, flatMap) {
    grid?.dispose();
    const lines = [], colors = [], line = (a, b, c) => { lines.push([new B.Vector3(...a), new B.Vector3(...b)]); colors.push([c, c]); };
    const tone = (c) => new B.Color4(...c);
    for (let k = -GRID; k <= GRID; k++) { const v = k / GRID * 2; if (k) { line([v, 0, -2], [v, 0, 2], tone(colours.grid)); line([-2, 0, v], [2, 0, v], tone(colours.grid)); } }
    line([-2, 0, 0], [2, 0, 0], tone(colours.x)); line([0, 0, -2], [0, 0, 2], tone(colours.y));
    if (!flatMap) line([0, -2, 0], [0, 2, 0], tone(colours.z));
    grid = B.MeshBuilder.CreateLineSystem('grid', { lines, colors, useVertexAlpha: true }, scene); grid.isPickable = false;
  }

  const placeEye = () => {
    const { target: t, alpha, beta, ortho } = camera, r = ortho ? Math.max(camera.radius, 20) : camera.radius;
    eye.position.set(t[0] + r * Math.cos(alpha) * Math.sin(beta), t[1] + r * Math.cos(beta), t[2] + r * Math.sin(alpha) * Math.sin(beta));
    eye.setTarget(new B.Vector3(...t));
    eye.mode = ortho ? B.Camera.ORTHOGRAPHIC_CAMERA : B.Camera.PERSPECTIVE_CAMERA;
    const h = camera.radius * Math.tan(FOV / 2), aspect = engine.getRenderWidth() / engine.getRenderHeight();
    Object.assign(eye, { orthoTop: h, orthoBottom: -h, orthoLeft: -h * aspect, orthoRight: h * aspect, minZ: ortho ? 0.01 : camera.radius * 0.01, maxZ: ortho ? 200 : camera.radius * 100 });
  };
  const uniforms = (mesh, { radius, alpha, ring, ringWidth }) => {
    const m = mesh.material, dpr = engine.getHardwareScalingLevel() ? 1 / engine.getHardwareScalingLevel() : 1;
    m.setVector2('viewport', new B.Vector2(engine.getRenderWidth(), engine.getRenderHeight()));
    m.setFloat('radius', radius * dpr); m.setFloat('alpha', alpha); m.setColor4('ring', new B.Color4(...ring)); m.setFloat('ringWidth', ringWidth * dpr);
  };

  return {
    engine,
    // the points and the selected ones, each with its colour
    setPoints: (at, tints) => fill(all, at, tints),
    setSelected: (at, tints) => fill(selected, at, tints),
    setGrid: drawGrid,
    setBackground: (c) => { scene.clearColor = new B.Color4(...c); },
    // one frame; what it drew is published for picking (view.js); false while a shader still compiles
    render({ points, any, ring, radius = RADIUS[points] }) {
      placeEye();
      uniforms(all, { radius, alpha: any ? DIM : 0.9, ring, ringWidth: 0 });
      uniforms(selected, { radius: radius + SELECTED, alpha: 1, ring, ringWidth: RING });
      scene.render();
      const m = scene.getTransformMatrix();
      Object.assign(screen, { matrix: Float32Array.from(m.m), inverse: Float32Array.from(m.clone().invert().m), width: canvas.clientWidth, height: canvas.clientHeight, drawn: screen.drawn + 1 });
      return scene.isReady();
    },
    resize: () => engine.resize(),
    dispose: () => engine.dispose(),
  };
}
