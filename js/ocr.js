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
export async function readRegion(source, region, maxBands = 3) {
  if (!worker || busy) return null;
  busy = true;
  try {
    const [x, y, w, h] = region.map((v) => Math.max(0, Math.round(v)));
    if (w < 20 || h < 20) return null;
    const scale = BAND_WIDTH / w;
    work.width = BAND_WIDTH;
    work.height = Math.max(1, Math.round(h * scale));
    const c = work.getContext('2d', { willReadFrequently: true });
    c.drawImage(source, x, y, w, h, 0, 0, work.width, work.height);
    const gray = toGray(c, work.width, work.height);
    const bands = findTextBands(gray, work.width, work.height).slice(0, maxBands);
    const texts = []; let conf = 0;
    for (const b of bands) {
      band.width = b.x1 - b.x0; band.height = b.y1 - b.y0;
      const bc = band.getContext('2d', { willReadFrequently: true });
      bc.drawImage(work, b.x0, b.y0, band.width, band.height, 0, 0, band.width, band.height);
      stretchContrast(bc, band.width, band.height);
      const { data } = await worker.recognize(band);
      const t = (data.text || '').replace(/\s+/g, ' ').trim();
      if (t) { texts.push(t); conf = Math.max(conf, data.confidence); }
    }
    return { text: texts.join(' | '), confidence: conf, bands: bands.length };
  } catch (e) {
    console.warn('OCR failed', e);
    return null;
  } finally {
    busy = false;
  }
}

function toGray(c, w, h) {
  const d = c.getImageData(0, 0, w, h).data;
  const g = new Uint8Array(w * h);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
  return g;
}

/** Rows with dense strong horizontal edges, grouped into bands and trimmed left/right. */
export function findTextBands(g, w, h) {
  const T = 45;
  const rows = new Float32Array(h);
  for (let y = 0; y < h; y++) {
    let n = 0; const o = y * w;
    for (let x = 1; x < w; x++) if (Math.abs(g[o + x] - g[o + x - 1]) > T) n++;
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
      for (let yy = y0; yy < y1; yy++) { const o = yy * w; for (let x = 1; x < w; x++) if (Math.abs(g[o + x] - g[o + x - 1]) > T) cols[x]++; }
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
