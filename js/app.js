// app.js: screens, navigation and wiring. The AI pipeline lives in scanner.js,
// on-board help in ride.js, outputs in feedback.js.
import * as store from './storage.js';
import { ROUTE_MARKS } from './storage.js';
import * as fb from './feedback.js';
import * as scanner from './scanner.js';
import * as sources from './sources.js';
import * as tilt from './tilt.js';
import * as ride from './ride.js';
import * as safety from './safety.js';
import * as voice from './voice.js';
import * as power from './power.js';
import * as tracker from './tracker.js';
import { currentPosition } from './geo.js';
import { suggestPlace } from './matcher.js';
import { titleCase, VEHICLE } from './phrases.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const esc = fb.escapeHTML;

// ---------------- sample trips (Metro Manila) ----------------
const SAMPLE_TRIPS = [
  { vehicle: 'jeepney', route: 'CUBAO', via: '', dropOff: 'Cubao, Gateway', lat: 14.6203, lng: 121.0530 },
  { vehicle: 'jeepney', route: 'QUIAPO', via: 'ESPAÑA', dropOff: 'Quiapo Church', lat: 14.5988, lng: 120.9840 },
  { vehicle: 'jeepney', route: 'SM NORTH', via: '', dropOff: 'SM North EDSA', lat: 14.6566, lng: 121.0300 },
  { vehicle: 'tricycle', route: 'BAGBAG TODA', bodyNumber: '127', dropOff: 'Bagbag Elementary School', lat: 14.6987, lng: 121.0270 },
];

