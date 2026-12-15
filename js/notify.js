// notify.js: automatic email to the commuter's emergency contact.
// Uses FormSubmit (formsubmit.co), a free form-to-email relay that needs no account and
// no API key. The first email to a new address is a one-time "Activate" email: the
// contact clicks it once to agree to receive SakAi alerts. If the phone is offline the
// email waits in a queue and is sent when the connection comes back.
import * as store from './storage.js';
import * as activity from './activity.js';
import { currentPosition } from './geo.js';
import { titleCase } from './phrases.js';
import { t, lang } from './i18n.js';
import { currentName } from './auth.js';

const QKEY = 'sakai.mailq.v1';
const ENDPOINT = (email) => `https://formsubmit.co/ajax/${encodeURIComponent(email)}`;

export const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(s).trim());

export function contact() {
  const s = store.get();
  return { name: s.emergencyName || '', email: s.emergencyEmail || '', phone: s.familyNumber || '' };
}
export function enabled() { const s = store.get(); return s.autoEmail !== false && isEmail(s.emergencyEmail); }

function queue() { try { return JSON.parse(localStorage.getItem(QKEY)) || []; } catch { return []; } }
function saveQueue(q) { localStorage.setItem(QKEY, JSON.stringify(q.slice(-20))); }

async function post(item) {
  const res = await fetch(ENDPOINT(item.to), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(item.fields),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = await res.json().catch(() => ({}));
  if (j.success === 'false' || j.success === false) throw new Error(j.message || 'not sent');
  return j;
}

export async function flush() {
  if (!navigator.onLine) return;
  const q = queue(); if (!q.length) return;
  const left = [];
  for (const item of q) { try { await post(item); } catch { left.push(item); } }
  saveQueue(left);
}
window.addEventListener('online', flush);

async function where() {
  try {
    const p = await currentPosition(10000);
    return { link: `https://maps.google.com/?q=${p.lat.toFixed(6)},${p.lng.toFixed(6)}`, ok: true };
  } catch { return { link: t('(hindi makuha ang lokasyon)'), ok: false }; }
}

function stamp() {
  return new Date().toLocaleString(lang() === 'fil' ? 'fil-PH' : 'en-PH', { dateStyle: 'medium', timeStyle: 'short' });
}

/**
 * kind: 'board' | 'arrive' | 'lost' | 'test'
 * trip: { vehicle, route, bodyNumber, dropOff } (optional for lost/test)
 * Returns 'sent' | 'queued' | 'off'.
 */
export async function emailFamily(kind, trip = null) {
  const s = store.get();
  if (kind !== 'test' && !enabled()) return 'off';
  if (!isEmail(s.emergencyEmail)) return 'off';
  const who = s.name || currentName() || t('Ang commuter');
  const loc = await where();
  const veh = trip ? `${t(trip.vehicle === 'tricycle' ? 'Traysikel' : 'Dyip')} ${titleCase(trip.route)}${trip.bodyNumber ? `, ${t('body no.')} ${trip.bodyNumber}` : ''}` : t('(wala pang sasakyan)');
  const dest = trip ? titleCase(trip.dropOff || trip.route) : t('(hindi alam)');
  const subjects = {
    board: t('{0} ay nakasakay na papuntang {1}', who, dest),
    arrive: t('{0} ay nakarating na sa {1}', who, dest),
    lost: t('KAILANGAN NG TULONG: Naliligaw si {0}', who),
    test: t('Alerto ng SakAi para kay {0}', who),
  };
  const intro = {
    board: t('Nakasakay na si {0}.', who),
    arrive: t('Nakarating na si {0}.', who),
    lost: t('Pinindot ni {0} ang "Naliligaw ako". Pakitawagan agad.', who),
    test: t('Ikaw ang emergency contact ni {0} sa SakAi. Magpapadala kami ng email kapag sumakay siya, kapag nakarating siya, at kapag naligaw siya.', who),
  };
  const fields = {
    _subject: `SakAi: ${subjects[kind]}`,
    _template: 'box',
    _captcha: 'false',
    [t('Mensahe')]: intro[kind],
    [t('Nasaan')]: loc.link,
    [t('Sasakyan')]: veh,
    [t('Papunta sa')]: dest,
    [t('Oras')]: stamp(),
  };
  if (s.familyNumber && kind === 'lost') fields[t('Tandaan')] = t('Tumawag o mag-text kay {0}.', who);
  const item = { to: s.emergencyEmail.trim(), fields, at: Date.now() };
  const label = { board: t('Na-email ang pamilya: nakasakay'), arrive: t('Na-email ang pamilya: nakarating'), lost: t('Na-email ang pamilya: naliligaw'), test: t('Test email sa pamilya') }[kind];
  try {
    if (!navigator.onLine) throw new Error('offline');
    await post(item);
    activity.log('family', label, s.emergencyEmail);
    return 'sent';
  } catch {
    saveQueue([...queue(), item]);
    activity.log('family', label, t('Ipapadala kapag may internet'));
    return 'queued';
  }
}
