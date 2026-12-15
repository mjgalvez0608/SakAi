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
import * as notify from './notify.js';
import * as voice from './voice.js';
import * as power from './power.js';
import * as tracker from './tracker.js';
import { currentPosition } from './geo.js';
import * as ridemap from './ridemap.js';
import * as places from './places.js';
import { suggestPlace } from './matcher.js';
import { titleCase, VEHICLE } from './phrases.js';
import * as activity from './activity.js';
import * as dashboard from './dashboard.js';
import * as auth from './auth.js';
import { APP_VERSION, SUPPORT_EMAIL, SUPPORT_SMS } from './config.js';
import { icon, hydrateIcons } from './icons.js';
import { t as tr, lang, setLang, start as startI18n } from './i18n.js';
startI18n();

hydrateIcons();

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
const SCREENS = ['signup', 'login', 'forgot', 'recovery', 'setup', 'home', 'help', 'scan', 'ride', 'trips', 'activity', 'settings', 'terms'];
function show(name, { focus = true } = {}) {
  if (!SCREENS.includes(name)) name = 'home';
  const authScreen = ['signup', 'login', 'forgot'].includes(name);
  const pendingCode = sessionStorage.getItem('sakai.pendingCode');
  if (!auth.current()) { if (!authScreen) name = auth.hasAccounts() ? 'login' : 'signup'; }
  else if (pendingCode) name = 'recovery';
  else if (authScreen || name === 'recovery' || !store.get().onboarded) name = store.get().onboarded ? (authScreen || name === 'recovery' ? 'home' : name) : 'setup';
  for (const s of SCREENS) $(`#screen-${s}`).hidden = s !== name;
  $$('.side-nav a, .terms-link, .bottom-tabs a').forEach((a) => {
    if (a.dataset.tab === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  document.body.classList.toggle('is-setup', name === 'setup');
  document.body.classList.toggle('is-auth', ['signup', 'login', 'forgot', 'recovery'].includes(name));
  if (name === 'recovery') renderRecovery();
  if (name === 'help') renderHelp();
  closeDrawer();
  if (name !== 'scan' && scanner.isRunning()) stopScan();
  if (name === 'home') dashboard.render();
  if (name === 'trips') renderTrips();
  if (name === 'ride') renderRide();
  if (name === 'settings') renderSettings();
  if (name === 'activity') renderActivity();
  renderProfile();
  if (focus) $(`#h-${name}`).focus();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', () => show(location.hash.slice(1)));
function go(name) { if (location.hash === `#${name}`) show(name); else location.hash = name; }

// side menu (drawer on phones, fixed on wide screens)
function openDrawer() {
  $('#drawer').classList.add('open'); $('#scrim').hidden = false;
  $('#menu-btn').setAttribute('aria-expanded', 'true');
  $('#drawer .side-nav a').focus();
}
function closeDrawer() {
  if (!$('#drawer').classList.contains('open')) return;
  $('#drawer').classList.remove('open'); $('#scrim').hidden = true;
  $('#menu-btn').setAttribute('aria-expanded', 'false');
}
$('#menu-btn').addEventListener('click', openDrawer);
$('#drawer-close').addEventListener('click', () => { closeDrawer(); $('#menu-btn').focus(); });
$('#scrim').addEventListener('click', closeDrawer);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeDrawer(); fb.hideCard(); } });

const NEED_LABEL = { blind: 'Bulag', low: 'Malabo ang paningin', none: '' };
function renderProfile() {
  const s = store.get();
  const name = s.name || auth.currentName() || 'Kaibigan';
  $('#profile-name').textContent = name;
  $('#avatar').textContent = name.trim().charAt(0).toUpperCase() || 'S';
  $('#profile-needs').textContent = [NEED_LABEL[s.needs.seeing], s.needs.moving && 'Paggalaw', s.needs.memory && 'Memorya'].filter(Boolean).join(' · ');
}

// ---------------- sign up / log in (accounts stay on this phone) ----------------
function authError(id, msg) {
  $(id).textContent = msg;
  fb.say(msg, { priority: true, force: true });
}
function restart(hash) { location.hash = hash; location.reload(); }
$('#signup-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    const code = await auth.signUp({ name: f.name.value, email: f.email.value, password: f.password.value });
    sessionStorage.setItem('sakai.pendingCode', code);
    restart('recovery');
  } catch (err) { authError('#signup-error', err.message); }
});
$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    await auth.logIn({ email: f.email.value, password: f.password.value });
    restart('home');
  } catch (err) { authError('#login-error', err.message); }
});
$$('.guest-btn').forEach((b) => b.addEventListener('click', () => { auth.continueAsGuest(); restart('home'); }));
$('#logout').addEventListener('click', () => { auth.logOut(); restart('login'); });
// show or hide the password
$$('.pw-eye').forEach((b) => b.addEventListener('click', () => {
  const input = document.getElementById(b.dataset.for);
  const reveal = input.type === 'password';
  input.type = reveal ? 'text' : 'password';
  b.setAttribute('aria-pressed', String(reveal));
  b.setAttribute('aria-label', reveal ? 'Itago ang password' : 'Ipakita ang password');
  b.innerHTML = icon(reveal ? 'eye-off' : 'eye');
}));
// say your name instead of typing it
$$('.mic-fill').forEach((b) => b.addEventListener('click', async () => {
  try {
    b.classList.add('listening');
    const alts = await voice.listenOnce();
    if (alts.length) { document.getElementById(b.dataset.for).value = alts[0]; fb.say(tr('Narinig ko: {0}', alts[0]), { force: true }); }
  } catch { fb.say('Hindi gumana ang voice input dito. I-type na lang.', { force: true }); } finally { b.classList.remove('listening'); }
}));

