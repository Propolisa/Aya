// Videos imported as takes, as plain data: each read by its name for its take and camera, grouped into takes with
// their cameras in the rig's order, and each group made Footage for the one pipeline (takes.js).
// The naming:
//   <take>.<ext>           a take's main camera
//   <take>-<n>.<ext>       its camera n beside the main one (1 to 99), as Aya names a take's videos
//   <take>_<camera>.<ext>  its camera by the rig's label, id or index (0 the main one)
// Videos named otherwise are grouped by when they were made and how long they run, in the order given.
export const NAMING = ['<take>.<ext>: the main camera', '<take>-<n>.<ext>: camera n beside it', "<take>_<camera>.<ext>: a camera by the rig's label, id or index"];
// (s apart two loose videos' files were made, and their lengths, to be one take's)
export const NEAR = 30, SAME_LENGTH = 2;

const stem = (name) => name.replace(/\.\w+$/, '');
// a camera's index in the rig ({ id, label } each, the main one first) by its label, id or index; -1 for none
function cameraIndex(token, cameras) {
  if (/^\d{1,2}$/.test(token)) return !cameras.length || +token < cameras.length ? +token : -1;
  const t = token.toLowerCase();
  return cameras.findIndex((c) => c.id.toLowerCase() === t || c.label?.toLowerCase() === t);
}
// a video's take and camera index by its name, or null where its name says neither
export function nameOf(name, cameras = []) {
  const s = stem(name), side = /^(.+)-(\d{1,2})$/.exec(s), named = /^(.+)_([^_]+)$/.exec(s);
  if (side) return { take: side[1], camera: +side[2] };
  const k = named ? cameraIndex(named[2], cameras) : -1;
  return k >= 0 ? { take: named[1], camera: k } : null;
}

// Videos ([{ name, modified: ms, duration: s }]) grouped into takes for regroup.js: [{ take, items: their indices, in
// the rig's order where named, how: 'named' or 'guessed' }], with each video's camera index in the rig by its name, or
// null
export function groupVideos(videos, cameras = []) {
  const takes = new Map(), loose = [], named = videos.map((v) => nameOf(v.name, cameras));
  videos.forEach((v, i) => { const take = named[i]?.take ?? stem(v.name); (takes.get(take) ?? takes.set(take, []).get(take)).push(i); });
  const groups = [];
  for (const [take, items] of takes) {
    // (a plain name is a take's main camera where others share its take, else loose)
    if (items.length === 1 && !named[items[0]]) { loose.push(items[0]); continue; }
    groups.push({ take, items, how: 'named' });
  }
  const camera = named.map((n, i) => n?.camera ?? (groups.some((g) => g.items.includes(i)) ? 0 : null));
  for (const g of groups) g.items.sort((a, b) => camera[a] - camera[b]);
  return { groups: [...groups, ...guessed(loose, videos)], cameras: camera };
}
// loose videos grouped where they were made close together and run about as long
function guessed(loose, videos) {
  const groups = [];
  for (const i of loose) {
    const v = videos[i], near = groups.find((g) => g.items.every((j) => close(videos[j], v)));
    if (near) near.items.push(i); else groups.push({ take: stem(v.name), items: [i], how: 'guessed' });
  }
  return groups;
}
const close = (a, b) => Math.abs(a.modified - b.modified) <= NEAR * 1000 && Math.abs(a.duration - b.duration) <= SAME_LENGTH;

// what looks wrong with a group (`cameras`: each video's camera index, or null): lengths that disagree, a camera twice
export function warningsOf(group, videos, cameras) {
  const lengths = group.items.map((i) => videos[i].duration), known = group.items.map((i) => cameras[i]).filter((c) => c !== null);
  return [
    ...(Math.max(...lengths) - Math.min(...lengths) > SAME_LENGTH ? [`The videos run ${lengths.map((d) => `${d.toFixed(1)} s`).join(', ')}`] : []),
    ...(new Set(known).size < known.length ? ['Two videos are the same camera'] : []),
  ];
}

// a group as Footage: its videos (`files`, by index) in its order, the main one first, each with its camera's id in
// the rig (`rig`: [{ id }]) where its name says it (`cameras`), and its start unknown, found as it is read
export function footageOf(group, files, cameras, rig = []) {
  const idOf = (i) => rig[cameras[i]]?.id ?? '', [main, ...sides] = group.items;
  return { name: group.take, source: 'clip', video: files[main], camera: idOf(main), sides: sides.map((i) => ({ video: files[i], start: null, camera: idOf(i) })) };
}
