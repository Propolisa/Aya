// The interface's chirps, as a console's: a few short tones made on the spot (no recordings), quiet, and off or softer
// by Preferences > Interface > Sounds. A browser lets sound start only after a click or key, so the first chirps after
// a page opens by pad alone may be silent.
import { prefs } from './preferences/preferences.js';

// each chirp's notes: [Hz, s]
const CHIRPS = {
  move: [[1568, 0.025]],
  select: [[988, 0.04], [1480, 0.06]],
  back: [[784, 0.04], [523, 0.06]],
  open: [[659, 0.04], [988, 0.04], [1319, 0.07]],
  close: [[988, 0.04], [659, 0.06]],
};
// (LOUD: the gain at volume 1, kept low; EDGE: s each note eases in and out over)
const LOUD = 0.12, EDGE = 0.008;
let audio = null;
export function chirp(name) {
  if (!prefs.sounds || !prefs.volume || !globalThis.AudioContext) return;
  audio ??= new AudioContext();
  if (audio.state === 'suspended') audio.resume().catch(() => {});
  let at = audio.currentTime;
  for (const [hz, s] of CHIRPS[name] ?? []) {
    const tone = audio.createOscillator(), gain = audio.createGain();
    tone.type = 'triangle'; tone.frequency.value = hz;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(LOUD * prefs.volume, at + EDGE);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + s);
    tone.connect(gain).connect(audio.destination);
    tone.start(at); tone.stop(at + s + EDGE);
    at += s * 0.8;
  }
}
