// The archer's score: each arrow adds the points of what it struck (a target's data), shown on screen with the last
// hit's label for a moment; an arrow that strikes anything else reads as a miss. A stone thrown onto a dummy scores
// nothing: the dummy calls out above its head instead, a different line each time, and once it has said them all only
// dots, more or fewer each time.
const SHOWN = 2, SAID = 1.8, BIG = 2.4, SAYINGS = ['WTF?!', 'Hey!', 'Ow!', 'Really?!', 'Rude.', 'Seriously?'], COLOUR = '#ffd23f';

// what a dummy says to the nth stone: its sayings in turn, then dots, 2 to 7 (a hash of n, so a replay says the same)
const saying = (n) => SAYINGS[n] ?? '.'.repeat(2 + ((n * 2654435761) >>> 0) % 6);

export function step(ctx, { struck, smashed }, state) {
  const { dt } = ctx.time;
  if (struck) {
    const points = struck.data?.points ?? 0;
    state.score += points; state.last = points ? `${struck.data.label} +${points}` : 'Miss'; state.since = 0;
  }
  if (smashed?.tags?.includes('target') && smashed.data?.above) state.said.push({ text: saying(state.wtf++), at: smashed.data.above, age: 0 });
  state.since += dt;
  state.said = state.said.filter((c) => (c.age += dt) < SAID);
  ctx.hud('Score', state.score);
  if (state.since < SHOWN) ctx.hud('Hit', state.last);
  // (each a speech bubble pointing at the dummy's head, popping in larger)
  const props = state.said.map((c) => {
    const size = BIG * (1 + 0.4 * Math.max(0, 1 - c.age / 0.15));
    return { asset: 'text', text: c.text, tail: true, colour: COLOUR, at: c.at, scale: [size, size, size] };
  });
  return { score: state.score, props };
}
