// How a shader asks a body's field, kept as three volumes (field-light.js writes them): how much of a lamp shows past nose, brow and
// lids, how open to the room a place is and which way, what a sheen would mirror, and how much flesh light goes through to come out
// there. Of the volumes alone, so a game that has them as files shades by the same text. Written as the skin's is (skin-shade.js).

/** how many cells a volume has along a side */
export const SIZE = 128;
/** what a shader is told of the volumes: their places, each [middle, half its side], the finest first */
export const FIELDS = ['fieldFace', 'fieldHead', 'fieldBody'], PLACES = FIELDS.map((n) => `${n}At`);
/** what a shader is told to ask the shapes themselves */
export const EXACT = ['exactShapes', 'exactTable', 'exactValues'], EXACT_AT = ['exactAt', 'exactLayer'];
// (how the shapes themselves are asked, where what writes the volumes is there to tell it)
let exactly = '';
export const askExactly = (text) => { exactly = text; };
/** shader code that asks them: fieldAt(place) in metres, and fieldWith(place) with how fine it is told there and how much hair stands there, per metre. A WebGL view has no volumes: fieldUp() says so */
export const FIELD = (gl, exact = false) => {
  if (gl) return 'bool fieldUp() { return false; }\nvec3 fieldWith(vec3 p) { return vec3(1.0, 0.001, 0.0); }\nfloat fieldAt(vec3 p) { return 1.0; }\n';
  const one = (n, last) => `{ let q = vec3f(0.5) + 0.5 * (p - uniforms.${n}At.xyz) / max(1e-4, uniforms.${n}At.w); if (uniforms.${n}At.w > 0.0${last ? '' : ' && all(abs(q - vec3f(0.5)) < vec3f(0.485))'}) { let f = textureSampleLevel(${n}, ${n}Sampler, q, 0.0).xy; return vec3f(0.001 * f.x, uniforms.${n}At.w / ${SIZE / 2}.0, 1000.0 * f.y); } }`;
  return `fn fieldTold(p: vec3f) -> vec3f { ${FIELDS.map((n, i) => one(n, i === 2)).join(' ')} return vec3f(1.0, 0.001, 0.0); }\n${exact && exactly ? exactly : 'fn fieldWith(p: vec3f) -> vec3f { return fieldTold(p); }'}\nfn fieldAt(p: vec3f) -> f32 { return fieldWith(p).x; }\nfn fieldUp() -> bool { return uniforms.fieldHeadAt.w > 0.0; }\n`;
};
/** declarations of the volumes, for a shader's head */
export const DECLARED = (gl) => (gl ? '' : `${FIELDS.map((n) => `var ${n}: texture_3d<f32>;\nvar ${n}Sampler: sampler;`).join('\n')}\n${PLACES.map((n) => `uniform ${n}: vec4f;`).join('\n')}`);
// (the skin drawn may lie a little under its shapes, brought onto a model as it is: a ray is given that much back, less the further it is out)
// (through flesh the steps grow as they go: along a nostril's wall small ones were used up, and a whole head passed for a millimetre)
export const MARCHED = `float fieldBack(float own, float t) { return min(0.0, own) * (1.0 - smoothstep(0.0, 0.05, t)); }
float fieldLamp(vec3 p, vec3 n, vec3 l, float wide) {
  vec3 own = fieldWith(p); float grain = own.y; vec3 o = p + (0.0005 + 0.6 * grain) * n; float t = 0.5 * grain; float open = 1.0; float hair = 0.0;
  for (int k = 0; k < 22; k++) { vec3 d = fieldWith(o + t * l); d.x = d.x - fieldBack(own.x, t); open = min(open, 0.5 + 0.5 * (d.x + 0.1 * d.y) / (wide * t + 0.0004 + 0.25 * d.y)); if (open <= 0.0) { return 0.0; } if (t > 0.6) { break; } float far = clamp(0.9 * d.x, 0.0012, mix(0.05, 0.003, step(t, 0.02) * step(d.y, 0.002))); hair = hair + d.z * far; t = t + far; }
  return open * open * (3.0 - 2.0 * open) * exp(-0.8 * hair);
}
float fieldCone(vec3 p, vec3 way, float wide) { float open = 1.0; float hair = 0.0; vec3 own = fieldWith(p); float t = 0.002 + 0.7 * own.y; for (int k = 0; k < 6; k++) { vec3 d = fieldWith(p + t * way); d.x = d.x - fieldBack(own.x, t); open = min(open, (d.x + 0.15 * t) / (wide * t)); hair = hair + d.z * 0.7 * t; t = t * 2.0; } return clamp(open, 0.0, 1.0) * exp(-hair); }
float fieldOpen(vec3 p, vec3 n) {
  vec3 a = normalize(cross(n, abs(n.y) * vec3(1.0, 0.0, 0.0) + (1.0 - abs(n.y)) * vec3(0.0, 1.0, 0.0))); vec3 b = cross(n, a); float open = 0.25 * fieldCone(p, n, 0.55);
  for (int k = 0; k < 5; k++) { float turn = 1.2566 * float(k) + 0.4; open = open + 0.15 * fieldCone(p, normalize(0.5 * n + 0.866 * (cos(turn) * a + sin(turn) * b)), 0.55); } return open;
}
// (or it stands over them, as a raised muscle does by more than the volume is coarse: what it stands off by is flesh too)
float fieldThrough(vec3 p, vec3 n, vec3 l) { float inside = 0.0; float t = 0.0; vec3 own = fieldWith(p); float over = max(0.0, own.x - 0.25 * own.y); vec3 o = p - (0.0008 + 0.4 * own.y) * n; for (int k = 0; k < 14; k++) { float d = fieldAt(o + t * l) - fieldBack(own.x, t) - over * (1.0 - smoothstep(0.0, 0.05, t)); float far = clamp(abs(d), min(0.01, 0.0008 + 0.15 * t), 0.01); inside = inside + far * (1.0 - smoothstep(-0.0004, 0.0004, d)); t = t + far; } return 1000.0 * inside; }
`;