// ---------------- recovery code, forgot password ----------------
function renderRecovery() {
  const code = sessionStorage.getItem('sakai.pendingCode') || '';
  $('#recovery-code').textContent = code;
}
function spellCode(code) { return code.split('').map((c) => (c === '-' ? '.' : c)).join(', '); }
$('#code-read').addEventListener('click', () => {
  fb.unlockAudio();
  const code = sessionStorage.getItem('sakai.pendingCode') || '';
  fb.say(tr('Ang recovery code mo ay: {0}. Uulitin ko: {0}.', spellCode(code)), { priority: true, force: true, dedupeMs: 0 });
});
$('#code-copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(sessionStorage.getItem('sakai.pendingCode') || ''); fb.say('Nakopya ang code.', { force: true }); }
  catch { fb.say('Hindi makopya dito. Isulat na lang ang code.', { force: true }); }
});
$('#code-family').addEventListener('click', async () => {
  const text = tr('SakAi recovery code ni {0}: {1}. Pakitago po.', auth.currentName(), sessionStorage.getItem('sakai.pendingCode'));
  if (navigator.share) { try { await navigator.share({ text }); } catch { /* cancelled */ } }
  else window.location.href = `sms:?body=${encodeURIComponent(text)}`;
});
$('#code-done').addEventListener('click', () => { sessionStorage.removeItem('sakai.pendingCode'); go(store.get().onboarded ? 'home' : 'setup'); });

$('#forgot-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    const code = await auth.recover({ email: f.email.value, code: f.code.value, password: f.password.value });
    sessionStorage.setItem('sakai.pendingCode', code);
    restart('recovery');
  } catch (err) { authError('#forgot-error', err.message); }
});

// ---------------- help & support ----------------
function renderHelp() {
  const guest = auth.isGuest();
  $('#acct-who').textContent = guest
    ? 'Gumagamit ka nang walang account. Puwede mo pa ring i-export at i-import ang mga ruta mo.'
    : tr('Naka-log in bilang {0} ({1}).', auth.currentName(), auth.currentEmail());
  $$('.acct-only').forEach((el) => { el.hidden = guest; });
  $('#ct-to').textContent = `${tr('Papunta sa:')} ${SUPPORT_EMAIL}${SUPPORT_SMS ? ` o ${SUPPORT_SMS}` : ''}`;
  $('#ct-sms').hidden = !SUPPORT_SMS;
}
$('#change-pw-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await auth.changePassword($('#cp-old').value, $('#cp-new').value);
    e.target.reset(); $('#cp-error').textContent = '';
    fb.say('Napalitan na ang password.', { priority: true, force: true });
    fb.showCard({ title: 'Tapos na', detail: 'Napalitan na ang password.', kind: 'info', ms: 3000, force: true });
  } catch (err) { authError('#cp-error', err.message); }
});
$('#new-code-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const code = await auth.newCode($('#nc-pw').value);
    e.target.reset(); sessionStorage.setItem('sakai.pendingCode', code); go('recovery');
  } catch (err) { authError('#nc-error', err.message); }
});
$('#export-btn').addEventListener('click', () => {
  const data = auth.exportAccount();
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `sakai-account-${(data.email || 'guest').replace(/[^a-z0-9]+/gi, '-')}-${new Date().toLocaleDateString('en-CA')}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  fb.say('Na-save ang file. Ilipat ito sa bagong telepono.', { priority: true, force: true });
});
$$('.import-file').forEach((input) => input.addEventListener('change', async () => {
  const file = input.files[0]; if (!file) return;
  try {
    const who = auth.importAccount(JSON.parse(await file.text()));
    fb.say(who === 'guest' ? 'Nailipat ang mga ruta.' : 'Nailipat ang account. Mag-log in gamit ang dati mong password.', { force: true });
    if (who !== 'guest') auth.logOut();
    restart(who === 'guest' ? 'home' : 'login');
  } catch (err) { fb.say(err.message || 'Hindi mabasa ang file.', { priority: true, force: true }); }
  input.value = '';
}));
$('#delete-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try { await auth.deleteAccount($('#del-pw').value); restart(auth.hasAccounts() ? 'login' : 'signup'); }
  catch (err) { authError('#del-error', err.message); }
});
function supportBody() {
  const s = store.get();
  return `${$('#ct-msg').value.trim() || '(isulat dito ang problema)'}\n\n---\nPara sa SakAi team (walang password dito):\nApp: SakAi ${APP_VERSION}\nAccount: ${auth.currentEmail() || 'walang account'}\nMga ruta: ${s.trips.length}\nDevice: ${navigator.userAgent}\nScreen: ${screen.width}x${screen.height}\nPetsa: ${new Date().toLocaleString('en-PH')}`;
}
$('#contact-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const subject = `[SakAi] ${$('#ct-topic').value}`;
  window.location.href = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(supportBody())}`;
});
$('#ct-sms').addEventListener('click', () => {
  const sep = /iPhone|iPad/.test(navigator.userAgent) ? '&' : '?';
  window.location.href = `sms:${SUPPORT_SMS}${sep}body=${encodeURIComponent(`[SakAi] ${$('#ct-topic').value}: ${$('#ct-msg').value.trim()} (app ${APP_VERSION})`)}`;
});