// ---------------- navigation ----------------
const SCREENS = ['setup', 'scan', 'ride', 'trips', 'settings'];
function show(name, { focus = true } = {}) {
  if (!SCREENS.includes(name)) name = 'scan';
  if (!store.get().onboarded) name = 'setup';
  for (const s of SCREENS) $(`#screen-${s}`).hidden = s !== name;
  $$('.tabs a').forEach((a) => {
    if (a.dataset.tab === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  $('.tabs').hidden = name === 'setup';
  if (name !== 'scan' && scanner.isRunning()) stopScan();
  if (name === 'trips') renderTrips();
  if (name === 'ride') renderRide();
  if (name === 'settings') renderSettings();
  if (focus) $(`#h-${name}`).focus();
}
window.addEventListener('hashchange', () => show(location.hash.slice(1)));
function go(name) { if (location.hash === `#${name}`) show(name); else location.hash = name; }

// ---------------- setup (needs) ----------------
function renderSetup() {
  const { needs } = store.get();
  $$('input[name=seeing]').forEach((r) => { r.checked = r.value === needs.seeing; });
  $('input[name=moving]').checked = needs.moving;
  $('input[name=memory]').checked = needs.memory;
}
$('#setup-done').addEventListener('click', () => {
  fb.unlockAudio();
  const seeing = ($('input[name=seeing]:checked') || {}).value || 'blind';
  const needs = { seeing, moving: $('input[name=moving]').checked, memory: $('input[name=memory]').checked };
  // Sensible starting outputs for these needs; every one can be changed in Ayos.
  const outputs = {
    speech: seeing !== 'none' || needs.memory,
    vibration: true,
    sound: seeing !== 'none',
    cards: seeing !== 'blind',
  };
  store.update({ needs, outputs, onboarded: true,
    earlyWarnMeters: needs.moving || needs.memory ? 900 : 600 });
  if (!store.get().sampleTripsAdded && !store.get().trips.length) addSamples(false);
  fb.say('Handa na. Nasa Hanap ka. Pindutin ang malaking dilaw na button para maghanap ng sasakyan.', { priority: true, force: true });
  go('scan');
});
$('#redo-setup').addEventListener('click', () => { store.update({ onboarded: false }); renderSetup(); go('setup'); });

// ---------------- scan ----------------
let lastMatch = null;
function scanStatus(text) { $('#scan-status').textContent = text; }

scanner.init({
  canvasEl: $('#frame'), overlayEl: $('#overlay'),
  onEventCb(ev) {
    if (ev.type === 'status') scanStatus(ev.text);
    if (ev.type === 'ocr') $('#ocr-text').textContent = `${ev.text || '(walang nabasa)'}${ev.match ? `  →  ${ev.match}` : ''}`;
    if (ev.type === 'match') {
      lastMatch = ev;
      const b = $('#board-btn');
      b.hidden = false;
      b.textContent = `Nakasakay na ako sa ${titleCase(ev.trip.route)}`;
      scanStatus(`${ev.sure ? '' : 'Hindi sigurado: '}${titleCase(ev.trip.route)} (${VEHICLE[ev.trip.vehicle]})`);
    }
    if (ev.type === 'paused') setScanButton(false);
  },
});

function setScanButton(on) {
  const b = $('#scan-toggle');
  b.setAttribute('aria-pressed', String(on));
  b.textContent = on ? 'Naghahanap… (pindutin para itigil)' : 'Hanapin gamit ang camera';
}

async function startScan(src) {
  fb.unlockAudio();
  if (!store.get().trips.length) {
    fb.say('Wala ka pang naka-save na biyahe. Magdagdag muna sa Biyahe.', { priority: true, force: true });
    go('trips'); return;
  }
  $('#board-btn').hidden = true; lastMatch = null;
  setScanButton(true);
  await scanner.start(src);
}
function stopScan() {
  scanner.stop(); tilt.stop(); setScanButton(false);
}

$('#scan-toggle').addEventListener('click', async () => {
  if (scanner.isRunning()) { stopScan(); fb.say('Itinigil ang paghahanap.'); return; }
  fb.unlockAudio();
  await tilt.requestPermission();
  try {
    const cam = await sources.cameraSource();
    tilt.start((t) => { $('#tilt-status').textContent = t; });
    await startScan(cam);
  } catch (e) {
    console.warn(e);
    setScanButton(false);
    scanStatus('Hindi mabuksan ang camera. Payagan ang camera, o gamitin ang Demo mode sa ibaba.');
    fb.say('Hindi mabuksan ang camera. Payagan ang camera sa browser, o gamitin ang demo mode.', { priority: true });
  }
});
$('#scan-stop').addEventListener('click', () => { stopScan(); fb.say('Itinigil ang paghahanap.'); });
$('#dark-toggle').addEventListener('click', (e) => {
  const on = $('#dark-layer').hidden;
  $('#dark-layer').hidden = !on;
  e.currentTarget.setAttribute('aria-pressed', String(on));
  fb.say(on ? 'Madilim na ang screen. Tuloy ang paghahanap.' : 'Bukas na ang screen.');
});
$('#board-btn').addEventListener('click', () => {
  if (!lastMatch) return;
  stopScan();
  go('ride');
  beginRide(lastMatch.trip);
});

// demo samples
$('#sample-list').innerHTML = sources.SAMPLES.map((s, i) =>
  `<button type="button" data-sample="${i}"><img src="${s.file}" alt="">${esc(s.label)}</button>`).join('');
$('#sample-list').addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-sample]'); if (!btn) return;
  const sample = sources.SAMPLES[+btn.dataset.sample];
  $('#viewer').scrollIntoView({ behavior: 'smooth', block: 'center' });
  await startScan(await sources.sampleSource(sample));
});
$('#upload').addEventListener('change', async (e) => {
  const file = e.target.files[0]; if (!file) return;
  const src = file.type.startsWith('video') ? await sources.videoSource(file) : await sources.photoSource(file);
  e.target.value = '';
  await startScan(src);
});

// ---------------- ride ----------------
function markHTML(trip, size = 44) {
  const m = ROUTE_MARKS[trip.mark % ROUTE_MARKS.length];
  return fb.shapeSVG(m.shape, m.color, size);
}

