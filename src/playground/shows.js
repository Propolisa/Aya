// What a 3D Viewport area shows: Play, the scene the Characters play in, one area at a time; or Clip, the Clip editor's
// Clip (else the Library's asset) on a copy of the Character in a stage and runtime of its own (clips/clip-view.js); or
// Lab, the Cloth Lab's active scene on a stage of its own (geometry/lab-view.js); or Mocap, only what the capture
// streams, on that copy standing or playing the Clip (`live`, mocap/live-view.js).
import { areaSetting } from '@/ui/screen/screen.js';

export const SHOWS = { play: 'Play', clip: 'Clip', mocap: 'Mocap', lab: 'Lab' };
export const showsIn = (area) => (area ? areaSetting(area, 'shows', 'play') : 'play');
