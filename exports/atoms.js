// The atomic engine units: what each engine writes by hand, nothing else. Each has its contract and, per engine, the
// file that implements it, its status (done, partial, todo) and the test that proves it. Everything else is the shared
// runtime, run as it is (Node, Babylon) or generated (Godot). coverage.mjs prints this as a table.
export const ENGINES = ['node', 'babylon', 'godot', 'unity'];

const BABYLON = 'src/engines/babylon/index.js', LEVEL = 'exports/equivalence/level.js', CONFORMANCE = 'exports/equivalence/world.test.mjs';
const STORE = 'exports/store/equivalence.mjs', GODOT_WORLD = 'exports/godot/addons/aya/GodotWorld.cs';
const world = (name, contract) => [`world.${name}`, { contract, engines: { node: { file: LEVEL, status: 'done', test: CONFORMANCE },
  babylon: { file: BABYLON, status: 'done', test: CONFORMANCE }, godot: { file: GODOT_WORLD, status: 'done', test: CONFORMANCE } } }];

export const ATOMS = Object.fromEntries([
  world('ground', 'ground(x, z): the highest surface height over a point, or null (contracts.js World)'),
  world('surface', 'surface(x, z): that surface\'s height, id and tags'),
  world('ray', 'ray(from, dir, far): the nearest hit, its normal, tags, data, id and frame'),
  world('frame', 'frame(id): where a hit thing is now, { at, turn [w, x, y, z] }'),
  world('sweep', "sweep(radius, from, to): a sphere cast, its contact and normal (five rays: its centre's and four around it at the radius)"),
  world('markup', 'markup(at, radius): tagged things near a point, each at its nearest point with name, centre, size, yaw'),
  world('overlap', 'overlap(a, b, radius, things): how deep a capsule passes into solids, ground and resting items'),
  world('props', "props(laid): the props a Character lays this frame (shapes.js laidProps) in place of the last frame's, met by every query as solids of their shape's triangles, their bounds a box"),
  ['clock.elapsed', { contract: 'Clock elapsed(): real seconds the frame covers (contracts.js Clock)', engines: {
    node: { file: 'exports/equivalence/scenario.js', status: 'done', test: 'fixed dt' }, babylon: { file: BABYLON, status: 'done' }, godot: { status: 'todo' } } }],
  ['package.read', { contract: "a package's files by name (manifest.json, character.json, model.bin) as bytes", engines: {
    node: { file: 'exports/runtime/host.js', status: 'done', test: 'exports/equivalence/node.mjs' }, babylon: { file: 'src/motion/game/character.js', status: 'done', test: 'src/motion/game/game.test.mjs' }, godot: { status: 'todo' } } }],
  ['model.load', { contract: "a Character's glTF in the scene, its bones found by the Skeleton block's names", engines: {
    babylon: { file: BABYLON, status: 'done', test: 'src/engines/babylon/babylon.test.mjs' }, godot: { file: 'exports/godot/demo/Demo.cs', status: 'done', test: 'exports/godot/demo' } } }],
  ['pose.write', { contract: "each bone's local turn [x, y, z, w] (glTF's axes) and the hips' local place, written in bulk each frame", engines: {
    babylon: { file: BABYLON, status: 'done' }, godot: { file: 'exports/godot/addons/aya/GodotPose.cs', status: 'done', test: 'exports/godot/demo' } } }],
  ['props.draw', { contract: 'Frame props: shapes, model pieces and models placed in the scene each frame (contracts.js Prop)', engines: {
    babylon: { file: 'src/playground/props.js', status: 'done' }, godot: { status: 'todo' } } }],
  ['pieces.hide', { contract: "Frame hidden: the model's mesh pieces left undrawn", engines: {
    babylon: { file: BABYLON, status: 'done' }, godot: { status: 'todo' } } }],
  ['input.devices', { contract: 'each device read once a frame as { value(path), presses(path), repeats(path) } on Aya control paths (keyboard/KeyW, mouse/delta, gamepad/leftStick)', engines: {
    babylon: { file: 'src/input/web-devices.js', status: 'done', test: 'src/input/input.test.mjs' }, godot: { file: 'exports/godot/addons/aya/GodotInput.cs', status: 'done', test: 'exports/godot/demo' } } }],
  ['camera.place', { contract: 'the view placed at { eye, target, fov }, as followCamera and askedView answer it', engines: {
    babylon: { file: 'src/playground/camera.js', status: 'done' }, godot: { file: 'exports/godot/addons/aya/GodotCamera.cs', status: 'done', test: 'exports/godot/demo' } } }],
  ['camera.ray', { contract: "the player's view as a ray { from, dir } for Intent.camera, through the pointer when it is free", engines: {
    babylon: { file: 'src/input/intent.js', status: 'done' }, godot: { status: 'todo' } } }],
  ['screen.hud', { contract: 'Frame hud and prompts shown on the player\'s screen by label', engines: {
    babylon: { file: 'src/playground/HudReadouts.vue', status: 'done' }, godot: { status: 'todo' } } }],
  ...[['load', 'load(world): the store\'s arrays and plan made the device\'s (avbd/world.js gpu)'], ['touched', 'touched(view, from, to): a span the host wrote, sent before the next step'],
    ['step', 'step(world): the plan dispatched, positions read back a step later'], ['sync', 'sync(world): the whole store back in the host\'s arrays']].map(([name, contract]) => [`store.${name}`, { contract, engines: {
    node: { file: 'src/geometry/cloth/avbd/world.js', status: 'done', test: STORE }, babylon: { file: 'src/geometry/cloth/avbd/gpu.js', status: 'done' },
    godot: { file: 'exports/godot/addons/aya/store/RdStore.cs', status: 'done', test: STORE }, unity: { file: 'exports/unity/Assets/Aya/Store/ComputeStore.cs', status: 'done', test: STORE } } }]),
]);
