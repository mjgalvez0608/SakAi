// detector.js: on-device vehicle detection with TensorFlow.js + COCO-SSD.
// COCO has no "jeepney" or "tricycle" class, so we treat its vehicle classes as candidates:
//   bus / truck / car  -> jeepney candidate
//   motorcycle         -> tricycle candidate (motorcycle with a sidecar)
import { loadScript, base } from './loader.js';

const CANDIDATES = { bus: 'jeepney', truck: 'jeepney', car: 'jeepney', motorcycle: 'tricycle' };
let model = null;
let loading = null;

export async function loadDetector(onStatus = () => {}) {
  if (model) return model;
  if (!loading) {
    loading = (async () => {
      onStatus('Nilo-load ang AI para sa sasakyan…');
      await loadScript(`${base}vendor/tf/tf.min.js`);
      await loadScript(`${base}vendor/tf/coco-ssd.min.js`);
      try { await window.tf.setBackend('webgl'); } catch { await window.tf.setBackend('cpu'); }
      await window.tf.ready();
      model = await window.cocoSsd.load({
        base: 'lite_mobilenet_v2',
        modelUrl: `${base}vendor/models/ssdlite/model.json`,
      });
      return model;
    })();
  }
  return loading;
}

/**
 * Detect vehicles in a canvas/video/image.
 * Returns [{ box:[x,y,w,h], score, cls, vehicle }] in source pixels.
 */
export async function detectVehicles(source, minScore = 0.35) {
  if (!model) return [];
  const preds = await model.detect(source, 10, minScore);
  return preds
    .filter((p) => CANDIDATES[p.class])
    .map((p) => ({ box: p.bbox, score: p.score, cls: p.class, vehicle: CANDIDATES[p.class] }));
}
