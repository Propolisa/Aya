// Smoothing sampled curves, as Blender's Graph Editor smooths keys: a Gaussian over neighbouring frames, or a
// Butterworth low pass run forward and back so nothing lags (zero phase), its ends padded by reflection so they hold.

// a curve's frames with each shifted toward its neighbours' Gaussian mean (sigma in frames, reaching 3 sigma)
export function gaussian(curve, sigma) {
  const reach = Math.max(1, Math.ceil(3 * sigma)), w = Array.from({ length: 2 * reach + 1 }, (_, k) => Math.exp(-((k - reach) ** 2) / (2 * sigma * sigma)));
  return Float64Array.from(curve, (_, f) => {
    let s = 0, t = 0;
    w.forEach((x, k) => { const g = f + k - reach; if (g >= 0 && g < curve.length) { s += x * curve[g]; t += x; } });
    return s / t;
  });
}

// (a second order low pass section at a cutoff, as a bilinear transform gives it, with its Q)
function section(cutoff, fps, q) {
  const k = Math.tan((Math.PI * Math.min(cutoff, fps * 0.49)) / fps), norm = 1 / (1 + k / q + k * k);
  return { b: [k * k * norm, 2 * k * k * norm, k * k * norm], a: [2 * (k * k - 1) * norm, (1 - k / q + k * k) * norm] };
}
const run = (x, { b, a }) => {
  const y = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const x1 = x[i - 1] ?? x[0], x2 = x[i - 2] ?? x[0], y1 = i > 0 ? y[i - 1] : x[0], y2 = i > 1 ? y[i - 2] : x[0];
    y[i] = b[0] * x[i] + b[1] * x1 + b[2] * x2 - a[0] * y1 - a[1] * y2;
  }
  return y;
};
// a curve low passed at `cutoff` Hz by a Butterworth filter of an even order, forward and back
export function butterworth(curve, cutoff, fps, order = 4) {
  const n = curve.length; if (n < 3) return Float64Array.from(curve);
  const pad = Math.min(n - 1, Math.ceil((3 * fps) / cutoff)), padded = new Float64Array(n + 2 * pad);
  for (let i = 0; i < padded.length; i++) {
    const f = i - pad;
    padded[i] = f < 0 ? 2 * curve[0] - curve[-f] : f >= n ? 2 * curve[n - 1] - curve[2 * (n - 1) - f] : curve[f];
  }
  const sections = Array.from({ length: order / 2 }, (_, k) => section(cutoff, fps, 1 / (2 * Math.cos((Math.PI * (2 * k + 1)) / (2 * order)))));
  let y = padded;
  for (const s of sections) y = run(y, s);
  y.reverse();
  for (const s of sections) y = run(y, s);
  y.reverse();
  return y.slice(pad, pad + n);
}
