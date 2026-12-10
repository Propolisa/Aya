// The pure parts of reporting a moment of play: the range it opens on, the quick tags and the text they make.

// the last `seconds` of the history kept, from lo to head (s)
export const lastSeconds = (head, lo, seconds = 10) => ({ from: Math.max(lo, head - seconds), to: head });

// the quick tags, each on a face button or the D-pad of a pad and a number key with Alt on the keyboard
export const TAGS = [
  { id: 'glitch', label: 'Glitch', describe: 'Something looks broken: a pop, a twist, a foot through the floor', pad: 'buttonWest', key: 'ONE' },
  { id: 'feel', label: 'Feel', describe: 'It works but feels wrong: sluggish, floaty, too strong', pad: 'buttonNorth', key: 'TWO' },
  { id: 'stuck', label: 'Stuck', describe: 'The character got stuck or would not do what was asked', pad: 'dpadUp', key: 'THREE' },
  { id: 'camera', label: 'Camera', describe: 'The camera got in the way or moved badly', pad: 'dpadDown', key: 'FOUR' },
];
export const toggled = (tags, id) => (tags.includes(id) ? tags.filter((t) => t !== id) : [...tags, id]);
// the report as one text: its tags first, as #glitch #feel, then what was written
export const reportText = (tags, text) => [TAGS.filter((t) => tags.includes(t.id)).map((t) => `#${t.id}`).join(' '), text.trim()].filter(Boolean).join(' ');
