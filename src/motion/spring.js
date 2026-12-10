// A value and its velocity ([x, v]) moved toward `target` on a critically damped spring over `halflife` s, solved exactly
// for the step (Holden, "Spring-It-On"): neither ever jumps
export const springTo = (xv, target, halflife, dt) => {
  const y = 2 * Math.LN2 / halflife, e = Math.exp(-y * dt), j0 = xv[0] - target, j1 = xv[1] + j0 * y;
  xv[0] = e * (j0 + j1 * dt) + target; xv[1] = e * (xv[1] - j1 * y * dt);
};
// a spring following a spring toward `target` (`led`, the first, kept as xv is), over about the one's halflife: its
// acceleration eases in as well, so a goal that jumps starts it moving without a jolt
export const smoothTo = (xv, led, target, halflife, dt) => { springTo(led, target, halflife / 2, dt); springTo(xv, led[0], halflife / 2, dt); };
