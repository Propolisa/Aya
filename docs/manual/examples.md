---
id: examples
title: The Examples
summary: Seven projects to open and play, each a small story of what Aya can do, from a mannequin's first steps to an archer's slow-motion shot.
order: 2
ui: []
operators:
  - wm.read_homefile
  - wm.open_mainfile
---

# The Examples

Each example is a project you can open from File > New or File > Open, play straight away, and take apart. They are
read-only: File > Save As keeps your own copy. In a static Aya they ship with their models built, so they play
without a server.

## The Archer

![The Archer on the range, ten arrows and three targets](../media/archer-range.png)

A hooded archer walks out onto a range of ledges and stairs with ten arrows. Hold the right mouse button and she
turns side on, nocks, and draws. Her waist bends as you aim higher, and her hands stay on the arrow's line all the
way. Let go and the arrow flies the arc the reticle showed. Keep the button held, and with Follow Arrow on the camera
rides the arrow in slow motion to the target.

None of this is engine code. The walk is Default's, the bow is a handmade Clip timed by the draw, IK holds the hands,
and eight small Scripts draw the bow and string, fly the arrows, keep score and set out the targets. Open the Motion
workspace to see the whole graph that does it.

## Hello

Two mannequins and Quaternius' free animation library, played by two State Machines: one for the body (idle, walk,
jog, sprint, jump, roll), one for the upper body (a jab, a cross). The best place to learn how a State Machine picks
a Clip. Between speeds a Clip plays a little faster or slower and its strides stretch, so the feet never skate.

## Action Pack

![A mannequin in Action Pack](../media/action-pack.png)

Hello, extended to every action in the pack: swimming, sitting, a sword combo, a pistol, spells, a torch, a lantern,
eating, chopping wood. Action Pack links Hello, so a fix to Hello reaches it. Hold the D-pad right for the action wheel.

## Parkour

The runner on a course of walls, gaps, ledges and trees. Rules pick each move as the world calls for it: vault the
low wall, mantle the ledge, leap the gap, climb the tree, sit on the bench. Its Gyms play the course on their own and
judge every landing, so you can change a setting and see what got better.

## Boxing

A guard, a jab, a cross, a hook and an uppercut, all posed by moving the fists with IK. The
[Posing with IK](clips/posing-with-ik.md) tutorial makes them step by step.

## Nodes, Skeletons and Game

- **Nodes**: a hero with an early pipeline and a ledge rule, for learning the Node Editor.
- **Skeletons**: the same motion on two different rigs, for checking a skeleton preset.
- **Game**: the Character a small exported game uses (`examples/` in the repo).
