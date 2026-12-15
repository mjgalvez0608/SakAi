// scanner.js: the roadside pipeline.
// frame -> detect vehicles -> track motion -> read sign (OCR) -> fuzzy match ->
// wait until several frames agree -> alert (or say "hindi sigurado").
import * as store from './storage.js';
import * as fb from './feedback.js';
import * as tracker from './tracker.js';
import { loadDetector, detectVehicles } from './detector.js';
import { loadOCR, readRegion, isBusy } from './ocr.js';
import { matchTrips, MATCH } from './matcher.js';
import { sentence, titleCase, VEHICLE, STATE, DIRECTION, distance } from './phrases.js';
import * as power from './power.js';
import { t as tr } from './i18n.js';

const SCAN_LIMIT_MS = 3 * 60 * 1000;   // short scans only: pause after 3 minutes
const OCR_GAP_MS = 350;                // per vehicle

let source = null;
let running = false;
let canvas, ctx, overlay, octx;
let startedAt = 0;
let onEvent = () => {};
let lastStatus = '';
let hints = [];            // where demo sources say the vehicle is, from the latest drawn frame
let lastDraw = 0;
const recent = new Map();   // tripId -> { state, at }: stops repeats when a vehicle is re-detected
const REPEAT_MS = 20000;

export function init({ canvasEl, overlayEl, onEventCb }) {
  canvas = canvasEl; ctx = canvas.getContext('2d', { willReadFrequently: true });
  overlay = overlayEl; octx = overlay.getContext('2d');
  onEvent = onEventCb || (() => {});
}

export function isRunning() { return running; }

function status(text) { if (text !== lastStatus) { lastStatus = text; onEvent({ type: 'status', text }); } }

export async function start(src) {
  stop(false);
  source = src;
  const [w, h] = source.size();
  const k = Math.min(1, 960 / Math.max(w, h));
  canvas.width = overlay.width = Math.round(w * k);
  canvas.height = overlay.height = Math.round(h * k);
  tracker.reset();
  recent.clear();
  hints = []; lastDraw = 0;
  running = true;
  startedAt = performance.now();
  status('Inihahanda ang AI…');
  onEvent({ type: 'loading', on: true });
  try {
    await Promise.all([loadDetector(status), loadOCR(status)]);
    onEvent({ type: 'loading', on: false });
  } catch (e) {
    onEvent({ type: 'loading', on: false });
    console.error(e);
    status('Hindi ma-load ang AI. Subukang i-refresh.');
    fb.say('Hindi ma-load ang AI. Subukang i-refresh ang app.', { priority: true });
    running = false; return;
  }
  if (!running || source !== src) return;
  status(source.kind === 'camera' ? 'Naghahanap ng dyip o traysikel…' : `Demo: ${source.label}`);
  requestAnimationFrame(paint);
  fb.say(source.kind === 'camera' ? 'Naghahanap na. Hawakan ang telepono na nakaharap sa kalsada.' : 'Demo mode. Naghahanap na.', { priority: true });
  loop();
}

export function stop(announce = true) {
  running = false;
  if (source) { source.stop(); source = null; }
  if (octx) octx.clearRect(0, 0, overlay.width, overlay.height);
  if (announce) { status('Nakahinto ang paghahanap.'); }
}

async function loop() {
  if (!running) return;
  const t0 = performance.now();
  if (source.kind === 'camera' && t0 - startedAt > SCAN_LIMIT_MS) {
    stop();
    fb.say('Huminto muna ang paghahanap para makatipid ng baterya. Pindutin ang Hanapin para ituloy.', { priority: true });
    onEvent({ type: 'paused' });
    return;
  }
  try {
    await tick();
  } catch (e) { console.warn(e); }
  const gap = power.saving() ? 700 : 150;
  const wait = Math.max(30, gap - (performance.now() - t0));
  setTimeout(() => requestAnimationFrame(loop), wait);
}

// The preview is painted on every animation frame (up to 60 fps, 24 fps in power-saving),
// so it moves smoothly even though detection and sign reading run slower.
function paint(t) {
  if (!running || !source) return;
  if (t - lastDraw >= (power.saving() ? 41 : 15)) { hints = source.draw(ctx, canvas.width, canvas.height); lastDraw = t; }
  requestAnimationFrame(paint);
}

async function tick() {
  const W = canvas.width, H = canvas.height;
  let dets = await detectVehicles(canvas);
  // Demo sources pass where the vehicle is in case COCO-SSD misses a drawing or photo.
  if (!dets.length && hints.length) dets = hints;
  else if (dets.length && hints.length && source.kind === 'demo' && hints[0].simulated && hints[0].score === 1) dets = hints;
  const now = performance.now();
  const tracks = tracker.update(dets, now);
  drawOverlay(tracks);

  // Read the sign of the closest vehicle that has waited longest for a reading.
  if (!isBusy()) {
    const due = tracks
      .filter((t) => now - t.lastSeen < 300 && now - t.lastOcr > OCR_GAP_MS)
      .sort((a, b) => (b.box[2] * b.box[3]) - (a.box[2] * a.box[3]))[0];
    if (due) readSign(due);
  }
  for (const t of tracks) decide(t, W, H, now);
}

