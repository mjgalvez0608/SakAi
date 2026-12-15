// dashboard.js: the home screen. A free OpenStreetMap map (Leaflet, no API key),
// the "Saan ka papunta?" search, saved routes, and past activity.
import * as store from './storage.js';
import { ROUTE_MARKS } from './storage.js';
import * as fb from './feedback.js';
import * as activity from './activity.js';
import * as voice from './voice.js';
import { icon } from './icons.js';
import { currentPosition, metersBetween } from './geo.js';
import { normalize, levenshtein } from './matcher.js';
import { titleCase, VEHICLE } from './phrases.js';
import { t as tr } from './i18n.js';

const $ = (s) => document.querySelector(s);
const esc = fb.escapeHTML;
const MANILA = [14.6091, 121.0223];

let map = null, meMarker = null, routeLine = null;
const pins = new Map();
let me = null;
let selected = null;
let actions = {};

// The commuter's own marker: a map pin with their initial and a soft pulse,
// so it never looks like one of the coloured route shapes.
function meIcon() {
  const initial = esc(((store.get().name || '').trim()[0] || '•').toUpperCase());
  const html = `<div class="me-pin"><span class="me-pulse"></span>
    <svg viewBox="0 0 44 56" width="44" height="56" aria-hidden="true">
      <path d="M22 54 C22 54 4 34.5 4 21.5 A18 18 0 0 1 40 21.5 C40 34.5 22 54 22 54 Z" fill="#03195B" stroke="#fff" stroke-width="3"/>
      <circle cx="22" cy="21.5" r="11.5" fill="#fff"/>
    </svg><b>${initial}</b><span class="me-tag">${esc(tr('Ikaw'))}</span></div>`;
  return L.divIcon({ className: 'pin me', html, iconSize: [44, 56], iconAnchor: [22, 54] });
}

export function init(handlers) {
  actions = handlers;   // { scan(trip), ride(trip), addTrip(dropOff) }
  $('#search-form').addEventListener('submit', (e) => { e.preventDefault(); const r = results($('#search-input').value)[0]; if (r) select(r.trip); });
  $('#search-input').addEventListener('input', () => renderResults($('#search-input').value));
  $('#search-input').addEventListener('focus', () => renderResults($('#search-input').value));
  $('#search-results').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.trip) select(store.get().trips.find((t) => t.id === b.dataset.trip));
    if (b.dataset.add !== undefined) actions.addTrip($('#search-input').value);
  });
  $('#search-mic').addEventListener('click', listen);
  $('#search-scan').addEventListener('click', () => actions.scan(selected));
  $('#route-chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-trip]'); if (b) select(store.get().trips.find((t) => t.id === b.dataset.trip));
  });
  $('#trip-panel').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]'); if (!b || !selected) return;
    if (b.dataset.act === 'scan') actions.scan(selected);
    if (b.dataset.act === 'ride') actions.ride(selected);
  });
  $('#map-expand').addEventListener('click', toggleFull);
  $('#map-locate').addEventListener('click', () => locate(true));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#map-card').classList.contains('full')) toggleFull(); });
  store.subscribe(() => { if (!$('#screen-home').hidden) render(); });
  activity.subscribe(renderPast);
}

/** Called each time the dashboard is shown. */
export function render() {
  const s = store.get();
  const h = new Date().getHours();
  $('#greet-time').textContent = h < 12 ? 'Magandang umaga' : h < 18 ? 'Magandang hapon' : 'Magandang gabi';
  $('#greet-name').textContent = s.name || 'Kaibigan';
  renderChips();
  renderPast();
  ensureMap();
  drawPins();
  if (selected && !s.trips.some((t) => t.id === selected.id)) clearSelection();
}

// ---------- map ----------
function ensureMap() {
  if (map || !window.L) { if (map) setTimeout(() => map.invalidateSize(), 50); return; }
  map = L.map('map', { zoomControl: false, attributionControl: true }).setView(MANILA, 12);
  const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
  // skeleton until the first tiles arrive (or give up after 8 s, e.g. offline)
  const done = () => document.getElementById('map-card')?.classList.remove('is-loading');
  tiles.once('load', done); setTimeout(done, 8000);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  locate(false);
}

