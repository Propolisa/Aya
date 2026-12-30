---
id: clips-on-a-character
title: Clips on a Character
summary: Play Clips in a game: over the Character's own motion as a Clip layer, from a State Machine, or when a rule picks a move.
order: 13
ui: []
operators:
  - character.play
---

# Clips on a Character

A Clip on its own is a performance. On a Character it becomes gameplay. There are four ways to play one:

- **A Clip layer** in the Character's layer stack plays it over the Character's own motion, masked and weighted like
  any layer. Drag a Clip onto the 3D Viewport to add one. Its weight can follow an input, so a wave fades in when a
  button is held, and its inputs wire to the Character's: the Archer's aim comes from the camera's ray.
- **A State Machine** plays one Clip per state and switches as actions say: idle, walk, run, jump, roll. Hello is
  built from two, one for the body and one for the upper body. See [The Examples](../examples.md).
- **A rule** picks a recorded move when the world calls for one: a vault over a low wall, a mantle onto a ledge. The
  Parkour example's rules choose among many clips by how well each fits.
- **A game's own code** plays one by name, `character.playClip('wave')`, once Clip > Play in Games is on for it. See
  [Exporting to a Game](../exporting.md).

Whichever way, the Clip's events fire, its IK and look-ats answer the scene, and the Timeline keeps every frame, so a
moment that looked wrong can be played again, fixed in the Clip, and replayed with the fix.
