// Shorthands: short words for the commands written most, each plain data naming the command it becomes. Its values are
// checked as that command's input: `to` the command, `positional` the fields its values fill in order, `under` the field
// its named values go in, `fixed` values it always sends. A project or Skillset adds its own with defineShorthand.
export const shorthands = new Map();

/** @param {string} name @param {{ to: string, describe?: string, positional?: string[], under?: string, fixed?: object }} s */
export const defineShorthand = (name, s) => (shorthands.set(name, { name, positional: [], fixed: {}, ...s }), name);

defineShorthand('reset', { to: 'character.reset', describe: "Every playing Character back at the world's start, afresh" });
defineShorthand('fps', { to: 'time.fps_set', positional: ['fps'], describe: 'Frames a second at most (0 uncapped, adaptive)' });
defineShorthand('open', { to: 'recording.open', positional: ['recording'], describe: 'Open a Recording in the Timeline' });
defineShorthand('play', { to: 'screen.animation_play', fixed: { play: true }, describe: 'Play' });
defineShorthand('pause', { to: 'screen.animation_play', fixed: { play: false }, describe: 'Pause' });
defineShorthand('step', { to: 'screen.frame_offset', positional: ['delta'], describe: 'Move the playhead by frames' });
defineShorthand('sync', { to: 'time.sync_set', positional: ['sync', 'rate'], describe: 'Play real time, or every frame a fixed step however long it takes' });
defineShorthand('record', { to: 'timeline.record', fixed: { on: true }, describe: 'Start recording what plays (video=true films it too)' });
defineShorthand('stop', { to: 'timeline.record', fixed: { on: false }, describe: 'Stop recording and keep the take: a Recording and its video' });
defineShorthand('render', { to: 'timeline.render_frame', positional: ['frames'], describe: 'Step the Timeline and read the frame it draws' });
defineShorthand('lock', { to: 'view3d.view_lock', under: 'view', positional: ['around', 'tilt', 'distance'], describe: 'Lock the view to the Character, placed around it' });
defineShorthand('set', { to: 'data.set', positional: ['path', 'value'], describe: 'Set a property by its data path' });
defineShorthand('get', { to: 'data.get', positional: ['path'], describe: 'Read a value by its data path' });
defineShorthand('workspace', { to: 'screen.workspace_set', positional: ['workspace'], describe: 'Show a workspace' });
defineShorthand('save', { to: 'wm.save_mainfile', describe: 'Save the project' });
