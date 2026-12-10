// What a 3D Viewport area shows: Play, the scene the Characters play in, one area at a time; or Clip, the Clip editor's
// Clip (else the Library's asset) on a copy of the Character in a stage and runtime of its own (clips/clip-view.js).
import { areaSetting } from '@/ui/screen/screen.js';

export const SHOWS = { play: 'Play', clip: 'Clip' };
export const showsIn = (area) => (area ? areaSetting(area, 'shows', 'play') : 'play');
