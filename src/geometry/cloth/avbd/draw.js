// The store's draw prep: each drawn vertex of a cloth's parts made from its solved point, as an engine draws it. The
// cloth is drawn `share` of the way from its skinned pose (the point's target) to its solved one, the share eased toward
// its part's aim as the cloth is turned on and off. Its normal is the skin's where pinned and the area-weighted normal
// of the triangles about it where free (pin times share), so the seam with the skinned model shades as one surface.
// A part with a thickness is a solid: each vertex stands off its point, in thicknesses, along that normal (drawLift) and
// out past the edge of the triangles its ring lists (drawOut), and faces drawFace of the normal, the rest of it toward
// that edge: 1 the outer side, -1 the inner, between them a rounded edge.
// Each vertex writes two vec4: [x y z 1] [nx ny nz 0]. Written in the flat kernel dialect, as kernels.js.

// (the share's easing time (s), and how near its aim it is snapped to it)
const EASE = 0.15;
const GONE = 0.002;

// ---- drawEase: a part's share eased toward its aim over the frame
export function drawEase(n, W) {
  const drawDt = W.drawDt;
  const partShare = W.partShare;
  const partAim = W.partAim;
  const aim = partAim[n];
  let share =
    partShare[n] +
    (aim - partShare[n]) * (1.0 - Math.exp(-Math.max(0.0, drawDt) / EASE));
  if (Math.abs(aim - share) < GONE) {
    share = aim;
  }
  partShare[n] = share;
}

// a point's drawn place on one axis, drawAlpha of the way from the step before to the last
function drawnAt(p, e, share, W) {
  const x = W.x;
  const target = W.target;
  const xWas = W.xWas;
  const targetWas = W.targetWas;
  const alpha = W.drawAlpha;
  const o = 3 * p + e;
  const t = targetWas[o] + (target[o] - targetWas[o]) * alpha;
  const at = xWas[o] + (x[o] - xWas[o]) * alpha;
  return t + (at - t) * share;
}

// ---- drawPrep: a vertex's position and normal; its ring lists the other two corners of each triangle about it, in
// the triangle's winding
export function drawPrep(v, W) {
  const normal = W.normal;
  const drawPoint = W.drawPoint;
  const drawPart = W.drawPart;
  const drawPin = W.drawPin;
  const ringStart = W.ringStart;
  const ringPoint = W.ringPoint;
  const partShare = W.partShare;
  const partSign = W.partSign;
  const partThick = W.partThick;
  const drawLift = W.drawLift;
  const drawOut = W.drawOut;
  const drawFace = W.drawFace;
  const draw = W.draw;
  const p = drawPoint[v];
  const part = drawPart[v];
  const share = partShare[part];
  const ax = drawnAt(p, 0, share, W);
  const ay = drawnAt(p, 1, share, W);
  const az = drawnAt(p, 2, share, W);
  let nx = 0.0;
  let ny = 0.0;
  let nz = 0.0;
  // (its ring's far sides end to end: nothing round a whole ring, along the edge at an open one)
  let ex = 0.0;
  let ey = 0.0;
  let ez = 0.0;
  for (let r = ringStart[v]; r < ringStart[v + 1]; r = r + 2) {
    const b = ringPoint[r];
    const c = ringPoint[r + 1];
    const ux = drawnAt(b, 0, share, W) - ax;
    const uy = drawnAt(b, 1, share, W) - ay;
    const uz = drawnAt(b, 2, share, W) - az;
    const wx = drawnAt(c, 0, share, W) - ax;
    const wy = drawnAt(c, 1, share, W) - ay;
    const wz = drawnAt(c, 2, share, W) - az;
    nx = nx + uy * wz - uz * wy;
    ny = ny + uz * wx - ux * wz;
    nz = nz + ux * wy - uy * wx;
    ex = ex + wx - ux;
    ey = ey + wy - uy;
    ez = ez + wz - uz;
  }
  let l = Math.sqrt(nx * nx + ny * ny + nz * nz);
  if (l == 0.0) {
    l = 1.0;
  }
  const free = drawPin[v] * share;
  const t = (partSign[part] * free) / l;
  const o = 3 * p;
  let mx = normal[o] * (1.0 - free) + nx * t;
  let my = normal[o + 1] * (1.0 - free) + ny * t;
  let mz = normal[o + 2] * (1.0 - free) + nz * t;
  let m = Math.sqrt(mx * mx + my * my + mz * mz);
  if (m == 0.0) {
    m = 1.0;
  }
  mx = mx / m;
  my = my / m;
  mz = mz / m;
  // (out past the edge, across it and the normal)
  let gx = my * ez - mz * ey;
  let gy = mz * ex - mx * ez;
  let gz = mx * ey - my * ex;
  let g = Math.sqrt(gx * gx + gy * gy + gz * gz);
  if (g == 0.0) {
    g = 1.0;
  }
  g = partSign[part] / g;
  const lift = drawLift[v] * partThick[part];
  const out = drawOut[v] * partThick[part] * g;
  const facing = drawFace[v];
  const turned = Math.sqrt(Math.max(0.0, 1.0 - facing * facing)) * g;
  const d = 8 * v;
  draw[d] = ax + mx * lift + gx * out;
  draw[d + 1] = ay + my * lift + gy * out;
  draw[d + 2] = az + mz * lift + gz * out;
  draw[d + 3] = 1.0;
  draw[d + 4] = mx * facing + gx * turned;
  draw[d + 5] = my * facing + gy * turned;
  draw[d + 6] = mz * facing + gz * turned;
  draw[d + 7] = 0.0;
}
