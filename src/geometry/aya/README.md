# Aya

A humanoid body as an SDF scene: round cones, each named for the bone or muscle it is, melted together. It fits any
humanoid's rig and skin, realistic or stylised, or stands on its own proportions, and an artist tunes it.

**Free for anything**, commercial too. The code and the body are CC0 1.0. The heads' numbers (`faces.js`, `people.js`, `drawn.js`)
were measured on Google's GNM Head, which is Apache 2.0: keep its notice (see LICENSE) when you pass those files on. Children
come from MakeHuman's base mesh, which is CC0. No mesh of either is in here. A body fitted to a character describes that
character, so keep it with the character, never here.

## Levels

| Level | Shapes | Has |
|---|---|---|
| Full | about 140 | Every bone and muscle that shows, each finger's joints, and a mouth with teeth and a tongue |
| Medium | about 105 | What light finds: blades, spine, eyes in their lids, nostrils, ears, each finger |
| Low | about 75 | The masses and everything that makes the outline, its eyes shut |

Medium and Low are fitted to the Full body's own surface, so whatever was tuned on it carries down. Clothes cannot tell
Low from Full, and it costs a third less, as a cloth takes more steps the more shapes move fast near it.

## Names

| Region | Shapes (Left and Right where there are two) |
|---|---|
| Head | Cranium, Wedge (the face), Brow, Cheekbone, Cheek, Barrel (the tooth arch), Socket, Neck; Jaw and Chin |
| Face | Nose Bridge, Nose Tip, Nose Wing, Nostril; Upper Lip, Lower Lip, Philtrum, Mouth Opening; Eye, Eyelid, Eye Opening; Ear Rim, Ear Fold, Ear Plate, Ear Lobe, Ear Bowl |
| Mouth | Cavity, Upper Teeth, Lower Teeth, Tongue |
| Torso | Chest, Ribs, Abdomen, Pelvis, Sternum, Belly, Trapezius, Breast |
| Torso Features | Pectoral, Latissimus, Glute, Blade, Blade Edge, Blade Ridge, Upper Back, Lower Back, Collarbone |
| Arm | Deltoid, Upper Arm (Full: Biceps, Triceps), Forearm, Radius, Ulna |
| Hand | Palm, Thumb, Index, Middle, Ring, Pinky, each with its Tip (Low: Inner and Outer Fingers) |
| Leg | Thigh (above Low: Quadriceps, Hamstrings), Kneecap, Shin, Calf |
| Foot | Foot Sole, Foot Toes (tapered boxes, on the ankle's and the toes' bone), Heel, Instep |

## How it fits

1. `measure.js` reads the joints by role and the skin's sections, each held within reach of Aya's proportions, so a cloak
   or a quiver never passes for flesh.
2. `anatomy.js` places the masses, and they settle on the skin, none further than anatomy allows.
3. Features lie on the masses, standing out as far as the skin does there. Under clothes they sink away.
4. The head (`head.js`) starts from the average person and moves only in the ways people differ (`people.js`), so it is always
   a face. It lies on the skin and keeps the marks a face is known by: its eyes, its nose's tip and foot, how its lips meet
   and stand, its ears. What reads as a hood, hair or glasses counts for little. A child is no small adult: a young head has
   lower eyes, a short face and a slight jaw.
5. No knobs: an end standing bare of the body, where a body has no tip, is drawn in until it lies in it.

## A likeness

140 shapes come within about 0.3 mm of a face, and up to several where it folds. `likeness.js` closes the rest: it takes any
mesh, a character's own or a GNM head, and keeps how far the mesh lies from the shapes at each place. `detail.js` holds
those corrections in cells about the skin, 4 mm on a cheek and down to 0.125 mm on a lid's edge.

- The result is one distance field, shapes plus layer: it can be meshed, drawn and collided with as the shapes are.
- The shapes still do the moving. Each point of the skin keeps its depth in them, so a slider carries the likeness along.
- It follows the mesh's own triangles. How the mesh is shaded, by its corners' normals, is baked onto it as a normal map is.
- What nobody can see, inside a mouth or under clothes, is left to the shapes.
- Female A and Male B are GNM heads (`drawn.js`), and have a layer of their own. Turning a body to one lets go of its own face:
  its traits, blends, proportions and layer.
- The layer is the character's, as the fit is: keep it with the character. One made from a GNM head needs GNM's notice.

## Tuning

`controls.js` lists the controls by what they are on a body: Muscle, Waist, Brow Ridge, Eye Spacing, Nose Length, Lip
Fullness, Jaw Width and the rest, and `PRESETS`, named sets of them to start from. 0 is as fitted, -1
to 1 is how people vary, and past that (-2 to 4) is for cartoons. They work the same on any level and any character, and
come off again exactly, so shapes moved by hand stay moved.

## Use

```js
import { fitBody, ownBody, PRESETS, tuned } from './index.js';

const body = fitBody(meshes, skeleton, role, { detail: 'low', controls: { bust: 0.5 } }); // fitted to a character
const own = ownBody({ height: 1.7, detail: 'full' });                                    // of its own proportions
const hero = tuned(own, { ...PRESETS.Heroic, jaw: 1 });
```

Each gives `{ scene, bones, hinges, aya }`. `scene` is an SDF Editor scene as it stands.
