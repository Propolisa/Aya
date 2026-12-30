# Hair that moves

What the best do, what Aya's solver gives, and the plan. (m) is measured by its authors or by us, (c) is claimed.

## What the best do

| Who | Simulated | Cost | Far away |
| --- | --- | --- | --- |
| Frostbite [1] | every strand, 10,000 × 24 points; points with constraints, a grid for friction and volume | 4.7 ms on a PS4 (m); 1 in 10 simulated about 5× faster (c) | |
| Dragon Age: The Veilguard [2] | 50,000 strands a head drawn, up to 255 points | about 2 ms for 8 heads, peaks near 5 (m); all hair 3 ms at 60 fps | simulation off; cards on weak machines |
| Unreal Groom [3] | guides of 4 to 32 points, position based Cosserat rods or angular springs, a voxel grid of mean velocity | none published | curves dropped by screen size, then cards, then meshes |
| Unity Hair [4] | tens of thousands of strands, density and pressure on a grid (c) | 3.5 ms on a PS5 in Enemies (m) [5] | clusters that keep the volume, by share of the view |
| TressFX [6] | guides with a pull to the groomed shape; a root's jolt passed down the strand | none published | the same pass, to fully rigid |
| Daviet 2023 [7] | elastic rods with true friction: 8,600 of 86,000 strands | 17 ms (m) | |
| Stable Cosserat Rods 2025 [8] | vertex block descent for points, a closed form for each segment's turn | 1.46 M points in 7 ms, RTX 3090, without contact (m) | |
| Hair LOD 2024 [9] | 256 guides; thick hairs stand for clusters, always under 2 pixels wide | up to 13× faster to draw (m) | one rule at every distance |

**Rods.** Springs between points hold length and the size of a bend, not its direction, so a bent lock can swing round and
stay there. A rod with an orientation a segment holds bend and twist. Plain vertex block descent does not converge on rods;
[8] splits off the orientations, solves each exactly, and needs 4 iterations where position based rods need over 1,000 (m).
Its position step is the one our solver takes. We found no published AVBD with rods.

**Hanging as groomed.** Hsu 2023 [10] finds rest angles that carry the weight, stiffening a joint only where it cannot (15 to
56% of joints), in 43 to 606 s a head, because friction couples every strand (m). A strand carrying itself has no such
coupling: from tip to root each segment's pull and torque are known, so its rest follows in one pass. That is our
derivation, not theirs, and is to be proved by the numbers below.

**Hair against hair.** All real-time systems use a grid or clusters for volume and friction. Only [7] resolves contacts.

**Wet.** Towel-dry hair is about 60% water, half of it inside the fibres [11]; a wet fibre has about 2 GPa against 5.7 dry.
Fei 2017 [12] models films, bridges and dripping offline. We found no measured real-time model.

## What our solver gives, and lacks

It has: one pool for all bodies on the CPU, WebGPU and WebGL 2; colliders as SDF programs with friction; length kept by an
attachment to the root; a pull to the skinned shape; contact between points; wind; water that soaks, weighs, drips and
clings; substeps by how fast the body sweeps; a restart on a jump; sleep.

It lacks, and `avbd/` is vendored, so these are requests:

1. **Rods** (done, fork branch `hair`): an orientation a segment, found in [8]'s closed form. Colours of points alone passed a pull
   down a strand one segment at a time and left its tip 52 mm off, so each strand is solved whole, its twists too: 2.6 mm at
   3 iterations and 240 Hz (m). WebGL 2 cannot do this, so strands step on the CPU there. The kernels compile for Unity and Godot,
   but neither engine has been run with them.
2. **Drag on a strand.** Wind and drag push along a point's normal, and a strand has none, so today no wind moves a braid.
   In water a strand is slowed alike along and across.
3. **The medium at each point**: today one wind and one flat, still water surface an instance.

In Aya itself (done): an asset of many strands, and guides that drive the drawn hairs on the card.

**What we found about hanging as groomed.** The one pass holds a free strand to 0.003 mm over 10 s (m). A whole head fell apart
all the same: force balance is not stability. Three things were missing. Hair within the hairline is held by the hair it lies
on. What rests on a shoulder is borne by it. And a strand that would still topple is made sturdier, 1.4 times at a time, until
its energy curves upward every way. On Sophie, 256 strands, 3 s still, mean and worst (m): a bob 0.13 and 3.7 mm, coils 0.19
and 5.0, a long straight cut 0.67 and 123, where 4 strands slide off the collarbone. The worst still miss our limit of 3 mm.

## Forces

Y needed, s a cheap stand-in, n no.

