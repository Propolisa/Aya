// A chain's inputs played again under a settings version: inputs are what the player asked, so replaying them under new
// settings shows how the Character would have behaved. The runtime ({ configure(version), load(state), step(dt, input)
// gives { pose, note, snapshot }) is restored to frame s under the settings s played under, set up with the new ones,
// then steps frames s + 1 to last, nearest first, one per next(); write(k, frame) keeps frame k.
export function* replay(view, s, last, settings, runtime, write) {
  const plan = view.restorePlan(s);
  if (!plan) return;
  runtime.configure(view.settingsAt(plan.from));
  runtime.load(plan.state);
  for (const [dt, input] of plan.inputs) runtime.step(dt, input);
  runtime.configure(settings);
  for (let k = s + 1; k <= last; k++) {
    const dt = view.step(k), input = view.input(k);
    write(k, { dt, input, settings, ...runtime.step(dt, input) });
    yield k;
  }
}
