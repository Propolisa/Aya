// The view tightening as she holds at full draw. The view narrows toward where the arrow would land at once, easing
// in; the longer she holds, the more she strains (`strain`, for her arms' tremor) and the view trembles a little with
// her, swaying too once the breath runs short. Let go, it all eases back. Asked afresh each step from how long she has
// held, so the same hold always looks the same.
// (ZOOM_IN s the zoom takes; RAMP s to the most strain; ZOOM the share the field of view narrows by; PULL the share the
// view turns to the aim; SHAKE degrees of tremor and SWAY of slow sway at the most; EASE s it lets go over)
const ZOOM_IN = 0.5, RAMP = 3, ZOOM = 0.25, PULL = 0.3, SHAKE = 0.025, SWAY = 0.12, EASE = 0.3, FULL = 0.98;

// (in toward `want` as it is, eased back over EASE s when it falls)
const settle = (now, want, dt) => (want >= now ? want : Math.max(want, now - dt / EASE));
const easeOut = (u) => 1 - (1 - u) ** 3;

export function step(ctx, { amount, held, at }, state) {
  const { dt } = ctx.time;
  state.held = held && amount >= FULL ? state.held + dt : 0;
  state.zoom = settle(state.zoom, easeOut(Math.min(1, state.held / ZOOM_IN)), dt);
  state.level = settle(state.level, Math.min(1, state.held / RAMP) ** 2, dt);
  if (state.zoom > 1e-4) ctx.camera({ zoom: 1 - ZOOM * state.zoom, shake: SHAKE * state.level, sway: SWAY * state.level ** 3, toward: at ?? null, pull: at ? PULL * state.zoom : 0 });
  return { level: state.level, strain: state.level };
}
