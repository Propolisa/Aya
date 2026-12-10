# Navigation: intent, world and matching

How the player's controls and the world steer the body. Two contracts go in each frame, the player's intent and
the world ahead; the model itself knows only motion, and these only choose where in it to go. The same features are
computed from the motion capture to label it (what the performer must have been asked, and what was around them) and
from the intent and the scene at run time to query it.

Units are metres, seconds and radians. Query features are in the character's own frame: x to its right, z ahead (its
current facing), y up, heights from the ground under its feet.

## Intent (intent.js)

The only thing a controller hands the model. A keyboard, a gamepad or a script fills it; a tape records it (with each
frame's time step) and replays it, so a session or a test course plays back the same.

| Field | Meaning | Keyboard | Gamepad |
|---|---|---|---|
| `move` | asked velocity, world x and z, m/s; its length is the speed, so walking, running and sprinting are not modes | WASD or arrows at the set speed, Shift at the fastest the data has | left stick: the push is the speed, running at the rim; right bumper sprints |
| `facing` | asked facing (world angle), or null to face the way of travel | Q: the view's way | left bumper: the view's way |
| `jump` | the jump button pressed this frame; a press counts for 0.5 s, so one just before the right step is kept | Space | A |

Moves are relative to the camera. Turning and pivoting need no input of their own: a path that curves, or a facing that
turns faster than the path, is a turn or a pivot, and the data that matches it is chosen.

## World (world.js)

| Query | Meaning |
|---|---|
| `groundAt(x, z)` | ground height: terrain, or a box's top |
| `obstacleAhead(x, z, way)` | the nearest box along the way of travel within 3 m: its top's height over the ground here, the distance to its near face, its width across the way, its depth along it, and the angle between the way and the face's normal; none reads as height 0 at 3 m |

Boxes are the primitive for anything to step onto, jump onto, vault or climb (a crate, a platform, a wall is a tall
box), carrying their size and yaw, as traversal games mark up ledges. Ground rising more than a step (0.35 m) ahead of
the body is a wall unless an event carries it up.

### Levels (levels/)

A level is its ground, its water and its things. `levels/features.js` holds the pieces ground is summed from (a hill,
a plateau whose edge is a cliff or a slope, a river's channel, a lake's basin, seeded roughness) and water (a lake or a
river: a level and the region it fills). `levels/town.js` is the town's quarter; `levels/outskirts.js` is the land
around it, out through gates in the ring of buildings, each place a function in its `PLACES` (river and bridge, lake
and jetty, forest, cliff, quarry, container yard, playground, ruined castle, farm, boulder field, building site), so a
new place is one more entry. Things are boxes (turned by a yaw where they lie at an angle), anchors and drawn-only
decor (tree crowns). Water carries the body: its support never sinks more than 1.25 m under the surface, so it wades
chest deep (swimming comes with swim motions).

## Traversal (events.js)

The obstacle's shape alone picks the kind of traversal, as traversal games classify it:

| Obstacle | Traversal |
|---|---|
| up to 0.35 m | none: walked over |
| up to 1.2 m, up to 0.6 m deep | vault |
| up to 1.2 m, deeper | onto (step or jump up) |
| up to 2.2 m | climb |
| higher | blocked |

Recorded events (flights, and changes of 20 cm or more in the support under the body) get a kind from their own rise.
Walking into an obstacle, or the jump button on open ground, starts the event of that kind whose rise, approach
distance and run-up speed fit best, where its performer started it; its forward motion is warped to land 35 cm onto the
box. A kind with no recorded event (vaults, climbs over 1.2 m, for now) leaves the obstacle a wall.

## Traversal map (traversal.js)

The world read as game navigation reads it, labelled just in time and kept. The ground is sampled on a 25 cm grid in
8 m chunks, each made the first time anything asks for one of its cells, as navmesh tiles are built on demand. A cell
takes the highest surface that touches any part of it (conservative, as Recast voxelizes), so a rail thinner than a
cell is never missed. Neighbouring cells within a step (20 cm) are walked between. Where they are not, the edge is
labelled from its shape, scanning on along the way for the rise, the top's depth and the ground beyond:

| Label | Shape | Link to |
|---|---|---|
| vault | up to 1.2 m, up to 0.6 m deep, level beyond | 0.5 m past the far face |
| onto | up to 1.2 m, deeper | 0.5 m onto the top |
| climb | up to 2.2 m | 0.5 m onto the top |
| down | a fall with footing 0.5 m out, up to 4 m | that footing |
| gap | the ground falling 0.6 m or more at the edge and footing again within 4 m, up to 1 m higher or 1.6 m lower | 0.5 m onto the far side |
| blocked | higher, or no footing | nothing |

The ledge's own place (and a vault's depth) is then found on the exact surface in 2 cm steps. A label is a link only
where the motion library has a move of that kind within reach of its height (vaults 0.3 m, climbs 0.35 m, drops any
lower; a gap a recorded jump, step up or drop within 0.4 m of its change of height whose flight clears it with
0.6 m to spare and overshoots by no more than 2.5 m), and near the line between onto and climb it is whichever the library
has. A gap's move is chosen by how far its flight carries, and taken off 0.3 m short of the lip.