// ---------------- setup (needs) ----------------
// Setup is a step-by-step wizard: one question per screen, read aloud.
const WIZ_STEPS = 4;
const WIZ_Q = ['Ano ang pangalan mo?', 'Paano ang paningin mo? Bulag, malabo ang paningin, o nakakakita?',
  'May iba ka pang pangangailangan? Paggalaw o memorya. Puwedeng wala.',
  'Sino ang emergency contact mo? Ilagay ang pangalan, email at numero nila.'];
let wizStep = 1;
function showStep(n, speak = true) {
  wizStep = Math.max(1, Math.min(WIZ_STEPS, n));
  $$('#screen-setup .wiz-step').forEach((s) => { s.hidden = +s.dataset.step !== wizStep; });
  $('#wiz-count').textContent = tr('Hakbang {0} ng {1}', wizStep, WIZ_STEPS);
  $('#wiz-bar').style.width = `${(wizStep / WIZ_STEPS) * 100}%`;
  $('#wiz-back').hidden = wizStep === 1;
  $('#wiz-next').hidden = wizStep === WIZ_STEPS;
  $('#setup-done').hidden = wizStep !== WIZ_STEPS;
  const step = $(`#screen-setup .wiz-step[data-step="${wizStep}"]`);
  const first = step.querySelector('input:checked') || step.querySelector('input');
  if (first) first.focus({ preventScroll: true });
  window.scrollTo(0, 0);
  if (speak) fb.say(`${tr('Hakbang {0} ng {1}', wizStep, WIZ_STEPS)}. ${tr(WIZ_Q[wizStep - 1])}`, { priority: true });
}
$('#wiz-next').addEventListener('click', () => {
  fb.unlockAudio();
  if (wizStep === 2 && !$('input[name=seeing]:checked')) {
    const e = $('#wiz-pick'); e.textContent = tr('Pumili ng isa.'); e.hidden = false; fb.say(e.textContent, { priority: true, force: true }); return;
  }
  $('#wiz-pick').hidden = true;
  showStep(wizStep + 1);
});
$('#wiz-back').addEventListener('click', () => showStep(wizStep - 1));
$('#setup-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#wiz-next').click(); } });
$$('input[name=seeing]').forEach((r) => r.addEventListener('change', () => { $('#wiz-pick').hidden = true; }));

