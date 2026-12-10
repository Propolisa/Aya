// The action taxonomy: groups of types, each with the words that name it in a clip's metadata (matched on a clip's text
// lowercased, its camelCase and underscores split into words). Plain data: edit it, or pick a preset that merges types.
// Labels are multi-label: a clip can be a run, on stairs, crouched and Angry at once.
const STYLES = ['Aeroplane', 'Akimbo', 'Angry', 'ArmsAboveHead', 'ArmsBehindBack', 'ArmsBySide', 'ArmsFolded', 'Balance', 'BeatChest', 'BentForward', 'BentKnees', 'BigSteps', 'BouncyLeft', 'BouncyRight', 'Cat', 'Chicken', 'CrossOver', 'Crouched', 'CrowdAvoidance', 'Depressed', 'Dinosaur', 'DragLeftLeg', 'DragRightLeg', 'Drunk', 'DuckFoot', 'Elated', 'FairySteps', 'Flapping', 'FlickLegs', 'Followed', 'GracefulArms', 'HandsBetweenLegs', 'HandsInPockets', 'Heavyset', 'HighKnees', 'InTheDark', 'KarateChop', 'Kick', 'LawnMower', 'LeanBack', 'LeanLeft', 'LeanRight', 'LeftHop', 'LegsApart', 'LimpLeft', 'LimpRight', 'LookUp', 'Lunge', 'March', 'Monk', 'Morris', 'Neutral', 'Old', 'OnHeels', 'OnPhoneLeft', 'OnPhoneRight', 'OnToesBentForward', 'OnToesCrouched', 'PendulumHands', 'Penguin', 'PigeonToed', 'Proud', 'Punch', 'Quail', 'RaisedLeftArm', 'RaisedRightArm', 'RightHop', 'Roadrunner', 'Robot', 'Rocket', 'Rushed', 'ShieldedLeft', 'ShieldedRight', 'Skip', 'SlideFeet', 'SpinAntiClock', 'SpinClock', 'Star', 'StartStop', 'Stiff', 'Strutting', 'Superman', 'Swat', 'Sweep', 'Swimming', 'SwingArmsRound', 'SwingShoulders', 'Teapot', 'Tiptoe', 'TogetherStep', 'TwoFootJump', 'Waving', 'WalkingStickLeft', 'WalkingStickRight', 'WhirlArms', 'WideLegs', 'WiggleHips', 'WildArms', 'WildLegs', 'Zombie'];

