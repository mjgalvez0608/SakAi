// places.js: find a place by name, or name a spot on the map, using OpenStreetMap
// Nominatim. Free and needs no key; the request goes straight from the phone.
// Nominatim asks for at most one request a second, so calls are spaced out.
const BASE = 'https://nominatim.openstreetmap.org';
const MANILA = [14.6091, 121.0223];
let last = 0;

async function turn() {
  const wait = 1100 - (Date.now() - last);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  last = Date.now();
}

function shortName(x) {
  if (!x) return '';
  const parts = (x.display_name || '').split(',').map((s) => s.trim()).filter(Boolean);
  const first = x.name || parts[0] || '';
  const area = parts.find((p, i) => i > 0 && p !== first && !/^\d+$/.test(p)) || '';
  return area && area !== first ? `${first}, ${area}` : first;
}

/** Places matching `q` in the Philippines, nearest area first. Returns [{ name, lat, lng }]. */
export async function search(q, near = null) {
  await turn();
  const [lat, lng] = near || MANILA;
  const p = new URLSearchParams({
    format: 'jsonv2', q, countrycodes: 'ph', limit: '5', 'accept-language': 'en',
    viewbox: `${lng - 0.35},${lat + 0.35},${lng + 0.35},${lat - 0.35}`,
  });
  const r = await fetch(`${BASE}/search?${p}`);
  if (!r.ok) throw new Error(`search ${r.status}`);
  return (await r.json()).map((x) => ({ name: shortName(x), lat: +x.lat, lng: +x.lon }));
}

/** A short name for a spot on the map (street, landmark or barangay). */
export async function reverse(lat, lng) {
  await turn();
  const r = await fetch(`${BASE}/reverse?format=jsonv2&zoom=17&lat=${lat}&lon=${lng}&accept-language=en`);
  if (!r.ok) throw new Error(`reverse ${r.status}`);
  return shortName(await r.json());
}