function renderRide() {
  const active = ride.current();
  $('#ride-pick').hidden = !!active;
  $('#ride-active').hidden = !active;
  const trips = store.get().trips;
  $('#ride-trips').innerHTML = trips.length
    ? trips.map((t) => `<button type="button" data-trip="${t.id}">${markHTML(t)}<span>${esc(titleCase(t.dropOff || t.route))}<br><small>${VEHICLE[t.vehicle]} ${esc(titleCase(t.route))}</small></span></button>`).join('')
    : '<p>Wala pang biyahe. Magdagdag sa <a href="#trips">Biyahe</a>.</p>';
}
$('#ride-trips').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-trip]'); if (!b) return;
  beginRide(store.get().trips.find((t) => t.id === b.dataset.trip));
});

function beginRide(trip) {
  fb.unlockAudio();
  ride.startRide(trip, {
    simulate: $('#ride-simulate').checked,
    onUpdateCb: (u) => { $('#ride-status').textContent = u.text; },
  });
  ride.listenShake(true);
  $('#ride-status').textContent = `Bababa sa ${titleCase(trip.dropOff || trip.route)}`;
  const img = $('#ride-landmark');
  img.hidden = !trip.landmarkPhoto;
  if (trip.landmarkPhoto) { img.src = trip.landmarkPhoto; img.alt = `Palatandaan ng babaan: ${trip.dropOff}`; }
  renderRide();
}
$('#para-btn').addEventListener('click', () => ride.paraPo());
$('#ride-end').addEventListener('click', () => { ride.endRide(); ride.listenShake(false); renderRide(); });
$('#sms-btn').addEventListener('click', () => { const t = ride.current(); if (t) safety.tellFamily(t); });

