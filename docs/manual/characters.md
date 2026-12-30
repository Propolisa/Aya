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

A Character is what plays in the 3D Viewport. It makes its motion in these parts.

- **Pipeline**: the stages every frame runs, from what the player asks to a pose: travel, synthesis, warp, select,
  transition, ground, flight and balance. Each stage has methods to choose from, each with its own settings.
- **Layers**: changes laid over the motion, as Blender's modifiers: a lean into turns, feet kept on the ground, a hand
  reaching for a target. **Hands** shapes the fingers of hands that hold nothing: loose at rest, closing at a run, shut
  into a flipper as a swimmer pulls. They run in order, those on the motion's coefficients first, then those on the pose.
- **Stands In**: the Clip it stands in. Aya ships two, made from recorded people: `aya/idle`, a man at ease who changes from leg
  to leg (100STYLE, CC BY 4.0), and `aya/idle-upright`, a woman standing straight (ACCAD, CC BY 3.0). Any looping Clip
  of your own works too. Left empty, the pipeline's plays.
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
View ▸ Live Values (Alt V) also shows each value as it changes, beside its socket.

## Folds, lanes and buses

A big graph folds so it reads at a glance. Each node names its kind under its title, and View ▸ Wire Types shows what
each colour and icon means. Hold the pointer over a kind's name to see what it is.

- **Fold**: several nodes drawn as one, as a node group. The Pipeline's stages fold, and so does a Slot with the
  Skillsets that fill it. Tab enters a fold and Tab again leaves it.
- **Lane**: a frame of a Skillset's value nodes folded to one node, in a tint of its own. Folded at first inside a Slot.
- **Relation socket**: a lane's socket for one neighbour, named by it with its icon and a count of the values between
  them.
- **Bus**: one wire for those values. Hover its socket to list each one.
- **Last-step wire**: a value read as the step before left it, drawn as a short stub marked ↺.
- **Group Input** and **Group Output**: inside a fold, what it takes from outside and what it gives back.

## Procedural Eyes

Add Geometry ▸ Procedural Eyes in the Character's Properties replaces the model's eyes:

- The model's eyes are cut out round the face cage's eye rims. Edit the rims in the Face editor to move the cut.
- An eyeball sits in each opening. By default its texture is made from the model's own eye: a sweep out from the eye's
  centre measures the pupil and the iris and copies the iris's pattern. Set Texture to Drawn to use the colours and
  sizes in its settings instead.
- An eyeball sits just inside its lids and shows only through its opening, whose edge follows the lids as the face
  moves. Lids, hair, or a flat painted face in front of it hide it.
- The eyes turn together, less up and down than across. When the gaze comes from a Target or from eye look shapes, the
  lids follow it up and down. A tracked face moves its own lids.
- Look turns the eyes. Tracking, the default, follows the face that plays: the camera's tracked irises, or a face
  Clip's. Target looks at a point that something else gives, such as a tracked object or a query. Ahead keeps them still.

## Cloth and Braids

Add Geometry ▸ Cloth makes part of the model swing as it plays: a coat's tails, a cloak, a strap, loose hair. The skin
still places the part, and the cloth moves away from that place by at most Max Distance. Nothing it does feeds back
into the motion.

- **Pin Map**: how free each vertex is, painted on the model. Blue (0) follows the skin, red (1) moves up to Max
  Distance. Paint in the Pin Map opens Weight Paint in the 3D Viewport, as Blender's: Draw, Add, Subtract or Blur, with
  a Weight, a Strength (Shift F) and a Radius (F). Ctrl subtracts and Shift blurs. Each stroke is one undo. While you
  paint, the mesh shows whole, as skinned.
- **Fabric** names what it is made of: how it stretches, folds, comes to rest and weighs (see
  [Bodies and Wearables](bodies.md)). **Inertia** and **Wind** set what else moves it. **Quality** sets how many steps
  it takes each sixtieth of a second.
- **Collision** keeps it off the body, whose capsules are fitted from the model's own vertices. **Lies On** names the
  entries under it, such as a cloak over a coat. It keeps on the outside of their cloth, at its Thickness.
- An entry turned off eases back onto the skin, and one turned on eases out from it. A jump of the body, such as a
  respawn, puts it back on its skinned pose.
- Scrubbing the Timeline starts each cloth afresh from its skinned pose at that moment, and it settles from there.
  Playing a Recording or stepping forward simulates it on from frame to frame.
- A map names the mesh it was painted on. On a model without that mesh, the entry applies to nothing, and the stack
  says why.

Add Geometry ▸ Braid adds a braid of three woven strands with a tie at its end. It hangs from a Root on the model, in
the model's space, and starts out along Toward. Length, Width, Segments, Weave and Colour shape it. It swings with the
same settings as Cloth and lies on the entries named in Lies On, such as hair under a hood.
