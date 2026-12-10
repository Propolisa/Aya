# Move selection

How Aya picks which recorded move plays when a rule fires, and the ideas behind it.

## Design

Selection is the `select` stage of a Pipeline (`src/motion/selection/`). Its `scored` method runs:

1. Filters: hard rejects (`support`: a load-bearing contact over nothing once warped; `eligible`: labels under 60%).
2. Scorers: each a registered module with its own settings and a weight, summed. `rule` (the situation's own cost:
   rise, reach, turn and entry speed), `strain` (the warp's push), `momentum` (speed lost entering), `quality`
   (measured clip quality from the obstacle labels), `contact` (each load-bearing contact's gap or depth once warped).
3. Tie-break: totals within `near` of the best are a tie, settled by a fixed key (`order`, `id` or `quality`), so two
   runs always pick the same.

Every pick keeps its top candidates with each scorer's cost and reason (`inspect().selection`), for the selection
view. A new idea is one more `defineScorer` or `defineFilter` module, compared in the Gym before it is on by default.

## Research notes

Ideas worth keeping, with sources.

- Horizon Zero Dawn traversal (Guerrilla, GDC 2017). Hard filters first (can vault, not disabled, context), then
  candidates scored by the distance between the obstacle's contact point and the clip's, with a bonus for climbable
  results; collision checked along the path. Warping only in tagged windows, playback rescaled so speed stays as
  recorded. Annotations are tagged points and lines.
  https://www.slideshare.net/guerrillagames/player-traversal-mechanics-in-the-vast-world-of-horizon-zero-dawn
- Kinematica parkour (Unity, 2021). Each clip has an anchor, contact annotations and an escape annotation; once placed
  by its anchor a clip is valid only if every annotated contact lies on a collider's surface. Then a pose search over
  the clip before first contact. This is the `support` filter and `contact` scorer.
  https://cryscan.github.io/project-chen/update/2021/04/14/parkour-movements.html
- Uncharted 4 climbing (Naughty Dog, 2022 write-up). Reach targets in rings around the body, each offset mapped to a
  set of animations shot on a wall with drilled holds; feet search for an edge.
  https://blog.playstation.com/2022/10/18/naughty-dog-breaks-down-uncharted-4s-climbing-evolution-as-uncharted-legacy-of-thieves-collection-launches-on-pc-this-week/
- Discovering and Synthesizing Humanoid Climbing Movements (Naderi et al., SIGGRAPH 2017). A graph of stances
  (limb-to-hold assignments) searched with A*, motion synthesized after the contact sequence is chosen; a 2018
  follow-up learns the heuristics. The model for chaining moves through contact states (ground, hang, top, wall).
  https://history.siggraph.org/?p=102339
- Brink SMART (Splash Damage, GDC 2012) and Dying Light. Hand-placed hooks did not scale; geometry is analysed
  (offline or live) into the moves it allows. Supports asking the World, not markup.
  https://www.gamedeveloper.com/design/video-building-i-brink-i-s-smart-parkour-traversal-system
- Neural State Machine (Starke et al., 2019). Trains on swapped geometry with the motion's context kept: cheap
  augmentation for checking how well a clip fits other geometry. https://www.ipab.inf.ed.ac.uk/cgvu/nsm.pdf

No source gives a tie rule; a stable key (cost, then quality, then id) is the safe default.

## Labels and chains

`src/corpus/obstacles/moves.mjs` cuts the obstacle labels down to what selection reads, and the model build keeps them
with each labelled move (`header.labels`): clip quality, how sure the labels are, load-bearing contacts in the move's
own time, and the contact states it starts and ends in (ground, top, hang, wall). `selection/chains.js` treats each
move as an edge between states, so a face too high for one move is reached by a chain (a jump to a hang, then a climb
up); goal routing counts such chains as covering a climb. A chain needs moves that end and start in a hang, which the
model gains once training keeps the labelled hangs and climb-ups as moves.

## Parkour methods

How traversal rules meet the world is the parkour stage (`traversal/parkour.js`), picked by a Parkour datablock a
Character names and linked from the presets (Rules, Affordance; Default links Rules). Every method keeps one contract:
it takes the rules compiled and the model, and each rule it gives back asks the World ahead, the intent and the body
what it found (`when`, `found`), which faces ahead it takes (`fits`: the planner's lookahead and the braking before
walls), which moves are candidates there (`candidates`) and what each costs (`cost`). Selection, the warp's plan,
balance and the gyms are shared.

- Rules: each rule's hand-set ranges and its situation's costs, as before.
- Affordance (`traversal/affordance.js`): an index of what each move fits, from its own measures (rise, the box it
  clears, reach, entry speed) and, where the model has labels, its labelled kind and the box depth. A rule's ranges
  become the envelope of its moves, kept within its own while designer limits are on, and one fit function decides
  both what the planner takes and which moves play. A model built before labels gets them from the corpus labels by
  clip and span: `node src/corpus/obstacles/moves.mjs`, then `node src/corpus/obstacles/label-model.mjs <model.bin>`.
  A move's entry and exit speeds only cost (the planner looks ahead without the speed the body will have), a ledge
  may be up to 1 m off a move's rise (the warp lifts a running mantle that far), and a box's depth counts only where
  the labels are sure the move vaults it. So set, it plays every gym track as Rules does on today's labelled model
  (2026-11-25); Default keeps Rules until a model with more labelled moves lets it win with nothing worse.

Later methods plug into the same contract: a route planner over contact states gives candidates that are chains
(`selection/chains.js`) and costs them by the chain; terrain-aware matching gives candidates from the terrain the
labels say each move was recorded on.

## Next

- The runtime playing a chain: a hang held between its moves, the next picked from the hang.
- Learned weights: fit scorer weights to the Gym's problem counts once enough scenarios exist.
