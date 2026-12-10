---
id: characters
title: Characters and the Node Editor
summary: How a Character makes its motion, a pipeline of stages, a stack of layers and the rules it follows, and how the Node Editor shows it.
order: 3
ui:
  - NODE_MT*
  - NODE_PT*
operators:
  - character.from_preset
  - character.play
  - node.link
  - node.mute_toggle
  - node.delete
---

# Characters and the Node Editor

A Character is what plays in the 3D Viewport. It makes its motion in three parts.

- **Pipeline**: the stages every frame runs, from what the player asks to a pose: travel, synthesis, warp, select,
  transition, ground, flight and balance. Each stage has methods to choose from, each with its own settings.
- **Layers**: changes laid over the motion, as Blender's modifiers: a lean into turns, feet kept on the ground, a hand
  reaching for a target. They run in order, those on the motion's coefficients first, then those on the pose.
- **Rules**: moves the Character takes when a situation calls for one: a vault over a low wall, a climb, sitting on a
  bench. Rules come from behaviours, such as the runner's traversal or the townsperson's everyday ones.
- **Geometry**: changes to the Character's model as it is loaded, such as Procedural Eyes. They belong to this
  Character, because they fit its model and face cage. They are saved with it, never in the model's file, and removing
  one gives the model back as it was.

## The Node Editor

The Node Editor draws a Character as a graph: its stages, layers and rules wired in the order they run. The graph is a
view of the Character, so editing it edits the Character:

- Drag a layer along its chain to change the order it runs in.
- Shift A adds a layer, a rule or a behaviour. X deletes, M mutes.
- Select a node and its settings show in the sidebar (N), the same ones its Properties tab shows.

While the Character plays, each node shows what it is doing now: a layer's weight, the rule whose move plays.

## Procedural Eyes

Add Geometry ▸ Procedural Eyes in the Character's Properties replaces the model's eyes:

- The model's eyes are cut out round the face cage's eye rims. Edit the rims in the Face Cage editor to move the cut.
- An eyeball sits in each opening. By default its texture is made from the model's own eye: a sweep out from the eye's
  centre measures the pupil and the iris and copies the iris's pattern. Set Texture to Drawn to use the colours and
  sizes in its settings instead.
- An eyeball sits just inside its lids and shows only through its opening, whose edge follows the lids as the face
  moves. Lids, hair, or a flat painted face in front of it hide it.
- The eyes turn together, less up and down than across. When the gaze comes from a Target or from eye look shapes, the
  lids follow it up and down. A tracked face moves its own lids.
- Look turns the eyes. Tracking, the default, follows the face that plays: the camera's tracked irises, or a face
  Clip's. Target looks at a point that something else gives, such as a tracked object or a query. Ahead keeps them still.
