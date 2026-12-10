// What a layer sees, as node overlay shapes (viewport/node-overlays.js), given only while it is looked at (f.seeing)

// an aim: its target, and the line to it from the bone it aims
export function seeAim(f, from, to, role = 'target') {
  if (!f.seeing) return;
  f.see({ kind: 'line', at: Array.from(from), to: Array.from(to), role });
  f.see({ kind: 'points', at: Array.from(to), role });
}
