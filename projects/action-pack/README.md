# action-pack

Every action in Quaternius' Universal Animation Library and Universal Animation Library 2 (CC0) on Hello's two
Characters, male and female. Action Pack extends Hello as Archer extends Default: its Characters, pipeline, Input
Actions and Input Maps link Hello's and add to them, so a change to Hello reaches it. Start with Hello to learn the State
Machine; come here to see it carry a whole pack. Open it with `?project=action-pack`.

## Credits

Animations and mannequin by Quaternius, https://quaternius.com, CC0 1.0. Each Clip names its author, licence and
source. Support him on Patreon: https://www.patreon.com/quaternius

## Controls

Each take has its own trigger: how fast you move, a tap against a hold, a press soon after the last, crouched or not.

| Action | Keyboard and mouse | Gamepad |
| --- | --- | --- |
| Move, sprint | WASD, Shift | Left stick, RT |
| Jump; crouched, a ninja jump | Space | A |
| Roll on the move; standing, a dodge | E | B |
| Crouch; at a run, a slide (held, it keeps sliding) | C | D-pad down |
| Use: interact; crouched, pick up; held, push, open a chest (standing) or fix (crouched) | F, 1 to 4 | X |
| Attack: jab, cross; aiming, shoot; casting, cast | Left mouse | RB |
| Heavy: slash, again within the stroke for the next of three; held, a heavy combo; moving, a lunge; sprinting, a dash; just after a stroke, a finisher; crouched, a rising hook | Middle mouse, X | Y |
| Guard (held): standing, raise the shield; moving, fists up | Q | LB |
| Blocking: attack bashes, roll dashes, a hit breaks the guard | | |
| Aim the pistol, reload | Right mouse, R | LT, d-pad left |
| Ready a spell (held) | G | D-pad up |
| Item: tapped, eat or drink; held, throw | Z | Wheel: Eat, Throw |
| Tool: tapped, water (crouched, plant); held, chop (crouched, harvest) | J | Wheel: Water, Chop |
| Emote: tapped, nod; held, shake the head; with the torch, raise the lantern; leaning, call out | O | Wheel: Yes, No |
| Idle: fold the arms, again lean on a rail, again let go | I | Wheel: Idle |
| Talk (held; held long, a phone call), dance, sit, torch | H, B, N, T | Wheel: Dance |
| Carry, zombie | U, P | Wheel: Carry, Zombie |
| Take a hit (on the run, a knockback), die (again to get up) | L, K | |
| The controls, play paused; the next camera | F1; V | View; RS |

The wheel: hold the D-pad right, point the right stick at an action and let go. On a touch screen, hold the Extra
button and slide toward one. Each slot is a wheel binding in the Input Map, so its picks reach the actions as the keys'
do: a pick of Throw or Chop holds its action as a held key would.

## The graph

Three State Machine nodes, Hello's two with Action Pack's states and transitions added and a few of Hello's changed
(jump, fall and roll leave from On Foot; a roll needs speed):

- **Body** plays the whole body: locomotion blended by speed, crouch, jumps and the ninja jump, roll and dodge, slide,
  swim, sit, drive, fix, push, chest, farming, items, the sword combos and dash, the shield, carry, zombie, gestures,
  idles, knockback, death and getting up. Its On Foot alias holds the states free to start a move.
- **Torch** holds the torch in the left arm.
- **Upper Body** plays the chest up over the legs: punches, guard, pistol, spell, interact, pick up and hits. Its
  Free state plays nothing, so the Body shows through.
- **Props**, Attach Prop nodes, put what each action holds in hand while its states play: a sword and shield, a pistol,
  the torch and lantern, a phone, an axe, a watering can, a bottle, a stone and a crate. Each reads a State Machine's
  state or alias by name (Body.Sword, Upper Body.Pistol, Torch.Held), its weight while it plays. They are Aya's own
  primitive shapes.

A press waits a quarter second for a transition to take it.

## Freerun

An **Obstacle Ahead** node looks along the way the Character goes and gives the height, distance and depth of the face
ahead, the width of a gap past an edge, the drop past one and the headroom. The Body reads them as `Obstacle
Ahead.height` and so on. Hold Shift, the right trigger or the touch Freerun button and the Body takes what it meets:

| Obstacle | Move |
|---|---|
| 0.3 to 0.7 m, deep | Jump onto it |
| 0.4 to 1.2 m, under 0.5 m deep | Ninja Jump over it |
| 0.7 to 1.3 m, deep | Climb Up, warped to the obstacle so the hands land on the edge |
| a gap over 0.4 m, more than 0.9 m deep | Jump across |
| a long fall | Roll on landing |

A tap takes an obstacle within reach. Jump in front of a 0.7 to 1.3 m ledge climbs it too. Landings run straight on
while it is held.

Left out:
- Vaults with the hands on the top, for want of a vault Clip. The Ninja Jump clears a thin wall instead.
- Sliding under, which needs headroom over the way. The node measures it, so a slide can be added on it.
- Wall runs, hangs and climbs over 1.3 m, which have no Clips in the packs.