| | Gravity | Buoyancy | Wind | Current | Surge | Added mass | Body | Player | Other | Self | Carrier's motion | Wet | Why |
| --- | - | - | - | - | - | - | - | - | - | - | - | - | --- |
| Loose hair | Y | Y | Y | Y | Y | Y | Y | s | s | s | Y | Y | half a metre a second of air carries a hair's weight; in water it goes with the flow. Hands as rods; volume by lock contact |
| Tied hair | Y | Y | s | Y | Y | Y | Y | s | n | n | Y | Y | wound tight: it gives as one body |
| Braid | Y | Y | Y | Y | Y | Y | Y | s | s | n | Y | Y | a thick rope |
| Brows, lashes | n | n | n | n | n | n | n | n | n | n | n | s | stiffer than their weight; wet, they only clump |
| Down | n | n | n | s | s | n | n | n | n | n | n | s | lies flat, a lean in the shader |
| Cloth | Y | Y | Y | Y | Y | Y | Y | Y | Y | Y | Y | Y | has all but current and surge |
| Ropes, straps | Y | Y | s | Y | Y | s | Y | Y | s | n | Y | s | heavy for their width |
| Kelp | s | Y | n | Y | Y | s | n | Y | Y | n | n | n | floats: lift and flow outweigh the rest |
| Anemones, sea fans | n | n | n | Y | Y | n | n | Y | s | n | n | n | short and springy |
| Seagrass | n | s | n | Y | Y | n | n | s | s | n | n | n | thousands: a formula, bent by paths |
| Grass, leaves | s | n | Y | n | n | n | n | s | s | n | n | s | thousands: a formula |

**One medium, many solvers.** The world answers `medium(place, time)` with velocity, density, wetness and salinity, and lists
bodies as rods. Aya defines this and gives still air with a wind; a game plugs in its own. One drag law reads the velocity past the
thing. Each thing gives thickness, weight a metre, drag along and across, and stiffness. For hair the numbers follow from the
record: a 0.08 mm hair alone falls at about 0.5 m/s (White's fit to
cylinders; our sum), a lock faster as its hairs shelter each other.

**The call.** The store takes the flow point by point: `points.setFlow(id, flows)` (`avbd/world.js`), x, y, z in m/s for each
point of a set in its own order, over the set's wind, until set again; null for still. `points.positions(id)` gives the places
to ask the medium at, a step late on a card. `setWind` and `setWater` stay, a set at a time. Only rods with a fibre told feel
it today: cloth still has its one wind and still water. A game hands its medium to loose locks each frame, `wind`, `water` and
`flow(places)` (`hair-sway.js`, `swingLocks` in an exported face). Aya's own view gives them still air.

This helps hair, cloth, ropes and kelp, which can share the solver. Grass, anemones and down should share the medium only: a
formula costs nothing a blade, and a solver for them would buy nothing seen. For the solver it means one new array, the flow
at each point, filled once a frame at the points and read by `predict` and `water`.

**Time run fast**: formulas leap. Hair takes capped steps up to a few times real speed; beyond that it rides at its settled
shape for the wind there, and starts from that.

## Fresh and salt water

A wet strand holds two amounts: water, and the salt that water leaves behind.

- **In the water** (known values at 20 °C): sea water is 1025 kg/m³ against 998, and about 7% more viscous. Hair at 1320 weighs
  8% less in it. Water's motion decides how hair moves there, so this is too small to see.
- **Taken up**: sea water is in balance with air at 98% humidity, so the fibre swells a little less than in fresh. Wet fibres rub
  more than dry ones [13] (m): one washed Caucasian sample 7.7 g wet against
  3.4 dry. We found no measurement of hair in sea water, of its friction or its stiffness, and assume no
  difference while it is wet.
- **Drying**: salt crystallises below about 75% humidity. Towel-dry hair holds about 0.75 of its dry weight as water outside
  the fibres [11], so the sea leaves about 2.6% of the hair's weight on it (our sum). That it clumps, stiffens, roughens and
  dulls hair is what makers and wearers say (c). We found no measured amounts, and no photograph close enough to judge by, so
  the look is set by eye.
- **Rinsing** in fresh water takes the salt out again.

Each point of a strand holds the salt of the water it was last under, taken up and rinsed out as fast as it soaks (0.4 s). It
acts only as the water goes: a lock keeps less of its wet shape, its hairs stand 1.3 times as far apart, more of them leave it,
and its shine spreads and dulls. **Salt Shows** says how much. Clumps stiffer than the hair between them are not told apart, and
the solver's stiffness and friction stay as they are. The points of a strand dry alike, so its salt is even along it.

Aya's own water is fresh. A game says what its water holds: `salt` beside `water`, 0 to 1. Hair no strand carries is told by its
material, `tell({ dried, salt })`.

## Wind

A strand meets the wind where it is, not the free wind. The kernel `drag` asks how far off the nearest shape is and which way:

