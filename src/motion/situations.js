// Situations: what calls for a rule, registered by kind so a new one is one more module (interact/ holds the everyday
// ones). A situation finds what it needs around the body, given what the runtime knows now (`s`), and says how well a
// move fits what it found (lower is better). Optional parts:
//   aims:   its move is paced onto the face ahead, as a mantle's is
//   spot:   (found, move, s) where the body plays the move: { from: [x, z] walked to first (approach: the rule's way
//           there, straight or around), at: [x, z] and heading
//           the hips are lined up to over its lead-in (keep: where it ends, the hips kept there, as on a seat), lift: m
//           the hips end higher than recorded, out: the lift eases out
//           over the move instead of in, and what its layers aim at (target, part, peak: s into the move its reach
//           peaks) }
//   floor:  (found, rule) the least height the ground is taken at while it holds (water carries the body)
//   guide:  (found, rule) while it holds, the body drawn onto a line or a point and turned: { at: [x, z], along: [x, z]
//           the line's way (none: a point), heading, ease: s }
//   hangs:  while it holds, the hands and the layers carry the body: no foot locks, no fall
//   action: what the body does while a kept rule holds it (a climb), named in its commit and land events
//   fits:   (face, rule, s) whether a face ahead is one its rule takes (else the body brakes before it as before a wall)
//   target: (found) what it found as a prompt points at it, { name, at: [x, y, z], using: the body uses it already (the
//           seat sat on) }: its button rules are offered
// `s` holds: speed, askedSpeed, turn, asked (a button tapped now), held (buttons and styles held), ledge (the face
// ahead), rise(d), takeoff(), climbable(id, h), world, at (the hips), heading, base (the ground under the body), model,
// seated (the held move, if any), carrying (the item held, if any), things (items the body has moved, by name),
// catalog (the Item datablocks, by id), dt, move (the action of the move playing, if any), holding (what each rule
// held last frame found, by rule id) and offer (the rule of the offer a tap chose, if any)
export const situations = new Map();
/** @param {{ kind: string, label: string, describe: string, find: (s: object, rule: object) => object|null, cost: (move: object, s: object, found: object) => number, aims?: boolean, spot?: Function, floor?: Function, target?: Function }} k */
export const defineSituation = (k) => (situations.set(k.kind, k), k);

export const within = (v, [lo, hi]) => v >= lo && v <= hi;
