// A scenario as every engine plays it: a package, a fixed level, and intents held for so many frames, stepped at a fixed
// dt with no real-time waits. Each frame's digest is what the engines are compared on.

// the intents a scenario asks, one a frame
export const intentsOf = ({ steps }) => steps.flatMap(({ frames, intent }) => Array(frames).fill(intent));

// a frame's digest: [x, y, z, heading, ...joint turns], its events and the Character's state
export function digestOf(character, frame) {
  const s = character.state;
  return { numbers: [...character.at, character.heading, ...character.pose], events: frame.events.map((e) => e.kind + (e.name ? ':' + e.name : '')).join(' '), state: `${s.move ?? ''} ${s.airborne ? 'air' : 'ground'}` };
}

// a scenario's start: from its start [x, z] and heading, when it has one, on the level with no props laid
export function begin(character, world, scenario) {
  if (scenario.start) character.teleport(scenario.start, scenario.heading);
  world.props?.([]);
}
export function play(character, world, scenario) {
  begin(character, world, scenario);
  return intentsOf(scenario).map((intent) => digestOf(character, character.update(scenario.dt ?? 1 / 30, intent, world)));
}

// a character readied as a game's load step readies it: its move data all made before its first frame
export const ready = (character) => { character.prepare(); return character; };
// a scenario timed in steady frames, as a game plays once loaded and warm: a character of the package readied (prepare,
// ms), the scenario played once so the code is warm (cold, ms a frame), then played afresh and timed (ms a frame, and
// its frames)
export function steady(GameCharacter, pkg, world, scenario) {
  const t0 = performance.now(), warm = ready(new GameCharacter(pkg)), t1 = performance.now(), cold = play(warm, world, scenario).length;
  const character = ready(new GameCharacter(pkg)), t2 = performance.now(), frames = play(character, world, scenario);
  return { prepare: t1 - t0, cold: (t2 - t1) / cold, ms: (performance.now() - t2) / frames.length, frames };
}
