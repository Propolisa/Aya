# Engine ports

Every engine runs the same motion graph and gets the same motion. The runtime is never ported by hand. Each engine
runs it as it is (Node, Babylon), or runs code generated from it (Godot). The only hand-written code per engine is
its atomic units: scene queries, bone writes, input devices, camera placement and drawing what a Frame asks.
Equivalence is proven by tests that play the same scenario in every engine and compare it frame by frame.

## Layout

| Path | What |
| --- | --- |
| `atoms.js` | The atomic units: each one's contract and, per engine, the file, status, test and known divergences. |
| `coverage.mjs` | Prints coverage: atoms by engine, runtime modules generated, and ms/frame by scenario and engine. |
| `runtime/` | The one runtime bundle (`index.js`, `build.mjs`). Vue is aliased to `shims/vue.js`, since a game needs no reactivity. zod is aliased to `shims/zod.js`, which only fills defaults, since a package's data was parsed when it was exported; `shims/zod.test.mjs` (in the gate) holds it to zod on every registered schema. `host.js` gives a non-web JS host what the runtime reads of a web host. |
| `equivalence/` | The reference World (`level.js`), standard scenarios and levels, frame digests, `compare.js`, the World conformance suite and the cross-engine runner. |
| `codegen/` | The generator: a JS front end, C# or C++ emission, a support library, per-module fuzz equivalence and `coverage.json`. |
| `godot/` | The Godot project: `addons/aya` (the atoms and generated runtime), the demo, the headless equivalence server and `native/` (the World's queries in C++). `types.mjs` generates `addons/aya/types`: Aya's data model as C# records from the zod schemas, with their defaults, descriptions and enums. |
| `unity/` | The Unity project (6000.7 LTS, glTFast 6.21): `Assets/Aya` (World, pose, camera, level, look) and `Editor/Record.cs`. `record.mjs` copies the generated runtime into `Assets/Aya/Runtime` and records in batch mode; `play.mjs` opens a playtest. |
| `showcase/` | `showcase.mjs`: a scenario drawn by each engine from the runtime's camera, side by side as a GIF, each engine's digests compared with Node's. |

The Babylon adapter's atoms live in `src/engines/babylon/`. This folder moves to `src/engines/` beside it.

## Exporting a project

File > Export writes a project into a game's folder (docs/manual/exporting.md). The same module builds it everywhere:
`src/export/build.js` lays out each engine's code and the Characters' packages (`engines.js`), and `write.js` writes
only what changed through a sink, with `.aya-export.json` listing what it wrote. Its hosts differ by place:
`host.browser.js` generates the runtime in a worker and reads Aya's code for the engine from `aya-export/engines.json`
(`engines.node.mjs` makes it, as the dev server answers and `vite build` writes it); `host.node.mjs` generates in Node.
`node scripts/export.mjs <project> --engine=<engine> --out=<folder>` exports from the packages the dev server wrote, and
the dev server runs it for an Export Target on its machine (`server/export.js`).

## How Godot runs the runtime

Measured on Hello's package (`try-godot`) and the walk-turn-stop scenario:

| Path | ms/frame | Equivalence | Size | Licence |
| --- | --- | --- | --- | --- |
| Node (V8) | 0.29 (0.57 in an earlier session) | reference | 1.0 MB JS | |
| QuickJS-ng, embedded | 2.26, against Node's 0.57 | max diff 4e-16 | 1.4 MB DLL | MIT |
| Generated C# (dynamic values) | 0.81 to 1.0, against Node's 0.29 | 5 scenarios: root 2e-16, pose 4e-22 | 3.2 MB DLL | ours |

QuickJS runs the bundle unchanged but costs 4 times Node. The owner's target is Godot faster than Node, so embedding
is not maintained. C# is the target language: the gap left is in typing, not in the language.

## The generator (`codegen/`)

Generated, never edited: every runtime module reached from `codegen/entry.js` becomes a C# file in `codegen/gen/`
(ignored), compiled with the support library into `Aya.Runtime.dll`. `sh codegen/build.sh` generates and compiles. src
stays as it is: a case the generator handles weakly is fixed in the generator. `gen/sources.json` holds a hash of each
module it was made from. measure, bench-fn, timeprofile and Godot's scenario runs stop with "gen is stale: <files>"
when src has changed since (`codegen/stale.mjs`).

The generator runs in Node and in a browser alike. Its modules read sources, resolve paths and hash only through the
host an entry point installs (`host.js`): `host.node.mjs`, the files on disk, or `host.browser.js`, the sources bundled
with the app. Each side of the seam is named for where it runs, `*.node.mjs` or `*.browser.js`, and the shared modules
name neither.
- `generate.node.mjs` writes `gen/` (build.sh runs it), with `#line` naming each source on this machine for the
  profiling tools.
- `generate.browser.js` generates in a Web Worker (`generate-worker.browser.js`) with no server, for an export from a
  static Aya: the app's sources come from `aya-export/codegen.json`, which `bundle.node.mjs` writes in `vite build` and
  the dev server answers, and the project's scripts are laid over them (`scripts.js`). An export has no `#line`.
- `seam.test.mjs` (gate) checks that the browser's side reaches nothing of Node's. `node exports/codegen/browser-check.mjs`
  generates in a real browser's worker and compares every file with Node's.

How the generator works, in order:
1. `graph.mjs`: the module graph from the entry; zod and Vue resolve to their shims.
2. `scope.mjs`: every binding with its references and writes, and the function it lives in.
3. `values.mjs`: which 3 and 4 long number arrays can be value types (N3, N4), parameters included. An item at an index
   that is not a literal is `v.At(i)`: read as a number, or within a counted loop's bound. `xs.map(x => number)` over a
   vector or a literal of 3 or 4 plain items is a vector of that kind (`types.mjs`), each item's callback in turn. A
   parameter given to a helper's value form takes the form's type (`N3 qrot(N4 q, V v)`, as `qconj(q)` there is
   read as N4), and a local vector spread into an array literal adds its numbers.
4. `types.mjs`: which locals and returns are numbers, booleans or typed arrays, to a fixpoint across modules. A direct
   function always answering one typed array kind returns it (`F64 identityOf(KSet k)`). `Number.isNaN(x)` and
   `isFinite(x)` of a number are the double's own test (`double.IsNaN(heights.At(k))`). A for-of over a typed array runs
   over its numbers (`foreach (double d in R.ItemAt<I32>(this.Below, bone))`), and a conditional of two typed arrays of
   one kind is that kind. `xs[i] ?? y` on a typed array gives y past its end, as JS reads undefined there. A typed array's `sort`, `reverse` and
   `copyWithin` answer its kind, and `x ** 2` is `R.Sq(x)`, x * x, as fdlibm's pow (V8's) answers it.