// Drop-off points: a plain map pin (same for every route; the label says which stop it is).
function markIcon(trip) {
  const sel = selected && selected.id === trip.id;
  const w = sel ? 40 : 32, h = Math.round(w * 1.3);
  const html = `<svg viewBox="0 0 32 42" width="${w}" height="${h}" aria-hidden="true">
    <path d="M16 41 C16 41 2 25.5 2 15 A14 14 0 0 1 30 15 C30 25.5 16 41 16 41 Z" fill="${sel ? '#0B2CB1' : '#1951FC'}" stroke="#fff" stroke-width="2"/>
    <circle cx="16" cy="15" r="5.5" fill="#fff"/></svg>`;
  return L.divIcon({ className: 'pin stop-pin', html, iconSize: [w, h], iconAnchor: [w / 2, h - 1] });
}

function drawPins() {
  if (!map) return;
  const trips = store.get().trips.filter((t) => t.lat != null);
  for (const [id, m] of pins) if (!trips.some((t) => t.id === id)) { m.remove(); pins.delete(id); }
  for (const t of trips) {
    const label = `${titleCase(t.dropOff || t.route)} (${titleCase(t.route)})`;
    if (pins.has(t.id)) pins.get(t.id).setLatLng([t.lat, t.lng]).setIcon(markIcon(t));
    else pins.set(t.id, L.marker([t.lat, t.lng], { icon: markIcon(t), title: label, keyboard: false }).addTo(map).on('click', () => select(t)));
  }
  if (!selected && trips.length && !me) map.fitBounds(L.latLngBounds(trips.map((t) => [t.lat, t.lng])).pad(0.2));
}

async function locate(announce) {
  try {
    const p = await currentPosition(8000);
    me = [p.lat, p.lng];
    if (map) {
      if (!meMarker) meMarker = L.marker(me, { icon: meIcon(), title: 'Ikaw', keyboard: false, zIndexOffset: 1000 }).addTo(map);
      else meMarker.setLatLng(me);
      if (announce) map.setView(me, 15);
    }
    if (selected) drawRoute(selected);
  } catch {
    if (announce) fb.say('Hindi makuha ang lokasyon mo. Buksan ang Location.', { priority: true });
  }
}

function toggleFull() {
  const card = $('#map-card');
  const full = !card.classList.contains('full');
  card.classList.toggle('full', full);
  $('#map-expand').setAttribute('aria-pressed', String(full));
  $('#map-expand').setAttribute('aria-label', full ? 'Paliitin ang mapa' : 'Palakihin ang mapa');
  $('#map-expand').innerHTML = icon(full ? 'minimize-2' : 'maximize-2');
  setTimeout(() => map && map.invalidateSize(), 60);
}

