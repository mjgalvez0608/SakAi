// storage.js: everything SakAi remembers lives in this phone's localStorage.
// No account, no server, nothing leaves the device.

import { scope } from './auth.js';
import { t as tr } from './i18n.js';

// Each account on this phone has its own data; guests use the plain key.
const KEY = `sakai.v1${scope()}`;

// Colour + shape pairs so routes can be told apart without relying on colour alone.
export const ROUTE_MARKS = [
  { color: '#FFD400', shape: 'circle',   name: tr('dilaw na bilog') },
  { color: '#3DA9FC', shape: 'triangle', name: tr('asul na tatsulok') },
  { color: '#FF5C5C', shape: 'square',   name: tr('pulang parisukat') },
  { color: '#4CE07A', shape: 'star',     name: tr('berdeng bituin') },
  { color: '#C792EA', shape: 'diamond',  name: tr('lilang diyamante') },
  { color: '#FF9F1C', shape: 'cross',    name: tr('kahel na krus') },
];

const DEFAULTS = {
  onboarded: false,
  name: '',
  needs: { seeing: 'blind', moving: false, memory: false },   // seeing: blind | low | none
  outputs: { speech: true, vibration: true, sound: true, cards: true },
  speechRate: 1,
  useScreenReader: false,     // send announcements to aria-live instead of speech synth
  earlyWarnMeters: 600,       // "one or two stops before" the drop-off
  familyNumber: '',           // emergency contact's mobile number (SMS)
  emergencyName: '',
  emergencyEmail: '',
  autoEmail: true,            // email the contact on board / arrive / lost
  trips: [],
  sampleTripsAdded: false,
};

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULTS);
    const data = JSON.parse(raw);
    return { ...structuredClone(DEFAULTS), ...data,
      needs: { ...DEFAULTS.needs, ...data.needs },
      outputs: { ...DEFAULTS.outputs, ...data.outputs } };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

let state = load();
const listeners = new Set();

export function get() { return state; }

export function update(patch) {
  state = typeof patch === 'function' ? patch(structuredClone(state)) : { ...state, ...patch };
  localStorage.setItem(KEY, JSON.stringify(state));
  listeners.forEach((fn) => fn(state));
}

export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function reset() { localStorage.removeItem(KEY); state = load(); listeners.forEach((fn) => fn(state)); }

// ---- trips ----
export function addTrip(trip) {
  update((s) => {
    const used = new Set(s.trips.map((t) => t.mark));
    const mark = ROUTE_MARKS.findIndex((_, i) => !used.has(i));
    s.trips.push({
      id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
      vehicle: 'jeepney',     // jeepney | tricycle
      route: '',              // text painted on the signboard, e.g. CUBAO or BAGBAG TODA
      via: '',                // optional "via" street that must also appear
      bodyNumber: '',         // tricycle body number, optional
      dropOff: '',            // name of the drop-off spoken aloud
      lat: null, lng: null,   // drop-off coordinates for the GPS warning
      landmarkPhoto: '',      // small data URL set by family
      ...trip,
      mark: mark === -1 ? s.trips.length % ROUTE_MARKS.length : mark,
    });
    return s;
  });
}

export function updateTrip(id, patch) {
  update((s) => { s.trips = s.trips.map((t) => (t.id === id ? { ...t, ...patch } : t)); return s; });
}

export function removeTrip(id) {
  update((s) => { s.trips = s.trips.filter((t) => t.id !== id); return s; });
}

export function tripIndex(trip) { return state.trips.findIndex((t) => t.id === trip.id); }
