// ocr.js: reads route signs on the phone with Tesseract.js (WebAssembly).
import { loadScript, base } from './loader.js';

let worker = null;
let loading = null;
let busy = false;

export async function loadOCR(onStatus = () => {}) {
  if (worker) return worker;
  if (!loading) {
    loading = (async () => {
      onStatus('Nilo-load ang AI para magbasa ng karatula…');
      await loadScript(`${base}vendor/tesseract/tesseract.min.js`);
      worker = await window.Tesseract.createWorker('eng', 1, {
        workerPath: `${base}vendor/tesseract/worker.min.js`,
        corePath: `${base}vendor/tesseract/core`,
        langPath: `${base}vendor/tesseract/lang`,
        gzip: true,
      });
      await worker.setParameters({
        tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789Ññ. ',
        tessedit_pageseg_mode: '6',   // one block of text: we hand it tight bands around sign lines
      });
      return worker;
    })();
  }
  return loading;
}

export function isBusy() { return busy; }

const work = document.createElement('canvas');
const band = document.createElement('canvas');
const BAND_WIDTH = 600;

/**
 * Read the signs on one vehicle.
 * 1. Crop the vehicle and scale it to a fixed width.
 * 2. Find horizontal bands with many sharp light/dark edges: that is where painted
 *    letters are (route board, "via" plate, TODA name, body number).
 * 3. Read only those bands. Tesseract is far more accurate on a tight line of text
 *    than on a whole vehicle with windows and wheels.
 * region: [x,y,w,h] in source pixels. Returns { text, confidence }.
 */
export async function readRegion(source, region, { maxBands = 3, width = BAND_WIDTH, fallback = false } = {}) {
  if (typeof arguments[2] === 'number') maxBands = arguments[2];
  if (!worker || busy) return null;
  busy = true;
  try {
    const [x, y, w, h] = region.map((v) => Math.max(0, Math.round(v)));
    if (w < 20 || h < 20) return null;
    const scale = width / w;
    work.width = width;
    work.height = Math.max(1, Math.round(h * scale));
    const c = work.getContext('2d', { willReadFrequently: true });
    c.drawImage(source, x, y, w, h, 0, 0, work.width, work.height);
    const gray = toGray(c, work.width, work.height);
    let bands = findTextBands(gray, work.width, work.height);
    if (!bands.length) bands = findTextBands(gray, work.width, work.height, true);   // blurry picture
    bands = bands.slice(0, maxBands);
    const texts = []; let conf = 0;
    for (const b of bands) {
      const r = await readBand(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
      if (r) { texts.push(r.text); conf = Math.max(conf, r.conf); }
    }
    // Nothing found as bands (a sign held close, odd lighting): read the middle of the picture.
    if (!texts.length && fallback) {
      const fx = Math.round(work.width * 0.08), fy = Math.round(work.height * 0.15);
      const r = await readBand(fx, fy, work.width - 2 * fx, work.height - 2 * fy, '11');
      if (r) { texts.push(r.text); conf = r.conf; }
    }
    return { text: texts.join(' | '), confidence: conf, bands: bands.length };
  } catch (e) {
    console.warn('OCR failed', e);
    return null;
  } finally {
    busy = false;
  }
}

const letters = (t) => (t.match(/[A-Za-zÑñ]/g) || []).length;

/**
 * Read one strip of text. Small strips are enlarged (Tesseract wants letters about
 * 30-50 px tall). First try: contrast-stretched grey. If that gives almost no letters,
 * try again black-and-white (Otsu threshold) as a single line of text.
 */
async function readBand(x, y, w, h, psm = '6') {
  const up = Math.min(3, Math.max(1, 56 / Math.max(1, h)));
  band.width = Math.round(w * up); band.height = Math.round(h * up);
  const bc = band.getContext('2d', { willReadFrequently: true });
  bc.imageSmoothingQuality = 'high';
  bc.drawImage(work, x, y, w, h, 0, 0, band.width, band.height);
  stretchContrast(bc, band.width, band.height);
  if (psm !== '6') await worker.setParameters({ tessedit_pageseg_mode: psm });
  let { data } = await worker.recognize(band);
  let text = (data.text || '').replace(/\s+/g, ' ').trim(); let conf = data.confidence;
  if (letters(text) < 3) {
    otsu(bc, band.width, band.height);
    await worker.setParameters({ tessedit_pageseg_mode: psm === '11' ? '11' : '7' });
    ({ data } = await worker.recognize(band));
    const t2 = (data.text || '').replace(/\s+/g, ' ').trim();
    if (letters(t2) > letters(text)) { text = t2; conf = data.confidence; }
  }
  await worker.setParameters({ tessedit_pageseg_mode: '6' });
  return text ? { text, conf } : null;
}

// Black-and-white with an automatic threshold; dark letters on light, or the reverse.
function otsu(c, w, h) {
  const img = c.getImageData(0, 0, w, h); const d = img.data;
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) hist[d[i]]++;
  const total = w * h; let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, thr = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i]; if (!wB) continue; const wF = total - wB; if (!wF) break;
    sumB += i * hist[i]; const mB = sumB / wB, mF = (sum - sumB) / wF;
    const v = wB * wF * (mB - mF) ** 2; if (v > best) { best = v; thr = i; }
  }
  let dark = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < thr) dark++;
  const invert = dark > total / 2;   // light letters on a dark board
  for (let i = 0; i < d.length; i += 4) { let v = d[i] < thr ? 0 : 255; if (invert) v = 255 - v; d[i] = d[i + 1] = d[i + 2] = v; }
  c.putImageData(img, 0, 0);
}

