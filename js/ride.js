// ride.js: on board. Says the drop-off at boarding, warns by GPS one or two stops
// before it, and gives a loud "PARA PO" backup on double-tap or shake.
import * as store from './storage.js';
import * as fb from './feedback.js';
import * as geo from './geo.js';
import * as power from './power.js';
import { titleCase } from './phrases.js';
import { t as tr } from './i18n.js';

let stopWatch = null;
let trip = null;
let stage = 0;            // 0 riding, 1 warned early, 2 told to para, 3 arrived
let onUpdate = () => {};
let target = null, simulated = false;
const BAD_FIX_M = 150;    // a GPS fix less accurate than this is shown but never triggers an alert

export function current() { return trip; }

export function startRide(t, { simulate = false, onUpdateCb } = {}) {
  endRide(false);
  trip = t; stage = 0; onUpdate = onUpdateCb || (() => {});
  const drop = titleCase(t.dropOff || t.route);
  fb.say(tr('Bababa ka sa {0}. Umupo malapit sa driver para madali kang makapagpara.', drop), { priority: true, force: true });
  fb.showCard({ title: tr('Babaan: {0}', drop), detail: 'Umupo malapit sa driver.', markIndex: t.mark, kind: 'info', ms: 5000 });
  power.keepAwake(true);
  if (t.lat == null || t.lng == null) {
    onUpdate({ text: 'Walang naka-save na lokasyon ng babaan, kaya hindi makakapagbabala ang GPS. Idagdag ito sa Biyahe.' });
    fb.say('Walang naka-save na lokasyon ng babaan. Idagdag ito sa Biyahe para sa babala.', { dedupeMs: 0 });
    return;
  }
  simulated = simulate;
  target = { lat: t.lat, lng: t.lng };
  watchTarget();
}

function watchTarget() {
  if (stopWatch) { stopWatch(); stopWatch = null; }
  const handle = (pos) => onPosition(pos);
  stopWatch = simulated
    ? geo.simulate(target, handle)
    : geo.watch(handle, (err) => onUpdate({ text: err && err.code === 1
      ? 'Hindi pinayagan ang Location. Payagan ito sa browser, o gamitin ang Demo GPS.'
      : 'Hindi makuha ang GPS. Buksan ang Location at lumabas sa lugar na kita ang langit.' }));
}

/** Move the drop-off during the ride (long press on the ride map). Alerts start over. */
export function moveDrop(lat, lng, name = '') {
  if (!trip) return;
  trip = { ...trip, lat, lng, dropOff: name || trip.dropOff };
  target = { lat, lng }; stage = 0;
  watchTarget();
}

function onPosition(pos) {
  if (!trip) return;
  const m = Math.round(geo.metersBetween(pos, target));
  const warnAt = store.get().earlyWarnMeters;
  const drop = titleCase(trip.dropOff || trip.route);
  onUpdate({ meters: m, pos, simulated: !!pos.simulated, acc: pos.acc, text: tr('{0} metro papuntang {1}{2}', m, drop, pos.simulated ? ' (demo)' : '') });
  if (!pos.simulated && pos.acc > BAD_FIX_M) return;   // too rough to tell the commuter to get off
  if (stage < 1 && m <= warnAt && m > 220) {
    stage = 1;
    fb.vibrate(fb.PATTERNS.dropOffSoon); fb.playSound('warn', 0, { force: true });
    fb.say(tr('Malapit na, {0}. Maghanda nang bumaba sa susunod na isa o dalawang hintuan.', drop), { priority: true, force: true });
    fb.showCard({ title: tr('Malapit na: {0}', drop), detail: 'Maghanda nang bumaba. Isa o dalawang hintuan pa.', markIndex: trip.mark, kind: 'warn', ms: 8000 });
  } else if (stage < 2 && m <= 220 && m > 50) {
    stage = 2;
    fb.vibrate(fb.PATTERNS.dropOffNow); fb.playSound('warn', 0, { force: true });
    fb.say(tr('Magpara na ngayon! Bababa ka na sa {0}. Sabihin: Para po. O i-double tap ang screen.', drop), { priority: true, force: true });
    fb.showCard({ title: 'Magpara NGAYON', detail: tr('Bababa ka na sa {0}. I-double tap para sa malakas na PARA PO.', drop), markIndex: trip.mark, kind: 'warn', ms: 10000 });
  } else if (stage < 3 && m <= 50) {
    stage = 3;
    fb.vibrate(fb.PATTERNS.dropOffNow);
    fb.say(tr('Nandito na ang {0}. Mag-ingat sa pagbaba.', drop), { priority: true, force: true });
    if (stopWatch) { stopWatch(); stopWatch = null; }
  }
}

export function endRide(announce = true) {
  if (stopWatch) { stopWatch(); stopWatch = null; }
  power.keepAwake(false);
  if (announce && trip) fb.say('Tapos na ang biyahe.', { force: true });
  trip = null; target = null;
}

/** The backup: a loud "PARA PO" for commuters who cannot call out easily. */
export function paraPo() {
  fb.vibrate(fb.PATTERNS.para);
  fb.playSound('para', 0, { force: true });
  setTimeout(() => fb.say('PARA PO! PARA PO!', { loud: true, force: true, dedupeMs: 0 }), 450);
  // Always shown: the driver or a nearby passenger can read it.
  fb.showCard({ title: 'PARA PO!', detail: 'Pakihinto po.', kind: 'warn', ms: 5000, force: true });
}

// ---- shake detection: three strong jolts within 1.2 s, to avoid triggering on bumps ----
let peaks = [];
let motionHandler = null;
export function listenShake(on) {
  if (on && !motionHandler) {
    motionHandler = (e) => {
      const a = e.accelerationIncludingGravity; if (!a) return;
      const g = Math.sqrt((a.x || 0) ** 2 + (a.y || 0) ** 2 + (a.z || 0) ** 2);
      const now = Date.now();
      if (g > 24) {
        if (!peaks.length || now - peaks[peaks.length - 1] > 150) peaks.push(now);
        peaks = peaks.filter((t) => now - t < 1200);
        if (peaks.length >= 3) { peaks = []; paraPo(); }
      }
    };
    window.addEventListener('devicemotion', motionHandler);
  } else if (!on && motionHandler) {
    window.removeEventListener('devicemotion', motionHandler); motionHandler = null;
  }
}
