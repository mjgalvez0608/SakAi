// power.js: power-saving below 20% battery (slower scanning) and screen wake lock.
let low = false;
export function saving() { return low; }
export async function watchBattery(onChange = () => {}) {
  if (!navigator.getBattery) return;
  try {
    const b = await navigator.getBattery();
    const check = () => { const was = low; low = b.level < 0.2 && !b.charging; if (was !== low) onChange(low); };
    b.addEventListener('levelchange', check); b.addEventListener('chargingchange', check); check();
  } catch { /* not supported */ }
}

let lock = null;
export async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator && !lock) {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { lock = null; });
    } else if (!on && lock) { await lock.release(); lock = null; }
  } catch { /* denied, fine */ }
}
