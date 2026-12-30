---
id: characters-skillsets
title: Skillsets
summary: Make a system such as archery or combat in a project of its own and play it on any Character that has a Slot for it, alone or with others.
order: 1
ui:
  - CHARACTER_PT_skillsets
  - SKILLSET_PT*
---

# Skillsets

A Skillset is a system a Character can play, such as archery, combat or interactions. It holds the layers that make the
moves, the rules it adds and the Input Maps that bind its actions. A team makes it in a project of its own, where it
plays on a Character, and other projects link it.

A project with one file for everything needs none of this. The Skillsets panel shows only once the project has a
Skillset.

## Slots

A Slot is a layer in the Character's stack that names a place for Skillsets to play: Upper Body, say. It has a part
(coefficients or pose) and a mode:

- **One at a time**: the Skillset whose action was used last holds the Slot. Draw the bow and archery takes the upper
  body; attack and combat takes it. The other eases out and reads its own actions as released, so it winds down softly.
- **All**: every Skillset that fills it plays.

A Slot can give outputs, such as where the hands hold something, for layers after it to read. It gives each output's
default while no Skillset fills it. An empty Slot plays nothing.

## In the Node Editor

A Slot shows in the Character's graph where it runs, folded with what fills it: **Upper Body: Archery**. Tab enters it.
Inside, each Skillset's nodes sit in a dashed frame named for it, before the Slot.

A node whose data lives in another datablock carries its badge in its header: a Skillset's, a Group's, the Pipeline's,
with a link where that datablock is linked from another project. Hover the badge to see where. Editing such a node's
settings edits it there. A Skillset's layers are added, moved and deleted in its Properties tab.

The Skillset's **Overview** panel shows it whole: the Slots it fills and their layers, the actions it adds with their
controls on each device, the data it uses, and which Characters play it. **Graph** opens its Slot in the Node Editor.

## Making a Skillset

In the Skillset's Properties tab:

- **For**: the Character it was made on. It is information only. Any Character with the Slots it fills can play it.
- **Rules** and **Input Maps**: added to the Character's while it plays. The actions its Input Maps bind are its own.
- **Slots**: for each Slot it fills, the layers that play there. They wire to each other and to the Character's own
  layers by name, as any layer does.

A Skillset never changes the Character's layers or another Skillset's. To adjust how two of them play together, edit
them in the project that combines them: the edits are overrides on the links.

## Playing several

Add Skillsets in the Character's Skillsets panel. Where two of their Input Maps bind the same control, each map's
priority decides which one has it. A Skillset that fills a Slot the Character lacks is reported, and it plays its other Slots.

A project that links a Character gets the Skillsets the Character names, read from the Character's project, so a
Skillset added there plays here too.