export const GROUPS = ['locomotion', 'terrain', 'traversal', 'posture', 'interaction', 'style'];
const type = (group, id, name, words = null, parent = null) => ({ id, name, group, words, parent });
export const TAXONOMY = {
  id: 'aya-actions',
  types: [
    type('locomotion', 'idle', 'Idle', String.raw`\b(idle|stand|standing|stands|sway|look|waits?|idling)\b`),
    type('locomotion', 'walk', 'Walk', String.raw`\b(walk|walks|walking|strolls?|blade|gait|levelground)\b`),
    type('locomotion', 'jog', 'Jog', String.raw`\b(jog|jogs|jogging|trot)\b`),
    type('locomotion', 'run', 'Run', String.raw`\b(run|runs|running|runner|runstyle)\b`),
    type('locomotion', 'sprint', 'Sprint', String.raw`\b(sprint|sprints|sprinting|dash|dashes)\b`),
    type('locomotion', 'crouch-walk', 'Crouch Walk', String.raw`\b(crouch(ed|ing)? (walk|walks|run|moves?)|crawl\w*)\b`),
    type('locomotion', 'sneak', 'Sneak', String.raw`\b(sneak\w*|tiptoe\w*|creep\w*|stealth\w*)\b`),
    type('locomotion', 'backward', 'Backward', String.raw`\b(backwards?|back ?pedal\w*)\b`),
    type('locomotion', 'strafe', 'Strafe', String.raw`\b(strafe\w*|sidesteps?|side ?steps?|sideways)\b`),
    type('locomotion', 'turn', 'Turn', String.raw`\b(turns?|turning|pivots?|spin\w*)\b`),
    type('locomotion', 'start-stop', 'Start or Stop', String.raw`\b(start ?stop|stopstart|starts?|stops?|stand to (walk|run)|(walk|run) to stand)\b`),
    type('terrain', 'stairs', 'Stairs', String.raw`\bstairs?\b`),
    type('terrain', 'stairs-up', 'Stairs Up', String.raw`\b(stairs? (up|ascent|ascend\w*)|(up|ascends?|climbs?) (the )?stairs?)\b`, 'stairs'),
    type('terrain', 'stairs-down', 'Stairs Down', String.raw`\b(stairs? (down|descent|descend\w*)|(down|descends?) (the )?stairs?)\b`, 'stairs'),
    type('terrain', 'slope', 'Slope', String.raw`\b(slopes?|ramps?|hills?|incline)\b`),
    type('terrain', 'slope-up', 'Slope Up', String.raw`\b((up|ascend\w*) (a |the )?(steep )?(hill|slope|ramp)|(hill|slope|ramp) (up|ascent))\b`, 'slope'),
    type('terrain', 'slope-down', 'Slope Down', String.raw`\b((down|descend\w*) (a |the )?(steep )?(hill|slope|ramp)|(hill|slope|ramp) (down|descent))\b`, 'slope'),
    type('terrain', 'step-up', 'Step Up', String.raw`\b(step(s|ping)? (up|onto)|onto|crates?)\b`),
    type('terrain', 'step-down', 'Step Down', String.raw`\b(step(s|ping)? (down|off))\b`),
    type('traversal', 'vault', 'Vault', String.raw`\b(vaults?|vaulting|kong)\b`),
    type('traversal', 'mantle', 'Mantle', String.raw`\b(mantle\w*|climbs? (up )?onto|pulls? (themselves|himself|herself) up|platform|ledge)\b`),
    type('traversal', 'climb', 'Climb', String.raw`\b(climb\w*|ladder|wallclimb|scal(e|es|ing))\b`),
    type('traversal', 'drop', 'Drop', String.raw`\b(drops?|dropping|climb down|jumps? (down|off))\b`),
    type('traversal', 'jump', 'Jump', String.raw`\b(jumps?|jumping|hops?|hopping|leaps?|leaping|skip|skips|skipping|bounds?|runjump|landing|dj|dj ?asym)\b`),
    type('traversal', 'gap-jump', 'Gap Jump', String.raw`\b(gap|precision jump|long jump|jumps? (across|over)|broad jump)\b`),
    type('traversal', 'wall-run', 'Wall Run', String.raw`\b(wall ?runs?|wall ?running|tic ?tac)\b`),
    type('traversal', 'flip', 'Flip', String.raw`\b(flips?|flipping|somersault\w*|backflip\w*|frontflip\w*|cartwheel\w*|handspring\w*)\b`),
    type('traversal', 'roll', 'Roll', String.raw`\b(rolls?|rolling)\b`),
    type('traversal', 'slide', 'Slide', String.raw`\b(slides?|sliding)\b`),
    type('traversal', 'balance', 'Balance', String.raw`\b(balanc\w*|beam|tightrope|pole)\b`),
    type('posture', 'crouched', 'Crouched', String.raw`\b(crouch\w*|squat\w*|kneel\w*)\b`),
    type('posture', 'ducking', 'Ducking', String.raw`\b(duck|ducks|ducking|ducked|dodg\w*)\b`),
    type('posture', 'prone', 'Prone', String.raw`\b(prone|lie|lies|lying|crawl\w*|floor)\b`),
    type('interaction', 'reach', 'Reach', String.raw`\b(reach\w*|grab\w*)\b`),
    type('interaction', 'pick', 'Pick Up', String.raw`\b(pick\w* up|picks?|lift\w*)\b`),
    type('interaction', 'carry', 'Carry', String.raw`\b(carr(y|ies|ying)|box)\b`),
    type('interaction', 'put', 'Put Down', String.raw`\b(put\w* down|puts?|place\w*|set\w* down)\b`),
    type('interaction', 'sit', 'Sit', String.raw`\b(sit|sits|sitting|seated|chair|sts)\b`),
    type('interaction', 'stand-up', 'Stand Up', String.raw`\b(stands? up|get\w* up|rises?|sts)\b`),
    type('interaction', 'touch', 'Touch', String.raw`\b(touch\w*|tap\w*|wav(e|es|ing)|point\w*|high ?five)\b`),
    type('interaction', 'push', 'Push', String.raw`\b(push\w*|shov\w*|pull\w*)\b`),
    ...STYLES.map((s) => type('style', `style:${s}`, s.replace(/([a-z])([A-Z])/g, '$1 $2'))),
  ],
};

// presets: which types show and which merge into another, for a coarser view
export const PRESETS = {
  full: { name: 'Full', merge: {}, groups: GROUPS },
  actions: { name: 'Actions (no styles)', merge: {}, groups: GROUPS.filter((g) => g !== 'style') },
  game: { name: 'Game States', groups: ['locomotion', 'traversal', 'posture', 'interaction'],
    merge: { jog: 'run', sprint: 'run', sneak: 'crouch-walk', 'gap-jump': 'jump', 'wall-run': 'climb', ducking: 'crouched', 'start-stop': 'walk', pick: 'carry', put: 'carry', 'stand-up': 'sit' } },
};

const byId = new Map();
export function typeOf(id, taxonomy = TAXONOMY) {
  if (taxonomy === TAXONOMY) { if (!byId.size) TAXONOMY.types.forEach((t) => byId.set(t.id, t)); return byId.get(id) ?? null; }
  return taxonomy.types.find((t) => t.id === id) ?? null;
}
// a type as a preset shows it: its merged id, or null when its group is hidden
export function shown(id, preset = PRESETS.full, taxonomy = TAXONOMY) {
  const t = typeOf(preset.merge[id] ?? id, taxonomy);
  return t && preset.groups.includes(t.group) ? t.id : null;
}
// the clip text the words match: camelCase and separators split, lowercase
export const words = (text) => ` ${String(text ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-./,;:()]+/g, ' ').replace(/\s+/g, ' ').toLowerCase()} `;
export const parentOf = (id, taxonomy = TAXONOMY) => typeOf(id, taxonomy)?.parent ?? null;