function renderSetup() {
  const { needs } = store.get();
  $$('input[name=seeing]').forEach((r) => { r.checked = r.value === needs.seeing; });
  $('input[name=moving]').checked = needs.moving;
  $('input[name=memory]').checked = needs.memory;
  $('#setup-name').value = store.get().name || auth.currentName();
  const s = store.get();
  $('#setup-ec-name').value = s.emergencyName; $('#setup-ec-email').value = s.emergencyEmail; $('#setup-ec-phone').value = s.familyNumber;
  $('#setup-ec-error').hidden = true; delete $('#setup-done').dataset.skipOk;
  showStep(1, false);
}
$('#setup-done').addEventListener('click', () => {
  fb.unlockAudio();
  const ecEmail = $('#setup-ec-email').value.trim();
  const err = $('#setup-ec-error');
  if (ecEmail && !notify.isEmail(ecEmail)) {
    err.textContent = 'Mukhang mali ang email ng contact. Pakitingnan ulit.'; err.hidden = false;
    fb.say(err.textContent, { priority: true, force: true }); $('#setup-ec-email').focus(); return;
  }
  if (!ecEmail && !$('#setup-done').dataset.skipOk) {
    $('#setup-done').dataset.skipOk = '1';
    err.textContent = 'Wala pang email ng emergency contact. Ilagay ito para ma-abisuhan ang pamilya mo, o pindutin ulit ang Simulan para mamaya na lang.'; err.hidden = false;
    fb.say(err.textContent, { priority: true, force: true }); $('#setup-ec-email').focus(); return;
  }
  const hadEmail = store.get().emergencyEmail;
  store.update({ emergencyName: $('#setup-ec-name').value.trim(), emergencyEmail: ecEmail, familyNumber: $('#setup-ec-phone').value.trim() });

  const seeing = ($('input[name=seeing]:checked') || {}).value || 'blind';
  const needs = { seeing, moving: $('input[name=moving]').checked, memory: $('input[name=memory]').checked };
  // Sensible starting outputs for these needs; every one can be changed in Ayos.
  const outputs = {
    speech: seeing !== 'none' || needs.memory,
    vibration: true,
    sound: seeing !== 'none',
    cards: seeing !== 'blind',
  };
  store.update({ needs, outputs, onboarded: true, name: $('#setup-name').value.trim(),
    earlyWarnMeters: needs.moving || needs.memory ? 900 : 600 });
  if (!store.get().sampleTripsAdded && !store.get().trips.length) addSamples(false);
  fb.say('Handa na. Sabihin o i-type kung saan ka papunta.', { priority: true, force: true });
  go('home');
  // first email to a new address asks the contact to confirm once (activation)
  if (ecEmail && ecEmail !== hadEmail) notify.emailFamily('test');
});
$('#redo-setup').addEventListener('click', () => { store.update({ onboarded: false }); renderSetup(); go('setup'); });

// ---------------- scan ----------------
let lastMatch = null;
function scanStatus(text) { $('#scan-status').textContent = text; }

scanner.init({
  canvasEl: $('#frame'), overlayEl: $('#overlay'),
  onEventCb(ev) {
    if (ev.type === 'status') { scanStatus(ev.text); $('#skel-caption').textContent = ev.text; }
    if (ev.type === 'loading') { $('#viewer-skel').hidden = !ev.on; $('#viewer').setAttribute('aria-busy', String(ev.on)); }
    if (ev.type === 'ocr') $('#ocr-live-text').textContent = `${ev.text || tr('(walang nabasa)')}${ev.match ? `  →  ${titleCase(ev.match)}` : ''}`;
    if (ev.type === 'ocr') $('#ocr-text').textContent = `${ev.text || '(walang nabasa)'}${ev.match ? `  →  ${ev.match}` : ''}`;
    if (ev.type === 'match') {
      lastMatch = ev;
      const b = $('#board-btn');
      b.hidden = false;
      b.querySelector('span').textContent = tr('Sumakay na sa {0}', titleCase(ev.trip.route));
      activity.log(ev.sure ? 'seen' : 'maybe', `${ev.sure ? tr('Nakita') : tr('Hindi sigurado')}: ${titleCase(ev.trip.route)}`,
        ev.sure ? tr('{0} papuntang {1}', VEHICLE[ev.trip.vehicle], titleCase(ev.trip.dropOff || ev.trip.route)) : 'Nagtanong sa pinto');
      scanStatus(`${ev.sure ? '' : tr('Hindi sigurado: ')}${titleCase(ev.trip.route)} (${VEHICLE[ev.trip.vehicle]})`);
    }
    if (ev.type === 'paused') setScanButton(false);
  },
});

function setScanButton(on) {
  const b = $('#scan-toggle');
  b.setAttribute('aria-pressed', String(on));
  b.querySelector('span').textContent = on ? 'Naghahanap… Itigil' : 'Simulan gamit ang camera';
}

async function startScan(src) {
  fb.unlockAudio();
  if (!store.get().trips.length) {
    fb.say('Wala ka pang naka-save na biyahe. Magdagdag muna sa Biyahe.', { priority: true, force: true });
    go('trips'); return;
  }
  $('#board-btn').hidden = true; lastMatch = null;
  $('#viewer-empty').hidden = true;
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
  // Pocket mode is a visual control: only offered to commuters who said they can see.
  // Blind and low-vision commuters use double-tap / shake for PARA PO instead.
  $('#pocket-btn').hidden = store.get().needs.seeing !== 'none';
  $('#ride-pick').hidden = !!active;
  $('#ride-active').hidden = !active;
  const trips = store.get().trips;
  $('#ride-trips').innerHTML = trips.length
    ? trips.map((t) => `<button type="button" data-trip="${t.id}">${markHTML(t, 48)}<span>${esc(titleCase(t.dropOff || t.route))}<small>${VEHICLE[t.vehicle]} ${esc(titleCase(t.route))}</small></span></button>`).join('')
    : '<p class="empty">Wala pang ruta. Magdagdag sa <a href="#trips">Mga ruta</a>.</p>';
}
$('#ride-trips').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-trip]'); if (!b) return;
  beginRide(store.get().trips.find((t) => t.id === b.dataset.trip));
});

