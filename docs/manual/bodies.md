---
id: bodies
title: Bodies and Wearables
summary: What a Character is drawn as, the clothes and gear it wears, what they are made of and how they reach a game.
order: 3.5
ui:
  - BODY_PT*
  - WEARABLE_PT*
  - FABRIC_PT*
  - SCENE_PT_simulation
  - USERPREF_PT_system_backend
  - VIEW3D_PT_map_paint
operators:
  - geometry.add
  - geometry.remove
  - geometry.weight_paint
  - collider.fit
  - collider.transform
  - wearables.extract
  - fabric.preset
  - scene.simulation_set
  - preferences.backend_set
  - view3d.overlay_toggle
---

# Bodies and Wearables

A Body is what a Character is drawn as: a model, the Skeleton it is bound by, its face and its geometry stack. The
Character's **Body** field names it. Every model Aya has is a built-in Body, so any model plays as it is. Edit one and
the project keeps its own copy, linked to the built-in, with your changes as overrides.

The geometry stack changes the model as it is loaded, as Blender's modifier stack does. The model's file is never
written. **Add Geometry** in the Body's Geometry panel adds an entry:

- **Wearable**: clothes, gear or an accessory worn over the model.
- **Cloth**: part of the model's own mesh that swings, such as a coat's tail or a sash.
- **Braid**: three woven strands hanging from a point, with a tie.
- **Procedural Eyes**: eyeballs that look around.
- **Collider**: the shape the Body's cloth keeps off, fitted to the model and edited by hand.
- **Body Build**: the model takes on what Aya's controls are turned by from here on, so it fills out or slims in Play too,
  clothes and all. **Shape the model too** in the Body workspace adds and removes it. Clothes are fitted anew, which can
  take half a minute; till then they are worn as they were. An exported Character with one ships its model as `model.glb`,
  built the same: draw it with that file.

Each entry opens to its settings, turns off with its toggle and goes with its X. Removing one gives the model back as
it was. A Body's **Outfits** name sets of its entries worn together. A Character wears the outfit it names, or every
entry when it names none.

## Putting a Wearable on

A Wearable is something a Body wears apart from its own model. Each garment Aya ships is a built-in Wearable, such as
the Fisherman Sweater.

1. Select the Character's Body in the Outliner, under Bodies.
2. In its Geometry panel, **Add Geometry ▸ Wearable**. Its **Wearable** field picks which one.
3. The first time it is worn on a model, it is fitted to the model, which takes a few seconds. The entry says *Fitting
   it to the model* until it is done. The result is kept, so the next load is quick.

Once fitted, it follows the body as it moves, the model's pieces under it are hidden so they never show through, and it
swings as cloth of its Fabric while it rests on the shoulders and its collar and cuffs grip.

Select the Wearable in the Outliner (Wearables) to change it. Editing a built-in one makes the project's own copy, as
with a Body.

- **Wearable**: its **Kind** (clothes, gear or accessories), its **Mesh**, its **Layer** (a higher one lies over a
  lower one), the areas of the body it **Hides**, and its **Look**: Covered takes the colour of what it
  covers, Own uses its mesh's own textures. **Simulation** is Cloth, or None to move rigidly with its bone.
- **Fit**: **Subdivide** smooths its mesh first. **Offset** is how far outside the body it sits. **Smoothing** ignores
  the body's own folds. **Relax** evens it out afterwards. **Arms Down** is the pose it hangs in without strain.
  **Spare Length** and **Spare Width** make its cloth longer and wider than the way it hangs, so it blouses over a hem that
  holds, folds and gathers into its bands; **Spare Sleeve Length** and **Spare Sleeve Width** do so for its sleeves. Under 0 it is
  cut too small and pulls. **Cut Over** cuts it over a body as a tailor does over a dress form, **Room** and **Sleeve Room** off it, running
  **Straight** from the shoulder blades and chest to the hem or following the waist in. On a body fitted to the skin,
  **Bust** is how far its bust stands out and **Waist** how far its waist is drawn in; fit the Collider again after.
- **Trims**: the ribbed bands at its hem, collar and cuffs, as wide as its mesh has them. **Layers** is how many layers of
  the Fabric they are knitted of: two stand twice as thick, weigh twice as much, pull back
  twice as hard and bend twice as stiffly. **Raglan Seams** knits the sleeves on along a seam from the collar. **Ribs** is how wide each
  rib is. **Cuff Ease** is how much smaller its cuffs are at rest than round the body where they lie, so they stretch on and grip; **Collar Ease** and **Hem Ease** the same for those.
