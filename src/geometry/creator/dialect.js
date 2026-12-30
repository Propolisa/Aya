// The one language Aya's own shading is written in, for WebGL and WebGPU alike, and the chances, noise and scattered points it all draws on.
// (what a formula asks at several places it asks in a loop: a compiler writes each call out whole)
const TYPES = [['vec2', 'vec2f'], ['vec3', 'vec3f'], ['vec4', 'vec4f'], ['float', 'f32'], ['int', 'i32']];
/** a number, and three, as a shader writes them */
export const num = (v) => (Number.isInteger(v) ? `${v}.0` : `${v}`), v3 = (a) => `vec3(${a.map(num).join(', ')})`;
// (it is GLSL kept plain enough that WGSL is it with its words changed: `var` begins a value that changes, pick(c, a, b) is a where c)
export const wgsl = (s) => s.replace(/\bconst (vec\d|float) (\w+) =/g, (_, t, n) => `const ${n} =`).replace(/^(vec\d|float) (\w+)\(([^)]*)\) \{/gm, (_, t, n, a) => `fn ${n}(${a.split(',').filter((x) => x.trim()).map((x) => { const [type, name] = x.trim().split(/\s+/); return `${name}: ${type}`; }).join(', ')}) -> ${t} {`).replace(/\bfor \(int (\w+) = /g, 'for (var $1: int = ').replace(/\bpick\(/g, 'skPick(').replace(/(^|[;{}]\s*|\n\s*)(vec\d|float|int) (\w+) = /g, '$1var $3: $2 = ').replace(new RegExp(`\\b(${TYPES.map(([g]) => g).join('|')})\\b`, 'g'), (t) => TYPES.find(([g]) => g === t)[1]).replace(/\batan\(/g, 'atan2(').replace(/\bdFd([xy])\(/g, 'dpd$1(');
const MIX = 'v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;';
/** three chances for a whole place, mixed as integers so no pattern shows however far out it lies (Jarzynski and Olano's pcg3d) */
export const HASH = (gl) => (gl ? `vec3 skHash(vec3 p) { uvec3 v = uvec3(ivec3(floor(p))) * 1664525u + 1013904223u; ${MIX} v ^= v >> 16u; ${MIX} return vec3(v) * 2.3283064e-10; }\n` : `fn skHash(p: vec3f) -> vec3f { var v = vec3u(vec3i(floor(p))) * 1664525u + 1013904223u; ${MIX} v ^= v >> vec3u(16u); ${MIX} return vec3f(v) * 2.3283064e-10; }\n`);
export const NOISE = `float skFade(float far, float near, float x) { return 1.0 - smoothstep(near, far, x); }
float skNoise(vec3 p) {
  vec3 i = floor(p); vec3 f = p - i; vec3 u = f * f * (vec3(3.0) - 2.0 * f);
  vec4 low = vec4(0.0); vec4 high = vec4(0.0);
  for (int k = 0; k < 8; k++) { float h = skHash(i + vec3(float(k % 2), float((k / 2) % 2), float(k / 4))).x; if (k < 4) { low[k] = h; } else { high[k - 4] = h; } }
  float a = mix(mix(low.x, low.y, u.x), mix(low.z, low.w, u.x), u.y); float b = mix(mix(high.x, high.y, u.x), mix(high.z, high.w, u.x), u.y);
  return mix(a, b, u.z);
}
`;
export const CELLS = `vec4 skCells(vec3 p, float loose) {
  vec3 i = floor(p - vec3(0.5)); float one = 9.0; float two = 9.0; vec3 id = vec3(0.0);
  for (int k = 0; k < 8; k++) { vec3 c = i + vec3(float(k % 2), float((k / 2) % 2), float(k / 4)); vec3 h = skHash(c + vec3(7.0)); vec3 v = c + vec3(0.5) + loose * (h - vec3(0.5)) - p; float d = dot(v, v); if (d < one) { two = one; one = d; id = h; } else if (d < two) { two = d; } }
  return vec4(sqrt(one), sqrt(two), id.x, id.y);
}
`;
