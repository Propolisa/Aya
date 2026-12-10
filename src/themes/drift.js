// A theme's window image drifting: the radial glows of its --window-image wander and breathe slowly over its linear
// gradient, drawn by one fragment shader on a canvas behind the areas. At time 0 it is the still image exactly, its
// clock runs only while drawn, and it holds still while the page is hidden, covered by 3D views or asked for less motion.
const VERTEX = `#version 300 es
void main() { gl_Position = vec4(float(gl_VertexID / 2) * 4.0 - 1.0, float(gl_VertexID % 2) * 4.0 - 1.0, 0, 1); }`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 size, pixels;
uniform float time, angle, end;
uniform vec3 from, to;
uniform int count;
uniform vec4 glow[4], tint[4];
uniform float reach[4];
out vec4 colour;
void main() {
  vec2 p = vec2(gl_FragCoord.x, pixels.y - gl_FragCoord.y) / pixels * size, dir = vec2(sin(angle), -cos(angle));
  float along = dot(p - size / 2.0, dir) / (abs(size.x * dir.x) + abs(size.y * dir.y)) + 0.5;
  vec3 c = mix(from, to, clamp(along / end, 0.0, 1.0));
  for (int i = 3; i >= 0; i--) {
    if (i >= count) continue;
    float phase = float(i) * 2.1 + 0.7, w = 6.2832 / (29.0 + float(i) * 8.0) * time;
    vec2 wander = vec2(sin(w + phase) - sin(phase), sin(0.77 * w + 2.0 * phase) - sin(2.0 * phase)) * 0.05 * size;
    float breath = 1.0 + 0.1 * sin(1.3 * w), d = length((p - glow[i].xy * size - wander) / (glow[i].zw * breath));
    c = mix(c, tint[i].rgb, tint[i].a * breath * clamp(1.0 - d / reach[i], 0.0, 1.0));
  }
  float dither = fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584)))) - 0.5;
  colour = vec4(c + dither / 255.0, 1);
}`;

const n = String.raw`(-?[\d.]+)`;
const GLOW = new RegExp(String.raw`radial-gradient\(\s*${n}rem ${n}rem at ${n}% ${n}%,\s*rgba\(${n},\s*${n},\s*${n},\s*${n}\),\s*transparent ${n}%\s*\)`, 'g');
const BASE = new RegExp(String.raw`linear-gradient\(\s*${n}deg,\s*#(\w{6}),\s*#(\w{6}) ${n}%\s*\)`);
const hex = (h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
// the page's --window-image as the shader's uniforms, or null when it is not glows over a gradient
function design(page) {
  const style = getComputedStyle(page), image = style.getPropertyValue('--window-image'), rem = parseFloat(style.fontSize);
  const glows = [...image.matchAll(GLOW)].slice(0, 4).map((m) => m.slice(1).map(Number)), base = image.match(BASE);
  if (!glows.length || !base) return null;
  return {
    count: glows.length, angle: (base[1] * Math.PI) / 180, from: hex(base[2]), to: hex(base[3]), end: base[4] / 100,
    glow: glows.flatMap(([rx, ry, x, y]) => [x / 100, y / 100, rx * rem, ry * rem]),
    tint: glows.flatMap(([, , , , r, g, b, a]) => [r / 255, g / 255, b / 255, a]), reach: glows.map((g) => g[8] / 100),
  };
}

// (half the page's pixels: the image is smooth)
const SCALE = 0.5, SAMPLES = [[0.5, 0.5], [0.15, 0.15], [0.85, 0.15], [0.15, 0.85], [0.85, 0.85]];
let canvas, gl, program, frame = 0, timer = 0, clock = 0, last = 0, checked = 0, wanted = false, motion;
const set = (name, kind, ...v) => gl[`uniform${kind}`](gl.getUniformLocation(program, name), ...v);

function start() {
  canvas = Object.assign(document.createElement('canvas'), { ariaHidden: 'true' });
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:-1;pointer-events:none';
  gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' });
  if (!gl) return false;
  program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type); gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader);
  }
  gl.linkProgram(program); gl.useProgram(program);
  document.body.prepend(canvas);
  return true;
}
const pause = () => { cancelAnimationFrame(frame); clearTimeout(timer); };
function stop() { pause(); canvas?.remove(); gl?.getExtension('WEBGL_lose_context')?.loseContext(); canvas = gl = null; }

// (covered: something opaque over every sample of the window, as the app's window is once it shows)
const opaque = (e) => e.tagName === 'CANVAS' || getComputedStyle(e).backgroundColor.startsWith('rgb(');
const isCovered = () => SAMPLES.every(([x, y]) => { const stack = document.elementsFromPoint(x * innerWidth, y * innerHeight); return stack.slice(0, stack.indexOf(document.body)).some(opaque); });
function draw(now) {
  if (now - checked > 1000) {
    checked = now;
    if (isCovered()) { timer = setTimeout(() => { frame = requestAnimationFrame(draw); }, 1000); return; }
  }
  frame = requestAnimationFrame(draw);
  clock += Math.min(now - last, 100) / 1000; last = now;
  const w = Math.round(innerWidth * SCALE), h = Math.round(innerHeight * SCALE);
  if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
  gl.viewport(0, 0, w, h);
  set('size', '2f', innerWidth, innerHeight); set('pixels', '2f', w, h); set('time', '1f', clock);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

// show the page's window image drifting, or still (`on` false, or the system asking for less motion)
export function driftWindow(on = wanted) {
  wanted = on;
  if (!motion) { motion = matchMedia('(prefers-reduced-motion: reduce)'); motion.onchange = () => driftWindow(); }
  const shown = on && !motion.matches && design(document.documentElement);
  if (!shown) return stop();
  if (!canvas && !start()) return stop();
  set('count', '1i', shown.count); set('angle', '1f', shown.angle); set('end', '1f', shown.end);
  set('from', '3fv', shown.from); set('to', '3fv', shown.to);
  set('glow', '4fv', shown.glow); set('tint', '4fv', shown.tint); set('reach', '1fv', shown.reach);
  pause(); last = performance.now(); checked = 0; draw(last);
}