- **Holds**: where it holds on the body: at an opening, or on the **Shoulders**, wherever it faces up as it hangs with none
  of it above. A long Reach from the shoulders hangs it as a yoke does; the rest lies by its weight and friction. **Slide** is how far it may slide there, as a share of Max Distance (0 follows
  the body exactly), **Held** how far along the cloth it holds as firmly, and **Reach** how far along the cloth it is as
  free as Max Distance lets it be.
- **Cloth**: how it moves, the same settings as a Cloth entry's (below).

## A body under the clothes

Many models have no body under their clothes: the clothes are the torso. When a Wearable hides them, nothing is left
between the neck, the hands and the hips. Put the **Under Body** Wearable on first:

1. **Add Geometry ▸ Wearable**, and pick **Under Body** in its **Wearable** field.
2. Fit the Collider to it: **Fit Collider** with **Aya** (see *Shaping the collider*).

It is a plain torso and arms in an undershirt, fitted to the model's joints, its wrists and its waistband, and kept
inside the clothes it stands in for. It joins the model's own skin at the neck and the wrists, takes its colour from
there and moves as the skin does. Where the model's skin is stained by the clothes it was made under, as at a cuff, the
new skin covers that too. The cloth over it rests on it. Any Character with a model of a body with clothes can wear it.

In the Wearable, **Fit To** Skin joins a mesh to the Body's own skin this way, and **Look** Skin colours it.

## Making part of the model swing

A model often has its loose parts modelled in: a coat's tail, a hood, a sash. A Cloth entry makes them move.

1. **Add Geometry ▸ Cloth**, and pick its **Fabric**.
2. On its **Pin Map**, click **Paint**. The model shows in Weight Paint, blue to red, and the brush is in the 3D
   Viewport's sidebar under Tool.
3. Paint what should move. Blue follows the skin exactly. Red moves freely, up to **Max Distance** from where the skin
   puts it. Leave a band of blue where the part joins the body, such as a belt's knot or a coat's waist.
4. Click **Done**. It plays at once.

Paint each vertex in one entry only. To split a part off another entry, paint it out of that one. When one entry lies
over another, as a sash over a coat, name the one under it in **Lies On**, so it keeps to its outside.

Its settings, shared with a Wearable's Cloth panel:

- **Max Distance**: how far a fully painted vertex may move from where the skin puts it.
- **Backstop**: how far it may move inward from there. It never sinks into the body further.
- **Inertia**: how much it feels the body's own moving and turning. 0 rides along rigidly, 1 lags fully behind.
- **Quality**: steps each sixtieth of a second. More is stiffer and steadier, and costs more.
- **Collision**: keeps it off the body's collider and off the entries it lies on.

## Gear from the model

Gear modelled into a character, such as a quiver on the back, can become a Wearable of its own, so it is drawn and moved
apart from the body.

Search for **Extract Wearable** (F3) and pick:

- **Body**: the Body whose model it is taken from.
- **Name**: the Wearable's name.
- **Rule** or **Pieces**: what to take. The Quiver rule takes the quiver on the back and its arrows. Pieces picks mesh
  pieces by id.
- **Simulation**: None keeps it rigid on the bone that moves most of it. Cloth makes it swing, of its **Fabric**.
- **Held By**: for cloth, the Wearable it hangs from, held where it meets it. A quiver's leather strap is held by the
  quiver.

The Body then wears it in place of those parts of its model. Rigid gear carries a collider that the Body's cloth keeps
off, so a cloak drapes over the quiver. Extract it again after the model changes: Aya says so when it no longer
matches. A Script can show its items one by one, such as the arrows left in the quiver (see
[Scripting](scripting.md)).

## Fabrics

A Fabric is what cloth and hair are made of. Cotton, Thick Cotton Knit, Wool, Leather, Silk, Denim, Strap, Hair and Vinyl are built in. Pick one
in a **Fabric** field, or select it under Fabrics in the Outliner to edit it. Every entry made of it takes the edit at
once, while it plays.

Its values are physical, so they can be measured and brought over from other tools:

| Setting | Unit | What it is |
| --- | --- | --- |
| Stretch | N/m | How hard it is to stretch |
| Bending | N·m | How hard it is to fold |
| Density | kg/m² | Its weight per area |
| Friction | | How much it grips what it lies on |
| Fabric Thickness | m | How thick it is, as measured. A Wearable is drawn this thick, its edges rounded |
| Stitch | m | How wide a stitch of a knit is, drawn with the fine creases it takes where it is squeezed. 0 for what is woven |
| Damping | 1/s | How quickly its motion on the body dies away, as its yarns rub. Travelling with the body costs it nothing |
| Air Drag | 1/s | How much the air slows it, and how much wind pushes it |
| Gravity | | How much of the world's gravity pulls it |
| Water Held | | How much water it holds once soaked, as a share of its own weight |
| Drying Time | s | How long that water takes to dry to a third, once it has dripped |
| Collision Distance | m | How far it keeps off what it collides with |

Cloth meets water by itself, wherever the scene has some. Each point of it below the surface nearly floats and drags on the
water as it moves, and soaks. What comes out wet is heavier, clings to the body, drips and dries, while the dry rest
moves as before.

Stretch, Bending and Fabric Thickness span decades, so they show an SI prefix (12.4 kN/m, 10.8 µN·m). Type a value with
one or without: `10.8u`, `10.8 µN·m` and `1.08e-5` are the same.

**Preset** sets a Fabric from a published lab measurement (Kawabata, KES-F): Cotton, Wool Suiting, Silk, Stretch
Denim, Brushed Tricot and Outerwear Knit. It sets Stretch, Bending, Density, Friction and Fabric Thickness, and shows
its source under the values. Damping, Air Drag, Gravity and Collision Distance stay as they were.

| Preset | Measured | Source |
| --- | --- | --- |
| Cotton (KES) | Cotton11, plain weave, 155 g/m² | Ancutienė, Sinkevičiūtė 2011 [1] |
| Wool Suiting (KES) | No. 1, 100% wool suiting | Chinen, Oyagi, Oda 2017 [2] |
| Silk (KES) | Fabric E, the JIS L 0803 standard silk | Nakajima, Miura 2013 [3] |
| Stretch Denim (KES) | M1, 3/1 twill, 2% elastane | Mishra 2016 [4] |
| Brushed Tricot (KES) | Sample 54, polyester warp knit | Yim 2016 [5] |
| Outerwear Knit (KES) | The mean of 283 outerwear knits | Niwa 1976 [6] |

### From other tools

**KES-F.** Where Stretch or Bending has warp and weft, take the geometric mean of the two, √(warp·weft). For Friction,
take their mean.