async function readSign(track) {
  track.lastOcr = performance.now();
  track.ocrRound = (track.ocrRound || 0) + 1;
  // ocr.js finds the text bands on the vehicle (route board, via plate, TODA name,
  // body number) and reads only those.
  const res = await readRegion(canvas, clip(track.box));
  if (!res) return;
  track.lastText = res.text;
  const m = matchTrips(res.text, store.get().trips);
  tracker.addReading(track, m ? {
    tripId: m.trip.id, strong: m.score >= MATCH, viaOk: m.viaOk, numberOk: m.numberOk, text: res.text,
  } : null);
  onEvent({ type: 'ocr', text: res.text, match: m ? m.trip.route : null });
}

function clip([x, y, w, h]) {
  const x0 = Math.max(0, x), y0 = Math.max(0, y);
  return [x0, y0, Math.min(canvas.width - x0, w), Math.min(canvas.height - y0, h)];
}

function decide(track, W, H, now) {
  const c = tracker.consensus(track);
  if (!c) return;
  const trips = store.get().trips;
  const trip = trips.find((t) => t.id === c.tripId);
  if (!trip) return;
  const mo = tracker.motion(track, W, H, now);
  track.motion = mo;
  track.tripId = trip.id;
  const name = titleCase(trip.route);

  if (c.confident) {
    // Honest uncertainty: the route name agrees but the "via" street could not be read.
    if (trip.via && c.viaOk === false && !track.announced.via) {
      track.announced.via = true;
      track.viaAt = performance.now();
      track.announced.state = 'via';
      recent.set(trip.id, { state: 'via', at: performance.now() });
      const via = titleCase(trip.via);
      fb.routeAlert({
        trip, kind: 'maybe',
        text: tr('{0}, hindi sigurado kung via {1}. Itanong sa pinto: Dadaan po ba sa {1}?', name, via),
        cardTitle: `${name}?`, cardDetail: tr('Hindi sigurado kung via {0}. Itanong sa pinto:', via), cardQuote: tr('Dadaan po ba sa {0}?', via),
      });
      onEvent({ type: 'match', trip, motion: mo, sure: false });
      return;
    }
    if (mo.state === 'unknown' || mo.state === track.announced.state) return;
    // let the "hindi sigurado" card and question finish before the next update
    if (track.viaAt && performance.now() - track.viaAt < 6000) return;
    const prev = recent.get(trip.id);
    if (prev && prev.state === mo.state && performance.now() - prev.at < REPEAT_MS) { track.announced.state = mo.state; return; }
    // Do not repeat "papalapit" after it has been said; announce stop and leave once each.
    if (mo.state === 'passing' && track.announced.state) return;
    if (mo.state === 'leaving' && !track.announced.state) return;
    track.announced.state = mo.state;
    recent.set(trip.id, { state: mo.state, at: performance.now() });
    let text = sentence(trip.route, mo);
    if (trip.vehicle === 'tricycle' && trip.bodyNumber && c.numberOk) text = `${name}, numero ${trip.bodyNumber}, ${text.split(', ').slice(1).join(', ')}`;
    let detail = mo.state === 'leaving' ? STATE.leaving
      : `${STATE[mo.state]} · ${DIRECTION[mo.direction]} · ${distance(mo.meters)}`;
    // Keep saying so while the "via" street is still unconfirmed.
    if (trip.via && c.viaOk !== true && mo.state !== 'leaving') {
      text += tr(' Hindi pa sigurado kung via {0}.', titleCase(trip.via));
      detail += ` · via ${titleCase(trip.via)}?`;
    }
    fb.routeAlert({
      trip, kind: 'match', text,
      cardTitle: name, cardDetail: detail,
      pattern: mo.state === 'stopped' ? fb.PATTERNS.stopped : undefined,
    });
    onEvent({ type: 'match', trip, motion: mo, sure: true });
  } else if (track.readings.length >= 5 && c.votes >= 2 && !track.announced.maybe && !track.announced.state
    && !(recent.get(trip.id) && performance.now() - recent.get(trip.id).at < REPEAT_MS)) {
    // Some frames saw the route but not enough agree: say so instead of guessing.
    track.announced.maybe = true;
    recent.set(trip.id, { state: 'maybe', at: performance.now() });
    fb.routeAlert({
      trip, kind: 'maybe',
      text: tr('Parang {0}, pero hindi sigurado. Itanong sa pinto: {0} po ba ito?', name),
      cardTitle: `${name}?`, cardDetail: 'Hindi sigurado. Itanong sa pinto:', cardQuote: tr('{0} po ba ito?', name),
    });
    onEvent({ type: 'match', trip, motion: mo, sure: false });
  }
}

function drawOverlay(tracks) {
  octx.clearRect(0, 0, overlay.width, overlay.height);
  octx.lineWidth = 5;
  octx.font = 'bold 26px system-ui, sans-serif';
  for (const t of tracks) {
    const [x, y, w, h] = t.box;
    const matched = !!t.tripId;
    octx.strokeStyle = matched ? '#FFD400' : '#ffffff';
    octx.setLineDash(t.simulated ? [14, 10] : []);
    octx.strokeRect(x, y, w, h);
    const st = t.motion ? STATE[t.motion.state] : '';
    const label = `${VEHICLE[t.vehicle] || tr('sasakyan')}${st ? ' · ' + st : ''}${t.simulated ? ' · demo' : ''}`;
    const tw = octx.measureText(label).width + 16;
    octx.fillStyle = '#000'; octx.fillRect(x, Math.max(0, y - 36), tw, 36);
    octx.fillStyle = matched ? '#FFD400' : '#fff'; octx.fillText(label, x + 8, Math.max(26, y - 9));
  }
  octx.setLineDash([]);
}
