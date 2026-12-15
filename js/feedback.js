// feedback.js: every way SakAi talks to the commuter. Speech, vibration,
// per-route sounds, screen-reader announcements and full-screen cards.
// Each output can be switched on or off in Ayos (settings) and they combine.
import * as store from './storage.js';
import { ROUTE_MARKS } from './storage.js';
import { t as tr, lang, speechLang } from './i18n.js';

// ---------- speech ----------
let voice = null;
function pickVoice() {
  const voices = speechSynthesis.getVoices();
  voice = (lang() === 'fil' ? voices.find((v) => /fil|tl/i.test(v.lang)) : null)
    || voices.find((v) => /en[-_]PH/i.test(v.lang))
    || voices.find((v) => /^en/i.test(v.lang)) || voices[0] || null;
}
if ('speechSynthesis' in window) {
  pickVoice();
  speechSynthesis.addEventListener?.('voiceschanged', pickVoice);
}

const live = () => document.getElementById('live');
let lastSaid = { text: '', at: 0 };

/**
 * Say something. `priority` interrupts whatever is being said.
 * Repeats of the same sentence within `dedupeMs` are dropped so the commuter is not flooded.
 */
export function say(text, { priority = false, dedupeMs = 4000, loud = false, force = false } = {}) {
  text = tr(text);
  const s = store.get();
  const now = Date.now();
  if (!force && text === lastSaid.text && now - lastSaid.at < dedupeMs) return;
  lastSaid = { text, at: now };
  log(text);
  // Screen-reader users: let TalkBack / VoiceOver read it, so two voices never talk over each other.
  if (s.useScreenReader && !loud) {
    const el = live(); if (el) { el.textContent = ''; setTimeout(() => { el.textContent = text; }, 30); }
    return;
  }
  if (!s.outputs.speech && !force) return;
  if (!('speechSynthesis' in window)) return;
  if (priority || loud) speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  if (voice) { u.voice = voice; u.lang = voice.lang; } else { u.lang = speechLang(); }
  u.rate = loud ? 0.9 : s.speechRate;
  u.volume = 1;
  u.pitch = loud ? 1.1 : 1;
  speechSynthesis.speak(u);
}

export function stopSpeaking() { if ('speechSynthesis' in window) speechSynthesis.cancel(); }

// ---------- vibration ----------
// Meaningful patterns: each route has its own rhythm, plus fixed patterns for events.
export const PATTERNS = {
  routes: [
    [200, 100, 200],                 // two short
    [600],                           // one long
    [100, 60, 100, 60, 100],         // three quick
    [500, 120, 150],                 // long-short
    [150, 120, 500],                 // short-long
    [300, 100, 300, 100, 300],       // three medium
  ],
  uncertain: [80, 80, 80],
  stopped: [400, 150, 400],
  dropOffSoon: [800, 200, 800, 200, 800],
  dropOffNow: [1000, 150, 1000, 150, 1000, 150, 1000],
  tick: [25],
  para: [1200],
};

export function vibrate(pattern) {
  if (!store.get().outputs.vibration) return false;
  if (!('vibrate' in navigator)) return false;   // iPhone Safari has no Vibration API: sounds cover it
  return navigator.vibrate(pattern);
}

// ---------- sounds (Web Audio, no files needed) ----------
let ctx = null;
function audio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
export function unlockAudio() { try { audio(); } catch { /* no audio */ } }

function tone(freq, start, dur, type = 'sine', gain = 0.35) {
  const a = audio();
  const o = a.createOscillator(); const g = a.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, a.currentTime + start);
  g.gain.exponentialRampToValueAtTime(gain, a.currentTime + start + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + start + dur);
  o.connect(g).connect(a.destination);
  o.start(a.currentTime + start); o.stop(a.currentTime + start + dur + 0.05);
}

// A short melody per route so routes are recognisable by ear even without speech.
const MELODIES = [
  [523, 659, 784],          // up C-E-G
  [784, 659, 523],          // down
  [440, 440, 880],          // repeat then jump
  [392, 587, 392, 587],     // bounce
  [659, 523, 659],          // dip
  [330, 494, 659, 988],     // long climb
];