- **Round it**: as air goes past a sphere as wide as a head, still before it and half as fast again beside it.
- **Behind it**: a wake with a fifth of the wind, gone over three radii.
- **At the skin**: slowed to nothing through a layer 5 √(νL/u) thick, 9 mm at 0.5 m/s (Blasius).
- **Gusts**: a quarter of the wind's speed, as four waves from 0.16 to 3.2 Hz that travel with it. They come again after 64 s and
  are the same from the same start. Without them a lock stands still in the air.

The wind told is the wind at her head, 1.6 m up. A forecast's is at 10 m: over open grass about two thirds of that reaches a head.

| Wind at the head | Middle lock leans | Tips move |
| --- | --- | --- |
| 0.5 m/s | 12 to 14° | 25 mm/s |
| 1.5 m/s | 24 to 30° | 50 mm/s |
| 4.5 m/s | 53 to 62° | 110 mm/s |

A lock blown elsewhere may stay there, on a shoulder or round the neck, where friction bears it. A real one does too.

What lets it come home: a contact that slides resists by no more than friction's bound, and one that does not push fades in a few
steps. Kept at what they grew to while the wind pressed, they held locks where nothing did.

## Shedding, clinging, clumping

What `water` does for cloth now: a point under the surface soaks in 0.4 s, weighs the water it holds and drags more along; out
of it, it loses what is past 0.6 of its fill at a fixed rate, and is pulled to what it touches within 5 mm by 15 Pa. The rate
does not ask how hard it is shaken, the water it loses goes nowhere, and wet points do not draw each other.

One law for hair and cloth in its place, all from surface tension (0.072 N/m):

- **Held**: a wet strand carries what surface tension bears against its acceleration less gravity across it. Fei 2017 [12] takes this
  from drops on thin fibres (Lorenceau 2004). Hu's shaken fur fits the same balance [14] (m, as its summary says).
- **Shed**: what is over runs to the tip and leaves there with the tip's velocity. The solver knows each point's acceleration, so a
  flung head needs no trigger. Aya gives a list: place, velocity, amount, salt. A game draws it with its own spray. Aya draws a
  plain drop.
- **Drawn together**: wet locks within a bridge's reach pull on each other, and on skin and cloth, until the distance breaks the
  bridge. Bending holds against it, which sets how wide a clump grows [15] (m). Less water means less pull, so a lock opens as
  it dries.

Hairs inside a lock are not solved, so the clump inside it is a width told by its water. The pull between locks and to the body
is a force in the store: a request to the fork after the first three. The jumper then sheds and clings by it too.

## The plan

Curls stay out of the solver. A guide is a lock's centre line, with curl radius and phase as numbers, so 16 points carry a coil
that others need 32 or more for. A coil's give comes from its spring rate, which stretches the line.

The level follows the rule a body uses: the coarsest whose error is under 1.5 pixels (`seenAs`).

| Level | Error | From, at 1080p and 30° | Drawn | Guides × points | Step on the card, target |
| --- | --- | --- | --- | --- | --- |
| Near | 0 | | strands | 256 × 16 | 0.5 ms |
| Middle | 0.8 mm | 1 m | fewer strands, each wider | 128 × 12 | 0.35 ms |
| Far | 1.8 mm | 2.4 m | a strip a lock | 64 × 8 | 0.3 ms |
| Farthest | 4 mm | 5 m | cards made from the strands | 16 × 6, asleep when still | 0.25 ms |

Targets are for a frame of two steps, alone on the card, and are estimates. Dispatches set the cost, not points: a step is 25
whatever the count, and heads and cloth in one pool share them. On the CPU a step of 4,096 points takes 2.1 ms and Sophie's 352
take 0.39, without colliders (m).

Each level's guides and points are a subset of the finer one's, so state carries over exactly. Drawn hairs pass from one to the
next by rank, with width made up so coverage stays.

1. Sophie's 22 loose locks at 16 points on the solver as it is, with the third spring, then rods once agreed.
2. Bun and braid with some give, ponytail and long cut; locks keep apart by contact, a grid only if that fails.
3. Levels. 4. Wet; the record gets `wet` now.

Sliders: Stiffness, Weight, Keeps Its Curl, Sway.

## How we judge it

| | Pass |
| --- | --- |
| Rest shape after 10 s still | mean under 1 mm, worst 3 mm |
| Stretch while shaken | under 1% mean, 3% worst |
| Below the skin | none deeper than 1 mm |
| Jitter at rest | under 0.05 mm a frame |
| 30, 60 and 120 fps | paths within 5% of a lock's length |
| Change of level | outline within 1.5 pixels; coverage and colour within 1% |
| Cost, one near head | under 1 ms, alone |

And by eye, each a labelled video beside real footage, which is only looked at and never kept. Loose locks first, then a long
cut, as a bun hides most of it.