| KES | Unit | Setting | Formula |
| --- | --- | --- | --- |
| EMT | % | Stretch | 490.3/EMT·100 N/m (the test's full load of 500 gf/cm; 250 gf/cm for some knits) |
| B | gf·cm²/cm | Bending | B·9.80665×10⁻⁵ N·m |
| MIU | | Friction | as it is |
| T0 | mm | Fabric Thickness | T0·10⁻³ m |
| W | mg/cm² | Density | W·0.01 kg/m² |

KES stretches cloth far harder than a worn garment does, so a KES knit may feel stiffer than in a tool that measures
the first few percent, and a woven one softer.

**Blender cloth** (Physics ▸ Cloth), with ē the mesh's mean edge length in m:

| Blender | Setting | Formula |
| --- | --- | --- |
| Tension | Stretch | 1155·Tension/ē N/m |
| Bending | Bending | about 28·Bending·ē² N·m |
| Vertex Mass | Density | Mass·vertices/area kg/m² |
| Collision ▸ Distance | Collision Distance | as it is |

**Unreal Chaos Cloth**, with L the edge length in cm:

| Chaos | Setting | Formula |
| --- | --- | --- |
| XPBD stretch | Stretch | (2/√3)·S/L, with L in cm and S·10⁻² for N |
| XPBD bending element | Bending | k = S·10⁻⁴ J/rad² a hinge, D = k·(A₁+A₂)/\|e\|² over its two triangles |
| Density | Density | as it is, kg/m² |
| Friction Coefficient, Collision Thickness | Friction, Collision Distance | as they are; cm·10⁻² m |

**CLO 3D, Marvelous Designer and Houdini Vellum** publish no units for their stiffness. Fit Stretch with a hanging
strip and Bending with a cantilever, and bring Density, Friction and Thickness over as they are.

How the values become forces is in [The cloth model](../cloth-model.md).

References:

1. https://epubl.ktu.edu/object/elaba:3137660/3137660.pdf
2. https://koka.repo.nii.ac.jp/record/883/files/dt55_03_chinen.pdf
3. https://www.jircas.go.jp/sites/default/files/publication/jarq/47-02-06_0.pdf
4. https://epubl.ktu.edu/object/elaba:15072360/15072360.pdf
5. https://theses.lib.polyu.edu.hk/bitstream/200/8535/1/b29012296.pdf
6. https://www.jstage.jst.go.jp/article/transjtmsj1972/29/4/29_4_P198/_pdf

## What it runs on

**Properties ▸ Project ▸ Simulation ▸ Simulation Device** sets what cloth and hair run on, in this project and in its
exports:

- **Auto**: the GPU where there is one, else the CPU.
- **GPU**: the 3D views' own GPU.
- **CPU**: the processor. Slower for big cloth, but the same everywhere.

If the GPU fails, the cloth carries on on the CPU. The Body's Geometry panel says what it runs on now, what a frame of it
costs and, after a failure, why.

On a GPU the cloth stays there: nothing is read back to the processor each frame, so a frame costs one upload and one
submit however many cloths play. Cloth on a GPU does not go to sleep when it settles, and a change to its settings
starts it again from its skinned pose.

**Edit ▸ Preferences ▸ System ▸ Backend** sets what the 3D views draw with on this device: **WebGL 2**, which every
browser has, or **WebGPU**. It applies when Aya is loaded again, as Blender's does after a restart.

## Shaping the collider

Cloth keeps off the Body's collider. Without a Collider entry, Aya fits a round cone to each joint from the vertices
it moves, blended 3 cm into its neighbours. A Collider entry replaces those with shapes you fit and edit, so a sleeve slides over the shoulder rather than
the hair.

1. Open the **Colliders** workspace. The Character plays in the 3D Viewport with **Properties ▸ Body ▸ Collider**
   beside it.
2. Choose how to fit it. **Round Cones on Bones** lays a round cone along each bone, as wide as the vertices it carries.
   Hair and gear that hang past a bone's children stay out of it. **Medial Spheres** fills the skin with the fewest
   spheres that touch it from inside, each on the bone that carries most of what it covers. It hugs the torso closer
   and needs no particular skeleton, but leaves gaps along thin limbs and can catch a hood or other shell. **Tapered
   Boxes on Bones** stands a tapered box along each bone: a box whose rounded rectangular section narrows or widens
   from base to top and may lean. Its section turns to the skin's widest spread, so it sits close on a waist, a chest or
   a foot. **Best per Bone** fits all three and keeps, for each bone, whichever lies closest to the skin it carries. On
   Sophie the skin lies 4.8 mm from the surface at the median and 10.3 mm at p90, against 9.2 and 22.4 for boxes alone.
   It takes under a second. **Aya** is a body model of its own, for any humanoid, realistic or stylised, with any build or
   clothing (see *Aya, the body model*). It takes a few seconds.
   A browser builds a collider's shaders the first time it meets the kinds of shape in it: round cones build fastest, and
   every collider made of them alone shares one build.

   The jaw is a group of its own in the Collider's scene, named Jaw, on the head's bone. The Collider's **hinges** keep
   where it turns and about which axis, a positive turn opening it. On a skeleton with a jaw bone, give its shapes that
   bone.
3. Set how the shapes meet. **Blend** is how far they melt into each other, in metres. **One Blend** uses it everywhere.
   **By Radius** makes it a share of each shape's smaller radius, so fingers blend less than hips.
4. Press **Fit Collider**. The fit takes a few milliseconds and adds a Collider entry to the Body's geometry stack.
   **Fit Again** replaces its shapes and keeps the entry.

### Aya, the body model

Aya is a human body made of round cones, each named for the bone or muscle it is. Fit Collider moves and sizes them until
they lie on the skin, no further than anatomy allows. A cloak, a quiver or a hood is not taken for flesh. A part of the
body worn as a Wearable is fitted in place of what it hides. The head starts from an average person's and moves only as
people's heads differ, a child's as a child's, so it is always a face. Hair of its own mesh is left out, and so are a hood, a mask or glasses
about a face with eyes of its own. The characters Aya comes with keep heads fitted and checked beforehand. For another,
**Exact Face** settles the face on the model's own, shape by shape, and takes up to a minute.

**Detail** is how many shapes it has:

| Detail | Shapes | Use it for |
|---|---|---|
| Full | about 140 | A body to look at or to edit: every bone and muscle that shows |
| Medium | about 105 | A body seen from a few metres |
| Low | about 75 | Cloth: the same outline, for less |

A cloth takes more steps the more shapes move fast near it, so Low plays best under clothes. On Sophie at a sprint a frame
took 8.7 ms on Low, 13.7 on Medium and 15.3 on Full, and her sweater lay the same on Low as on Full.

Once fitted, the panel shows Aya's controls by **Build**, **Torso**, **Limbs**, **Head** and **Face**: Muscle, Waist, Hands,
Brow Ridge, Eye Spacing, Nose Length, Lip Fullness, Jaw Width and more. 0 is as fitted, -1 to 1 is how people vary, and values up to 4 are for
cartoons. Fitting again keeps them, turning one back to 0 takes it off exactly, and shapes you moved by hand stay moved.

**Muscle by Area** and **Fat by Area** are Muscle and Weight for one part alone, such as Arm Muscle or Belly Fat. On arms
and thighs muscle also parts the muscles from each other, and fat hides the lines between them. In the Body workspace they
are under Torso, Arms and Legs.

**Muscles** in the Body workspace shows them through the skin. **Relief** draws each muscle by how hard it works, at ease
and at work; Natural, Strong and Heroic turn it on, Rigid leaves the skin smooth. How hard each works follows from the pose:
the weight of the body, and of what its hands hold (**In Each Hand**, best seen with **Carrying**), at every joint, by how
strong people's muscles are. Motion does not count yet. **Effort** goes on top. This takes about a millisecond a pose, so a game should tell a body its
efforts instead. Definition, Muscle by Area and Fat by
Area say how lean it is drawn. **Breast** hides the lower half of the chest muscle under a breast, and so does raising Bust.
A change shows after about 0.2 s and the first time after about 1 s. The relief is drawn in the Body workspace only and
needs WebGPU. A pose costs the graphics card 0.22 ms on a close-up body of 785,000 points and 0.05 ms on 209,000, about as
many as a game draws (measured on one computer).

The model is free for anything, and so is every body made of its own proportions; its heads carry the notice in
`src/geometry/aya/LICENSE`. `node scripts/aya-scene.mjs
<out.json>` writes one as a scene for the SDF editor, with `--detail` and `--controls`. A body fitted to a character is
that character's.

The panel lists the collider's shapes. **Add Shape** puts a round cone, tapered box or sphere on the bone you choose,
already snapped to the skin that bone carries. Pick a shape to edit its sizes and its **Bone**, which it moves with.
**Snap to Skin** fits the picked shape again to its bone's skin, its kind and bone kept, and **Remove** takes it out. While
a shape is picked, the 3D Viewport's keys edit it as Blender's do: **G** moves it, **R** rotates it and **S** scales it,
following the pointer where it is drawn. X, Y or Z keeps it to an axis of its bone, a typed number gives it exactly, a
click or Enter confirms and Esc or a right click cancels. Click the picked shape again to give the keys back to the
Character. Each change is one step of Edit ▸ Undo.

**Rest Position** shows the model in its bind pose, where the shapes are kept, as Blender's Armature does. The shapes
and the keys work the same there, and the Character's worn gear and cloth are hidden until you turn it off. Shapes are placed on the model's bind pose, so what you edit is what the cloth
meets in every pose.

A collider is a shape of the SDF editor's: any of its shapes, joined and warped as it allows, each on a bone. The
cloth meets the surface the editor draws, worked out by the same program in Aya and in every engine, on the CPU and the
GPU. An entry using an op that keeps no true distance, such as Displace or a wave, says so and is left out.

#### Skin, eyes and hair

Choose **Skin** in the **Body** workspace.

- Pick a complexion to begin from, then turn what you want: **Tone**, **Warmth**, **Flush**, **Freckles**, **Moles**,
  **Pores**, **Expression Creases**, **Fine Lines**, **Fine Hair**, **Lid Fold**, **Shine**, **Eye Colour**, **Amber**, **Lashes**, **Brows**, **Hair Colour** and
  **Lip Colour**.
- **Imperfection** is how far a face departs from an even, matched one: colour that wanders, fine veins, small marks,
  stray hairs, one side unlike the other. At **Flawless** there is none.
- **Iris Size**, **Pupil**, **Brow Height**, **Brow Arch**, **Brow Thickness** and **Beard Shadow** shape the look of a face without changing its surface.
- Head hair, brows, lashes and beard are in the **Hair** part (below).
- **Iris Outward** and **Iris Height** place an iris in its eye. **Eye Whites** sets how bright the white is.
- **Both Sides**, **Right** and **Left** choose which side the eye, lash and brow sliders are for. A value set for both sides replaces one a side had of its own.
- **Upper Lip Line**, **Lower Lip Line**, **Cupid's Bow** and **Lip Edge** say where the colour of the lips ends, and how sharply.
- **From its model** reads all of these off the model's own textures: skin, lips, eyes, brows, lashes, beard shadow and hair. A colour no person has is kept as it is.
- **Another like this** keeps the settings and changes the person: marks, iris and stray hairs fall elsewhere.
- The dropper beside Tone, Eye Colour, Hair Colour and Lip Colour takes any colour at all. The freckles, strands and
  shading stay. The cross goes back to a natural one.
- **One area of the face** gives an area, such as the nose tip, ears or lower lids, its own tone, warmth and flush over the rest
  of the skin. Point at an area to see where it is. It follows **Both Sides**, **Right** and **Left**. **From its model** reads them all.
- **Its Model's Detail** lays the fine marks of the model's own skin over the body's. Tone and areas still follow the sliders.
- **Vibrancy** sets how strong all colours are; **Skin**, **Lip**, **Eye** and **Hair Vibrancy** each over that.
- Skin colours are fitted to measured people of eight groups (`research/skin-tones`).
- **Seen in** is the light you look at it in. It changes nothing of the body.
  **Colour Only** shows each thing's colour without any light.
- **Take a still** saves the view as a camera would take it: exact light, and true blur before and behind what you look
  at. It takes about a minute. `body.still` sets its width, lens opening and how many frames it adds up.
- **Exact light** makes every pixel ask the body's own shapes for its shadows. Use it for a still. It is slow to move
  about in.

In a view drawn with WebGPU the body casts soft shadows on itself, and lashes and brows shade what is under them.

A script sets the same things, all of them undoable:

```js
await run('body.complexion', { body: 'sophie', preset: 'Freckled', set: { iris: 0.3, amber: 0.7, lashes: 0.6 } });
await run('body.complexion', { body: 'sophie', set: { irisColour: '#7a3cff' } });
await run('body.colour_read', { body: 'sophie' });
await run('body.complexion', { body: 'sophie', side: 'left', set: { browLift: 0.6, irisColour: '#7a5a2a' } });
await run('body.light', { light: 'Low Sun', exact: true });
await run('body.still', { width: 2400, open: 3, frames: 48 });
```

#### Hair

The **Hair** part has four areas: **Head**, **Brows**, **Lashes** and **Beard**.

- **Hair from** says where the head's hair comes from: **Its Model**, **Grown Like Its Model**, or **Grown** by the numbers below. **Imported** is not there yet.
- **Cut and Type**, **Shade** and **Finish** are three rows to begin from. Each leaves the others as they were. Point at one to try it.
- **Colour** is what each hair holds: its **Melanin**, how much of it is red, how many hairs are grey, and what was bleached and dyed. **Grown Out** leaves the roots untouched. **Ends** and **Streaks** have a bleach and dye of their own.
- **Shape** is its **Length**, pulled straight, its cut and its **Curl**. Curled hair stands shorter than it is, by as much as it curls and as its weight lets it.
- **Tied** is how much of the hair is tied, how high, and whether it is wound into a bun or hangs as a tail. **Loose Strands** leaves thin
  locks out of it about the face and at the nape. **Strands** plaits the hair, two a twist and three a braid, and
  **Matted** makes locs. **Plait Width** also sets how many there are.
- **Strands** is how thick, how flat and how many the hairs are, and how they keep together in locks.
- **Shine** is how smooth the scales of each hair lie.
- **Devices** is what it is fastened with. A **Hair Tie** has a **Tie Tension**, which is how hard it grips, a width, a thickness and a colour. **Loosen It** and **Take It Out** try how the bun comes undone, **Tie It** puts it back. They change nothing of the body.
- **Products** is what has dried in it. **Gel** glues hairs into broad, smooth, glossy locks that lie closer to the head and hardly bend. **Hair Spray** holds the shape and lays flyaways, and hardly changes the shine.
- **Beard** has the same rows and numbers, fewer of them. **None**, the three **Shadows**, **Stubble**, **Short**, **Full** and **Long** are beards to begin
  from. Cut to a millimetre it is seen in the skin alone. **Grown Like Its Model** reads the beard its model has. **Cheek Line** is how far up it begins.
- Brows take the pigment of the head's hair, not its dye. **Any Brow Colour** gives them their own.

```js
await run('body.hair', { body: 'sophie', cut: 'Coily Thick', shade: 'Black', finish: 'Glossy' });
await run('body.hair', { body: 'sophie', set: { long: 180, grey: 0.2 } });
await run('body.hair', { body: 'adam', beard: 'Short' });
await run('body.hair_read', { body: 'adam', area: 'beard' });
```

#### What of a model is skin

A hood, a mask or hair can hide the head under it. Aya looks at the model from nine sides, on your device, and tells its skin, hair and clothes apart. A body is then fitted to the skin, and to clothes only below the neck.

**Model's parts**, under **Start from**, lists what each mesh was taken for. Choose **Skin**, **Hair** or **Clothes** where **Auto** is wrong, and fit again.

```js
await run('body.part_is', { body: 'olivia', mesh: 'Hood', is: 'clothes' });
```

#### From a photo

**From a Photo** works only on an Aya you host yourself. The public site does not have it. Use it only on yourself, on someone who has clearly agreed, or on a face that is no real person's. Using anyone else's picture can be against the law. Aya asks each time, whether you choose a picture or drop one on the pane.

A character made this way cannot be exported until you answer **Whose face is this?** Say that it is not a real person, or that it is your own face and you accept the risk: whoever gets the model can make that face say and do anything, and you cannot take it back. Anyone else's face cannot be exported.

Beside **This Model**, it gives a body the head of a person in one picture: a clear face, looking ahead. Shape and colours come from the picture, which is read on your device and not kept. A short video of a still face works too, and shows finer skin: Aya finds its calmest moment and lays the frames about it together. It takes about a minute and a half and needs WebGPU.

```js
await run('body.from_photo', { body: 'adam', url: '/faces/me.jpg', agreed: true });
```

The picture's fine marks, such as lines, stubble and pores, go on the skin while Aya is open. They are the person's own, so they are not saved unless you turn on **Keep their skin with this project**. That keeps a picture of the face, cropped to it, on your computer. Turn it off to delete it. **Its Model's Detail** sets how much. A face at rest gives the best result: a smile leaves its folds.

One picture cannot tell a deeper skin in bright light from a lighter one in dim light. The tone is a guess, weighed against measured people. **Is this their skin tone?** under **Skin** shows the likely ones: pick one, or press **Yes, this is right**.

A smile or a frown is left out. The eyes are opened as far as the picture shows. If they come out too open or too closed, turn **Eye Opening** under **Eyes**: both together, or each alone under **More controls**. Blinks still close fully. It works on a head from a photo and on a face matched to **GNM**. A dark beard is drawn where the picture shows one, and **Beard Shadow** sets how strong. A grey or white beard is drawn in its own colour, and **Beard Colour** changes it. The hair on the head is read too: where it begins, how long it stands and its colour, but not its curl or how it is combed. A dark plain head wrap may be taken for hair: turn **Head Hair** down. After the project is opened again, a beard is a plain shadow until the picture is read again.

The light in the picture is worked out from the head's shape and taken off its skin. Choose **Its Photo** under **Seen in** to see the body in that light. It has no cast shadows, and what is behind the head is a guess.

**The Photo's Own View** looks at the body from where the picture was taken, through as wide a lens, to compare the two.

```js
await run('body.photo_view', { body: 'adam' });
await run('body.eyes_open', { body: 'adam', open: -0.4 });
```

#### Undershirt

**Undershirt**, among a body's parts in the **Body** workspace, cuts the shirt a body is looked at in: **Neckline**, **Width**, **Straps** and any **Colour**.

```js
await run('body.shirt', { body: 'sophie', set: { deep: 0.6, shirtColour: '#7a2230' } });
```

#### How it stands

**Stand it** chooses **At Rest**, as its model was made, or **Relaxed**, with its arms hanging. It works on any skeleton and changes nothing of the body.

```js
await run('body.stand', { as: 'relaxed' });
```

#### Teeth

**Teeth**, among a body's parts in the **Body** workspace, sets its teeth and gums. The lips are drawn back while you work on them.

- Begin from a set: **Natural**, **Film Star**, **Child**, **Gapped**, **Crooked**, **Worn**, **Smoker** or **Fangs**.
- Shape: **Size**, **Length**, **Spacing**, **Crookedness**, **Canines**, **Corners**, **Overbite** and **Gum Line**.
- Look: **Shade**, **Clear Edges**, **Stains**, **Gum Colour** and **Wetness**. The dropper beside **Shade** and **Gum Colour** gives any colour at all.
- **Another like this** keeps the settings and stands each tooth a little otherwise.

```js
await run('body.teeth', { body: 'sophie', preset: 'Gapped' });
await run('body.teeth', { body: 'sophie', set: { shade: 0.6, toothColour: '#d4a017' } });
```

Every tooth is a solid of its own kind, 14 to a jaw, standing in the arch of the body's own mouth. They need WebGPU.

#### A face that moves

**Expression**, among a body's parts in the **Body** workspace, moves its face by hand. It changes nothing of the body.

- Begin from a face: **Smile**, **Laugh**, **Surprise** and nine more. **Play them** goes through them all.
- Each slider is one thing a face does. Choose **Both Sides**, **Right** or **Left** for what it moves. Double-click one to put it back.
- **Looks** turns the eyes. Double-click it to look ahead.

`body.face` does the same from code.

```js
await run('body.face', { actions: { lip_corner_puller_l: 0.8, lip_corner_puller_r: 0.8, cheek_raiser_l: 0.6 } });
await run('body.face', { expression });                                  // GNM's own 383 numbers, as a face read from video has them
await run('body.face', { look: { Left: [0, 0.3, 0], Right: [0, 0.3, 0] } }); // where each eye turns, radians
await run('body.face', { actions: { jaw_drop: 0.6 }, over: 0.4 });        // there in 0.4 seconds
await run('body.face', {});                                              // at rest
```

- Actions are one side's own where they can be: `_l` is the person's left. Their names are in `public/models/face-motion.json`.
- Actions add up. Each way a face can go is eased as it nears the furthest real faces go, so no sum of them tears it.
- The skin goes where Google's GNM head sends it, on this body's own face. Its shapes go with the flesh about them, as numbers in the
  same program, and folds come from the shape.
- Lids lie on this body's own eyes, whatever their size, and follow where they look.
- It needs WebGPU.

## Seeing what the cloth does

- **Colliders**: open the 3D Viewport's Overlays and turn on **Character ▸ Colliders** to see the surface cloth keeps
  off, as it is this frame. The Body node's eye in the Node Editor shows the same. The body's own shapes blend into
  each other where they meet, as skin does, so cloth slides over a hip or a knee without catching on the crease. Gear
  keeps its own shapes apart from the body's. **Colliders Behind Mesh** hides the surface where the model is in front
  of it.
- **Debug View**, in the Body's Geometry panel: colours the cloth by a value of its solve, with a legend. **Speed**
  shows what moves. **Asleep** shows what has settled. The others show where the solve works hardest, for tracking down
  jitter.

The **Cloth Lab** workspace runs cloth scenes on their own. **Curtain Chase** is its benchmark: Characters chase each
other through a row of curtains of mixed Fabrics (vinyl, silk, cotton, denim and wool, each named above it), every
curtain meeting each Character's collider. Its options set how many curtains and Characters, the Fabrics and the
**Mesh** size: a coarser mesh runs faster on a slow device. A link opens a Lab scene and plays it, its options after
the `#`: `?workspace=cloth_lab#lab=curtain-chase&curtains=20&characters=4&mesh=0.08`.

A Recording replays its inputs, and the cloth moves with them again, exactly. Scrubbing the Timeline starts each cloth
afresh from its skinned pose at that moment, and it settles from there. Playing a Recording or stepping forward
simulates the cloth on from frame to frame, so it moves as it did.

## In a game

**File ▸ Export** takes each Character's Body with it: its Cloth, Braids, Collider, Wearables, their Fabrics and the
Simulation Device. Wearables go as fitted, with their baked look as textures. Cloth plays in Godot, Unity and
Babylon.js as it does in Aya, on the device its Simulation Device picks. See [Exporting to a Game](exporting.md).

A game changes a Body's values live, as the Body panel does:

```csharp
// every entry's Quality, and the Bending of the Fabric of the entry named "Coat", in N·m
character.EditBody("", new Dictionary<string, double> { ["quality"] = 6 });
character.EditBody("Coat", fabric: new Dictionary<string, double> { ["bendRigidity"] = 2e-5 });
```

`BodyRun` says what its cloth runs on and what a frame costs.
