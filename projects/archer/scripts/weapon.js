// The weapon in hand, the bow or a stone, and the shot it makes: the arc it flies, how fast it can leave, and how the
// body turns to aim it. The shared stages (Arc, Face) read the one in hand, so aiming, drawing and loosing are the same
// for each, the bow's values passing through untouched while no stone is held.
export function step(ctx, i) {
  const of = (name) => i[(i.stone ? 'stone' : 'bow') + name];
  return { from: of('From'), along: i.stone ? [0, 0, 0] : i.bowAlong, power: of('Power'), held: of('Held'), raised: of('Raised'), slowest: of('Slowest'), fastest: of('Fastest'), slack: of('Slack') };
}