| State | What must be right | Salt or fresh |
| --- | --- | --- |
| Dry in air | swings, settles, keeps its shape | after either |
| At rest under water | spreads and floats, no weight to be seen | same |
| Swimming | streams back, follows each stroke | same |
| Half out, at the surface | floats on it, clings above it | same |
| Wet on land | heavy, in clumps, on the skin, dripping | same |
| Drying | clumps open late and untidy | wider, rougher, duller after salt |

## Where we are behind

- Contact between hairs [7] and grids of friction (Frostbite, Unity): we start with lock against lock. Getting past needs a
  density grid as a kernel.
- Proof in use: others ship on consoles with 8 heads. We need the same count measured.
- Cards: Unreal has years of tools for them.

Where we can pass them: rods that converge in the solver cloth already uses, so hair and collar meet; shape held at once with no
minutes of preparation; coils as numbers; one rule for every distance; the same water for hair and clothes.

## Sources

1. [Frostbite, SIGGRAPH 2019](https://www.advances.realtimerendering.com/s2019/hair_presentation_final.pdf) 2. [EA, Veilguard](https://www.ea.com/technology/news/strand-hair-dragon-age-the-veilguard) 3. [Epic, hair physics](https://dev.epicgames.com/documentation/unreal-engine/hair-physics-in-unreal-engine-overview), [levels](https://dev.epicgames.com/documentation/en-us/unreal-engine/setting-up-level-of-detail-for-grooms-in-unreal-engine) 4. [Unity Hair](https://github.com/Unity-Technologies/com.unity.demoteam.hair) 5. [Enemies, SIGGRAPH 2022](https://advances.realtimerendering.com/s2022/SIGGRAPH2022-Advances-Enemies-Ciardi%20et%20al.pdf) 6. [TressFX 4](https://gpuopen.com/tressfx-4-simulation-changes/) 7. [Daviet 2023](https://research.nvidia.com/labs/prl/daviet23/interactivehair2023.pdf) 8. [Stable Cosserat Rods](https://graphics.cs.utah.edu/research/projects/stable-cosserat-rods/) 9. [Huang et al.](https://arxiv.org/abs/2405.10565) 10. [Hsu et al. 2023](https://graphics.cs.utah.edu/research/projects/sag-free-hair/) 11. [Journal of Cosmetic Science 72](https://library.scconline.org/v072nSE/48) (read as an excerpt) 12. [Fei et al. 2017](https://www.cs.columbia.edu/cg/liquidhair/) 13. [Journal of the Society of Cosmetic Chemists 37](https://library.scconline.org/v037n03/45) (read as a page) 14. [Dickerson, Mills, Hu 2012](https://pmc.ncbi.nlm.nih.gov/articles/PMC3481573) (summary read) 15. [Bico et al. 2004](https://blog.espci.fr/jbico/files/2018/04/bico04.pdf) (summary read)

Not read: the TressFX and Unity solver sources, and talks from Weta or Disney.

## How it is drawn thin

Hairs thinner than a pixel, on Sophie's bun, against the same view at 16 times the size scaled down (RMS error, 0 to 255; all
with the hairs of the bun as thin as they are drawn now, 0.16 mm):

| | 2 m | 1.2 m | 1.5 m, 46 degrees |
|---|---|---|---|
| light taken at one place across a hair, least width 1.24 px | 26.8 | 18.2 | 20.3 |
| light over what a pixel sees of a hair, least width 1.24 px | 15.5 | 18.2 | 20.3 |
| the same, least width 0.6 px (`THIN`, in use) | 13.8 | 15.9 | 17.6 |
| the same, least width 0.3 px (may be a level for close views) | 13.5 | 14.9 | 16.7 |

Alpha to coverage gave 24.5 at 2 m: hairs of one alpha cover the same samples, so layers do not add up. At 1.2 m the hair is
still about 8 darker than the truth, not explained.

Open: tight curls. A hair in many turns takes many points, so few are drawn and each too thick: Coily Long 5,520 hairs of
1.3 mm, Wavy Thick 21,356 of 0.4 mm. A bun had the same fault until its hidden hair was left out.

A model's own hair measured off its picture is lit hair: its shine is in it. Taken as the bare colour of a hair, the shine counts
twice, as the shading adds its own, and the hair turns khaki. Sophie's picture has .75 green and .37 blue to its red; her hairs
are made with .65 and .28 (.175 .114 .049, linear).

## How long it swings

Sophie's 22 loose strands, her head turned by 40 degrees, on the processor: the worst of them is within 15 mm of where it hangs at
last 0.9 s after a turn in one frame and 0.3 s after one of half a second, at 60, 45, 30 and 20 pictures a second alike. Strands
step by the time gone, up to 0.1 s a picture; what is longer is a stall and is let go. How much their rubbing takes (`RUB`) is
still by eye: we have not looked for a measured decay.

