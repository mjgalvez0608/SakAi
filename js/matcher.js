// matcher.js: turns messy OCR text into a saved route, or admits it is unsure.

// Common Metro Manila signboard names, used to autocorrect voice and text input.
export const KNOWN_PLACES = [
  'ALABANG', 'ANTIPOLO', 'AYALA', 'BACLARAN', 'BAGBAG TODA', 'BLUMENTRITT', 'CUBAO',
  'DIVISORIA', 'ESPAÑA', 'FAIRVIEW', 'GUADALUPE', 'KALENTONG', 'LAWTON', 'LIBERTAD',
  'MALABON', 'MARIKINA', 'MONUMENTO', 'NAVOTAS', 'NOVALICHES', 'PACO', 'PASAY ROTONDA',
  'PASIG', 'PATEROS', 'PHILCOA', 'PROJECT 2', 'PROJECT 3', 'PROJECT 4', 'QUIAPO',
  'RECTO', 'SAN JUAN', 'SM NORTH', 'STA. MESA', 'STA. CRUZ', 'TAFT', 'TAYTAY',
  'U.P. CAMPUS', 'VALENZUELA',
];

// Letters OCR often confuses on hand-painted signs.
const CONFUSIONS = { '0': 'O', '1': 'I', '|': 'I', '!': 'I', '5': 'S', '8': 'B', '6': 'G', '2': 'Z', '4': 'A', '7': 'T', '$': 'S', '€': 'E' };

/** Uppercase, strip accents, keep letters only (digits kept when keepDigits). */
export function normalize(text, keepDigits = false) {
  let t = (text || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (!keepDigits) t = t.replace(/[0-9|!$€]/g, (c) => CONFUSIONS[c] || c);
  return t.replace(keepDigits ? /[^A-Z0-9]/g : /[^A-Z]/g, '');
}

export function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

/**
 * Best similarity (0..1) of `needle` against any window of `hay`.
 * Lets "XXCUBA0YY" match "CUBAO" even when OCR adds junk around it.
 */
export function windowSimilarity(needle, hay) {
  if (!needle || !hay) return 0;
  if (hay.includes(needle)) return 1;
  let best = 0;
  for (let len = Math.max(1, needle.length - 1); len <= needle.length + 1; len++) {
    if (len > hay.length) { best = Math.max(best, 1 - levenshtein(needle, hay) / needle.length); continue; }
    for (let i = 0; i + len <= hay.length; i++) {
      const d = levenshtein(needle, hay.slice(i, i + len));
      best = Math.max(best, 1 - d / Math.max(needle.length, len));
      if (best === 1) return 1;
    }
  }
  return Math.max(0, best);
}

export const MATCH = 0.8;      // confident match
export const MAYBE = 0.62;     // probably, but say "hindi sigurado"

/**
 * Compare one OCR reading against the saved trips.
 * Returns { trip, score, viaOk, numberOk } for the best trip, or null.
 */
// "BAGBAG TODA": the word TODA is small on the tricycle and often unreadable, so match on the place name.
function core(route) {
  const n = normalize((route || '').replace(/\bTODA\b/i, ''));
  return n.length >= 4 ? n : normalize(route);
}

export function matchTrips(ocrText, trips) {
  const hay = normalize(ocrText);
  const hayDigits = normalize(ocrText, true);
  let best = null;
  for (const trip of trips) {
    const needle = core(trip.route);
    if (needle.length < 3) continue;
    const score = windowSimilarity(needle, hay);
    if (!best || score > best.score) {
      const via = normalize(trip.via);
      const viaOk = via ? windowSimilarity(via, hay) >= MATCH : null;
      const num = (trip.bodyNumber || '').replace(/\D/g, '');
      const numberOk = num ? hayDigits.includes(num) : null;
      best = { trip, score, viaOk, numberOk };
    }
  }
  return best && best.score >= MAYBE ? best : null;
}

/** Rough Filipino-English sound key, so "kyapo" finds QUIAPO and "kubaw" finds CUBAO. */
function soundKey(s) {
  return normalize(s).replace(/QU/g, 'K').replace(/C(?=[AOU])/g, 'K').replace(/CK/g, 'K')
    .replace(/[YI]/g, 'I').replace(/AW$/, 'AO').replace(/PH/g, 'F').replace(/V/g, 'B').replace(/(.)\1+/g, '$1');
}

/** Snap typed or spoken text to a known place name when it is close. */
export function suggestPlace(input) {
  const n = soundKey(input);
  if (!n) return '';
  let best = { name: input.trim().toUpperCase(), score: 0 };
  for (const name of KNOWN_PLACES) {
    const k = soundKey(name);
    const s = 1 - levenshtein(n, k) / Math.max(n.length, k.length);
    if (s > best.score) best = { name, score: s };
  }
  return best.score >= 0.7 ? best.name : input.trim().toUpperCase();
}

/** A route name that is not saved but is a known place (so we can still say what the sign says). */
export function matchKnown(ocrText) {
  const hay = normalize(ocrText);
  let best = null;
  for (const name of KNOWN_PLACES) {
    const n = core(name);
    if (n.length < 4) continue;
    const s = windowSimilarity(n, hay);
    // Unsaved places need a closer reading than saved trips: short names (Ayala) are easy to fake from noise.
    const need = n.replace(/ /g, '').length <= 6 ? 0.9 : 0.85;
    if (s >= need && (!best || s > best.score)) best = { name, score: s };
  }
  return best;
}