// pocket mode: dark screen; double tap anywhere = PARA PO; long press to exit
let lastTap = 0, pressTimer = null;
$('#pocket-btn').addEventListener('click', () => {
  $('#pocket').hidden = false;
  fb.say('Pocket mode. Mag-vibrate ang telepono bago ang babaan. I-double tap para sa Para po. Pindutin nang matagal para lumabas.', { priority: true, force: true });
});
$('#pocket').addEventListener('pointerdown', () => {
  const now = Date.now();
  if (now - lastTap < 400) { ride.paraPo(); lastTap = 0; } else lastTap = now;
  pressTimer = setTimeout(() => { $('#pocket').hidden = true; fb.say('Lumabas sa pocket mode.', { force: true }); }, 1200);
});
['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => $('#pocket').addEventListener(ev, () => clearTimeout(pressTimer)));
// double tap on the ride screen itself also says PARA PO
$('#ride-status').addEventListener('dblclick', () => ride.paraPo());

// ---------------- trips ----------------
let editingId = null;
let pendingPhoto = null;

function renderTrips() {
  const trips = store.get().trips;
  $('#trip-list').innerHTML = trips.length ? trips.map((t) => `
    <li>
      ${markHTML(t, 52)}
      <div class="info">
        <div class="route">${esc(titleCase(t.route))}</div>
        <div>${VEHICLE[t.vehicle]}${t.via ? ` · via ${esc(titleCase(t.via))}` : ''}${t.bodyNumber ? ` · no. ${esc(t.bodyNumber)}` : ''}</div>
        <div class="small">Babaan: ${esc(t.dropOff || '—')}${t.lat != null ? ' · may GPS' : ' · walang GPS'} · ${ROUTE_MARKS[t.mark % ROUTE_MARKS.length].name}</div>
      </div>
      <div class="actions">
        <button type="button" data-edit="${t.id}" aria-label="Baguhin ${esc(t.route)}">Baguhin</button>
        <button type="button" data-del="${t.id}" aria-label="Burahin ${esc(t.route)}">Burahin</button>
      </div>
    </li>`).join('') : '<li>Wala pang biyahe. Magdagdag sa ibaba, o idagdag ang mga halimbawa.</li>';
}
$('#trip-list').addEventListener('click', (e) => {
  const del = e.target.closest('[data-del]'); const ed = e.target.closest('[data-edit]');
  if (del) { store.removeTrip(del.dataset.del); renderTrips(); fb.say('Binura.'); }
  if (ed) openTripForm(store.get().trips.find((t) => t.id === ed.dataset.edit));
});

function openTripForm(trip = null) {
  const f = $('#trip-form');
  editingId = trip ? trip.id : null; pendingPhoto = null;
  f.reset();
  $('#trip-form-title').textContent = trip ? 'Baguhin ang biyahe' : 'Bagong biyahe';
  if (trip) {
    f.vehicle.value = trip.vehicle; f.route.value = trip.route; f.via.value = trip.via || '';
    f.bodyNumber.value = trip.bodyNumber || ''; f.dropOff.value = trip.dropOff || '';
    f.coords.value = trip.lat != null ? `${trip.lat}, ${trip.lng}` : '';
  }
  f.classList.toggle('is-tricycle', f.vehicle.value === 'tricycle');
  f.hidden = false;
  f.route.focus();
}
$('#add-trip').addEventListener('click', () => openTripForm());
$('#trip-cancel').addEventListener('click', () => { $('#trip-form').hidden = true; $('#add-trip').focus(); });
$('#trip-form').addEventListener('change', (e) => {
  if (e.target.name === 'vehicle') $('#trip-form').classList.toggle('is-tricycle', e.target.value === 'tricycle');
  if (e.target.name === 'photo' && e.target.files[0]) shrinkPhoto(e.target.files[0]).then((d) => { pendingPhoto = d; });
});
$('#trip-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  const m = f.coords.value.match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
  const data = {
    vehicle: f.vehicle.value,
    route: suggestPlace(f.route.value),
    via: f.via.value.trim() ? suggestPlace(f.via.value) : '',
    bodyNumber: f.bodyNumber.value.replace(/\D/g, ''),
    dropOff: f.dropOff.value.trim(),
    lat: m ? parseFloat(m[1]) : null, lng: m ? parseFloat(m[2]) : null,
  };
  if (pendingPhoto) data.landmarkPhoto = pendingPhoto;
  if (editingId) store.updateTrip(editingId, data); else store.addTrip(data);
  f.hidden = true;
  renderTrips();
  fb.say(`Na-save ang biyahe: ${titleCase(data.route)}.`, { priority: true });
  $('#add-trip').focus();
});
$('#use-here').addEventListener('click', async () => {
  try {
    const p = await currentPosition();
    $('#trip-form').coords.value = `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`;
    fb.say('Nakuha ang lokasyon.');
  } catch { fb.say('Hindi makuha ang lokasyon. Buksan ang Location.', { priority: true }); }
});
// voice input for route, via and drop-off
$$('.mic').forEach((b) => b.addEventListener('click', async () => {
  const input = $('#trip-form')[b.dataset.for];
  try {
    b.classList.add('listening');
    fb.say('Magsalita na.', { priority: true, force: true });
    await new Promise((r) => setTimeout(r, 700));
    const alts = await voice.listenOnce();
    if (alts.length) {
      input.value = b.dataset.for === 'dropOff' ? alts[0] : suggestPlace(alts[0]);
      fb.say(`Narinig ko: ${input.value}`, { force: true });
    }
  } catch (e) {
    fb.say('Hindi gumana ang voice input dito. I-type na lang.', { force: true });
  } finally { b.classList.remove('listening'); }
}));

function addSamples(announce = true) {
  for (const t of SAMPLE_TRIPS) if (!store.get().trips.some((x) => x.route === t.route)) store.addTrip(t);
  store.update({ sampleTripsAdded: true });
  renderTrips();
  if (announce) fb.say('Naidagdag ang mga halimbawang biyahe.');
}
$('#add-samples').addEventListener('click', () => addSamples());

