// An iris with real depth, drawn from distances alone, in how far round it a place is and how far out. Strands run outward in layers. Where two part,
// they leave a long petal between them that one looks down through; a ring stands proud where its two zones meet, jumping from point to
// point; beads sit round the pupil. Sight is marched into it and the lamp's shadow back out. Its colour is what tissue does with light:
// a black layer at the back, strands that scatter blue most over it, the more the thicker, and pigment in them that light goes through twice. Written as the skin's shading is (skin-shade.js).
export const IRIS = `float eyHash(float a, float b) { return skHash(vec3(a, b * 16.0, 7.0)).x; }
float eyTurn(float i, float n) { return i - n * floor(i / n); }
float eyWave(float x, float y, float n) {
  float i = floor(x); float j = floor(y); float f = x - i; float g = y - j; f = f * f * (3.0 - 2.0 * f); g = g * g * (3.0 - 2.0 * g); float a = eyTurn(i, n); float b = eyTurn(i + 1.0, n);
  vec4 h = vec4(0.0); for (int k = 0; k < 4; k++) { float at = a; if (k % 2 == 1) { at = b; } h[k] = eyHash(at, j + float(k / 2)); }
  return mix(mix(h.x, h.y, f), mix(h.z, h.w, f), g);
}
vec2 eyZig(float x, float n, float seed) { float i = floor(x); float a = eyHash(eyTurn(i, n), seed); float b = eyHash(eyTurn(i + 1.0, n), seed); return vec2(mix(a, b, x - i) - 0.5, (b - a) * n); }
vec2 eyStrand(float x, float y, float n, float seed) {
  float i = floor(x); float id = eyTurn(i, n); float k = eyHash(id, seed); float wide = (0.2 + 0.26 * eyHash(id, seed + 7.0)) * (0.4 + 1.2 * eyWave(id, y * 4.0 + 9.0 * k, n)); float a = (x - i - 0.5 - 0.3 * (k - 0.5)) / wide; float h = max(0.0, 1.0 - a * a); return vec2(h * (0.55 + 0.45 * k), a * step(abs(a), 1.0));
}
vec2 eyPart(float t, float u, float start, float n, float some, float far, float seed) {
  float x = t * n; float i = floor(x); float id = eyTurn(i, n); float s = x - i - 0.5; float l = far * (0.5 + eyHash(id, seed + 2.0)); float v = clamp((u - start - 0.12 * eyHash(id, seed + 4.0)) / l, 0.0, 1.0);
  float w = step(some, eyHash(id, seed + 1.0)) * (0.14 + 0.2 * eyHash(id, seed + 3.0)) * pow(max(0.0, sin(3.14159 * pow(v, 0.72))), 0.75); float mid = 0.24 * (eyHash(id, seed + 5.0) - 0.5) * (1.0 - v); float e = s - mid; float way = sign(e); float room = 0.5 - way * mid;
  float past = way * (abs(e) - w) / (room - w) * room; return vec2((i + 0.5 + mid + past) / n, (w - abs(e)) / n);
}
float eySway(float t, float u, float seed, float outer) { return t + (0.009 * (eyWave(t * 29.0, u * 3.0 + seed, 29.0) - 0.5) + 0.0026 * (eyWave(t * 70.0, u * 13.0 + seed, 70.0) - 0.5)) * mix(0.4, 1.0, outer); }
vec4 eyTop(vec2 q, float pupil, float seed) {
  float r = max(length(q), 0.001); float t = atan(q.y, q.x) * 0.1591549 + 0.5; float span = 1.0 - pupil; float u = (r - pupil) / span; t = t + 0.024 * (eyWave(t * 7.0, seed, 7.0) - 0.5) + 0.006 * (eyWave(t * 31.0, u * 5.0 + seed, 31.0) - 0.5);
  vec2 za = eyZig(t * 27.0, 27.0, seed + 3.0); vec2 zb = eyZig(t * 71.0, 71.0, seed + 9.0); float ring = 0.26 + 0.1 * (eyWave(t * 5.0, seed + 2.0, 5.0) - 0.5) + 0.2 * za.x + 0.06 * zb.x; float lean = span * (0.2 * za.y + 0.06 * zb.y) / (6.2832 * r); float c = span * (u - ring) / sqrt(1.0 + lean * lean); float outer = smoothstep(-0.015, 0.02, c);
  vec2 big = eyPart(t + 0.02 * (eyWave(t * 9.0, seed + 8.0, 9.0) - 0.5), u, ring - 0.02 + 0.1 * eyWave(t * 17.0, seed + 6.0, 17.0), 17.0, 0.35 + 0.5 * eyHash(floor(seed), 4.0), 0.55, seed + 20.0); vec2 small = eyPart(big.x, u, ring + 0.02 + 0.3 * eyWave(t * 43.0, seed + 12.0, 43.0), 43.0, 0.4 + 0.45 * eyHash(floor(seed), 5.0), 0.34, seed + 40.0); float gap = 6.2832 * r * max(big.y, small.y) - 0.012 * eyWave(t * 90.0, u * 12.0 + seed, 90.0); float pit = smoothstep(0.0, 0.035, gap) * outer;
  float strand = eyStrand(eySway(small.x, u, seed, outer) * 96.0, u, 96.0, seed + 60.0).x; return vec4(0.018 * exp(-c * c / 0.0003) - 0.02 * (1.0 - outer) - 0.075 * pit * (0.35 + 0.65 * eyWave(t * 17.0, seed + 15.0, 17.0)) + 0.013 * (strand - 0.6) * (1.0 - pit) * (1.0 - exp(-c * c / 0.0012)) * smoothstep(0.02, 0.12, u), small.x, mix(-1.0, gap, outer), c);
}
vec3 eyReach(vec2 q0, vec2 sight, float pupil, float seed, float close) {
  float z = 0.025; vec2 q = q0; vec4 top = vec4(-1.0); float over = 0.0;
  for (int k = 0; k < 11; k++) { if (top.x < z) { if (k > 0) { over = z - top.x; z = z - 0.012; q = q0 - close * z * sight; } top = eyTop(q, pupil, seed); if (k == 0) { over = z - top.x; if (close <= 0.0) { return vec3(q0, top.x); } } } }
  z = z + 0.012 * clamp((top.x - z) / max(1e-4, top.x - z + over), 0.0, 1.0); return vec3(q0 - close * z * sight, z);
}
float eyShadow(vec3 at, vec3 lamp, float pupil, float seed) { float lit = 1.0; for (int k = 1; k < 5; k++) { float f = 0.014 * float(k); lit = min(lit, 1.0 - clamp((eyTop(at.xy + f * lamp.xy, pupil, seed).x - at.z - f * lamp.z) * 45.0, 0.0, 1.0)); } return lit; }
vec3 eySlope(vec2 q, float pupil, float seed, float foot) { float e = max(0.004, foot); vec4 h = vec4(0.0); for (int k = 0; k < 4; k++) { h[k] = eyTop(q + e * vec2(float(k == 1) - float(k == 0), float(k == 3) - float(k == 2)), pupil, seed).x; } return normalize(vec3(h.x - h.y, h.z - h.w, 2.0 * e)); }
vec3 eyBack(vec3 scatter, float thick) { vec3 much = scatter * thick; return (much + vec3(0.006)) / (vec3(1.0) + much); }
vec3 eyTissue(vec2 q, vec4 top, float pupil, vec4 pigment, vec4 chosen, float seed, float foot) {
  float r = max(length(q), 0.001); float turn = atan(q.y, q.x) * 0.1591549 + 0.5; float t = top.y; float c = top.w; float gap = top.z; float u = (r - pupil) / (1.0 - pupil); float outer = smoothstep(-0.015, 0.02, c); float pit = smoothstep(0.0, 0.03, gap) * outer;
  float broad = eyWave(t * 11.0, u * 1.5 + seed, 11.0); float tuft = eyWave(t * 37.0, u * 1.8 + seed, 37.0); float fray = eyWave(t * 83.0, u * 5.0 + seed, 83.0);
  float sway = 0.0026 * (eyWave(t * 70.0, u * 13.0 + seed, 70.0) - 0.5) + 0.0014 * (eyWave(t * 190.0, u * 37.0, 190.0) - 0.5); float ta = eySway(t, u, seed, outer); float tb = t + (0.012 * (eyWave(t * 31.0, u * 3.4 + seed + 31.0, 31.0) - 0.5) - sway) * mix(0.4, 1.0, outer);
  float px = foot / (6.2832 * r); float ha = mix(0.3, eyStrand(ta * 96.0, u, 96.0, seed + 60.0).x, 1.0 - smoothstep(0.25, 0.8, px * 96.0)); float hb = mix(0.3, eyStrand(tb * 210.0, u, 210.0, seed + 70.0).x, 1.0 - smoothstep(0.25, 0.8, px * 210.0)); float he = mix(0.3, eyStrand(ta * 420.0, u, 420.0, seed + 80.0).x, 1.0 - smoothstep(0.25, 0.8, px * 420.0)); float under = eyStrand((turn + sway) * 120.0, u, 120.0, seed + 90.0).x; float spike = eyStrand((t + 0.6 * sway) * 74.0, u * 0.6, 74.0, seed + 95.0).x;
  float body = 0.1 + 0.68 * smoothstep(0.15, 0.85, 0.42 * broad + 0.36 * tuft + 0.22 * fray); float web = body * (0.5 + 0.35 * he) + 0.68 * max(ha * ha, 0.85 * hb * hb) * (0.4 + 0.8 * body); float inner = 0.1 + 0.62 * mix(spike, 0.4, 0.15) * (0.5 + 0.8 * tuft) + 0.42 * max(ha * ha, hb * hb) * (0.35 + 0.9 * broad);
  float line = exp(-c * c / 0.00009) * (0.3 + 0.9 * eyWave(t * 33.0, seed, 33.0)); float rim = exp(-gap * gap / 0.00012) * outer * (0.4 + 0.6 * fray); float h = mix(mix(inner, web, outer), 0.09 + 0.42 * under * under * (0.4 + 0.8 * fray) + 0.16 * tuft * tuft, 0.9 * pit); h = clamp(max(h, max(line, 0.55 * rim)), 0.0, 1.0);
  float reach = eyZig(t * 27.0, 27.0, seed + 3.0).x; float near = 0.55 * eyWave(t * 6.0, seed + 5.0, 6.0) + 0.45 * tuft + 0.5 * reach; float gold = pigment.y * clamp(1.5 * exp(-abs(c) * mix(40.0, 9.0 - 5.0 * near, outer)) * smoothstep(0.2, 0.6, near + 0.5 * line), 0.0, 1.0) * (1.0 - 0.8 * pit); float rust = (1.0 - outer) * exp(-7.0 * u);
  vec3 scatter = mix(mix(vec3(0.62, 1.15, 1.95), vec3(2.3, 1.9, 1.6), pigment.x * pigment.x / (pigment.x * pigment.x + 0.3)), chosen.rgb / max(vec3(0.02), vec3(1.0) - chosen.rgb) * 2.6, chosen.w); float brown = pigment.x * (1.0 - chosen.w) * (0.55 + 0.9 * h) * (0.75 + 0.5 * tuft) + 0.22 * rust;
  vec3 through = exp(-2.0 * (brown * vec3(0.55, 1.0, 1.9) + gold * (0.25 + 0.75 * h) * vec3(0.05, 0.42, 2.6))); vec3 colour = eyBack(scatter * mix(1.0, 1.5, gold), 0.1 + 1.35 * h * h) * through;
  float fold = eyWave(t * 6.0, u * 8.0 + seed, 6.0); colour = colour * (1.0 - 0.2 * smoothstep(0.55, 0.8, u) * exp(-90.0 * (fold - 0.5) * (fold - 0.5)));
  float beads = eyWave(t * 110.0, seed, 110.0); float ruff = skFade(0.028, 0.012, u - 0.018 * beads); colour = mix(colour, vec3(0.07, 0.022, 0.009) * (0.3 + beads), 0.9 * ruff); colour = colour * smoothstep(0.0, 0.014, u + 0.006 * beads - 0.003);
  float limbus = smoothstep(0.68, 1.0, u + 0.1 * (broad - 0.5)); return colour * mix(vec3(1.0), vec3(0.1, 0.12, 0.16), limbus);
}
vec3 eyBend(vec2 c, vec3 lamp) { float s = max(0.0, 1.0 - dot(c, c) / 1.74); vec3 n = vec3(c / 1.32, sqrt(s)); return -refract(-lamp, n, 0.7485); }
vec2 eyLand(vec2 c, vec3 lamp) { vec3 to = eyBend(c, lamp); return c - to.xy / max(0.15, to.z) * (0.5 - 1.32 + sqrt(max(0.0, 1.74 - dot(c, c)))); }
vec4 eyLight(vec2 q, vec3 lamp) {
  vec2 c = q; for (int k = 0; k < 3; k++) { c = c + 0.9 * (q - eyLand(c, lamp)); if (dot(c, c) > 1.2) { c = c * 1.0954 / length(c); } } vec2 at = eyLand(c, lamp); float e = 0.02; vec2 x = (eyLand(c + vec2(e, 0.0), lamp) - at) / e; vec2 y = (eyLand(c + vec2(0.0, e), lamp) - at) / e; float gain = clamp(1.0 / max(0.2, abs(x.x * y.y - x.y * y.x)), 0.0, 3.0); vec3 n = vec3(c / 1.32, sqrt(max(0.0, 1.0 - dot(c, c) / 1.74)));
  return vec4(eyBend(c, lamp), 0.96 * gain * max(0.0, dot(n, lamp)) * skFade(0.35, 0.08, length(at - q)));
}
`;
/** the colour of an iris halfway up its strands with so much melanin, 0 to 1, linear: eyTissue's own sum, for one place */
export const irisMelanin = (iris) => 2.4 * iris ** 2.2;
export const irisColourOf = (iris) => { const x = irisMelanin(iris), h = 0.45, brown = x * (0.55 + 0.9 * h), share = (x * x) / (x * x + 0.3); return [0, 1, 2].map((e) => { const much = ([0.62, 1.15, 1.95][e] * (1 - share) + [2.3, 1.9, 1.6][e] * share) * (0.1 + 1.35 * h * h); return ((much + 0.006) / (1 + much)) * Math.exp(-2 * brown * [0.55, 1, 1.9][e]); }); };