## What a step costs, and what does not make it cheaper

**One thread a strand through all iterations is slower.** Tried as one dispatch in place of 18, with places, orientations and the
contacts' multipliers held in local variables and written once: 0.18 ms a step against 0.13 on NVIDIA and 0.60 to 0.68 against
0.42 on Intel, for 22 strands. It gave the same places to 0.02 mm. The segments that now turn side by side take turns there.

**Strands in fewer of the iterations** (`setIterations(iterations, rodIterations)`, the last ones; all by default). 22 strands on
Sophie, the head turned by 40 degrees over half a second (smooth) or at once (sudden), on the processor at 60 pictures a second:

| turn | strands in | stretch, worst | moves in 5 s of rest | settles | from 12 iterations, mean and worst |
|---|---|---|---|---|---|
| smooth | 3 of 3 | 0.3% | 0.04 mm | 0.33 s | 0.2, 7.5 mm |
| smooth | 2 of 3 | 0.3% | 0.05 mm | 0.45 s | 0.8, 23 mm |
| smooth | 1 of 3 | 2.0% | 9.0 mm | 3.4 s | 1.6, 39 mm |
| smooth | 3 of 3, every second picture | 0.4% | 0.08 mm | 0.33 s | 0.3, 11 mm |
| sudden | 3 of 3 | 15% | 0.11 mm | 0.90 s | 2.3, 80 mm |
| sudden | 2 of 3 | 19% | 1.9 mm | 1.8 s | 4.1, 65 mm |
| sudden | 1 of 3 | 411% | 27 mm | 5.8 s | 6.4, 131 mm |
| sudden | 3 of 3, every second picture | 10% | 0.11 mm | 0.87 s | 3.5, 103 mm |

One iteration trembles by 2 mm a picture at rest and is no use. Two hold. The mean stretch is under 0.1% in every row. Up to 1.3% of
the points lie in the body, by 10 mm at most, with 12 iterations as with 2: the groom laid them there.

**Beside cloth in one world** (a set's own `ramp`, 1e4 for strands beside cloth's 2e8): a jumper of 5,517 points and 22 strands,
ms a step on the card. What the strands' own passes take, each step taken every way from the same state on the same buffers, in
random order (runs in brackets, NVIDIA three, Intel two):

| | NVIDIA | Intel |
|---|---|---|
| strands in 3 of 3, a body program of their own | 0.14 (0.139 to 0.142) | 0.46 (0.42 to 0.50) |
| strands in 3 of 3, on the jumper's body program | 0.12 (0.121) | 0.42 (0.41 to 0.44) |
| strands in 2 of 3, a body program of their own | 0.10 (0.094 to 0.097) | 0.32 (0.30 to 0.34) |
| strands in 2 of 3, on the jumper's body program | 0.08 (0.081 to 0.082) | 0.30 (0.30) |
| the whole step, 3 of 3 | 1.1 | 2.3 to 2.7 |

Their 352 points in the passes shared with cloth are not in that. The same step taken twice comes out 0.000 apart on NVIDIA and
up to 0.016 on Intel, and a known 0.028 ms is found as 0.028. Two worlds side by side do not tell so much: the same world twice
lay up to 0.05 ms apart by where its buffers happened to be.

**`orient`, `twists` and `orient` as one dispatch a strand is slower too**: the same places to the bit in 12 dispatches fewer, and
0.03 ms a step more on NVIDIA (0.028 to 0.036), 0.22 to 0.27 more on Intel. A long thread costs more than the dispatches it saves.

## A stride

A set may step at a stride of its world's steps (`stride`, `setStride`; 1 by default): it rests in the others, its own step then covers
them all, and it always ends one with the frame (`keepDrawn(steps)`). Strands of stride 2 beside a jumper that takes two steps a
frame take one a frame, twice as long, so every frame shows a place just solved. Resting costs no pass of theirs: 38 dispatches
instead of 57; masked but dispatched they would still take 0.02 ms.

Strands in 3 of 3 iterations, ms a frame of two steps on NVIDIA, three runs (the same step from the same state):

| | stride 1 | stride 2 |
|---|---|---|
| on the jumper's body program | 0.25 (0.241 to 0.248) | 0.12 (0.120 to 0.124) |
| on a body program of their own | 0.38 (0.375 to 0.384) | 0.19 (0.186 to 0.192) |

How even it looks, on the processor at 60 pictures a second. The change of jump is how much a point's way from one picture to the next
differs from the last; a pixel at 3.5 m (1080 lines, 46 degrees) is 2.7 mm:

| turn | stride | worst jump | change of jump, worst | 99 of 100 | settles |
|---|---|---|---|---|---|
| smooth, 40 degrees in 0.5 s | 1 | 7.2 mm, 2.6 px | 2.2 mm, 0.8 px | 0.5 mm | 0.35 s |
| | 2 | 6.9 mm, 2.5 px | 1.9 mm, 0.7 px | 0.5 mm | 0.85 s |
| sudden, 40 degrees at once | 1 | 58 mm, 21 px | 58 mm, 21 px | 10 mm | 0.87 s |
| | 2 | 58 mm, 21 px | 58 mm, 21 px | 7 mm | 3.9 s |
| shake, 26 degrees at 1.6 Hz, nodding | 1 | 29 mm, 11 px | 15 mm, 5.5 px | 4.9 mm | 0.43 s |
| | 2 | 26 mm, 9.6 px | 13 mm, 4.8 px | 4.4 mm | 0.43 s |

After a sudden turn a last strand creeps for seconds. Stepping two such steps every second frame costs as much and needs a drawing in
between: riding on the head it jolts by 4 px in the smooth turn, halfway between its last two steps it does not, but lies a frame back.

## Untied hair

A whole head swings as 256 strands. What made it bristle was in the groom:

- Hairs hung between guides that part before and behind a shoulder, up to 163 mm from the strand they went with (Wavy Thick). A guide's neighbours
  are now those that run beside it all along, no more than 3 cm (by eye) further apart than at their roots: 42 mm at most there, 45 in Long Straight Fine. Each hair
  goes with one strand, not between two.
- Guides turned sharply where a neck meets the shoulders and where they land. Hair lies over that corner now as it did over the head's
  own hollows, and lands in an arc of 6 cm (by eye): in Long Straight Fine
  the sharpest joint is 71 degrees, was 122, and none is tighter than a radius of 8 mm, was 85. Wavy Thick keeps 3 of those.

On Sophie, on the processor at 60 pictures a second: how much the strands' segments stretch, how many of their points lie more than
1 mm in the body, and how soon each strand is within 15 mm of where it comes to rest (95 of 100, and the last):

| cut | movement | stretch, mean and 99 of 100 | in the body | settles |
|---|---|---|---|---|
| Long Straight Fine | still | 0.03, 0.5% | 3.5% | |
| | slow turn, 40 degrees in 1 s | 0.13, 1.2% | 1.4% | 0.4, 1.8 s |
| | sudden turn back | 0.31, 3.5% | 0.9% | 1.2, 3.7 s |
| | shake, 26 degrees at 1.6 Hz | 0.33, 3.1% | under 0.1% | 1.2, 2.5 s |
| Wavy Thick | sudden turn back | 0.11, 1.7% | 0.1% | 1.2, 2.1 s |
| | shake | 0.14, 1.3% | under 0.1% | 0.9, 1.3 s |
| Coily Long | sudden turn back | 0.17, 2.2% | under 0.1% | 1.7, 3.7 s |
| Straight Bob | sudden turn back | 0.36, 2.3% | none | 0.6, 0.8 s |

The worst single segment stretches 31% for a moment, in the sudden turn of Long Straight Fine.

What lies in the body was laid there by the groom, 18 mm at the deepest: these shapes are coarser than the skin it was grown on.

After a sudden turn a lock or two stood off the head: their rest shape held them there (Hair let hang). The table is from before that was mended.

## Hair let hang

A strand used to rest in whatever shape made its groomed line balance exactly. For soft long hair that is a crumpled spring: straight
strands rested bent by 300 to 530 degrees, the loose locks of a bun by 93 to 256. A lock that was thrown out of it found an easier shape
and stood off for good, with nothing touching it.

Hair is now grown, then let hang (aya/hang.js): each strand settles under its weight on the body, with friction, by Newton's steps, and its
hairs go with it. It swings from there.

- In the strand: the line hairs curl about, how heavy, soft and stretchy a coil makes it, and, for coils that lean on each other, how much
  stiffer (`props`). In the drawing: the curl itself.
- At rest it is straight but for its Set, the share of its combed bend it keeps above the jaw. Without it a fringe kicks out and a bob flares.
  A loose lock keeps that only over the first 44 to 88 mm: one to two times as far as such a hair holds itself up.
- A strand bends as its hairs do by themselves: 50 of 66 µm, 1.9e-7 N m² (one solid rod of them 9.5e-6).
- A loose lock is slowed by the air alone. No more of it is reached than of a solid thing as wide, by its own
  hairs and width (told a rod at a time, `open`): 27% of its hairs on average.

A straight lock let go from 45 degrees, its root held plumb, at 60 pictures a second:

| long | a hanging chain | lock | swings until within 5% | at rest after, stride 1 and 2 |
|---|---|---|---|---|
| 100 mm | 1.90 Hz | 2.61 Hz | 2 (1.5 at stride 2) | 0.82, 0.63 s |
| 200 mm | 1.34 Hz | 1.43 Hz | 1 | 0.87, 0.85 s |
| 300 mm | 1.09 Hz | 1.11 Hz | 1 | 1.08, 1.03 s |