/** Road route from the free OSRM demo server; a straight line if it is not reachable. */
async function drawRoute(trip) {
  if (!map || trip.lat == null) return;
  if (routeLine) { routeLine.remove(); routeLine = null; }
  const dest = [trip.lat, trip.lng];
  const from = me || null;
  if (!from) { map.setView(dest, 15); return; }
  let coords = [from, dest];
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${from[1]},${from[0]};${dest[1]},${dest[0]}?overview=full&geometries=geojson`;
    const ctrl = new AbortController(); setTimeout(() => ctrl.abort(), 5000);
    const r = await fetch(url, { signal: ctrl.signal });
    const j = await r.json();
    if (j.routes && j.routes[0]) coords = j.routes[0].geometry.coordinates.map(([x, y]) => [y, x]);
  } catch { /* offline: straight line */ }
  if (selected !== trip) return;
  routeLine = L.layerGroup([
    L.polyline(coords, { color: '#FFFFFF', weight: 11, opacity: 0.95 }),
    L.polyline(coords, { color: '#1951FC', weight: 6, opacity: 1 }),
  ]).addTo(map);
  map.fitBounds(L.latLngBounds(coords).pad(0.25));
}

// ---------- search ----------
function score(q, t) {
  const n = normalize(q);
  if (!n) return 1;
  const hay = [t.dropOff, t.route, t.via].map((x) => normalize(x || ''));
  let best = 0;
  for (const h of hay) {
    if (!h) continue;
    if (h.includes(n)) best = Math.max(best, 1);
    else best = Math.max(best, 1 - levenshtein(n, h.slice(0, n.length + 1)) / Math.max(n.length, 1));
  }
  return best;
}
function results(q) {
  return store.get().trips.map((trip) => ({ trip, s: score(q, trip) })).filter((r) => r.s >= 0.6).sort((a, b) => b.s - a.s);
}
function renderResults(q) {
  const list = $('#search-results');
  const rs = results(q);
  if (!q.trim() && document.activeElement !== $('#search-input')) { list.hidden = true; return; }
  list.innerHTML = rs.slice(0, 4).map(({ trip }) => `<li><button type="button" data-trip="${trip.id}">${markSVG(trip, 30)}<span>${esc(titleCase(trip.dropOff || trip.route))}<small>${VEHICLE[trip.vehicle]} ${esc(titleCase(trip.route))}${trip.via ? ` via ${esc(titleCase(trip.via))}` : ''}</small></span></button></li>`).join('')
    + (q.trim() ? `<li><button type="button" data-add>${icon('plus')}<span>${tr('Magdagdag ng rutang papuntang “{0}”', esc(q.trim()))}</span></button></li>` : '');
  list.hidden = !list.innerHTML;
}

async function listen() {
  const b = $('#search-mic');
  try {
    b.classList.add('listening');
    fb.say('Saan ka papunta?', { priority: true, force: true });
    await new Promise((r) => setTimeout(r, 900));
    const alts = await voice.listenOnce();
    if (!alts.length) return;
    $('#search-input').value = alts[0];
    const r = results(alts[0])[0];
    if (r) select(r.trip); else { renderResults(alts[0]); fb.say(tr('Wala pang naka-save na ruta papuntang {0}. Idagdag ba?', alts[0]), { force: true }); }
  } catch { fb.say('Hindi gumana ang mikropono dito. I-type na lang.', { force: true }); } finally { b.classList.remove('listening'); }
}

export function select(trip) {
  if (!trip) return;
  selected = trip;
  drawPins();
  $('#search-results').hidden = true;
  $('#search-input').value = titleCase(trip.dropOff || trip.route);
  const dist = me && trip.lat != null ? metersBetween({ lat: me[0], lng: me[1] }, trip) : null;
  const distTxt = dist == null ? '' : dist > 1000 ? tr('{0} km mula sa iyo', (dist / 1000).toFixed(1)) : tr('{0} m mula sa iyo', Math.round(dist));
  const veh = VEHICLE[trip.vehicle];
  const p = $('#trip-panel');
  p.innerHTML = `
    <div class="trip-panel-head">${markSVG(trip, 48)}
      <div><h2>${esc(titleCase(trip.dropOff || trip.route))}</h2>
      <p>${tr('Sumakay sa {0} na', veh)} <b>${esc(titleCase(trip.route))}</b>${trip.via ? ` via ${esc(titleCase(trip.via))}` : ''}${trip.bodyNumber ? `, no. ${esc(trip.bodyNumber)}` : ''}${distTxt ? ` · ${distTxt}` : ''}</p></div>
    </div>
    <div class="btn-row">
      <button class="btn btn-primary btn-lg" data-act="scan">${icon('scan-line')}<span>${tr('Hanapin ang {0}', veh)}</span></button>
      <button class="btn btn-outline btn-lg" data-act="ride">${icon('navigation')}<span>${tr('Nakasakay na')}</span></button>
    </div>`;
  p.hidden = false;
  renderChips();
  fb.say(tr('{0}. Sumakay sa {1} na {2}. Pindutin ang Hanapin kapag nasa kalsada ka na.', titleCase(trip.dropOff || trip.route), veh, titleCase(trip.route)), { priority: true });
  drawRoute(trip);
}
function clearSelection() { selected = null; $('#trip-panel').hidden = true; if (routeLine) { routeLine.remove(); routeLine = null; } }

// ---------- routes + past activity ----------
function markSVG(t, size) { const m = ROUTE_MARKS[t.mark % ROUTE_MARKS.length]; return fb.shapeSVG(m.shape, m.color, size); }

function renderChips() {
  const trips = store.get().trips;
  $('#route-chips').innerHTML = trips.length ? trips.map((t) => `
    <button class="route-chip" data-trip="${t.id}" aria-pressed="${selected && selected.id === t.id}">
      ${markSVG(t, 36)}<span>${esc(titleCase(t.route))}<small>${VEHICLE[t.vehicle]} · ${esc(titleCase(t.dropOff || ''))}</small></span>
    </button>`).join('') : '<p class="empty">Wala pang ruta. Pindutin ang + para magdagdag.</p>';
}

export function activityHTML(items) {
  return items.map((a) => {
    const k = activity.KIND[a.kind] || activity.KIND.ride;
    return `<li><span class="act-icon ${k.tone}">${icon(k.icon, 22)}</span>
      <span class="act-body"><span class="act-title">${esc(a.title)}</span>${a.detail ? `<span class="act-detail">${esc(a.detail)}</span>` : ''}</span>
      <span class="act-time">${esc(activity.when(a.at))}</span></li>`;
  }).join('');
}
function renderPast() {
  const items = activity.list().slice(0, 5);
  $('#past-list').innerHTML = items.length ? activityHTML(items) : '<li class="empty">Wala pang activity. Dito lalabas ang mga biyahe mo.</li>';
}
