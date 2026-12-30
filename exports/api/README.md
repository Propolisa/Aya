# The game API

How a game in Babylon, Godot or Unity plays an Aya Character: one public API, generated for each language from the
runtime's own contracts (`src/motion/contracts.js`) and each package's own names, so every engine's developers get the
same members, documentation and completion, named as their engine names things. The runtime under it is unchanged.

## The stories it serves

Each story as a team asks for it, what a game does for it today, and what the API gives. Names are shown in C#; the
TypeScript is the same in camelCase.

| # | Team | Story | Today | The API |
| --- | --- | --- | --- | --- |
| 1 | Engineering | Drop a Character in a scene and play it with pad and keyboard | Demo.cs: 140 lines of `R.Get` wiring | An engine component: `AyaCharacter` (Babylon, Unity), `AyaCharacter3D` (Godot), given a package and a model |
| 2 | Engineering | Drive it from the game's own input system | Build an Intent object by string keys | `character.Move = dir; character.Face(heading); character.Act(Actions.Jump)` |
| 3 | Engineering | Send an NPC to a place | `intent.goal`, ignored outside the Playground | `GoTo(place)`, routed where the model learned moves, else steered; `Arrived` |
| 4 | Engineering | Move the body with the game's own physics | Read `frame.root.delta` by string | `RootMotion.Game`: the component hands `Frame.Root.Delta` to the game's controller; `RootMotion.Aya` moves it |
| 5 | Engineering | Spawn, teleport, respawn | `teleport([x, z], heading)` | `Teleport(position, rotation)`, `Reset()` |
| 6 | Engineering | Ask grounded, airborne, mid-vault for gameplay | `state` by string | Typed `State`: `Grounded`, `Airborne`, `Move`, `Rule` (`Rules.Vault`), `Speed` |
| 7 | Engineering, audio | Footsteps, landing, impact effects | `on('footfall')` strings; Babylon drops `output` | Typed events: `Footfall`, `Liftoff`, `Contact`, `Commit`, `Land`, `Output`, `Swapped`, `ScriptError` |
| 8 | Gameplay | Act on a Script's output (the bow's `released`, with its draw) | `e.kind == "output" && e.name == "released"` | `On(Outputs.Released, e => e.Value)` with the project's names generated |
| 9 | Gameplay | Set a graph input (`draw = 0.7`) | `intent.inputs["Draw.amount"]` | `character.Inputs.Draw = 0.7` (typed: a number, a point), its min, max and description in the IDE |
| 10 | Gameplay | Trigger jump or attack and know if it took | `intent.action = "jump"` | `Act(Actions.Jump)`; `Offers` says what each action does here now |
| 11 | UX | Context prompts ("Vault", "Climb") in the game's HUD | `frame.prompts` by string | `Frame.Prompts[Actions.Fire]`, `PromptsChanged` event |
| 12 | Engineering, online | Deterministic stepping for replay, rollback, servers | `update(dt, intent, world)` | `Frame Step(double dt, Intent intent)`, `Save()`/`Load(state)` |
| 13 | Engineering, perf | Many NPCs cheaply | Unstated | Views, not copies: no extra allocation per frame; detail per distance (`DetailNear`, `DetailFar`) |
| 14 | Tools | Live edits while the game plays | `swap(pkg)` | `Follow(url)`; `Swapped` event with how it was taken |
| 15 | Gameplay, art | Attach a sword to a hand, read a bone's place | Retarget output arrays | `Bone(Parts.RightWrist)`: the engine's own node (Godot `BoneAttachment3D`, Unity `Transform`, Babylon `TransformNode`) |
| 16 | Art | See Aya edits in the running game | `follow` in JS only | Same `Follow`, every engine |
| 17 | Design | Style by game state ("tired 0.6") | `intent.style` by string | `character.Styles.Sneak = 0.6` |
| 18 | Art | Our own rig, not Aya's Skeleton | `rig` option, JSON | `Rig` asset field on the component; a bad bind names the missing bones |
| 19 | Art | Props and hidden pieces a node asks for | `frame.props`, `frame.hidden` | The component draws them; `PropsChanged` for a game that draws its own |
| 20 | UX | Button glyphs for the device in hand | `controls(device)` by string | `Controls(Device.Gamepad)` typed entries, `DeviceChanged` |
| 21 | UX | Our own camera, or Aya's follow camera | Player's `eye`, `target`, `fov` | `CameraMode.Aya` or `.Game`; `Frame.Camera` asks (zoom, shake) typed |
| 22 | UX | HUD values a node writes (score, arrows) | `frame.hud` | `Frame.Hud["Score"]`, `Hud.Score` names generated |
| 23 | Design | Slow motion and pause with the game's time | `dt` | The component follows the engine's time scale; `Frame` asks its own `TimeScale` |
| 24 | Tools, QA | Script errors in the game's console | `on('script')` | `ScriptError` event, logged by the component to the engine console |
| 25 | QA | Record a session and open it in Aya | Not in games | `StartRecording(level)`, `StopRecording()`: the start state and each step's Intent as JSON; `game-recording.mjs` makes it a Recording |
| 26 | Gameplay | Play a face or gesture by name over what the Character does | A Clip layer wired to an input | `PlayClip(Clips.MineSmile)`, `StopClip`, `Clips`, `ClipEnded`: a Clip layer on the parts the Clip holds. A recording keeps Intents, so Clips played by name are not in its replay |

