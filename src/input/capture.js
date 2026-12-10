// The next control pressed on a kind of device, as its path, for rebinding: a key, or a mouse button other than the left
// over the button that asked, through the interface's modal handlers; a gamepad's button or stick, as the pads' reader
// hears it. Esc, or a click elsewhere, cancels (null). Returns a function that stops listening.
import { addModal } from '@/ui/input/events.js';
import { MOUSE } from './controls.js';
import { padListeners } from './devices.js';

export function captureControl(device, from, done) {
  const heard = (control, down) => { if (down) finish(`gamepad/${control}`); };
  const finish = (path) => { padListeners.delete(heard); stop(); done(path); };
  const stop = addModal({ hints: [{ keys: device === 'gamepad' ? 'Any button' : 'Any key', label: 'Bind' }, { keys: 'Esc', label: 'Cancel' }], handle: (event) => {
    if (event.value !== 'PRESS') return false;
    if (event.type === 'ESC') { finish(null); return true; }
    const native = event.native, mouse = native?.button !== undefined && native.type.startsWith('pointer');
    if (mouse && (native.button === MOUSE.left || !from.contains(native.target))) { finish(null); return false; }
    if (device === 'keyboard') finish(mouse ? `mouse/${Object.keys(MOUSE).find((k) => MOUSE[k] === native.button)}` : `keyboard/${native.code}`);
    return true;
  } });
  if (device === 'gamepad') padListeners.add(heard);
  return () => finish(null);
}
