// node src/mocap/imports.test.mjs: videos grouped into takes by their names, else by when they were made and how long
// they run; each take's cameras in the rig's order, made Footage with the rig's camera ids
import assert from 'node:assert/strict';
import { nameOf, groupVideos, warningsOf, footageOf } from './imports.js';

const rig = [{ id: 'cam-a', label: 'Desk' }, { id: 'cam-b', label: 'Phone' }, { id: 'cam-c', label: 'Shelf' }];
assert.deepEqual(nameOf('20261209-155511-1.mp4'), { take: '20261209-155511', camera: 1 });
assert.equal(nameOf('20261209-155511.mp4'), null);
assert.deepEqual(nameOf('jump_phone.mov', rig), { take: 'jump', camera: 1 });
assert.deepEqual(nameOf('jump_2.mov', rig), { take: 'jump', camera: 2 });
assert.equal(nameOf('IMG_0412.MOV', rig), null);

const at = 1.7e12, videos = [
  { name: '20261209-155511-1.mp4', modified: at, duration: 77 },
  { name: 'jump_shelf.mp4', modified: at, duration: 9 },
  { name: '20261209-155511.mp4', modified: at, duration: 77.2 },
  { name: 'jump_desk.mp4', modified: at, duration: 9.1 },
  { name: 'IMG_0412.MOV', modified: at + 5e5, duration: 30 },
  { name: 'IMG_0413.MOV', modified: at + 5.1e5, duration: 30.5 },
  { name: 'lonely.mp4', modified: at + 9e5, duration: 12 },
];
const { groups, cameras } = groupVideos(videos, rig);
assert.deepEqual(groups.map((g) => [g.take, g.items, g.how]), [
  ['20261209-155511', [2, 0], 'named'], ['jump', [3, 1], 'named'], ['IMG_0412', [4, 5], 'guessed'], ['lonely', [6], 'guessed'],
]);
assert.deepEqual(cameras, [1, 2, 0, 0, null, null, null]);
assert.deepEqual(warningsOf({ items: [0, 4] }, videos, [0, 0, 0, 0, 0]), ['The videos run 77.0 s, 30.0 s', 'Two videos are the same camera']);

const files = videos.map((v) => v.name);
assert.deepEqual(footageOf(groups[0], files, cameras), { name: '20261209-155511', source: 'clip', video: '20261209-155511.mp4', camera: '', sides: [{ video: '20261209-155511-1.mp4', start: null, camera: '' }] });
assert.deepEqual(footageOf(groups[1], files, cameras, rig), { name: 'jump', source: 'clip', video: 'jump_desk.mp4', camera: 'cam-a', sides: [{ video: 'jump_shelf.mp4', start: null, camera: 'cam-c' }] });
assert.deepEqual(footageOf(groups[2], files, cameras, rig).sides, [{ video: 'IMG_0413.MOV', start: null, camera: '' }]);
console.log('imports: ok');