A short lock is faster than a chain as its stiffness counts for more. At 120 pictures a second both strides agree.

A bun is a ball among the head's shapes (`withBun`), so a loose lock thrown over it slides off. In a pool shared with cloth a frame lives
through 1/30 s at most. What a head moves in the rest of a longer frame carries the hair along, so below 30 pictures a second hair swings
less than it would, never more.

## Hair over clothes

Hair lies on a cloth it is told to: `swaying(..., { pool, onto: () => body.cloth('Wearable') })`, the pool being the cloth's own. A
Body's points meet only their own Body's cloths otherwise, so two people side by side never touch by accident. The two are kept about
one origin. A strand keeps off the cloth as it is drawn: by its own thickness and how far out the cloth stands there, 1.5 mm on
Sophie's plain knit and 6 mm on its bands. Where its rest place lies under the cloth it is held out as far as its leash lets it go.

Sophie's bun with its thirty loose strands (480 points) over her jumper on an NVIDIA card (m), standing: of the 22 stretches between
two points that pass her collar's band, 18 cut into it, up to 8 mm deep. Now 3 of 23 do, up to 2.6 mm. It costs 0.24 ms a frame of
2 steps, and 0.21 ms for a whole head let down (4,096 points). The grid's cells were summed in turn by one invocation, 0.5 ms a
step; now each takes its stretch of the list from a shared count.

## Beards

A beard is hair of a head told about a middle in the jaw (aya/beard.js), so the groom, the reader and the strips are the head's own. Its record is
`hair.beard`. It has no hairline: its field says how thickly it grows at each place.

- Read off a model (`body.hair_read`, `area: 'beard'`): roots, and cards that lie close to the skin, are counted. A quarter of the most counts as full, for cards lie in many rows on a jaw and in one on a lip.
- Without a model the field is made from where beards grow (aya/hair-areas.js).
- `long` under 1.5 mm is a shaved beard: the skin shows it. A Body that has only `stubble` and `beardColour` in its complexion is read as such a record, and once its beard is changed the record alone counts.
- The skin is told how much hair lies over each place: what is rooted up to a hair's length against the way it lies. So its shade begins softly at the cheek and goes on past the last roots.
- Each hair is carried by the skin at its root (creator/carried-hair.js, exports/face/face.js), so it goes with jaw and lips. It does not swing.
- `exports/face/locks.mjs --beard=<points>`, and `--far`, put it in a face's package.

## Fewer hairs drawn

A head has about 110 000 hairs. Drawn with fewer, each strip stands for many (aya/stand-ins.js): the shader draws it as that many fine
hairs side by side, each its own way, begun and ended where it is. Their mean way and shade, and how far they spread, are taken from other
hairs of the same lock. In hair that is drawn back, wound or undone most hairs about a strip are of other locks: there its way and colour are the mean
of all hairs within twice its own width, and its spread is how much their ways differ. A pixel that holds several shows one broader highlight. One that stands off by itself stands for itself, one hair wide.

| points (vertices) | reaches the whole head from | RTX, 1080p at 0.6, 1.2, 2.5, 4.8 m, ms |
|---|---|---|
| 50 000 (98 000) | 4.8 m | 0.50, 0.38, 0.30, 0.23 |
| 77 000 (150 000) | 2.5 m | 0.66, 0.54, 0.39, 0.28 |
| 125 000 (240 000) | between | 1.00, 0.79, 0.48, 0.35 |
| 150 000 (290 000) | 1.2 m | 1.16, 0.91, 0.48, 0.35 |
| 350 000 (680 000) | 0.6 m | 2.93, 1.19, 0.62, 0.48 |

`exports/face/locks.mjs --head=<points>` takes the first number. It leaves out what shows from none of 520 ways round the head and puts the outermost strips
first, so that those under them are not shaded (exports/face/seen.mjs): Sophie's 481,000 points became 358,000, and from behind, at 0.7 m and
2560x1398, her hair costs 1.8 ms in place of 2.7. It is judged at 0.7 m, with the hair as it lies on the head and the bun on and off. Hair that is to be
moved, or seen from much nearer, is packed with `--all`.

## Grown like its model

`body.hair_read` (Hair from: Grown Like Its Model) reads the haircut a model came with and grows real hair by it (aya/cut-read.js). It
follows the hair's cards from root to tip along their texture's layout, and keeps a field over the head: which way the hair lies, how far
off the skin its outside is, how long it is, where it is rooted and where it lies. The outermost cards say the way, the longest the length.

