// tilt.js: audio and haptic cues so the phone faces the road, held at any height.
// No precise aiming needed: we only check the phone is roughly upright.
import * as fb from './feedback.js';

let active = false;
let lastCue = 0;
let wasGood = null;
let handler = null;

export async function requestPermission() {
  // iPhone asks for motion permission; must be called from a tap.
  const D = window.DeviceOrientationEvent;
  if (D && typeof D.requestPermission === 'function') {
    try { return (await D.requestPermission()) === 'granted'; } catch { return false; }
  }
  return true;
}

/** Start giving tilt cues. onState(text) shows the current cue on screen. */
export function start(onState = () => {}) {
  if (active) return;
  active = true; wasGood = null;
  handler = (e) => {
    if (e.beta == null) return;
    const beta = Math.abs(e.beta);      // 90 = upright, 0 = flat on a table
    const gamma = e.gamma || 0;          // sideways roll
    let cue = null;
    if (beta < 55) cue = 'Itaas ang harap ng telepono nang kaunti';
    else if (beta > 125) cue = 'Ibaba nang kaunti';
    else if (Math.abs(gamma) > 35 && beta < 100) cue = 'Ituwid ang telepono';
    const good = !cue;
    const now = Date.now();
    if (good && wasGood !== true) {
      fb.playSound('tick', 0, { force: true }); fb.vibrate(fb.PATTERNS.tick);
      onState('Nakaharap sa kalsada ✓');
    } else if (!good && (wasGood !== false || now - lastCue > 5000)) {
      lastCue = now;
      fb.say(cue, { dedupeMs: 4500 });
      onState(cue);
    }
    wasGood = good;
  };
  window.addEventListener('deviceorientation', handler);
}

export function stop() {
  active = false;
  if (handler) window.removeEventListener('deviceorientation', handler);
  handler = null;
}