let rideStart = null, arrivedMailed = false;
function beginRide(trip) {
  fb.unlockAudio();
  rideStart = null; arrivedMailed = false;
  notify.emailFamily('board', trip);
  const drop = titleCase(trip.dropOff || trip.route);
  $('#ride-dest').textContent = tr('Papuntang {0}', drop);
  $('#ride-status').textContent = 'Kinukuha ang GPS…';
  $('#ride-bar').style.width = '0%';
  ride.startRide(trip, {
    simulate: $('#ride-simulate').checked,
    onUpdateCb: (u) => {
      if (u.meters == null) { $('#ride-status').textContent = u.text; $('#ride-gps').textContent = ''; return; }
      if (u.pos) ridemap.update(u.pos);
      $('#ride-gps').textContent = u.simulated ? tr('Demo GPS (gaya-gaya)')
        : u.acc > 150 ? tr('GPS ±{0} m: mahina ang signal, hinihintay na luminaw', Math.round(u.acc)) : tr('Live GPS ±{0} m', Math.round(u.acc || 0));
      if (rideStart == null) rideStart = u.meters;
      $('#ride-status').textContent = u.meters > 1000 ? tr('{0} km pa', (u.meters / 1000).toFixed(1)) : u.meters > 50 ? tr('{0} metro pa', u.meters) : 'Nandito na';
      $('#ride-bar').style.width = `${Math.min(100, Math.round(100 * (1 - u.meters / Math.max(rideStart, 1))))}%`;
      if (u.meters <= 50) {
        activity.log('arrive', tr('Nakarating sa {0}', drop), u.simulated ? 'Demo' : '');
        if (!arrivedMailed) { arrivedMailed = true; notify.emailFamily('arrive', trip); }
      }
    },
  });
  activity.log('ride', tr('Sumakay papuntang {0}', drop), `${VEHICLE[trip.vehicle]} ${titleCase(trip.route)}`);
  ride.listenShake(true);
  const img = $('#ride-landmark');
  img.hidden = !trip.landmarkPhoto;
  if (trip.landmarkPhoto) { img.src = trip.landmarkPhoto; img.alt = tr('Palatandaan ng babaan: {0}', trip.dropOff); }
  renderRide();
  const hasSpot = trip.lat != null;
  $('.ride-map-wrap').hidden = !hasSpot; $('.ride-hint').hidden = !hasSpot;
  if (hasSpot) requestAnimationFrame(() => ridemap.start(trip, moveRideDrop));
}

// Long press on the ride map: the drop-off moves there and the alerts start over.
async function moveRideDrop(lat, lng) {
  ride.moveDrop(lat, lng); ridemap.setDrop(lat, lng);
  rideStart = null; arrivedMailed = false;
  fb.say('Inilipat ang babaan. Magbababala ulit ako bago dumating.', { priority: true, force: true });
  try {
    const name = await places.reverse(lat, lng);
    if (name && ride.current()) { ride.moveDrop(lat, lng, name); $('#ride-dest').textContent = tr('Papuntang {0}', name); }
  } catch { /* offline: keep the old name */ }
}
$('#ride-center').addEventListener('click', () => ridemap.fit());
$('#para-btn').addEventListener('click', () => { ride.paraPo(); activity.log('para', 'PARA PO', 'Pinindot ang PARA PO'); });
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
$('#screen-ride').addEventListener('dblclick', (e) => { if (!e.target.closest('button, a, input') && ride.current()) ride.paraPo(); });

// ---------------- trips ----------------
let editingId = null;
let pendingPhoto = null;

