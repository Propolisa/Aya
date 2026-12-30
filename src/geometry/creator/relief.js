// Skin's own relief, in millimetres: long furrows that wander along its grain, shorter ones aslant that fill between them, a finer net, a pit
// where furrows cross and a pore here and there. Each furrow is a wave told by a few small patches about a place, so it runs on, forks
// and ends as skin's do. Coarser than all these, seen from as far as a face is, a peel of pores and the skin swelling between them. Pulled, it flattens along the pull; squeezed, it deepens a little. Sizes and shares are from
// research/skin-microstructure. Written as the skin's shading is (skin-shade.js).
// At Pores 0.45, 0.6 and 0.8 it is 26, 34 and 46 microns rough (Rz); young forearms are told as 36 to 38, inner upper arms 39 (a PRIMOS study, and J Biomed Opt 20:045003, both from summaries: the full texts were not read).
export const RELIEF = `vec4 rfWave(vec3 p, vec3 a, vec3 b, float rate, float size, float swing, float lean) {
  vec3 c = floor(p / size - vec3(0.5)); float re = 0.0; float im = 0.0; vec2 way = vec2(0.0); float all = 0.0;
  for (int k = 0; k < 8; k++) { vec3 at = c + vec3(float(k % 2), float((k / 2) % 2), float(k / 4)); vec3 h = skHash(at + vec3(31.0 * rate)); vec3 v = p - size * (at + vec3(0.5) + 0.34 * (h - vec3(0.5))); float turn = lean + swing * (2.0 * fract(7.0 * h.x + 3.0 * h.y) - 1.0); vec2 d = vec2(cos(turn), sin(turn)); float near = max(0.0, 1.0 - dot(v, v) / (0.68 * size * size)); float w = near * near; float phase = rate * (d.x * dot(v, a) + d.y * dot(v, b)) + 6.2832 * h.z; re = re + w * cos(phase); im = im + w * sin(phase); way = way + w * d; all = all + w; }
  return vec4(atan(im, re), way / max(length(way), 1e-4), min(1.0, 1.6 * length(vec2(re, im)) / max(all, 1e-4)));
}
vec3 rfFurrow(vec4 wave, float rate, float deep, float sharp, float full) { float s = sin(0.5 * wave.x); float v = 1.0 - abs(s); float cut = pow(v, sharp); float slope = deep * wave.w * (0.5 * sharp * cut / max(v, 0.03) + 0.5 * full) * cos(0.5 * wave.x) * sign(s) * rate; return vec3(deep * wave.w * (full * abs(s) - cut), slope * wave.yz); }
float rfPull(float e) { return 1.0 - 0.42 * (1.0 - exp(-max(e, 0.0) / 0.1)) + 0.4 * clamp(-e, 0.0, 0.5); }
vec2 rfStrain(vec3 a, vec3 b, vec3 wasX, vec3 wasY, vec3 isX, vec3 isY) {
  float xx = dot(wasX, wasX); float xy = dot(wasX, wasY); float yy = dot(wasY, wasY); float over = xx * yy - xy * xy; if (over <= 1e-7 * xx * yy) { return vec2(0.0); }
  vec2 at = vec2(dot(a, wasX), dot(a, wasY)); vec2 bt = vec2(dot(b, wasX), dot(b, wasY)); vec3 na = (isX * (yy * at.x - xy * at.y) + isY * (xx * at.y - xy * at.x)) / over; vec3 nb = (isX * (yy * bt.x - xy * bt.y) + isY * (xx * bt.y - xy * bt.x)) / over; return clamp(vec2(length(na), length(nb)) - vec2(1.0), vec2(-0.5), vec2(0.6));
}
// (which way along skin that faces n now a way 'a' along it at rest lies)
vec3 rfLies(vec3 a, vec3 n, vec3 wasX, vec3 wasY, vec3 isX, vec3 isY) {
  float xx = dot(wasX, wasX); float xy = dot(wasX, wasY); float yy = dot(wasY, wasY); vec2 at = vec2(dot(a, wasX), dot(a, wasY)); vec3 to = isX * (yy * at.x - xy * at.y) + isY * (xx * at.y - xy * at.x); to = to - n * dot(to, n); float far = length(to); return mix(a, to / max(far, 1e-12), step(1e-12, far));
}
float rfPeel(vec3 p) { vec4 c = skCells(p, 0.85); return -(0.35 + 0.9 * c.z) * skFade(0.42, 0.06, c.x) + 0.35 * skFade(0.9, 0.3, c.x); }
vec3 skPeel(vec3 mm, vec3 a, vec3 b) { vec3 p = mm / 1.45; float e = 0.07; float h = rfPeel(p); return vec3(h, vec2(rfPeel(p + e * a), rfPeel(p + e * b)) - vec2(h)) * vec3(0.042, vec2(0.042 / (1.45 * e))); }
vec3 skRelief(vec3 mm, vec3 a, vec3 b, vec2 strain, float furrows, float poreful) {
  vec3 p = 1.45 * mm;
  float patchy = smoothstep(0.25, 0.8, 0.6 * skNoise(p / 1.9 + vec3(13.0)) + 0.4 * skNoise(p / 5.5 + vec3(61.0))); float side = skNoise(p / 2.2 + vec3(41.0)); float broken = smoothstep(0.32, 0.62, skNoise(p / 0.55 + vec3(3.0))); float other = smoothstep(0.32, 0.62, skNoise(p / 0.6 + vec3(23.0)));
  vec4 one = rfWave(p, a, b, 7.4, 2.7, 0.22, 0.0); vec4 two = rfWave(p, a, b, 12.0, 1.5, 0.2, 0.8); vec4 three = rfWave(p + vec3(20.0), a, b, 11.0, 1.5, 0.24, -1.05); vec4 four = rfWave(p + vec3(50.0), a, b, 26.0, 0.7, 1.5, 0.6);
  float first = smoothstep(0.35, 0.65, side); vec3 f1 = rfFurrow(one, 7.4, 0.004 + 0.036 * patchy, 3.6, 0.6); vec3 f2 = rfFurrow(two, 12.0, 0.027 * mix(0.35, 1.1, first) * (0.2 + broken), 2.6, 0.45); vec3 f3 = rfFurrow(three, 11.0, 0.025 * mix(1.1, 0.35, first) * (0.2 + other), 2.6, 0.45); vec3 f4 = rfFurrow(four, 26.0, 0.008, 1.5, 0.35);
  vec3 drawn = vec3(0.0); float pulled = max(strain.x, strain.y); if (pulled > 0.02) { vec4 five = rfWave(p + vec3(70.0), a, b, 13.0, 2.6, 0.12, 1.5708 * step(strain.y, strain.x)); drawn = rfFurrow(five, 13.0, 0.013 * smoothstep(0.02, 0.3, pulled) * (0.4 + 0.8 * patchy) * furrows, 2.4, 0.5); }
  float pit = clamp(1800.0 * min(0.0, f1.x) * min(0.0, f2.x + f3.x), 0.0, 1.0); vec3 q = p / 1.75 + vec3(5.0); vec4 pore = skCells(q, 0.8); float e = 0.02; vec2 lean = (vec2(skCells(q + e * a, 0.8).x, skCells(q + e * b, 0.8).x) - vec2(pore.x)) / (1.75 * e); float rim = smoothstep(0.02, 0.06, pore.x) * skFade(0.15, 0.08, pore.x); float hole = poreful * step(0.22, pore.z) * (0.5 + 0.8 * pore.w); float up = rfPull(strain.x) * (1.0 + 0.4 * strain.y); float beside = rfPull(strain.y) * (1.0 + 0.4 * strain.x); f1 = f1 * mix(1.0, 0.45, smoothstep(0.0, 0.3, pulled)); vec3 all = furrows * (f1 + f2 + f3) + (0.4 + 0.6 * furrows) * f4;
  return vec3((all.x * 0.5 * (up + beside) + drawn.x - 0.016 * furrows * pit - 0.075 * hole * skFade(0.12, 0.03, pore.x)) / 1.45, all.y * up + drawn.y + 1.5 * hole * rim * lean.x, all.z * beside + drawn.z + 1.5 * hole * rim * lean.y);
}
`;