## Markup (world.js, town.js)

What an artist lays over the labelling, as levels are marked up for traversal; markup wins over the labels.

| Markup | Meaning |
|---|---|
| a box's `tags` | `{ parkour: false }` no moves off or onto it; `{ deny: [kinds] }`; `{ allow: [kinds] }` only these |
| a zone | a rectangle `{ x: [from, to], z: [from, to], name }` with the same tags, for an area (the town's café tables) |
| a link | `{ kind, from: [x, z], to: [x, z] }`: a move the shapes alone would not give (the library must still have one) |
| a chair | a seat slot: the action button sits on it (chairs carry `parkour: false`) |
| an item | `{ x, z, size: [w, h, d], name }`: something to pick up and carry (the town's crate) |
| a touch | `{ x, y, z, name }`: something to reach and touch (an intercom, a parcel, a hook): the action button within 1.6 m walks up to it and plays a reach to it |
| `{ seat: false }` | on a box or a zone: not sat on (sitting is no parkour: `parkour: false` alone does not forbid it) |

Seats are found just in time as well, as smart objects are offered: by a chair, or (standing or walking slowly) by any
ledge 0.3 to 0.6 m high and 0.3 m deep or more (a bench, a planter's rim), the action button sits there, 0.2 m in from
the edge and facing away from it. The sit is raised or lowered by how far the seat stands above the recorded one, and
the stand-up takes that back. Running, the button jumps.

Using a thing (a seat or a touch) walks up to it first, as games walk the character to an interaction's spot: when the
spot the use lines the body up to is 0.25 m or more away, the body walks there at 1 m/s and begins with only a small
line-up left; the stick, or 4 s, calls it off.

Reaching: the analysis marks a reach where an arm is held out (shoulder to wrist 85% of its length or more) and raised
(45 degrees or more from hanging) for 0.15 s or more while the body is nearly still, keeping the hand and where the
wrist got to. By a touch, the action button plays the recorded reach (from HOLD's takes of reaching and handling things)
whose hand went nearest as high: over its lead-in the body is lined up so the thing stands where the recording's hand
went, and around the reach's peak the wrist is drawn onto it through the body's prior (arm and spine take it as people
reach), eased in and out. The thing lights as it is touched.

Carrying: the analysis marks a pick or a put where both hands are low and in front, as far apart as something held,
with the hips down, and the hands hold (or held) it a moment later (from HOLD's box takes). By an item, the action button
walks up and plays a pick lined up to it, the arms alone drawn to its sides on the way down; from the lowest point it
rides between the hands. Carried, it is held in front of the chest with the wrists on its sides, the arms alone taking
it (drags that name a chain move only that chain), so the walk plays on as recorded; freerunning is off. The button
again plays a put, and the item is set down where the recording set its box.

The Obstacles overlay draws every label within 8 m in its kind's colour (vault yellow, onto green, climb orange, down
blue, blocked red), dimmed where no move fits or markup forbids it, magenta where laid by hand; each mark sits on the
side the move is taken from.

## Surfaces (affordances.js)

What the world offers beyond walking and the traversal map's ledge moves, for the modes those moves do not cover:
climbing walls, balancing along beams, climbing poles and trunks, swinging from bars and clambering up slopes. It
works the way games read smart objects. Each thing's affordances are read from its shape, or laid by hand, in the
thing's own frame. They are placed where the thing stands when asked, so a moving thing (a crate carried, a platform)
takes its affordances with it.

| Kind | Read from | Data |
| --- | --- | --- |
| wall | a box tagged `{ climb: true }` at least 2.2 m tall | each face: bottom edge from, to; top; outward normal |
| beam | a box under 0.45 m wide and 1.5 m long whose top stands over a step above both sides | centre line along its top, width |
| pole | a box under 0.45 m either way and 2.2 m tall (a post, a trunk) | axis from the ground to its top, radius |
| bar | laid by hand only (`markup.anchor`): the world's boxes stand on the ground, so nothing overhead has a shape | from, to, radius |
| clamber | ground sloping 28 to 60 degrees | asked per point (`clamber(x, z)`, `slope(x, z)`) |

Markup decides over the reading, as for the traversal map: a box's or zone's tags deny a kind (`{ deny: ['pole'] }`
on a bar's uprights) or all of them (`{ parkour: false }`), and anchors laid by hand (`{ kind, from, to }` or
`{ kind, at }`) add what shapes alone do not. The town's south-east corner has one of each: a 4 m climbing wall, a beam,
a lamp post, a trunk, a bar between two uprights and a crag. The overlay (Obstacles) draws them: walls orange, beams
cyan, poles yellow, bars pink, clamber ground green.

Next: the planner's graph takes them as nodes with move links between them (onto a beam, up a pole, a jump to a bar),
costed as the ledge links are, and their motions come from a vetted generated set as gaits on a surface (climbing a
wall, walking a beam) or moves between anchors (a swing, a pole climb).

## Planning (planner.js, route.js)

A* over the cells and links, as game navigation plans over a navmesh and its off-mesh links. A walk costs its time at
the asked speed (more up a grade, and beside an edge when walking, so paths keep off ledges); a move costs its time
beyond walking the same ground, weighted by the mode. Freerunning takes the parkour line: moves cost a tenth of their
time less a flow bonus, so going over beats going round. Walking takes only steps up to 0.45 m and drops, reluctantly.
The cells found are pulled taut (string pulling), and each move is approached square to its ledge from 0.9 m out.

Two ways to ask for a plan:

- a goal: right-click (or G with the mouse held, aiming with the view; a double tap on touch) a place, and the body
  finds its way there and stops; an unreachable goal takes it to the nearest place it can reach. The stick takes back
  over. The intent carries the goal (`goal: [x, z]`), so tapes keep it.
- freerunning with the stick: a goal ahead along the stick (3 to 8 m), planned again a few times a second. A plan whose
  first leg turns too far off the stick is not taken (the stick alone plays, as before). Near a move's ledge, or during
  a move, the plan is kept, as games commit to a traversal. How far ahead, how often, how close and how far off the
  stick are set by Steering, below.

The feel is tuned in the Drive panel (or `?steer=` and `?parkour=`, 0 to 1), as games tune their controllers:

| Setting | 0 | 1 |
|---|---|---|
| Steering | direct: a step off the stick's way costs up to 7 times its time, plans reach 1.2 s ahead and are made again every 0.12 s, commit 1 m from a ledge, may not turn more than 0.5 rad off the stick; the gait turns on a 0.06 s half-life | assisted: the best line, 2 s ahead, every 0.25 s, committed 2.5 m out, up to 1.2 rad off the stick; a 0.16 s half-life |
| Parkour | avoids: a move costs a third of its time and earns no flow bonus | seeks: a move costs a fiftieth of its time less 0.5 s of flow |

The plan gives the gait its asked velocity (toward the next point; toward a ledge, onto the line square to it), its
facing at a ledge, the path ahead for the matching query (where the plan puts the root at 1/3, 2/3 and 1 s, the
spring's catching up laid over it), and the move to make at the next ledge, whose landing is warped to the link's. A
move aimed at a ledge keeps to the line square to it: its net sideways drift and net turn are taken out, its own sway
kept. Walking without a plan reads the world as before (traces ahead, the table under Traversal).

## Moves and the body (synth.js, events.js)

A few rules hold for every move, so none needs tuning of its own:

- Solid: the body never goes where the ground stands higher than its hips less the pelvis (0.1 m); walking keeps to what
  its feet can take. A move carries the body over an obstacle only if it rises above it.
- Committed at take-off: before take-off a move is tentative, and letting go of the stick or turning more than 60
  degrees away fades it out having lifted nothing, while the body still stands where it would take off. From take-off,
  or once past the edge it takes off from, it plays out.
- Landing on what is there: a move hands back to the gait on the ground the body is over (its landing height where there
  is ground at that height under or just ahead of the body, else what is below), the hips' height kept and the
  difference eased away over 0.15 s, so a move that did not get up settles back down rather than snapping up.
- Within a person's limits: the root's speed is at most 1.25 times the fastest the data has, its change of speed at most
  30 m/s².
- A foot is never stood on ground more than a step below the body's (a foot over a drop does not reach down to it).


## Effectors (effectors.js)

The body makes motion plausible on its own (the body's prior: how people's joints move together); anything that bends
it for a scenario is an effector, a point of the body drawn toward a target, shaped by an influence:

| Control | Meaning |
|---|---|
| reach | how many joints along the skeleton from its bone the pull travels (all: the whole body) |
| falloff | how the pull falls off over that reach: flat, linear, smooth, sharp, or a power |
| weight | the most it pulls, 0 to 1 |
| shadow | how much of the body's learnt correlations come with it (none: each joint alone) |

Named influences give the common shapes (`body`: the whole body follows, as a grab; `reach`: arm and spine, as reaching
to a thing; `limb`: the limb alone, as hands holding what is carried), and each action names the one it uses
(`ACTIONS`), so tuning a scenario is one line and a new action picks a shape. The solve takes a few small steps a frame,
none turning a joint more than 0.25 rad (a trust region), and keeps each joint in the range the corpus shows, so far
or unreachable pulls stay stable. The panel's Influence, Reach, Falloff and Strength shape a grab of any joint with the
mouse, to try shapes live.

## Actions, jumping and hints (view.js)

The action button (Space, A) only ever jumps: standing, walking, running or freerunning, chosen to match the speed so a
bound keeps the run's pace. A press in a move's last 0.4 s counts from its end, as games buffer the next input.

The actions within reach are listed in the play view, nearest first, each with its own key (1 to 4; X and Y on a
gamepad the first and second; a tap on its line): put down or pick up, touch, sit, stand up. Hints name the traversal
the body faces within 2.5 m (where the view looks when standing, the way of travel when moving) and how to take it
(Shift + push: Vault); the Hints switch (`?hints=0`) turns them off, and each kind's hint stops once that move has been
done three times in this browser.

## Matching (nav.js)

The query is where the root will be in 1/3, 2/3 and 1 s (from the asked velocity, reached by a spring with a 0.12 s
half-life, as motion-matching controllers predict it), which way it will face then, and the speed, each scaled by its
spread in the data and a weight (speed weighs most: direction and turning are steered by warping); a style asked for is
a further cost.

Every row is scored on that path; the 24 best are scored again on how near their leg pose is to the pose now. The query
runs every 0.05 s. The playing row keeps playing unless another costs 0.2 less (a fixed margin in cost units, since
near-perfect matches differ by noise) and it has played 0.6 s, or unless another costs 0.5 less, as for a stop or a
sharp turn. A switch between gaits of a like tempo blends in step over 0.25 s; between unlike ones (an idle to a
sprint) it cuts and inertializes over 0.2 s. With Gait variety on, a neighbouring row of the same style is blended in,
its share drifting, so no walk or run repeats itself. The turn and pace are warped to the asked ones. The Matching tab
shows the query against the playing row's own features, the obstacle ahead and the traversal chosen, and the Played tab
lists the rows and moves played.