function renderTrips() {
  const trips = store.get().trips;
  $('#trip-list').innerHTML = trips.length ? trips.map((t) => `
    <li>
      ${markHTML(t, 48)}
      <div class="info">
        <div class="route">${esc(titleCase(t.route))}</div>
        <div class="meta">${VEHICLE[t.vehicle]}${t.via ? ` · via ${esc(titleCase(t.via))}` : ''}${t.bodyNumber ? ` · no. ${esc(t.bodyNumber)}` : ''}</div>
        <div class="meta">${tr('Babaan:')} ${esc(t.dropOff || tr('wala pa'))}${t.lat != null ? '' : tr(' · walang GPS')}</div>
      </div>
      <div class="actions">
        <button type="button" class="round-btn" data-edit="${t.id}" aria-label="${tr('Baguhin {0}', esc(t.route))}">${icon('pencil', 22)}</button>
        <button type="button" class="round-btn" data-del="${t.id}" aria-label="${tr('Burahin {0}', esc(t.route))}">${icon('trash-2', 22)}</button>
      </div>
    </li>`).join('') : '<li class="empty">Wala pang ruta.</li>';
}
$('#trip-list').addEventListener('click', (e) => {
  const del = e.target.closest('[data-del]'); const ed = e.target.closest('[data-edit]');
  if (del && !confirmDelete(del.dataset.del)) return;
  if (del) { store.removeTrip(del.dataset.del); renderTrips(); fb.say('Binura.'); }
  if (ed) openTripForm(store.get().trips.find((t) => t.id === ed.dataset.edit));
});

function openTripForm(trip = null) {
  const f = $('#trip-form');
  editingId = trip ? trip.id : null; pendingPhoto = null;
  f.reset();
  $('#trip-form-title').textContent = trip ? 'Baguhin ang ruta' : 'Bagong ruta';
  if (trip) {
    f.vehicle.value = trip.vehicle; f.route.value = trip.route; f.via.value = trip.via || '';
    f.bodyNumber.value = trip.bodyNumber || ''; f.dropOff.value = trip.dropOff || '';
    f.coords.value = trip.lat != null ? `${trip.lat}, ${trip.lng}` : '';
  }
  f.classList.toggle('is-tricycle', f.vehicle.value === 'tricycle');
  f.hidden = false;
  f.route.focus();
  requestAnimationFrame(syncTripMap);
}

