// activity.js: a small on-phone history of trips and sightings ("Past activity").
import { scope } from './auth.js';
import { t as tr } from './i18n.js';

const KEY = `sakai.activity.v1${scope()}`;
const MAX = 60;
const listeners = new Set();

function read() { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } }

/** kind: ride | seen | maybe | arrive | lost | para */
export function log(kind, title, detail = '') {
  const items = read();
  const last = items[0];
  // one line per event: skip an identical entry logged moments ago
  if (last && last.kind === kind && last.title === title && Date.now() - last.at < 60000) return;
  items.unshift({ kind, title, detail, at: Date.now() });
  localStorage.setItem(KEY, JSON.stringify(items.slice(0, MAX)));
  listeners.forEach((fn) => fn());
}
export function list() { return read(); }
export function clear() { localStorage.removeItem(KEY); listeners.forEach((fn) => fn()); }
export function subscribe(fn) { listeners.add(fn); }

export const KIND = {
  ride: { icon: 'navigation', tone: '' },
  seen: { icon: 'bus', tone: 'ok' },
  maybe: { icon: 'circle-help', tone: 'warn' },
  arrive: { icon: 'flag', tone: 'ok' },
  lost: { icon: 'triangle-alert', tone: 'danger' },
  family: { icon: 'mail', tone: '' },
  para: { icon: 'hand', tone: 'danger' },
};

export function when(ts) {
  const d = new Date(ts), now = new Date();
  const time = d.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return time;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return tr('Kahapon {0}', time);
  return d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
}
