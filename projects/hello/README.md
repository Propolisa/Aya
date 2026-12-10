# hello

The simplest player controller: Quaternius' Universal Animation Library (CC0) on his mannequins, played by two
State Machine nodes. Its pipeline's synthesis is `rest`: no learned motion, the body carried where travel asks, the
Clips posing it. Open it with `?project=hello`.

Two Characters play it, Quaternius' male and female mannequins: `mannequin`, and `mannequin-f`, which links it and
changes only its model. Both stand on the Unreal rig of his second library (`skeletons/quaternius2.json`); the first
library's Clips are retargeted onto it:
`node scripts/import-gltf-clips.mjs <AnimationLibrary_Godot_Standard.glb> projects/hello quaternius --onto=quaternius2`.

## Credits

Animations and mannequin by Quaternius, https://quaternius.com, CC0 1.0. Each Clip names its author, licence and
source. Support him on Patreon: https://www.patreon.com/quaternius

## Controls

| Action | Keyboard and mouse | Gamepad |
| --- | --- | --- |
| Move; sprint | WASD; hold Shift | Left stick; RT |
| Jump | Space | A |
| Crouch | Hold C | D-pad down |
| Roll | E | B |
| Punch: a jab, again for a cross | Left mouse | RB |
| Interact | F | X |

## The graph

Two State Machine nodes, the second over the first:

- **Body** moves the whole body. Move blends idle, walk, jog and sprint by speed, each Clip at the speed its own feet
  go, measured from it. Between those speeds a Clip plays a little faster or slower, and its strides lengthen or shorten,
  so the feet stay planted. Crouch does the same, slower. Jump launches the body, Fall plays once it is falling clear of the ground, Land when
  it touches down, and Roll moves the body by its Clip's own root motion.
- **Upper Body** moves the chest up (its mask). Free plays nothing, so the Body shows through; Jab, Cross and Interact
  play over the legs.

For every action in the pack on the same pattern (swimming, sitting, driving, sword, pistol, spells, a torch), open the
Action Pack example.