// ---- drop-off picker on the trip form: tap the map, or search a place by name ----
let tripMap = null, tripPin = null;
function tripCoords() {
  const m = $('#trip-form').coords.value.match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
  return m ? [parseFloat(m[1]), parseFloat(m[2])] : null;
}
function syncTripMap() {
  if (!window.L) return;
  if (!tripMap) {
    tripMap = L.map('trip-map', { zoomControl: true, attributionControl: true }).setView([14.6091, 121.0223], 12);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(tripMap);
    tripMap.on('click', (e) => setTripSpot(e.latlng.lat, e.latlng.lng, null, true));
  }
  tripMap.invalidateSize();
  const c = tripCoords();
  if (c) { placeTripPin(c); tripMap.setView(c, 16); }
  else {
    if (tripPin) { tripPin.remove(); tripPin = null; }
    currentPosition(6000).then((p) => { if (!tripCoords()) tripMap.setView([p.lat, p.lng], 15); }).catch(() => {});
  }
}
function placeTripPin(ll) {
  const html = '<svg viewBox="0 0 32 42" width="34" height="45" aria-hidden="true"><path d="M16 41 C16 41 2 25.5 2 15 A14 14 0 0 1 30 15 C30 25.5 16 41 16 41 Z" fill="#1951FC" stroke="#fff" stroke-width="2"/><circle cx="16" cy="15" r="5.5" fill="#fff"/></svg>';
  const icon = L.divIcon({ className: 'pin stop-pin', html, iconSize: [34, 45], iconAnchor: [17, 44] });
  if (tripPin) tripPin.setLatLng(ll); else tripPin = L.marker(ll, { icon, keyboard: false }).addTo(tripMap);
}
async function setTripSpot(lat, lng, name, lookUpName) {
  const f = $('#trip-form');
  f.coords.value = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
  placeTripPin([lat, lng]);
  if (name && !f.dropOff.value.trim()) f.dropOff.value = name;
  fb.say(tr('Nailagay ang babaan{0}.', name ? `: ${name}` : ''), { priority: true });
  if (lookUpName && !f.dropOff.value.trim()) {
    try { const n = await places.reverse(lat, lng); if (n && !f.dropOff.value.trim()) { f.dropOff.value = n; fb.say(tr('Nailagay ang babaan{0}.', `: ${n}`)); } } catch { /* offline */ }
  }
}
$('#trip-form').coords.addEventListener('change', () => { const c = tripCoords(); if (c && tripMap) { placeTripPin(c); tripMap.setView(c, 16); } });
$('#find-drop').addEventListener('click', async () => {
  const f = $('#trip-form'); const q = f.dropOff.value.trim();
  if (!q) { fb.say('Isulat muna kung saan bababa, saka pindutin ang Hanapin sa mapa.', { priority: true, force: true }); f.dropOff.focus(); return; }
  try {
    const near = await currentPosition(4000).then((p) => [p.lat, p.lng]).catch(() => null);
    const [r] = await places.search(q, near);
    if (!r) { fb.say(tr('Walang nahanap na {0}. Subukan ang ibang pangalan, o i-tap ang mapa.', q), { priority: true, force: true }); return; }
    tripMap.setView([r.lat, r.lng], 16);
    setTripSpot(r.lat, r.lng, null, false);
    fb.say(tr('Nahanap: {0}. Tama ba ang pin? Kung hindi, i-tap ang tamang lugar.', r.name), { priority: true, force: true });
  } catch { fb.say('Hindi makapaghanap ngayon. Kailangan ng internet para dito. I-tap na lang ang mapa.', { priority: true, force: true }); }
});
$('#add-trip').addEventListener('click', () => openTripForm());
$('#routes-add').addEventListener('click', (e) => { e.preventDefault(); go('trips'); openTripForm(); });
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
  fb.say(tr('Na-save ang biyahe: {0}.', titleCase(data.route)), { priority: true });
  $('#add-trip').focus();
});
$('#use-here').addEventListener('click', async () => {
  try {
    const p = await currentPosition();
    $('#trip-form').coords.value = `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`;
    if (tripMap) { placeTripPin([p.lat, p.lng]); tripMap.setView([p.lat, p.lng], 16); }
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
      fb.say(tr('Narinig ko: {0}', input.value), { force: true });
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
  $('#opt-ec-name').value = s.emergencyName; $('#opt-ec-email').value = s.emergencyEmail; $('#opt-ec-phone').value = s.familyNumber;
  $('#opt-autoemail').checked = s.autoEmail !== false;
  $('#opt-name').value = s.name;
}
$('#opt-name').addEventListener('change', (e) => { store.update({ name: e.target.value.trim() }); renderProfile(); });
$$('[data-output]').forEach((c) => c.addEventListener('change', () =>
  store.update((s) => { s.outputs[c.dataset.output] = c.checked; return s; })));
$('#opt-sr').addEventListener('change', (e) => store.update({ useScreenReader: e.target.checked }));
$('#opt-rate').addEventListener('change', (e) => { store.update({ speechRate: +e.target.value }); fb.say('Ganito kabilis.', { dedupeMs: 0 }); });
$('#opt-warn').addEventListener('change', (e) => store.update({ earlyWarnMeters: +e.target.value }));
$('#opt-ec-name').addEventListener('change', (e) => store.update({ emergencyName: e.target.value.trim() }));
$('#opt-ec-phone').addEventListener('change', (e) => store.update({ familyNumber: e.target.value.trim() }));
$('#opt-autoemail').addEventListener('change', (e) => store.update({ autoEmail: e.target.checked }));
$('#opt-ec-email').addEventListener('change', (e) => {
  const v = e.target.value.trim();
  if (v && !notify.isEmail(v)) { $('#ec-status').textContent = 'Mukhang mali ang email ng contact. Pakitingnan ulit.'; return; }
  store.update({ emergencyEmail: v }); $('#ec-status').textContent = v ? 'Na-save.' : '';
});
$('#ec-test').addEventListener('click', async () => {
  const v = $('#opt-ec-email').value.trim();
  if (!notify.isEmail(v)) { $('#ec-status').textContent = 'Ilagay muna ang email ng contact.'; fb.say($('#ec-status').textContent, { force: true }); return; }
  store.update({ emergencyEmail: v });
  $('#ec-status').textContent = 'Nagpapadala…';
  const r = await notify.emailFamily('test');
  $('#ec-status').textContent = r === 'sent'
    ? 'Naipadala. Kung ito ang unang email, kailangang pindutin ng contact ang "Activate" sa email nila nang isang beses.'
    : 'Walang internet. Ipapadala ito pagbalik ng internet.';
  fb.say($('#ec-status').textContent, { force: true });
});
$('#test-outputs').addEventListener('click', () => {
  fb.unlockAudio();
  const trip = store.get().trips[0] || { mark: 0, route: 'CUBAO' };
  fb.routeAlert({ trip, text: tr('{0}, nakahinto, sa kanan, mga 3 metro.', titleCase(trip.route)),
    cardTitle: titleCase(trip.route), cardDetail: 'nakahinto · sa kanan · mga 3 metro' });
});
$('#reset-all').addEventListener('click', () => {
  const b = $('#reset-all');
  if (!b.dataset.armed) { b.dataset.armed = '1'; b.querySelector('span').textContent = 'Pindutin ulit para burahin'; fb.say('Pindutin ulit para burahin lahat.'); return; }
  store.reset(); activity.clear(); renderSetup(); go('setup');
});

// ---------------- global: card, lost, voice commands ----------------
$('#alert-card').addEventListener('click', fb.hideCard);
notify.flush();
$('#btn-lost').addEventListener('click', () => { closeDrawer(); activity.log('lost', 'Naliligaw ako', 'Ipinadala ang lokasyon'); notify.emailFamily('lost', ride.current()); safety.imLost(); });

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
    case 'home': go('home'); break;
    case 'para': ride.paraPo(); break;
    case 'lost': $('#btn-lost').click(); break;
    case 'trips': go('trips'); break;
    case 'settings': go('settings'); break;
    case 'repeat': { const li = $('#said-log li'); if (li) fb.say(li.textContent.replace(/^\S+\s+/, ''), { force: true, dedupeMs: 0 }); break; }
  }
}