5. `passes/`: small analyses, each with a header saying what it proves and when it gives up, and its fuzz cases in
   `<pass>.fixture.js` (generated into `gen/passes`, compiled only by the tests).
   - `inline-callbacks.mjs`: `xs.map((x) => ...)`, `Array.from(xs, (x) => ...)` and the other array methods with a
     literal callback run as a loop over the array, the callback a C# local function (`loops.mjs` writes the loops).
   - `local-calls.mjs`: a function declared in a function and only ever called by its name is a C# local function,
     called directly (`double rise(V d)` in runtime.js's faceAhead): no function object and no array of arguments.
   - `local-params.mjs`: such a function's parameter takes the type every call gives it, in place, with no overload
     or guard, as no other caller exists (`V sample(double i, double j, V t)` in sensedGround). Where callers disagree
     it is listed.
   - `local-escape.mjs`: a literal that is only such a loop's receiver is never made: `[a, b].map(...)` loops over a
     span on the stack, `Array.from({ length: n }, ...)` over the length.
   - `helper-summaries.mjs`: what each function gives back and does with its arguments, to a fixed point. A helper
     that always returns a fresh array of 3 or 4 items also has a value form, called where its result is read as N3 or
     N4, so the array is never made. It takes the parameters it reads only as numbers as `double`, `N3` or `N4`, so it
     is an overload (`N4 qconj(N4 q)`, `N4 toWxyz(N4 arg)`); where none is, it is named `fVector`. A helper that
     answers a vector itself has one too where its parameters differ. One spread into Math is read whole, so that form
     is called only with a vector of its kind (`qexp(new N3(...))` for `qexp([a, b, c])`). A parameter only read item
     by item may be given a copy.
   - Inlined callbacks and their loops are named from what holds the result, else what they run over (`turnedItem`,
     `mapTurned`, `partsEach`).
   - `subarrays.mjs`: a local `const q = a.subarray(begin, end)` read only as numbers (an item, a spread into Math,
     `Array.from(q, c => number)` given to a vector parameter) is a `Subarray` (`support/Typed.cs`): the typed array and
     the view's place in it, with no view object. Reads go to the array, so they see later writes as the view would.
   - `shapes-seed.mjs`, `shapes-flow.mjs`, `shapes-emit.mjs`: an object literal with known keys is a record, a sealed C#
     class with a field per key (`support/Records.cs`), named from the source: the variable or property holding it
     (`Idle`; for a name of one or two letters, its function's state: `CanonicalCharacterState`), the function returning
     it (`FkResult`), or the call it is passed to. A class's instance is a record too (`Body`, and `ModelBody : Body`),
     its fields the keys its constructor gives `this` before reading it other than a key already given. Records flow through locals, returns, `this`,
     conditionals and calls of known local functions and methods with types.mjs; a field is a number, a boolean, a
     typed array, another record, a record or null, or V. A record or null (`Inertia?` in types.mjs, a field given
     `null` and `s.inertia ??= { ... }`) is the class with C# null for JS null: boxed as `V.NullOr(s.Inertia)`, tested
     as `s.Inertia != null`, `??` and `??=` as C#'s (`Inertia k = (s.Inertia ??= new Inertia(...))`). A record alone
     is null only where a typed Map had none, for undefined. A typed value written through a value of no known type
     counts for every record with that key. Two records of one class family meet at the nearest class both are
     (`interpret ? new ModelBody(s) : new FastBody(s)` is a `ModelBody`), and a name a pattern takes from a record
     (`const { body } = program`) is a read of its field. A read or write of a field is the field, and a method casts `this` once
     (`Body body = (Body)self.O;`). A statement `Object.assign(o, { k: v, ... })` of plain keys writes each field in turn,
     the values read first into temporaries where a later one could see an earlier write (`poseFrame.Floor = _t_276;`).
     To dynamic code a record is a JsObject; a key added later is a property of its own. A delete or a computed write leaves the literal a plain object, and a
     value holding two shapes is V; both are listed in `analysis.json` (kind `shape`).
   - `methods.mjs`: a class record's plain methods are C# instance methods (`public virtual FkResult Fk(V x, V
     position)`), `override` in a subclass, `base.Residual(...)` for `super.residual(...)`. A call on a value of the
     class is direct (`body.Fk(x, body.Position)`) unless something may put another function under the name: a field
     of the family, or the name given to the family or a prototype. Where the name is given to a value of no known type,
     the call is direct while the record has no own property of it (`pose.Unshadowed("turn") ? pose.Turn(...) :
     R.Invoke(...)`), listed. The prototype keeps a function value calling
     the method, for dynamic code. Each method that stays a function value is listed (kind `shape`).
   - `vector-arrays.mjs`: a local `const a = []` filled by index only with fresh vectors (fk's `at` and `rot`) is
     held as values, `Vectors<N3>` (`support/Vectors.cs`), and so are the fields and locals it flows into: `at[p].X0`
     reads a value, `at.Put(b, new N3(...))` writes one. Where the array or an item reaches dynamic code, its JS array
     is made once and is the only copy from then on, so what JS keeps or writes is seen by typed reads after it. An item
     given to a parameter that only reads it gets a copy instead. Each place is listed (kind `shape`), as one or the
     other.
   - `map-values.mjs`: a Map or WeakMap made empty or from mapped entries whose every set puts one record holds it: a JsMap whose `get` answers the record
     or undefined (`layout.Kinds.Get<KSet>(kind)`). Where the Map reaches dynamic code it is listed, and a value of
     another class set there fails at the typed get.
   - `array-items.mjs`: a local array made `[]` or of nulls, only indexed, pushed to or measured, whose items are one
     record or typed Map holds it: an item read is cast to its class. A parameter put into it, which may come from
     dynamic code, is cast as it is taken in, listed there.
     A record field given only `[]` and only indexed, measured or pushed numbers through the record holds numbers:
     an item read is checked to be one (`R.NumAt(k.At, o)`), as dynamic code may change it. One given only arrays made
     of one typed array kind (`views(this.at, 3)`, `rest.map((o) => Float64Array.from(o))`) holds them:
     `R.ItemAt<F64>(this.Joint, b)`, checked the same way. So does a local given only null, `[]` or such arrays, at
     its declaration or by `=` or `??=`, and only indexed, measured or pushed items of that kind (`let rows = null;
     rows ??= Array.from(...)`, `coefs.push(Float64Array.from(...))`).
   - `narrowing.mjs`: TypeScript's narrowing on a literal discriminant. Under `op.op === 'sample'` a name of no known
     type is the one record whose `op` is always `'sample'`: `EmitSampleOp emitSampleOp = (EmitSampleOp)op.O;`. A
     literal spreading a record in the middle (`{ a, ...decoded(kind, data), b }`) is a record too (shapes-seed), and so
     is a copy giving keys its record lacks (`{ ...resetting, model, x, body }`); a literal's method is a field holding
     its function value.
   - `call-site-types.mjs`: a function whose callers give a parameter a number, a boolean, a typed array, a record or a
     typed Map also has an overload taking it, typed again inside (`place(Mix arg, KSet k, double o, F64 x, double xo,
     double a)`, `double slerpWeight(double a, double cos)`). Callers passing different typed array kinds get one
     overload per kind (`dot4(F64 a, ...)` and `dot4(F32 a, ...)`). Calls with those types call it, any other the untyped
     function. A parameter `{ V, c, D }` takes the one record with those keys. A literal of the same keys in any module
     is one record class, as JS engines share a hidden class.
   - `guarded-entry.mjs`: the untyped function takes its overload too when the values it is given hold its types,
     checked on one line per overload at its top (`if (arg.O is Mix mix && k.O is KSet kSet && ...) return over(mix, kSet, ...);`).
     The untyped body runs on anything else, so it is exact for any value. A literal's method (`{ arc(k, frame) }`,
     called as `flight.arc(s.flight, { ... })` on a value) is typed from the calls naming its key: a C# local function
     beside its value (`V arcTyped(FlightStateResult k, ArcArc frame)`), taken by a guard line in the value's body. A direct function a literal holds by key (`{ evaluate }`, called as `synthesis.evaluate(model, c, phase, out)`) is
     typed the same way from calls passing all its parameters, and taken by its own guard. Any other function value no
     call names, such as a layer's `(f) => { ... }`, takes for a plain parameter the record most of the keys it reads
     through it are fields of (`f.x`: the runtime's `PoseFrame`), by a guard the same way. A class's instance method
     that no class above or below has is typed from calls on a value of its class, as an instance overload
     (`FkResult Fk(F64 x, V position)` beside `Fk(V x, V position)`, which takes it by a guard). A
     value from dynamic code written into a typed field there is checked as a write from dynamic code is. An overload
     also takes as a number a parameter its callers leave untyped that it reads as one, an index or arithmetic, by the
     same guard (`Turn(F64 x, double bone, F64 q)`). A record parameter may give a name a default, applied only where
     its field may be undefined (`Update(F64 x, ModelBody arg)` for `update(x, { heading, position, base, bank = 0 })`).
6. `emit.mjs`: one C# class per module, typed where proved, the JS value model elsewhere. A function value that reads
   no `this` and has at most three parameters is made with its own (`R.Fn("", (V x, V z) => ...)`), so a call with
   as many arguments goes to it with no array of arguments.

`analysis.mjs` lists what the C# cannot make plain, by src file, function and line, with the reason: a construct it
cannot generate, an operation on an untyped value, or an object it makes. `frame-path.mjs` marks the functions that
run per frame by playing the scenarios in Node under V8 coverage. Both are made from tracked sources alone
(`tracked.mjs`): Hello's package from `projects/hello`, cached under a hash of its inputs, and the Scripts from the
example projects, laid over `scripts/`. `analysis.json` holds the list. In `npm test`, a run that finds a site more than the list fails and names it; a
run that finds fewer writes the shorter list. `--accept` takes growth on purpose.

Hand-written: `support/` is the small library the generated code calls: JS values (`Value.cs`, `Objects.cs`, `R.cs`),
builtins, Math, JSON, typed arrays, value types (`Values.cs`) and the World contract (`World.cs`).

Tested: `fuzz/` runs each exported function on recorded and generated inputs in Node and in C# (`test/`); any case
that differs fails `fuzz/compare.mjs`. Both sides run the modules' code in Node's import order and every call Node made,
the shape discovery's probes too, so registries fill alike; Node runs without WebAssembly, as the C# host has none.
`coverage.json` keeps each module's status and timings (`node codegen/summary.mjs`). `hotpaths.mjs` counts the objects
the C# makes per frame by src line, and the arrays of arguments of calls through the value model. `timeprofile.mjs`
samples both runtimes over the scenarios and lists the src functions by C# time against Node's, C#'s split into
generated code, the support library, native code and the World. Its last table compares inclusive time (a sample counts
for every function on its stack, so the JITs' different inlining cancels at the caller), by C# minus Node.
`measure.mjs`, `count.mjs` and `timeprofile.mjs` play every package in `equivalence/packages.js` on its own scenarios,
or those `--packages=hello,default` picks, and report each package and the mean. `bench-fn.mjs <module> <function>`
times one function in both on the arguments a scenario gives it and checks C#'s results against Node's. These need
.NET and stay out of `npm test`.

## The game API

A game loads a package (`GameCharacter.load(base)`) and steps it each frame with `update(dt, intent, world)`. The
World answers the atoms' queries and takes the props the Character lays each frame (`props`), so its rays, markup and
collisions meet them as the app's scene does. A package's move data (each move's warp marks) is made after loading:
- On a load step the game calls `character.prepare()`, which makes all of it. It takes about 2 s in Node for Default's
  1,075 moves and nothing for a package without learned moves. `AyaCharacter` (Babylon) and `Demo.cs` (Godot) do this
  when they are made.
- Otherwise `update` makes it 1 ms a frame, so the first jumps don't stutter for long.
- `prepare(until)` makes it until `until()` returns true, for an engine with its own frame budget.

.NET compiles the generated runtime as it first runs, so a Godot game's first seconds cost more. ReadyToRun (export
with `PublishReadyToRun`) compiles it ahead. Measured on the generated runtime's first play of walk-turn-stop, after
prepare():

| Package | JIT first play | ReadyToRun first play | Load, JIT / ReadyToRun | Steady, best of 15 |
| --- | --- | --- | --- | --- |
| Hello | 2.2 ms/frame | 0.8 ms/frame | 285 / 70 ms | 0.39 / 0.71 ms/frame |
| Default | 5.8 ms/frame | 3.0 ms/frame | 290 / 70 ms | 1.81 / 1.91 ms/frame |

ReadyToRun cuts the first frames' cost about in half and loading by 4 times. Its code is replaced by optimised code once
it runs hot, which takes longer than 15 plays for Hello's small frames. `Aya.csproj` publishes ReadyToRun, so an export
gets it, and compiles the addon optimised in the editor too: Godot's Debug configuration left GodotWorld unoptimised,
which cost its ground query a third. On the reference World, the runtime runs in Godot as fast as in the plain .NET
runner (Default 1.6 against 1.8 ms/frame), so Godot's hosting costs nothing; its share of a frame is the World.

## The Hello demo (`godot/demo`)

Hello's Character plays in a small park with the keyboard and mouse or a pad, the follow camera behind it.
`runtime/play.js` is the player loop: wiring only, from the app's input maps, Intent, camera and retarget modules, so
the browser's Play and a game play alike. `Demo.cs` hands it Godot's devices and World and draws what it answers
through the atoms (`GodotPose`, `GodotCamera`, `GodotInput`, `Level`).
- `node exports/godot/package.mjs try-godot` writes the package. `node exports/godot/sync.mjs try-godot mannequin akai`
  copies it into `demo/` with the model it draws: Akai by default, `quaternius` for Hello's own. A model other than the
  Character's Skeleton's goes with its own Skeleton block (`demo/models/rig.json`), which `createPlayer` retargets to.
- Godot 4.7 mono needs the .NET 10 runtime. Godot finds it through `DOTNET_ROOT` (here `.tools/dotnet10`) or a
  system install. Without it the C# scripts fail to load and the scene shows only grey.
- `-- --autoplay` plays a scripted walk, turn, jump and two jabs.
- `-- --level=town` (park, studio) plays on an exported level in its look, as the app draws it.
- The Controls action (F1, View, the touch Top Button) shows the controls overlay over the blurred, paused play
  (`ControlsOverlay.cs`). `-- --controls` opens it as F1 does (`-- --pad` as the pad shows it); `-- --picture=<file.png>`
  saves a frame at 3 s and quits; `-- --controls-data=<file.json>` shows another project's
  (`node scripts/controls-data.mjs action-pack <file.json>`).

### Unity playtest

`node exports/unity/play.mjs [package] [scene]` plays a package on an exported level, Action Pack on the park by default,
as a Windows player built with IL2CPP (`data/exports/unity/playtest`), rebuilt when the runtime or the project changed.
Its window opens on Desktop 2 (`launch` in `record.mjs`, as every Unity window the scripts open); `--here` keeps it where it opens.
IL2CPP compiles ahead of time as a shipped game does; the editor's Mono compiles each code path on first use, a 25 to
110 ms stall the first time an action plays. `--editor` plays in the editor instead. The build needs Unity's Windows
IL2CPP module and the Visual Studio C++ build tools. `Playtest.cs` is `Demo.cs`'s loop on Unity's atoms: the Input System's keyboard,
mouse and pad (`UnityInput`), `UnityWorld`, `UnityPose`, `UnityCamera` and `Level`. Left drag turns the view. The
Controls action lists the controls for the device in hand, paused.
`-- --frames=<n>` logs when the Character was shown, each frame over 50 ms and the median of n frames, then quits (1
where the Character stopped). A Character whose package does not load or whose Body cannot be made stops with
`AyaCharacter.Error`, logged as an error; a GPU store that cannot be made leaves the cloth on Burst's CPU store,
logged too. `syncRuntime` (`record.mjs`) builds the store's GPU kernels with the runtime, so the two never differ.
A Character's pipelines are made while it waits hidden (`Pipelines.cs`, `AyaCharacter.Appear`): the graphics states
traced by `node exports/unity/states.mjs` are warmed from `Store/Resources/AyaStates/<graphics API>.bytes`, and each
cloth kernel is dispatched once as its store is made. `--frames` counts the states and kernels first made after it
showed; both are 0 when the warm-up is complete. `states.mjs` traces with a development player, since only those trace,
and keeps a hash of the shaders and settings it traced; `syncRuntime` warns while that hash is stale.
On this laptop's NVIDIA GPU, presentation stalls about 500 ms several times a minute: time frames on Intel
(`-force-device-index 1`).

### Controls overlay in any engine

Two plain answers, drawn the same in every engine:
- `player.picture(device, layout, room)` (`pictureOf` in `src/input/device-pictures.js`): a picture of the device in its own
  units (`size`). `shapes` are keys, mouse buttons and touch widgets as rects, each `lit` with its actions' `label` and
  `icon`; a pad is `image` (a Kenney picture by name) with `callouts` from each bound button (`from`) to its label (`to`,
  `side`, `glyph`), no two lines crossing. The keyboard is a TKL layout as data, the touch widgets where Play places them.
  A device that opens a wheel has it as a `wheel` ring (centre, radius, slots by angle, how). Given the `room` it is
  drawn in (`{ width, height, text }`, pixels and the least label size) it lays itself out to read there: the ring
  beside or below, a pad's callouts or a list of its buttons, a tall screen's touch layout. Draw it at the larger of
  the scale that fits and `least`, scrolling down when it must.
- `player.controls(device)` (`controlsOf`): `devices` with the one in hand first and `groups` of rows per action, each
  device's controls as glyph names (`key.F1`, `pad.dpad.right`, `touch.extra`); four keys read as a stick are one
  `axis` cluster (up, left, down, right).

While the overlay shows, call `player.input(dt, devices)` instead of `step`: play pauses and the Controls action still
closes it. A Babylon game draws the same data with Babylon GUI, or as SVG over its canvas as the app does
(`ControlsPicture.vue`, `backdrop-filter: blur()`).

The pad pictures and button glyphs in `src/input/prompts` are Kenney's Input Prompts 1.4.1 (www.kenney.nl), CC0 1.0,
unchanged (`License.txt`, `CREDITS.md` there). A package carries the ones its pad pictures draw in `prompts/`, credited
in its CREDITS.txt, and Godot loads them from there. The app's action icons are Lucide (ISC), so a package ships none
and the Godot demo shows the wheel's slots by name.

## A level's look (`scenes/`)

glTF carries a level's meshes, base colours and vertex colours. The rest of how the app draws it goes beside it as
`<level>.look.json`, written by `scenes.mjs` from the app's own data (`src/scenes/look.js`): background, exp2 fog, a
sky light from above, the sun with its shadows, exposure, and each material by name (colour, specular, alpha, world
grid, emissive, unlit, wireframe). The sun's direction is in canonical axes, crossed through `handedness.js`.
- Babylon: `src/engines/babylon/look.js` `applyLook`. The app's 3D Viewport draws with the same module, so the GLB in
  Babylon matches the app exactly.
- Godot: `addons/aya/Look.cs` `Look.Apply(scene, glb)` after `Level.Gltf`. Its shader (`look.gdshaderinc`) shades as
  Babylon's StandardMaterial: lit in sRGB with its clamp and fog, handed to Godot as linear light, the sun's share
  through `light()` so its shadow applies.
- Unity: `unity/Assets/Aya/Look.cs` after `Level.Gltf`, its shader (`Look.shader`, built-in pipeline) ported from
  `look.gdshaderinc`.
- `node exports/scenes/picture.mjs --shaded [levels]` draws the app, Babylon on the GLB and Godot on the GLB side by
  side (`data/exports/scenes/<level>.shaded.png`) and prints each engine's mean colour difference from the app over a
  grid of regions: a report, never a gate. Without `--shaded`, meshes are coloured flat by tag.
- Godot fogs a look's materials in its shader, by range as Babylon does, and anything else (a character) with depth fog
  on the same curve near the camera. Its background is a sky of one colour: a background colour came out at its linear
  value while fog was on.
- What differs: Godot's shadow maps filter softer and cascade differently; its wireframe lines alias at a distance;
  see-through water blends in linear light, Babylon's in sRGB.

## Native World queries (`godot/native`)

Godot's scene queries are the World's cost: each costs about 2 us, most of it Godot building its answer. From C#,
reading results, box shapes and tags doubles that. `native/` is a small GDExtension (C++, godot-cpp) that makes those
queries and reads. It answers a batch of queries with plain records: the collider, its flags (box, ground, tagged), a
ray's hit, and a box's transforms and size as Godot holds them. `NativeQueries.cs` calls it, and `GodotWorld.cs` is its
only caller. All geometry stays in C# doubles, so both paths place hits from the same floats.
- Build: `scons` in `godot/native` (Python's SCons and a C++ compiler; `GODOT_CPP=<godot-cpp checkout>`), for
  `target=template_debug` and `template_release`. The libraries go to `addons/aya/bin` (not in git).
- Without the library, or with `AYA_NATIVE=0`, GodotWorld makes the same queries in C#. A game needs no compiler.
- Both paths answer the 200 conformance queries as the reference and play the scenarios equivalently.
- The runtime asks the ground 25 to 250 times a frame, near the Character. As a character controller gathers its
  surroundings once a step, GodotWorld gathers the solids in a column 2 m either side of a point once while the scene
  holds still (until props are laid, which ends each update, or Godot steps). The ground at a point is then met among
  them: a box and a heightfield in doubles, and a mesh by one ray through the bounds of those over the point. Nothing is
  kept past that: the next step reads Godot's space afresh, and a shape's own bounds are read again once it changes.
- A hit met again for precision meets the same collider, passing over another touching it there. A heightfield's
  normal is its triangle's, taken on a cell's edge as the app's ground lookup takes it.

`node exports/equivalence/split.mjs` splits Godot's steady frame into the runtime, the World as the runtime asks it,
the atoms' own time in Godot, and the crossing between (values and `canonicalWorld`). The runtime's share holds the
scenario's per-frame digest, as Node's timing does. Means over each package's
scenarios, in ms/frame, before and after the gathering and an optimised addon (best of 3):

| Package | Frame | Runtime | World | Atoms | Crossing |
| --- | --- | --- | --- | --- | --- |
| Hello, before | 0.760 | 0.420 | 0.340 | 0.333 | 0.008 |
| Hello, after | 0.459 | 0.390 | 0.069 | 0.064 | 0.005 |
| Action Pack, before | 1.646 | 0.992 | 0.654 | 0.631 | 0.023 |
| Action Pack, after | 0.958 | 0.801 | 0.156 | 0.145 | 0.012 |
| Default, before | 3.298 | 1.802 | 1.495 | 1.455 | 0.041 |
| Default, after | 1.803 | 1.572 | 0.231 | 0.205 | 0.026 |
| Archer, before | 4.880 | 3.053 | 1.828 | 1.751 | 0.077 |
| Archer, after | 3.245 | 2.695 | 0.550 | 0.498 | 0.051 |

What is left of the World is mostly a mesh's rays, markup and overlap on the park's meshes, and the Archer's props.

## Axes

Godot's axes are Aya's canonical ones (glTF's: right-handed, +z ahead, +x the character's left). The game API speaks
left-handed view axes. Godot crosses with `handedness.js`'s own mirrors (`mirrorIntent`, `frameTo`,
`canonicalWorld`), which are their own inverses, so no other module flips.

Unity's axes are Babylon's: glTFast mirrors a glTF's x as Babylon's loader does. Unity hands the runtime its World and
camera as they are and mirrors only the pose's glTF bone turns, as glTFast mirrors a node's.

## Equivalence

- `node exports/equivalence/world.test.mjs`: each engine's World meets the contract on one level and answers 200
  seeded queries as the reference does. An engine that cannot run JS answers the batch and is compared on it alone.
- `node exports/equivalence/types.test.mjs`: Hello's datablocks, layer settings and method settings, parsed by zod, read
  into the generated C# records and written back, come back the same.
- `node exports/equivalence/equivalence.mjs [engines] [--packages=...] [--only=...]`: each package of `packages.js`
  (Hello, Action Pack, Default, the Archer) plays the scenarios that fit it on the reference World and on each engine
  (godot, unity: Unity's server is `Assets/Aya/Equivalence.cs` in an IL2CPP player run in batch mode).
  Besides the shared walks, jumps and park runs, each package has scenarios of its own in `scenarios.js`: Default's
  run-backs, running jump, leapt gap, wall and idle; Action Pack's wheel actions, sword and shield, and vault; the
  Archer's shot, aimed walk and stones. Root, heading, joint turns, events and state are compared per frame
  (`compare.js` TOLERANCE). Each run is timed in steady frames, as a game plays once loaded and warm
  (`scenario.js` `steady`): the Character readied, the scenario played once untimed, then played afresh and timed.
  Its prepare time and its first play's ms/frame (cold) are printed beside it. Each run's ms/frame, each package's mean
  and the wall time are printed and kept for `coverage.mjs`. The gate plays each package in Babylon.
- A package carries its project's scripts (`character.json` scripts), registered as the app registers them
  (`src/scripts/run.js`). For C#, `codegen/scripts.node.mjs` writes the packages' scripts as modules (`scripts.js`) the generator takes
  with the runtime, and `build.sh` stops listing any script it could not generate whole.
- Godot plays each scenario with the generated runtime on its own physics (`play`), so a run is compared on the whole
  path a game takes: Node-generated C#, the World atoms and Godot's space. All five match Node to 2e-16 m.
- `node exports/equivalence/scenes.test.mjs`: Aya's levels (park, studio, town) exported to GLB by `scenes/scenes.mjs`
  with Babylon's glTF serializer from the app's own `buildLevel`, cached by hash in `exports/scenes/`. Each node's extras
  keep its tags, whether the World collides with it, and a ground mesh's grid. Babylon loads the GLB into NullEngine (a
  grid back as a ground mesh); Godot loads the same file at run time (`Level.Gltf`): a static body of the mesh's
  triangles, met from both sides, or a HeightMapShape3D of a grid's heights, and an Area3D box over each mesh, the
  bounds markup and overlap read. 600 seeded queries a level are asked of the app's World, Babylon's on the GLB and
  Godot's on the GLB. A ray meets a heightfield as the app meets its ground meshes: stepped 5 cm across its heights,
  then halved (Godot's own heightfield ray missed one grazing a 0.5 m cell). `--no-godot`, the Babylon half, is in
  `npm test`.
- Scenarios with a `scene` (`park-ramp`, `park-stairs`, `park-ledge`, `park-barrier`, `park-hills`) play on that level's
  GLB in Babylon and Godot, against the app's World on the level as the app lays it. Godot is given the scenario in the
  request, so a new one needs no new generated runtime. `--only=name,...` plays some.
- Godot answers in one long-lived headless process (`godot/harness/EquivalenceServer.cs`, driven by
  `equivalence/godot.mjs`). It is rebuilt and restarted only when its C# changes, so a warm check takes under a second.
  Its .NET optimises a method once it has run 30 times (`DOTNET_TC_CallCountingDelayMs=0`). By default .NET first
  waits for 100 ms with no new code, which a long play never gives, so Hello's Godot times fell over the whole run.

## The reference World

`equivalence/level.js` answers the World for a level of boxes on flat ground exactly, as the app's World does. These
behaviours are deliberate decisions, so that engines are held to what the app runs:
- A sweep without a physics plugin is five rays: its centre's and four around it at the radius.
- A box stands on the ground, open below: its distance and normal ignore its bottom.
- Ground loses a tie with a box, and rays meet both from either side. The ground is a surface: met from below, a ray
  meets its top, facing up.
- Markup lists the ground, as a tagged node.

An engine's known divergence is listed on its atom in `atoms.js` (`known`, with a `matches` test and the `fix`). The
World test counts those apart, and fails on any other difference. None is open.