- Of a card's picture only its transparency is asked, for where along the card its hair begins and ends. No pixel is kept and no colour taken.
- Which end is the root: the deeper one, low hair growing down, the same end for all cards of a mesh as far as they agree.
- What is rooted well below where head hair begins on anyone, but at the back, is a beard, and left out.
- `read.edge` is its own hairline: how low its hair comes near the skin, 144 heights all round the head, degrees from the middle of the
  skull, from behind over its right side and its brow (`edgeAt`). Hair is rooted everywhere above it, also where the model has a gap.
- `soft` (Soft Hairline) says how gradually hair begins there: 0 full at the line, 1 half as thick at it and full 7 degrees within. The
  shade of the scalp follows it, and over the brow it counts only hair that lies there: combed back, that begins at the line.
- `nape` (Nape) says how far down the neck grown hair reaches, `combed` (Combed Back) whether tied hair is drawn back by the fingers in
  locks or brushed flat. Drawn back slackly it keeps its own wave, as far as a pull of 1.5 times its weight leaves it (by eye; 400 times
  brushed flat), over the head and in the bun, whose coils then stand out unevenly. `locks.mjs --head` leaves out the loose locks of tied hair, which `hair_swing` holds.
- The sliders start at none and go on from there. Lift raises all of it.
- A model whose hair has no strips to follow is refused, and the panel says so.

## A bun and its tie

A wound bun is three ropes, each a strand of its own (`bunOf` in `src/geometry/aya/sway.js`). A tie holds every point of them where it is wound; as it
lets go, from their ends in, the bun comes undone and hangs as a tail. `tieAtWork` (`src/geometry/aya/hair-devices.js`) says how far it still
holds: it grips with about 2.2 times its tension and slips while the hair past it pulls harder, by its weight, its moves, wind and water. Off after 60 mm.

A bun also comes undone inside its tie, by what she does. Its windings hold by rubbing, pressed as the tie presses, and nothing moves while they hold: not in calm water, walking or running, however long. What goes over their hold,
as a sprint, a dive, a sharp turn or a shaken head, slips them for as long as it lasts, rope by rope, from their ends in (`tie.loose`, m). A looser bun holds less and a wet one a quarter less; only `again()` winds it up. Winding
(`tieWound`) and Tie Tension say how much it holds; how much of the tie's grip that is was chosen by eye. Of Sophie's three ropes of 396 mm, after 5 and 20 minutes of moves logged in the Pool: treading water and calm swimming 0,
an ordinary swim with turns at most 36 and 155 mm, sprints with dives and turns two and three ropes wholly out.

While it is wound a rope meets only its share of what goes past the ball they make (`shut`), and rests as it is wound. Out of it, it meets all of it, and once it has been wet it rests straight (`tie.set`). Carried at 1.4 m/s
under water a wound bun is pushed 11 mm off its place, 48 without that.

A game gets it with a packed face: `swingBun(face, swaying, pool, onto)` in `face.js`, null where she has none. `prepare` and `tell` as `swingLocks`,
`tie.tension` in N, `tie.off`, and `again()` to tie it anew. `node exports/face/locks.mjs <folder> <project> <character> --head=<points>` packs
the bun as it shows wound, `--undone=<points>` the same hair whole, drawn only once it slips.
`hair_head_far` has its bun too, and `swingBun` undoes that of whichever head is shown; it draws `hair_undone_far` (`--undone --far`) with it where there is one.
Judged by eye on Sophie, `--undone=150000` (188,000 points) looks as twice as many do at 0.75 m, and `--undone=60000` (75,000) at 4.5 m.

Where a game's target has one sample a pixel (`faceKit(..., { samples: 1 })`) solid hair gets a soft rim: the same triangles are drawn once more, half a pixel
wider, blended by how much of each pixel they cover, just behind what is solid, so depth leaves only the rim to shade. It writes no depth: such a pixel keeps the
depth of what is behind it, which is most of it. Hairs under a pixel wide are drawn by the rim alone. The rim is a mesh of its own, `mesh.rim`,
that goes, shows and gets wet with its hair, and the hair's `material.tell` tells both. A game that draws its sky or sea after her, only where nothing stands before
them, paints over the rim: it draws the rim after those, `mesh.rim.renderingGroupId = 1` say, in a group that keeps the depth.

A page that draws without `engine.runRenderLoop` calls `engine.beginFrame()` before `scene.render()` and `engine.endFrame()` after it. Without them Babylon submits
nothing itself and pictures pile up in one frame: a jumper then came out black and with holes in 8 of 18 opens, and stayed so, with them in none of 18.

The hair on the head, which no strand carries, gets as wet as the strands do. `swingLocks` and `swingBun` keep 8 x 8 x 8 points over it that soak, drip, dry and
keep salt by the solver's own rule (creator/hair-soaks.js), and every `hair_` part drawn on the head reads them. A game only says where the water is.
The line water leaves on it is as soft as those points lie apart, about 4 cm.
