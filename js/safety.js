// safety.js: "Naliligaw ako" and one-tap SMS to family. Uses the phone's own SMS app
// or share sheet, so there is no server and no cost to the app.
import * as store from './storage.js';
import * as fb from './feedback.js';
import { currentPosition } from './geo.js';
import { titleCase } from './phrases.js';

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
  await send(`Naliligaw ako. Pakitawagan ako. Nandito ako: ${loc} (galing sa SakAi)`);
}

export async function tellFamily(trip, bodyNumber = '') {
  const loc = await locationText();
  const veh = trip.vehicle === 'tricycle' ? 'traysikel' : 'dyip';
  const num = bodyNumber || trip.bodyNumber;
  await send(`Nakasakay ako sa ${veh} ${titleCase(trip.route)}${num ? `, body no. ${num}` : ''}. Bababa ako sa ${titleCase(trip.dropOff || trip.route)}. Lokasyon: ${loc} (galing sa SakAi)`);
}
