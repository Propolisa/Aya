// The game's own code: keys to the Character's intent, a camera that follows it, and coins to collect. Edited while
// the game runs, Vite swaps it in place: the scene, the Character and the coins collected stay.
const COINS = Array.from({ length: 10 }, (_, i) => [Math.sin(i * 0.63) * (3 + i * 0.6), Math.cos(i * 0.63) * (3 + i * 0.6)]);
const SPEED = { walk: 1.4, run: 3.6 }, REACH = 0.7;

export function createPlay({ scene, camera, hero, hud, state }) {
  const B = globalThis.BABYLON, held = new Set();
  const down = (e) => held.add(e.code), up = (e) => held.delete(e.code);
  addEventListener('keydown', down); addEventListener('keyup', up);
  const gold = new B.StandardMaterial('gold', scene); gold.diffuseColor = new B.Color3(1, 0.8, 0.2); gold.emissiveColor = new B.Color3(0.4, 0.3, 0);
  const coins = COINS.map(([x, z], i) => { const m = B.MeshBuilder.CreateTorus(`coin ${i}`, { diameter: 0.4, thickness: 0.08 }, scene); m.position.set(x, 0.6, z); m.material = gold; m.isPickable = false; m.setEnabled(!state.coins.has(i)); return m; });

  // keys as a velocity in the camera's frame, the asked one held when a script asks
  function intent() {
    const ax = (+held.has('KeyD') || +held.has('ArrowRight')) - (+held.has('KeyA') || +held.has('ArrowLeft'));
    const az = (+held.has('KeyW') || +held.has('ArrowUp')) - (+held.has('KeyS') || +held.has('ArrowDown'));
    const forward = camera.getDirection(B.Axis.Z), f = Math.hypot(forward.x, forward.z) || 1, [fx, fz] = [forward.x / f, forward.z / f];
    const speed = held.has('ShiftLeft') ? SPEED.run : SPEED.walk, l = Math.hypot(ax, az) || 1;
    return { velocity: [(fx * az + fz * ax) / l * speed, (fz * az - fx * ax) / l * speed] };
  }

  return {
    update() {
      hero.intent = globalThis.ayaIntent ?? intent();
      const at = hero.position;
      camera.target = B.Vector3.Lerp(camera.target, at.add(new B.Vector3(0, 1, 0)), 0.15);
      coins.forEach((m, i) => { m.rotation.y += 0.05; if (m.isEnabled() && Math.hypot(m.position.x - at.x, m.position.z - at.z) < REACH) { state.coins.add(i); m.setEnabled(false); } });
      const s = hero.state, last = globalThis.ayaLoop?.swaps.at(-1);
      hud.textContent = `coins ${state.coins.size} of ${COINS.length}   ${s.move ?? 'gait'} ${s.speed.toFixed(1)} m/s\nAya package v${s.version}${last ? `   last edit: ${last.how} via ${last.via}, ${last.ms?.toFixed(0)} ms to screen` : ''}`;
    },
    dispose() { removeEventListener('keydown', down); removeEventListener('keyup', up); coins.forEach((m) => m.dispose()); gold.dispose(); },
  };
}
