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

const $ = (s) => document.querySelector(s);
const esc = fb.escapeHTML;
const MANILA = [14.6091, 121.0223];

let map = null, meMarker = null, routeLine = null;
const pins = new Map();
let me = null;
let selected = null;
let actions = {};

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
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  locate(false);
}

function markIcon(trip, size = 34) {
  return L.divIcon({ className: 'pin', html: fb.shapeSVG(ROUTE_MARKS[trip.mark % ROUTE_MARKS.length].shape, ROUTE_MARKS[trip.mark % ROUTE_MARKS.length].color, size), iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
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
      if (!meMarker) meMarker = L.marker(me, { icon: L.divIcon({ className: 'pin', html: '<div class="me-dot"></div>', iconSize: [22, 22] }), title: 'Ikaw', keyboard: false }).addTo(map);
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
    L.polyline(coords, { color: '#0047AB', weight: 6, opacity: 1 }),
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
    + (q.trim() ? `<li><button type="button" data-add>${icon('plus')}<span>Magdagdag ng rutang papuntang “${esc(q.trim())}”</span></button></li>` : '');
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
    if (r) select(r.trip); else { renderResults(alts[0]); fb.say(`Wala pang naka-save na ruta papuntang ${alts[0]}. Idagdag ba?`, { force: true }); }
  } catch { fb.say('Hindi gumana ang mikropono dito. I-type na lang.', { force: true }); } finally { b.classList.remove('listening'); }
}

export function select(trip) {
  if (!trip) return;
  selected = trip;
  $('#search-results').hidden = true;
  $('#search-input').value = titleCase(trip.dropOff || trip.route);
  const dist = me && trip.lat != null ? metersBetween({ lat: me[0], lng: me[1] }, trip) : null;
  const distTxt = dist == null ? '' : dist > 1000 ? `${(dist / 1000).toFixed(1)} km mula sa iyo` : `${Math.round(dist)} m mula sa iyo`;
  const veh = VEHICLE[trip.vehicle];
  const p = $('#trip-panel');
  p.innerHTML = `
    <div class="trip-panel-head">${markSVG(trip, 48)}
      <div><h2>${esc(titleCase(trip.dropOff || trip.route))}</h2>
      <p>Sumakay sa ${veh} na <b>${esc(titleCase(trip.route))}</b>${trip.via ? ` via ${esc(titleCase(trip.via))}` : ''}${trip.bodyNumber ? `, no. ${esc(trip.bodyNumber)}` : ''}${distTxt ? ` · ${distTxt}` : ''}</p></div>
    </div>
    <div class="btn-row">
      <button class="btn btn-primary btn-lg" data-act="scan">${icon('scan-line')}<span>Hanapin ang ${veh}</span></button>
      <button class="btn btn-outline btn-lg" data-act="ride">${icon('navigation')}<span>Nakasakay na</span></button>
    </div>`;
  p.hidden = false;
  renderChips();
  fb.say(`${titleCase(trip.dropOff || trip.route)}. Sumakay sa ${veh} na ${titleCase(trip.route)}. Pindutin ang Hanapin kapag nasa kalsada ka na.`, { priority: true });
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