### What it says about Aya as a runtime

- **Strong:** one deterministic step answers 12 and 25 almost for free; every per-frame answer (events, prompts, HUD,
  props, camera) is already in the Frame as plain data; packages swap live (14, 16); every contract and every graph
  socket carries a description, so the IDE can show the same words as Aya's tooltips.
- **Weak:** outside JS every member is a string; Babylon's component forwards five event kinds and drops `output`; a
  project's own names (actions, inputs, outputs, styles, rules, bones, HUD labels) exist only as data, so a typo is
  silent; each engine rewrites the same wiring; a Character played by State Machines alone (Hello, Action Pack) raises
  no footfalls, so a game's footsteps need the Default pipeline's contacts.

## Design

1. **One source.** The zod contracts and the interface IR (`src/motion/interface.js`) are the only definitions.
   `spec.js` lists the public members over them (names, arguments, description). Generators write each language;
   nothing per language is written by hand except the engine component's native glue.
2. **Two levels.**
   - Core: `Character` with `Step(dt, intent) -> Frame`, plain and deterministic, for replay, rollback and servers.
     `Player` over it adds what a played Character needs: devices through the package's Input Maps (`Step`), an Intent
     given (`Drive`), the pose retargeted to the model, the follow camera, and the controls overlay's data.
   - Component: ticks itself in the engine's loop, takes input as properties and calls, raises events the engine's way
     (Babylon Observables, Godot signals, UnityEvents; typed C# events on `Character`), converts to engine types and axes at its edge
     (`handedness.js`, already the one conversion).
3. **Per-package names.** `node exports/api/generate.mjs <package>` writes the package's actions, inputs, outputs,
   styles, rules, Clips, bones and HUD labels as typed constants (`Archer.Inputs.Draw`, a number 0 to 1 with its description).
   They are data-derived, so a renamed input fails the game's build, not its playtest.
4. **Native naming without changing meaning.** C#: PascalCase members, `double` for runtime numbers (Godot's `delta` is
   double; the runtime computes in doubles), engine vectors only in the component. TypeScript: camelCase, tuples as in
   the contracts. Units never change: metres, seconds, radians in the core; the component speaks its engine's types.
5. **Performance.** C# Frame, Event and State are `readonly struct` views over the runtime's values: a field is read
   when asked, nothing is copied per frame. The Intent is one object kept across frames and written in place, the
   devices too. The components write the model's bones straight from the runtime's Float32Array. The
   equivalence and timing runs (exports/equivalence, codegen measure) stay the gate on speed and sameness.

## Use

| Command | What |
| --- | --- |
| `node exports/api/generate.mjs` | Writes `aya-runtime.d.ts` here and `codegen/support/Api.g.cs`, after a change to the contracts or `spec.js`. The gate (`api.test.mjs`) fails while either is stale. |
| `node exports/api/generate.mjs <package folder> <Name> [<out>]` | Writes the package's names: `Name.g.cs` (`Aya.Packages.Name.Inputs.Held`) and `name.ts` (`NameNames` for `GameCharacter<NameNames>`, and the `Name` constants). |
| `Aya.Codegen.Test api <package folder> [<kept.json>]` | Plays a package through the C# API and through the raw calls side by side, the same each frame, and times them in turn; then a Player the same way, keys pressed; then sends it somewhere, recording the play. |
| `node scripts/game-recording.mjs <kept.json> [--put[=<project>]]` | Makes a game's recording a Recording: its steps played again in Node from its start on its level (an exported scene, or an equivalence level), packed as the Timeline packs frames, under its project's settings. `--put` keeps it in the project through Aya's server. |

`scripts/game-package.mjs` ships `aya-runtime.d.ts` beside `aya-runtime.js`.

## Phases

1. Done: spec and generators, `aya-runtime.d.ts` for Babylon and JS, `Api.g.cs` views for Godot and Unity, per-package
   names. Babylon's component forwards every event kind, `output` included. The C# API plays the same frames as the raw
   calls (Hello, Archer, Action Pack: pose and root equal every frame, every Event heard) at the same speed.
2. Done: `Player`, `Devices`, `Played`, `Actions` and `Controls` in both languages. Godot `AyaCharacter3D`
   (addons/aya) and Unity `AyaCharacter`: a package folder, a model, a camera and optionally a rig set in the editor;
   played from the devices or, with player control off, from `Intent`; `Paused` reads the Input Actions alone for a
   menu. Events come as Godot signals and UnityEvents, typed on `Character`, and each frame as `Stepped` and
   `ActionsRead`. Godot's demo, Unity's Playtest and Unity's recorder play on them, and the input glue no longer makes
   strings each frame.
3. Done:
   - `GoTo` and `Arrived` on `GameCharacter`, so every engine has them. A Character's runtime is now routed as the
     Playground routes it, so an Intent's `goal` is walked to in games too.
   - `Bone(name)` by Aya part (`Parts`, `Part` in TypeScript) or the model's own name, as each engine's node.
   - Detail per distance in both components: from `DetailNear` (20 m) it steps every 2nd frame, from `DetailFar` (50 m)
     every 4th, each step taking the time it skipped.
   - The game's recording, replayed by `game-recording.mjs` to the same place the game ended (Hello, the Archer,
     C# and Node), and by Aya's own replay (`setupOf`, `startOf`) to the same place again.
