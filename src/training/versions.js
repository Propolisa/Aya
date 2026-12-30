// Each training stage's declared version (as Unity's ScriptedImporter versions and Unreal's derived-data GUIDs): bumped
// on purpose when the stage's output meaningfully changes, with a one-line reason and a level. Cache keys use these,
// never a hash of source code, so a refactor rebuilds nothing; the golden test (src/training/pipeline/stages.test.mjs) fails
// when a stage's output changes and its version did not.
//   required: results of an older version cannot be read; recommended: their quality changed; silent: no notice
// An entry with `sets` changes only those clip sets (a retarget fix for one source): the others keep their results.
export const STAGES = {
  compile: [{ version: 1, level: 'required', reason: 'each clip parsed and retargeted onto 100STYLE\'s skeleton at 30 fps, stored as Float32 frames' },
    { version: 2, level: 'recommended', sets: ['bath'], reason: 'the Bath runners\' toes ride their feet: their made-up toe tips flipped twice a stride' },
    { version: 3, level: 'recommended', sets: ['bath'], reason: 'the Bath runners\' collars twist with the neck, not their shoulder joints, whose twist axis ran along them and twisted them 90 degrees' },
    { version: 4, level: 'recommended', sets: ['dijon', 'dorn'], reason: 'the Dijon and Dorn runners\' toes ride their feet and their collars twist with the neck, as the Bath runners\' do' },
    { version: 5, level: 'recommended', sets: ['dijon', 'bath', 'dorn', 'generated', 'parkour', 'parc'], reason: 'clips carry how much each joint is real data (waves/weights.js): the runners\' made-up toes, Parkour\'s hinged ankles and the generated set count less; PARC\'s measured ankles count' },
    { version: 6, level: 'recommended', sets: ['dijon', 'bath'], reason: 'the belt runners travel as their planted feet stand: the belt\'s set speed left each run\'s planted foot sliding 0.2 to 0.3 m/s, so their strides read too few frames on the ground' },
    { version: 7, level: 'recommended', reason: 'each set\'s people stand as Aya stands: sets mark the neck and skull at different spots, so running and swimming came with the head bent back by 8 to 26 degrees' },
    { version: 8, level: 'recommended', sets: ['cmu', 'accad'], reason: 'CMU\'s and ACCAD\'s people carry their shoulders as Aya does: their markers put the shoulder joint level with the collar or 24 degrees under it' }],
  quality: [{ version: 1, level: 'recommended', reason: 'source checks (src/checks/clips.js): a transient at a clip\'s start or end trimmed with a margin, short pops repaired' },
    { version: 2, level: 'silent', reason: 'a covariance check (poses far from the corpus) and the worst reading and sparkline join the report; what training keeps is unchanged' },
    { version: 3, level: 'recommended', reason: 'repaired and flagged frames are kept with their joints counting less as real data' },
    { version: 4, level: 'recommended', reason: 'a planted foot drifting along the travel (a belt run put back over ground at the wrong speed) is flagged, its toes counting less' }],
  rotations: [{ version: 1, level: 'required', reason: 'each clip\'s bone rotations summed for the corpus mean' },
    { version: 2, level: 'recommended', reason: 'a body lying down (its spine tilted past 35 to 65 degrees) faces along its length the way its front faces, as swimmers and crawlers go, not by the hips\' rolling axis' }],
  analyse: [{ version: 1, level: 'required', reason: 'windows, harmonic fits, cycles and events per clip against the corpus mean' },
    { version: 2, level: 'silent', reason: 'faster autocorrelation and fit residual: the same cycles and events, values equal to rounding' },
    { version: 3, level: 'recommended', sets: ['dijon', 'bath', 'dorn', 'generated', 'parkour', 'parc'], reason: 'the harmonic fits weigh each joint by how much it was measured each frame; cycles and events keep their joint weights' },
    { version: 4, level: 'recommended', reason: 'a still stand (no travel, no move for a window) is held as a cycle of the longest period, as an idle loop, and a rise keeps how long a hand bore on its top' },
    { version: 5, level: 'recommended', reason: 'a body lying down (its spine tilted past 35 to 65 degrees) faces along its length the way its front faces, as swimmers and crawlers go, not by the hips\' rolling axis; a bone turning through half a turn goes on smoothly in its track rather than jump' },
    { version: 6, level: 'recommended', sets: ['swim'], reason: 'swimming that repeats no stroke (turns, lunges, reaches) is cut in pieces played as recorded, each eased round into the frames before it, so every clean stretch plays; strokes were kept only where they repeated or closed' },
    { version: 7, level: 'recommended', reason: 'a take under 2 s, too short for the other scans, is read whole: CMU\'s runs, a stride and a half long, give their cycles' },
    { version: 8, level: 'recommended', reason: 'a take under 4.5 s is read for a walk\'s strides too: a walk across a lab in three seconds gave none, so the plain gait hung on the few people who walked on and on' },
    { version: 9, level: 'recommended', reason: 'a planted foot may move the faster the body does: at a run its rolling was read as flight, up to a third of a second a step, and the gait floated' }],
  taxonomy: [{ version: 1, level: 'required', reason: 'gait, posture, rotation, hands, footfall and flight detectors over the compiled frames' }],
  obstacles: [{ version: 1, level: 'required', reason: 'contacts, load bearing, obstacles, warp targets, moves and quality inferred from each clip (obstacles/infer.js), the terrain boxes a dataset ships in their place' },
    { version: 2, level: 'recommended', reason: 'moves carry how sure they are and whether a rule may pick them; a landing roll names the limb it took off from' },
    { version: 3, level: 'recommended', reason: 'a hand bears weight as any contact does where no foot is under the body, and feet stand wide as one support: vaults and climbs that were missed are found, and hangs read into jumps and stretches are not' }],
  fit: [{ version: 1, level: 'required', reason: 'canonical phase, significant terms, map, actions, sequences, prior and slope' },
    { version: 2, level: 'recommended', reason: 'every fit weighs each joint by how much it was measured: a partial set no longer bends the map or the actions toward rest' }],
  export: [{ version: 1, level: 'required', reason: 'the low, medium and high exports, quantised within the tolerance' },
    { version: 2, level: 'recommended', reason: 'low and medium pick the same actions every run: ties broken by clip and time, not by which clip finished first' },
    { version: 3, level: 'recommended', reason: 'low and medium keep a picked move\'s mirrored twin (PARC\'s flipped takes), so which side plays is not left to tie order' },
    { version: 4, level: 'recommended', reason: 'gait parts and actions keep their joint weights where their clips measured less than all' },
    { version: 5, level: 'recommended', reason: 'a climb may begin as its run-up leaps for the wall, the hips up to 0.25 m over standing: PARC\'s 2.1 m climb, lifted onto its terrain, plays again' },
    { version: 6, level: 'recommended', reason: 'a set\'s gait cycles may be pinned to a kept file (src/training/pipeline/pins.json): the runners\' come from the live export of 2026-11-23' },
    { version: 7, level: 'recommended', reason: 'the hangs and climb-ups the obstacle labels name are moves, cut at the grab so they chain: a hang the jump to the edge, a climb-up from the hang to standing on the top' },
    { version: 8, level: 'recommended', reason: 'climb-ups start once the hands are settled on the top, and an export may be pinned whole (pins.json), a training adding only the moves of the kinds it trains: the live export with rolls, hangs and climb-ups' },
    { version: 9, level: 'recommended', reason: 'a climb-up starts where its hang ends, at the grab, so the pull-up plays whole and its hands stay on the top' },
    { version: 10, level: 'recommended', reason: 'a rise with the hands on its top is a mantle, spread among the mantles and playable leaning onto its hands as a vault swings; a pinned export takes the moves this training makes of the kinds it trains as the model names them (mantles and steps too) and, with `stands`, its still stands (from idle takes only)' },
    { version: 11, level: 'recommended', reason: 'the gait takes CMU\'s picked runs, and the kept export this training\'s runs of the styles its pin names' }],
  model: [{ version: 1, level: 'required', reason: 'a pipeline\'s model built from the medium export by its build stages' },
    { version: 2, level: 'silent', reason: 'the ground stage\'s settings it keeps gain clear (a step lands off a seat\'s front); the motion is unchanged' },
    { version: 3, level: 'silent', reason: 'each source clip keeps its clip set, so a game package knows what it must credit; the motion is unchanged' },
    { version: 4, level: 'silent', reason: 'the falls setting of the warp (drops deeper than recorded fall at g) joins the pipeline a model keeps; its moves are unchanged' },
    { version: 5, level: 'silent', reason: 'it keeps the settings of the new select stage (which move plays: scorers, filters, tie-break); the motion is unchanged' },
    { version: 6, level: 'silent', reason: 'it keeps the obstacle labels of its moves (quality, load-bearing contacts, contact states) for move selection; the motion is unchanged' },
    { version: 7, level: 'recommended', reason: 'a move\'s joints its clip did not measure are filled from the moves that did, not played at rest; the map weighs cycles by their joint weights' },
    { version: 8, level: 'silent', reason: 'the transition\'s exit setting (a landed move\'s recovery gives way to the held stick) joins the pipeline a model keeps; its moves are unchanged' },
    { version: 9, level: 'silent', reason: 'the warp\'s carry setting (a running flight holds its take-off speed, its landing rolls on) joins the pipeline a model keeps; its moves are unchanged' },
    { version: 10, level: 'silent', reason: 'the travel method\'s responsiveness setting (starts, stops and turns from heavy to arcade) joins the pipeline a model keeps; its moves are unchanged' },
    { version: 11, level: 'silent', reason: 'the travel method\'s starts setting (travel from standing, or jump to a walk) joins the pipeline a model keeps; its moves are unchanged' },
    { version: 12, level: 'silent', reason: 'the select stage keeps its new room filter (a leap is no step) in the pipeline a model keeps; its moves are unchanged' },
    { version: 13, level: 'recommended', reason: 'training builds its model with the preset Default pipeline, as a Default that follows the preset does, not an empty one (the covariance field, cleaned moves and the rest of its build settings)' },
    { version: 14, level: 'recommended', reason: 'a rise is a mantle only when a hand bore on the top; one without is a step, however high' },
    { version: 15, level: 'silent', reason: 'the select stage keeps its new flight filter (a jump whose legs run through the air) in the pipeline a model keeps; its moves are unchanged' },
    { version: 16, level: 'silent', reason: 'the ground stage drops its lead setting (the floor reads ahead by its own ease in the gait); its moves are unchanged' },
    { version: 17, level: 'recommended', reason: 'a jump whose foot stays planted in its flight is a traverse, not a jump (stairs and obstacles climbed on the way), so jump rules no longer pick it' },
    { version: 18, level: 'silent', reason: 'the synthesis stage it keeps gains the idle Clip (aya/idle plays standing); its moves are unchanged' },
    { version: 19, level: 'silent', reason: 'the travel method\'s traction setting (a stroke\'s travel scaled to meet a faster ask, for bodies the water carries) joins the pipeline a model keeps; its moves are unchanged' },
    { version: 20, level: 'recommended', reason: 'the Default gait takes its arms from other sets than the treadmill runs, one cycle of a take for each pace, each with its mirrored twin: the arms swing further, lower and alike' },
    { version: 21, level: 'recommended', reason: 'the hips keep their first harmonics ahead, across and up, so the body brakes, drives on and shifts over its feet in every stride; every performer has one say in the whole gait, and those whose fastest run is a little slower play up to it, and HOLD\'s man, whose hips hardly rise, leaves a run to the others' },
    { version: 22, level: 'recommended', reason: 'toes a set has no markers for (the Dijon, Bath and Dorn runners), or held further than toes bend, rest straight and count for nothing: a sprint ran with its toes curled under' }],
};
export const LEVELS = ['silent', 'recommended', 'required'];
export const versionOf = (stage, set) => Math.max(...STAGES[stage].filter((h) => !set || !h.sets || h.sets.includes(set)).map((h) => h.version));
export const versions = () => Object.fromEntries(Object.keys(STAGES).map((s) => [s, versionOf(s)]));

// what changed since results were built with `built` ({ stage: version }): per stage the versions since, their reasons
// and the strongest level; empty when current
export function driftOf(built = {}) {
  return Object.entries(STAGES).flatMap(([stage, history]) => {
    const since = history.filter((h) => h.version > (built[stage] ?? 0));
    if (!since.length) return [];
    const level = LEVELS[Math.max(...since.map((h) => LEVELS.indexOf(h.level)))];
    return [{ stage, from: built[stage] ?? null, to: versionOf(stage), level, reasons: since.map((h) => h.reason) }];
  });
}
export const blocking = (drift) => drift.some((d) => d.level === 'required');
// what changed since an export was trained, from its run record (<export>.run.json), and roughly how long its rebuild takes
export function driftReport(out, record) {
  if (!record) return { export: out, trained: false, drift: [], blocking: false };
  const changed = driftOf(record.versions), first = changed[0]?.stage, stages = Object.keys(record.timings ?? {});
  const estimate = first ? stages.slice(stages.indexOf(first)).reduce((a, s) => a + (record.cost?.[s] ?? record.timings[s] ?? 0), 0) : 0;
  return { export: out, trained: true, drift: changed, blocking: blocking(changed), estimate };
}