export function playSound(name, routeIndex = 0, { force = false } = {}) {
  if (!force && !store.get().outputs.sound) return;
  try {
    if (name === 'route') {
      MELODIES[routeIndex % MELODIES.length].forEach((f, i) => tone(f, i * 0.16, 0.18, 'triangle'));
    } else if (name === 'tick') {
      tone(1400, 0, 0.05, 'square', 0.15);
    } else if (name === 'uncertain') {
      tone(440, 0, 0.15, 'sine', 0.25); tone(415, 0.18, 0.25, 'sine', 0.25);
    } else if (name === 'warn') {
      [0, 0.3, 0.6].forEach((t) => tone(988, t, 0.22, 'square', 0.45));
    } else if (name === 'para') {
      [0, 0.25].forEach((t) => tone(1760, t, 0.2, 'square', 0.6));
    } else if (name === 'ok') {
      tone(660, 0, 0.1); tone(990, 0.12, 0.14);
    }
  } catch { /* audio blocked until first tap */ }
}

// ---------- full-screen high-contrast card ----------
export function shapeSVG(shape, color, size = 96) {
  const s = size, h = s / 2;
  const shapes = {
    circle: `<circle cx="${h}" cy="${h}" r="${h * 0.9}"/>`,
    triangle: `<polygon points="${h},${s * 0.06} ${s * 0.95},${s * 0.92} ${s * 0.05},${s * 0.92}"/>`,
    square: `<rect x="${s * 0.08}" y="${s * 0.08}" width="${s * 0.84}" height="${s * 0.84}"/>`,
    star: `<polygon points="${starPoints(h, h * 0.92, h * 0.4)}"/>`,
    diamond: `<polygon points="${h},${s * 0.04} ${s * 0.96},${h} ${h},${s * 0.96} ${s * 0.04},${h}"/>`,
    cross: `<path d="M${s * 0.35} ${s * 0.05}h${s * 0.3}v${s * 0.3}h${s * 0.3}v${s * 0.3}h-${s * 0.3}v${s * 0.3}h-${s * 0.3}v-${s * 0.3}h-${s * 0.3}v-${s * 0.3}h${s * 0.3}z"/>`,
  };
  return `<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}" fill="${color}" stroke="#000" stroke-width="3">${shapes[shape] || shapes.circle}</svg>`;
}
function starPoints(c, ro, ri) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? ri : ro; const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(`${(c + r * Math.cos(a)).toFixed(1)},${(c + r * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(' ');
}

let cardTimer = null;
/** Show a full-screen card. kind: match | maybe | warn | info */
export function showCard({ title, detail = '', quote = '', markIndex = null, kind = 'match', ms = 6000, force = false }) {
  title = tr(title); detail = tr(detail); quote = tr(quote);
  if (!force && !store.get().outputs.cards) return;
  const card = document.getElementById('alert-card');
  const mark = markIndex != null ? ROUTE_MARKS[markIndex] : null;
  card.className = `alert-card kind-${kind}`;
  card.style.setProperty('--mark', mark ? mark.color : '#FFD400');
  card.innerHTML = `
    <div class="alert-shape">${mark ? shapeSVG(mark.shape, mark.color, 140) : ''}</div>
    <div class="alert-title">${escapeHTML(title)}</div>
    <div class="alert-detail">${escapeHTML(detail)}</div>
    ${quote ? `<span class="q">${escapeHTML(quote)}</span>` : ''}
    <div class="alert-hint">${tr('Pindutin para isara · Tap to close')}</div>`;
  card.hidden = false;
  clearTimeout(cardTimer);
  if (ms) cardTimer = setTimeout(hideCard, ms);
}
export function hideCard() { const c = document.getElementById('alert-card'); if (c) c.hidden = true; }

export function escapeHTML(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- on-screen log of what was said (for sighted helpers and judges) ----------
function log(text) {
  const el = document.getElementById('said-log');
  if (!el) return;
  const li = document.createElement('li');
  li.textContent = `${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}  ${text}`;
  el.prepend(li);
  while (el.children.length > 30) el.lastChild.remove();
}

/** One call for a route event: speech + vibration + sound + card, whichever are on. */
export function routeAlert({ trip, index, text, cardTitle, cardDetail, cardQuote = '', kind = 'match', pattern }) {
  say(text, { priority: kind !== 'maybe' });
  vibrate(pattern || (kind === 'maybe' ? PATTERNS.uncertain : PATTERNS.routes[trip.mark % PATTERNS.routes.length]));
  playSound(kind === 'maybe' ? 'uncertain' : 'route', trip.mark);
  showCard({ title: cardTitle, detail: cardDetail, quote: cardQuote, markIndex: trip.mark, kind });
}
