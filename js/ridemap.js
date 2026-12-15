// ridemap.js: the live map on the ride screen. Shows where the commuter is (from GPS),
// the drop-off pin, a line between them and how accurate the GPS fix is.
// A long press on the map moves the drop-off there.
import * as store from './storage.js';
import { t as tr } from './i18n.js';

let map = null, me = null, ring = null, drop = null, line = null;
let followMe = true, onMove = () => {};
const $ = (s) => document.querySelector(s);

function initial() { return ((store.get().name || '').trim()[0] || '•').toUpperCase().replace(/[<>&"]/g, ''); }

function meIcon() {
  const html = `<div class="me-pin"><svg viewBox="0 0 44 56" width="40" height="51" aria-hidden="true">
    <path d="M22 54 C22 54 4 34.5 4 21.5 A18 18 0 0 1 40 21.5 C40 34.5 22 54 22 54 Z" fill="#03195B" stroke="#fff" stroke-width="3"/>
    <circle cx="22" cy="21.5" r="11.5" fill="#fff"/></svg><b>${initial()}</b></div>`;
  return L.divIcon({ className: 'pin me', html, iconSize: [40, 51], iconAnchor: [20, 49] });
}
function dropIcon() {
  const html = `<svg viewBox="0 0 32 42" width="38" height="50" aria-hidden="true">
    <path d="M16 41 C16 41 2 25.5 2 15 A14 14 0 0 1 30 15 C30 25.5 16 41 16 41 Z" fill="#1951FC" stroke="#fff" stroke-width="2"/>
    <circle cx="16" cy="15" r="5.5" fill="#fff"/></svg>`;
  return L.divIcon({ className: 'pin stop-pin', html, iconSize: [38, 50], iconAnchor: [19, 49] });
}

function ensure() {
  if (!window.L) return false;
  if (map) { setTimeout(() => map.invalidateSize(), 60); return true; }
  map = L.map('ride-map', { zoomControl: false, attributionControl: true }).setView([14.6091, 121.0223], 14);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  // panning by hand stops the map from following the commuter until "center" is pressed
  map.on('dragstart', () => { followMe = false; });
  map.on('contextmenu', (e) => onMove(e.latlng.lat, e.latlng.lng));
  return true;
}

/** Show the map for a ride to `trip`. moveCb(lat, lng) is called on a long press. */
export function start(trip, moveCb) {
  onMove = moveCb || (() => {});
  followMe = true;
  if (!ensure()) return;
  if (me) { me.remove(); me = null; } if (ring) { ring.remove(); ring = null; } if (line) { line.remove(); line = null; }
  setDrop(trip.lat, trip.lng);
}

export function setDrop(lat, lng) {
  if (!map || lat == null) return;
  if (drop) drop.setLatLng([lat, lng]); else drop = L.marker([lat, lng], { icon: dropIcon(), title: tr('Babaan'), keyboard: false }).addTo(map);
  if (!me) map.setView([lat, lng], 15);
  redraw(); fit();
}

/** A new GPS fix: { lat, lng, acc }. */
export function update(pos) {
  if (!map) return;
  const ll = [pos.lat, pos.lng];
  const first = !me;
  if (!me) me = L.marker(ll, { icon: meIcon(), title: tr('Ikaw'), keyboard: false, zIndexOffset: 1000 }).addTo(map);
  else me.setLatLng(ll);
  const r = Math.min(pos.acc || 0, 500);
  if (r > 15) {
    if (!ring) ring = L.circle(ll, { radius: r, color: '#1951FC', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(map);
    else ring.setLatLng(ll).setRadius(r);
  } else if (ring) { ring.remove(); ring = null; }
  redraw();
  if (first) fit();
  else if (followMe) map.panTo(ll, { animate: true });
}

function redraw() {
  if (!me || !drop) return;
  const pts = [me.getLatLng(), drop.getLatLng()];
  if (line) line.setLatLngs(pts);
  else line = L.polyline(pts, { color: '#03195B', weight: 4, dashArray: '2 10', lineCap: 'round', interactive: false }).addTo(map);
}

export function fit() {
  if (!map) return;
  followMe = true;
  const pts = [me && me.getLatLng(), drop && drop.getLatLng()].filter(Boolean);
  if (pts.length === 2) map.fitBounds(L.latLngBounds(pts).pad(0.3), { maxZoom: 17 });
  else if (pts.length) map.setView(pts[0], 16);
}

export function hasMap() { return !!$('#ride-map'); }
