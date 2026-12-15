// tracker.js: follows each vehicle across frames and works out whether it is
// approaching, stopped nearby or leaving, plus its direction and rough distance.
// It also keeps each vehicle's sign readings so we only speak when frames agree.

const IOU_MATCH = 0.25;
const MAX_AGE_MS = 1800;      // forget a vehicle not seen for this long
const WINDOW_MS = 1600;       // look back this far to judge motion
export const AGREE_NEEDED = 3; // speak only when 3 of the last 5 readings agree
const READINGS_KEPT = 5;

let nextId = 1;
let tracks = [];

export function reset() { tracks = []; }
export function all() { return tracks; }

function iou(a, b) {
  const [ax, ay, aw, ah] = a, [bx, by, bw, bh] = b;
  const x1 = Math.max(ax, bx), y1 = Math.max(ay, by);
  const x2 = Math.min(ax + aw, bx + bw), y2 = Math.min(ay + ah, by + bh);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  return inter / (aw * ah + bw * bh - inter || 1);
}

/** Feed this frame's detections. Returns the live tracks. */
export function update(detections, now = performance.now()) {
  const unmatched = new Set(tracks);
  for (const det of detections) {
    let best = null, bestIou = IOU_MATCH;
    for (const t of unmatched) {
      const v = iou(t.box, det.box);
      if (v > bestIou) { best = t; bestIou = v; }
    }
    if (best) {
      unmatched.delete(best);
      best.box = det.box; best.score = det.score; best.vehicle = det.vehicle; best.lastSeen = now;
      best.simulated = !!det.simulated;
      best.history.push({ t: now, box: det.box });
    } else {
      tracks.push({
        id: nextId++, box: det.box, score: det.score, vehicle: det.vehicle, simulated: !!det.simulated,
        firstSeen: now, lastSeen: now, history: [{ t: now, box: det.box }],
        readings: [], announced: {}, lastOcr: 0,
      });
    }
  }
  tracks = tracks.filter((t) => now - t.lastSeen < MAX_AGE_MS);
  for (const t of tracks) t.history = t.history.filter((h) => now - h.t < WINDOW_MS * 2);
  return tracks;
}

/**
 * Motion state from how the box changes.
 * Growing box = coming closer. Shrinking = leaving. Steady = stopped nearby.
 */
export function motion(track, frameW, frameH, now = performance.now()) {
  const h = track.history.filter((p) => now - p.t < WINDOW_MS);
  const last = track.box;
  const area = (b) => b[2] * b[3];
  let state = 'unknown', growthPerSec = 0;
  if (h.length >= 3) {
    const first = h[0];
    const dt = (h[h.length - 1].t - first.t) / 1000;
    if (dt > 0.4) {
      growthPerSec = (Math.sqrt(area(last)) / Math.sqrt(area(first.box)) - 1) / dt;
      const shiftX = Math.abs((last[0] + last[2] / 2) - (first.box[0] + first.box[2] / 2)) / frameW / dt;
      if (growthPerSec > 0.08) state = 'approaching';
      else if (growthPerSec < -0.08) state = 'leaving';
      else if (shiftX > 0.12) state = 'passing';
      else if (dt > 1) state = 'stopped';
    }
  }
  // Direction from where the box sits in the frame.
  const cx = (last[0] + last[2] / 2) / frameW;
  const direction = cx < 0.36 ? 'left' : cx > 0.64 ? 'right' : 'ahead';
  // Rough distance: a jeepney is ~2.2 m tall, a tricycle ~1.6 m. Phone camera vertical
  // field of view is about 60° in portrait. distance ≈ realHeight / (2·tan(fov/2)·boxShare).
  const realH = track.vehicle === 'tricycle' ? 1.6 : 2.2;
  const share = Math.max(0.02, last[3] / frameH);
  const meters = realH / (2 * Math.tan((60 * Math.PI) / 360) * share);
  return { state, direction, meters: Math.max(1, Math.round(meters)), growthPerSec };
}

/** Store one sign reading (a trip id, or null when nothing matched). */
export function addReading(track, reading) {
  track.readings.push(reading);
  if (track.readings.length > READINGS_KEPT) track.readings.shift();
}

/**
 * Do enough frames agree? Returns { tripId, votes, total, viaOk, numberOk, confident }.
 * confident = AGREE_NEEDED readings named the same trip with a strong score.
 */
export function consensus(track) {
  const votes = new Map();
  for (const r of track.readings) {
    if (!r || !r.tripId) continue;
    const v = votes.get(r.tripId) || { n: 0, strong: 0, viaOk: 0, viaSeen: 0, numberOk: 0 };
    v.n++; if (r.strong) v.strong++;
    if (r.viaOk === true) v.viaOk++;
    if (r.viaOk !== null) v.viaSeen++;
    if (r.numberOk === true) v.numberOk++;
    votes.set(r.tripId, v);
  }
  let best = null;
  for (const [tripId, v] of votes) if (!best || v.n > best.v.n) best = { tripId, v };
  if (!best) return null;
  return {
    tripId: best.tripId,
    votes: best.v.n,
    total: track.readings.length,
    confident: best.v.n >= AGREE_NEEDED && best.v.strong >= 2,
    viaOk: best.v.viaSeen ? best.v.viaOk > 0 : null,
    numberOk: best.v.numberOk > 0,
  };
}
