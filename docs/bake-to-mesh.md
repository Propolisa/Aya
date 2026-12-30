# Bake to Mesh: the design

The "Ship it" row of [body-workflows.md](body-workflows.md). Not built yet. A finished Body becomes an ordinary model: a skinned
mesh an engine draws cheaply, looking like the Body it was made from.

## Why

A Body in the workspace is meshed as fine as it is seen: Leonard's is 2.15 million triangles, its skin worked out for each pixel. A
game character has some 50 thousand and one or two milliseconds. Exports draw a Character's model today and never its own body.

## What it makes

| Part | From | Why |
| --- | --- | --- |
| Head | GNM's head laid on this face, as the face's own motion already has it | Loops round the eyes and mouth, and its own expressions. Its skin is 12,466 points and 23,952 triangles, fit for a near view as it is. Its map layout is not in our copy and must be made. Tried on Leonard: pulled onto his surface it lies 0.27 mm off (median), blinks and opens its mouth |
| Body, hands and feet | the shapes meshed coarse, on the shapes' own bones | any Body has these, also one with no model under it |
| Eyes, teeth, hair | their own meshes | drawn by their own materials, moved by their own bones or shapes |
| Maps | colour, relief and roughness, read off the full body and its skin | the relief 2 million triangles had |
| Face shapes | the face's actions and the blinks, as morph targets | every engine plays them |
| Levels of detail | the same, coarser | a crowd, a far view |

The skeleton is the Body's own, by its names, so all that plays on the Body plays on the model.

**What it does not replace**: the SDF body. Cloth, collision and whatever a game asks of a body's shape go on using the Collider, at
the level of detail each can afford.

## Where it lies in Aya

- **A project holds models.** The catalogue (`src/models/index.js`) is a fixed list. A project's own model is added to it: a small
  datablock with its name, credit and what it was made from, its file beside it. `fileOf(key)` stays the one way to a model's
  file, so the viewport, Wearables, skeleton detection and exports take it as any other.
- **Its file is derived**, as a fitted Wearable is: named by all it was made from (`wearables/kept.js`), kept in the project's
  derived area, made again when the Body changes.
- **One command**, `body.bake`, with a button under Body, showing its budget: triangles, maps, megabytes.
- **Rules that hold for the Body hold for the model**: a real person's face leaves only as `whose-face.js` allows. The credit of the
  model a likeness came from goes with it.

## One method for everyone

No part and no person is named in it. The head is one smooth fit, stiff at first and softer each turn, matched both ways, so ears
that stand out draw the mesh out to them. How many triangles a part gets follows from its size and its detail. Where a model hides
something, such as a mask, the person says so in their own Body.

## Order

1. A project's own models, tried with a plain .glb: it plays, wears a Wearable, exports.
   *Check*: the same model from the catalogue and from the project give the same package.
2. The mesh of one Body (Leonard): head, body, eyes, weights. No maps.
   *Check*: beside the full body in ortho, the outline within 2 mm; no tear in the ten named face shapes and in a walk.
3. Maps. *Check*: beside the full body in the same light.
4. Levels of detail and the budget. *Check*: timed in an exported game beside the model it replaces, no slower.
5. The other characters, then presets and bodies from a photo.