function shrinkPhoto(file, max = 640) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', 0.7));
    };
    img.src = URL.createObjectURL(file);
  });
}

// ---------------- settings ----------------
function renderSettings() {
  const s = store.get();
  $$('[data-output]').forEach((c) => { c.checked = !!s.outputs[c.dataset.output]; });
  $('#opt-sr').checked = s.useScreenReader;
  $('#opt-rate').value = s.speechRate;
  $('#opt-warn').value = String(s.earlyWarnMeters);
  $('#opt-family').value = s.familyNumber;
}
$$('[data-output]').forEach((c) => c.addEventListener('change', () =>
  store.update((s) => { s.outputs[c.dataset.output] = c.checked; return s; })));
$('#opt-sr').addEventListener('change', (e) => store.update({ useScreenReader: e.target.checked }));
$('#opt-rate').addEventListener('change', (e) => { store.update({ speechRate: +e.target.value }); fb.say('Ganito kabilis.', { dedupeMs: 0 }); });
$('#opt-warn').addEventListener('change', (e) => store.update({ earlyWarnMeters: +e.target.value }));
$('#opt-family').addEventListener('change', (e) => store.update({ familyNumber: e.target.value }));
$('#test-outputs').addEventListener('click', () => {
  fb.unlockAudio();
  const trip = store.get().trips[0] || { mark: 0, route: 'CUBAO' };
  fb.routeAlert({ trip, text: `${titleCase(trip.route)}, nakahinto, sa kanan, mga 3 metro.`,
    cardTitle: titleCase(trip.route), cardDetail: 'nakahinto · sa kanan · mga 3 metro' });
});
$('#reset-all').addEventListener('click', () => {
  if (!confirm('Burahin lahat ng biyahe at setting?')) return;
  store.reset(); renderSetup(); go('setup');
});

// ---------------- global: card, lost, voice commands ----------------
$('#alert-card').addEventListener('click', fb.hideCard);
$('#btn-lost').addEventListener('click', () => safety.imLost());

let lastSpoken = '';
$('#btn-voice').addEventListener('click', async () => {
  fb.unlockAudio();
  const b = $('#btn-voice');
  if (!voice.supported) { fb.say('Walang voice command sa browser na ito. Subukan ang Chrome.', { force: true }); return; }
  try {
    b.classList.add('listening');
    fb.stopSpeaking();
    const cmd = voice.parseCommand(await voice.listenOnce());
    if (!cmd) { fb.say('Hindi ko naintindihan. Sabihin: hanap, sakay, para, tulong, o biyahe.', { force: true }); return; }
    runCommand(cmd.action);
  } catch { fb.say('Hindi gumana ang mikropono.', { force: true }); } finally { b.classList.remove('listening'); }
});
function runCommand(action) {
  switch (action) {
    case 'scan': go('scan'); $('#scan-toggle').click(); break;
    case 'stop': stopScan(); fb.say('Itinigil.'); break;
    case 'ride': go('ride'); fb.say('Saan ka bababa? Pumili sa listahan.', { force: true }); break;
    case 'para': ride.paraPo(); break;
    case 'lost': safety.imLost(); break;
    case 'trips': go('trips'); break;
    case 'settings': go('settings'); break;
    case 'repeat': { const li = $('#said-log li'); if (li) fb.say(li.textContent.replace(/^\S+\s+/, ''), { force: true, dedupeMs: 0 }); break; }
  }
}

document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fb.hideCard(); });

// ---------------- start ----------------
power.watchBattery((low) => {
  if (low) fb.say('Mahina ang baterya. Mas mabagal ang paghahanap para makatipid.', { force: true });
});
renderSetup();
show(location.hash.slice(1) || 'scan', { focus: false });

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
}
window.sakai = { store, fb, scanner };   // for debugging in the browser console
window.sakai_tracks = () => tracker.all();
