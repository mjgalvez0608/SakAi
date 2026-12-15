// safety.js: "Naliligaw ako" and one-tap SMS to family. Uses the phone's own SMS app
// or share sheet, so there is no server and no cost to the app.
import * as store from './storage.js';
import * as fb from './feedback.js';
import { currentPosition } from './geo.js';
import { titleCase, VEHICLE } from './phrases.js';
import { t as tr } from './i18n.js';

async function locationText() {
  try {
    const p = await currentPosition(10000);
    return `https://maps.google.com/?q=${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
  } catch { return '(hindi makuha ang lokasyon)'; }
}

async function send(body) {
  const num = store.get().familyNumber.trim();
  if (num) {
    const sep = /iPhone|iPad/.test(navigator.userAgent) ? '&' : '?';
    window.location.href = `sms:${encodeURIComponent(num)}${sep}body=${encodeURIComponent(body)}`;
  } else if (navigator.share) {
    try { await navigator.share({ text: body }); } catch { /* cancelled */ }
  } else {
    fb.say('Walang naka-save na numero ng pamilya. Ilagay ito sa Ayos.', { priority: true });
  }
}

export async function imLost() {
  fb.say('Kinukuha ang lokasyon mo para ipadala sa pamilya.', { priority: true, force: true });
  const loc = await locationText();
  await send(tr('Naliligaw ako. Pakitawagan ako. Nandito ako: {0} (galing sa SakAi)', loc));
}

export async function tellFamily(trip, bodyNumber = '') {
  const loc = await locationText();
  const veh = VEHICLE[trip.vehicle] || '';
  const num = bodyNumber || trip.bodyNumber;
  await send(tr('Nakasakay ako sa {0} {1}{2}. Bababa ako sa {3}. Lokasyon: {4} (galing sa SakAi)', veh, titleCase(trip.route), num ? `, body no. ${num}` : '', titleCase(trip.dropOff || trip.route), loc));
}