function toGray(c, w, h) {
  const d = c.getImageData(0, 0, w, h).data;
  const g = new Uint8Array(w * h);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
  return g;
}

/** Rows with dense strong horizontal edges, grouped into bands and trimmed left/right. */
export function findTextBands(g, w, h, soft = false) {
  // soft: edges measured across 2 pixels, so a blurred phone photo still shows its letters.
  const T = soft ? 40 : 45, st = soft ? 2 : 1;
  const rows = new Float32Array(h);
  for (let y = 0; y < h; y++) {
    let n = 0; const o = y * w;
    for (let x = st; x < w; x++) if (Math.abs(g[o + x] - g[o + x - st]) > T) n++;
    rows[y] = n;
  }
  // smooth over 5 rows
  const sm = new Float32Array(h);
  for (let y = 0; y < h; y++) { let s = 0, k = 0; for (let d = -2; d <= 2; d++) if (rows[y + d] !== undefined) { s += rows[y + d]; k++; } sm[y] = s / k; }
  const peak = Math.max(...sm);
  const thr = Math.max(6, peak * 0.15);
  const bands = [];
  let start = -1;
  for (let y = 0; y <= h; y++) {
    const on = y < h && sm[y] >= thr;
    if (on && start < 0) start = y;
    if (!on && start >= 0) {
      const y0 = start, y1 = y; start = -1;
      if (y1 - y0 < 10) continue;
      // split the band into pieces of text separated by empty columns
      // (e.g. a tricycle's window and its body-number plate sit side by side)
      const cols = new Uint16Array(w);
      for (let yy = y0; yy < y1; yy++) { const o = yy * w; for (let x = st; x < w; x++) if (Math.abs(g[o + x] - g[o + x - st]) > T) cols[x]++; }
      const bh = y1 - y0, gapMax = Math.max(12, bh * 0.6), pad = Math.round(bh * 0.35);
      let sx = -1, lastOn = -1, e = 0;
      const flush = () => {
        const sw = lastOn - sx + 1;
        // text has many edges per column; a window frame or bumper has very few
        if (sw > bh * 0.5 && e / sw > 1.5) {
          bands.push({ x0: Math.max(0, sx - pad), x1: Math.min(w, lastOn + pad), y0: Math.max(0, y0 - pad), y1: Math.min(h, y1 + pad), energy: e });
        }
      };
      for (let x = 0; x < w; x++) {
        if (cols[x] > 0) {
          if (sx < 0) { sx = x; e = 0; } else if (x - lastOn > gapMax) { flush(); sx = x; e = 0; }
          lastOn = x; e += cols[x];
        }
      }
      if (sx >= 0) flush();
    }
  }
  return bands.filter((b) => b.x1 - b.x0 > 30).sort((a, b) => b.energy - a.energy);
}

// Grayscale + min/max stretch: helps faded paint and glare.
function stretchContrast(c, w, h) {
  const img = c.getImageData(0, 0, w, h); const d = img.data;
  let lo = 255, hi = 0;
  for (let i = 0; i < d.length; i += 4) {
    const g = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
    d[i] = d[i + 1] = d[i + 2] = g;
    if (g < lo) lo = g; if (g > hi) hi = g;
  }
  const span = Math.max(1, hi - lo);
  for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = ((d[i] - lo) * 255) / span;
  c.putImageData(img, 0, 0);
}
