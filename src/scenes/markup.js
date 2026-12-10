// A level's markup on a box or zone (traversal.js: parkour, deny, allow, climb, seat) as the tags its scene nodes carry
// (metadata.tags), the vocabulary the engine adapter reads: no-parkour, no-<kind>, the kinds it allows, wall, no-seat.
export const markupTags = (t) => (!t ? [] : [...(t.parkour === false ? ['no-parkour'] : []), ...(t.deny ?? []).map((k) => `no-${k}`), ...(t.allow ?? []), ...(t.climb ? ['wall'] : []), ...(t.seat === false ? ['no-seat'] : [])]);