// ---------------- theme: auto / light / dark ----------------
// Kept outside the account data so it applies before log in too.
function getTheme() { try { return localStorage.getItem('sakai.theme') || 'auto'; } catch { return 'auto'; } }
function setTheme(t) {
  try { localStorage.setItem('sakai.theme', t); } catch { /* private mode */ }
  if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  $$('input[name=theme]').forEach((r) => { r.checked = r.value === t; });
  $('#btn-theme').setAttribute('aria-checked', String(isDark()));
}
function isDark() {
  const t = getTheme();
  return t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
}
$$('input[name=theme]').forEach((r) => r.addEventListener('change', () => { setTheme(r.value); fb.say(r.value === 'dark' ? 'Dark mode.' : r.value === 'light' ? 'Light mode.' : 'Sumusunod sa telepono.'); }));
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => $('#btn-theme').setAttribute('aria-checked', String(isDark())));
$('#btn-theme').addEventListener('click', () => { const d = !isDark(); setTheme(d ? 'dark' : 'light'); fb.say(d ? 'Dark mode.' : 'Light mode.'); });
setTheme(getTheme());
// language: English by default, Filipino in Settings (reloads the app in the new language)
$$('input[name=lang]').forEach((r) => { r.checked = r.value === lang(); r.addEventListener('change', () => setLang(r.value)); });

// ---------------- start ----------------
power.watchBattery((low) => {
  if (low) fb.say('Mahina ang baterya. Mas mabagal ang paghahanap para makatipid.', { force: true });
});
// activity screen
function renderActivity() {
  const items = activity.list();
  $('#activity-list').innerHTML = items.length ? dashboard.activityHTML(items) : '<li class="empty">Wala pang activity.</li>';
}
$('#activity-clear').addEventListener('click', () => { activity.clear(); renderActivity(); fb.say('Binura ang activity.'); });

// deleting a route asks once: a second tap within 4 s confirms
let pendingDelete = null;
function confirmDelete(id) {
  if (pendingDelete && pendingDelete.id === id && Date.now() - pendingDelete.at < 4000) { pendingDelete = null; return true; }
  pendingDelete = { id, at: Date.now() };
  fb.say('Pindutin ulit ang burahin para sigurado.', { priority: true, force: true });
  return false;
}

dashboard.init({
  scan: (trip) => { go('scan'); if (trip) scanStatus(tr('Hinahanap: {0}. Pindutin ang Simulan.', titleCase(trip.route))); },
  ride: (trip) => { go('ride'); beginRide(trip); },
  addTrip: (dropOff, spot) => {
    go('trips'); openTripForm(); const f = $('#trip-form');
    f.dropOff.value = dropOff || '';
    if (spot) { f.coords.value = `${spot.lat.toFixed(6)}, ${spot.lng.toFixed(6)}`; requestAnimationFrame(syncTripMap); }
  },
  // A drop-off picked on the map that has no saved route yet: also lets a person try the GPS alerts.
  rideTo: (spot) => { go('ride'); beginRide({ id: '', vehicle: 'jeepney', route: spot.name || 'Babaan', dropOff: spot.name || '', lat: spot.lat, lng: spot.lng }); },
});

renderSetup();
show(location.hash.slice(1) || 'home', { focus: false });
if (!auth.current()) fb.say('Maligayang pagdating sa SakAi. Mag-log in o gumawa ng account.', { force: true });

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
}
window.sakai = { store, fb, scanner };   // for debugging in the browser console
window.sakai_tracks = () => tracker.all();

// ---------- loading animation ----------
// Plays the rendered logo-to-vehicles loop while the app starts and while the AI loads.
// With reduce motion on, the videos stay paused on the still logo.
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
function playLoaders() { if (!calm) $$('.splash-video, .skel-video').forEach((v) => { v.play().catch(() => {}); }); }
playLoaders();
const splash = $('#splash');
const hideSplash = () => {
  if (!splash || splash.classList.contains('done')) return;
  splash.classList.add('done');
  setTimeout(() => { splash.hidden = true; splash.querySelector('video')?.pause(); }, 350);
};
setTimeout(hideSplash, Math.max(0, 1600 - performance.now()));
new MutationObserver(() => { if (!$('#viewer-skel').hidden) playLoaders(); }).observe($('#viewer-skel'), { attributes: true, attributeFilter: ['hidden'] });
