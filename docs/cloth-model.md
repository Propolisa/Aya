# The cloth model

How a Fabric's values become forces. For using Fabrics, see [Bodies and Wearables](manual/bodies.md).

The model is one isotropic shell. Each edge of the mesh is a spring of k = (√3/2)·Stretch, the stiffness a triangle
network has when it stands for a sheet of that modulus [1]. Bending acts at each edge between two triangles as a hinge
of k = Bending·|e|²/(A₁+A₂) on its angle, with |e| the edge's length and A₁, A₂ its triangles' areas: the discrete shell's
3·k_b·|e|²/(A₁+A₂)·θ² with k_b = Bending/6 [2]. A sheet rolled on a cylinder holds the continuum's ½·Bending·κ² per
area within 3.4% (its boundary edges have no hinge), and a cantilever bends as a rod of as many rows: at 12 rows a
rod's sag gives 0.83 of its Bending, at 48 rows 0.95. Each point weighs its share of the area around it times Density.
A band of n layers (a Wearable's Trims) weighs n times as much and bends n³ times as stiffly, as one piece of its whole
thickness does; a hinge between a and b layers bends as the two in turn, 2/(a⁻³+b⁻³).
Shear stiffness and the difference between warp and weft have no term yet: values for them are kept with the Fabric,
never folded into another term.

The store keeps positions as 32-bit floats near each Body's origin. A step of one float there moves an edge's spring
by more than a 2 cm mesh point's weight once Stretch passes about 60 kN/m, so a fabric that stiff settles to within
that force rather than exactly; finer meshes reach it sooner, as their points weigh less. Fine meshes also converge
slower: at Quality 10 a 5 mm mesh hangs at least five times stiffer than its Bending until Quality 30.

The built-in Fabrics keep the look they were set to by hand. Their Bending is the hinge Bending that droops as their
old bend pairs did: each built-in's cantilevers of 6 and 12 cm on a 1.45 cm mesh, the sweater's, matched by bisection
(cotton 0.348 of its old Bend's value, denim 0.204, wool 0.121, leather 0.024, strap 0.012, silk 3.25; Hair's strands
still bend by pairs and keep it whole). The share is kept under the Fabric's source as `pairs`. An earlier project's
Bend becomes Bending through the same measurements, log-linear between them.

Each point meets at most one collider a step, as a plane through the nearest surface point. A collider is one or more
capsules. Where a collider's capsules blend, its distance is their polynomial smooth minimum within the blend,
d = mix(d₂, d₁, h) − k·h·(1−h) with h = clamp(½ + (d₂−d₁)/2k, 0, 1). It is never further than the nearest capsule, and
its gradient is a convex mix of their unit normals, so the plane turns smoothly over a joint. The normal at the step's
start, the surface's motion under the point (for friction) and the distance at the point's target are mixed by the
same weights. The body's capsules blend at 3 cm; gear's do not, and never blend with the body's.

KES-F warp and weft become one value as an orthotropic plate's equivalent isotropic rigidity, the geometric mean
√(D₁·D₂) (Huber [3]); Stretch the same; Friction the mean of both, as KES reports MIU. EMT is measured at 500 gf/cm, far
above what a worn garment carries, so Stretch from KES is the secant modulus over the whole test.

Blender's springs are k = Tension/ē (`SIM_mass_spring.cc`, `cloth_calc_spring_force`) against gravity scaled by 0.001
(`cloth_calc_force`), so its statics stand for 1000 times that stiffness. Its Bending was measured as the D at which
Aya's hinges droop a strip as far as Blender does (12.5 derived from k = 0.1·Bending·restlen): within 16% (26 to 33)
over 1, 1.5 and 2 cm meshes for tips drooping 3° to 25°; Blender droops further at large angles (16 to 22 at 56° to
70°).

References:

1. Van Gelder. Approximate Simulation of Elastic Membranes by Triangulated Spring Meshes. Journal of Graphics Tools 3(2), 1998.
2. Grinspun, Hirani, Desbrun, Schröder. Discrete Shells. SCA 2003.
3. Huber. Die Theorie der kreuzweise bewehrten Eisenbetonplatte. Der Bauingenieur 4, 1923.

## Slow to follow

Measured 2026-12-29 on the processor, on a 10 cm patch and the Cantilever, both at Quality 10. Not mended.

A free sheet does not speed up as it should. Its threads are far stiffer than a point's inertia, and a point is solved alone, held by
neighbours that have not moved yet. A round hands the whole sheet next to nothing, so it goes as fast as the step's first guess
says. That guess (`predict`) carries gravity only as far as it sped the point up in the last step, which from rest is nothing.

| Rounds | Falling, after 1 s, of 9.81 m/s | Cantilever's tip after 0.25 s, of 26° |
| --- | --- | --- |
| 3 | 5.3 | 6° |
| 200 | 9.6 | 26° |

The threads take no momentum out. The same slowness is why a patch on a slope past its friction holds instead of sliding.

Tried in copies, and dropped:

- **All of gravity in the guess**: the free sheet is right. Held cloth is not: the Hanging Strip measures 0.09 of its Stretch, the
  Cantilever hangs at 89° for 47°.
- **The sheet's own balance of forces, one move for the whole**: the free sheet is right within the first frame, the Hanging Strip
  and Stretch stay, Layered comes on target (4.9% for 15.9%). The Cantilever ends at 90°, and at 30 rounds it flies apart.
- **The same for 8 and 24 parts**: worse, stretched several times over. No search along the step was tried.

So a livelier start alone is not the mend: the sheet then falls faster than the rounds can hold it up. Even 200 rounds end at 47°
from today's guess and at 61° from the balance's. What is missing is convergence. A full multigrid cycle, with a search along each
coarse step, or one solve of the whole sheet as strands have it, would bring that; Chebyshev's steps are untried too.

## A jumper that lags and stretches

Measured 2026-12-29 on the processor: Sophie's jumper (5,517 points) as her arms swing 1.5 times a second, with today's band girths,
Quality 4 unless said.

| Quality, rounds | Steps a frame | Sleeve threads, 1 in 20 drawn out over | Sleeve wider than fitted, at most |
| --- | --- | --- | --- |
| 4, 3 | 2 | 70% | 21 mm |
| 4, 12 | 2 | 34% | 12 mm |
| 8, 3 | 4 | 47% | 18 mm |
| 16, 3 | 8 | 24% | 10 mm |
| 4, 200 | 2 | 15% | 3 mm |

For one price more steps do better than more rounds. On an NVIDIA card a step costs 1.0 ms at 3 rounds and 3.5 ms at 12.

Tried in copies, and dropped:

- **Threads solved in chains**, warp, weft and between: no faster than points, each chain held by its neighbours across.
- **The whole sheet at once, by conjugate gradients**: free cloth is right with one solve a step, and rests where 200 rounds do. On
  the jumper it does no better than 12 rounds of points for its price, and it lets cloth through in Layered.
- **A leash that reaches further by as much as the body holds a point off its place**: with an arm down, the skinned place at the
  shoulder sinks into the body, so Max Distance pulls in what the body pushes out. This ends most of that (56 points a frame to
  11), but the threads are drawn out no less.

## A sleeve in slow pictures

A garment takes Quality's steps a picture (Quality 4: two), and up to twice as many while a limb sweeps past it. That limit counts for
each 1/60 s the picture lasts, up to two of them, so Quality 4 takes at most 4 steps at 60 pictures a second and 8 at 30 or fewer. With
4 there too, an arm swung down over a few slow pictures left its sleeve for good.

Measured 2026-12-30 on the processor: Sophie walking and running in her jumper at Quality 4, pictures by the steps they took.

| Pictures a second | Pictures | 2 or 3 steps | 4 steps | 5 to 7 steps | 8 steps |
| --- | --- | --- | --- | --- | --- |
| 30 | 388 | 101 | 49 | 91 | 147 |
| 20 | 258 | 47 | 8 | 44 | 159 |
| 13 | 167 | 32 | 4 | 37 | 94 |

A step of the jumper costs about 1.3 ms on an NVIDIA card (1.05 before its folds knew how fast their force turns, 1.27 since), so a slow
picture can cost up to 5 ms more than at the old limit. Where the card itself makes a game slow, choose Quality 2: it takes half the steps.
An arm swung down 137 degrees in a tenth of a second at 30 pictures a second can still leave its sleeve there: in 4 of 10 tries, in none at
Quality 4.
