// sources.js: where frames come from. Live camera, or demo mode (sample signs,
// uploaded photos and uploaded videos). Every source draws into the same canvas,
// so the rest of the pipeline cannot tell them apart.

/** Live back camera. Video never leaves the phone. */
export async function cameraSource() {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
  const video = document.createElement('video');
  video.playsInline = true; video.muted = true; video.srcObject = stream;
  await video.play();
  return {
    kind: 'camera', label: 'Live camera',
    size: () => [video.videoWidth || 640, video.videoHeight || 480],
    draw(ctx, w, h) { ctx.drawImage(video, 0, 0, w, h); return []; },
    stop() { stream.getTracks().forEach((t) => t.stop()); },
  };
}

// Sample signs shipped with the app. crop = where the vehicle sits in the picture.
export const SAMPLES = [
  { file: 'demo/jeep-cubao.jpg', label: 'Dyip: CUBAO via Aurora Blvd', vehicle: 'jeepney', crop: [180, 105, 600, 525] },
  { file: 'demo/jeep-quiapo.jpg', label: 'Dyip: QUIAPO via Sta. Mesa', vehicle: 'jeepney', crop: [180, 105, 600, 525] },
  { file: 'demo/jeep-sm-north.jpg', label: 'Dyip: SM NORTH via Project 4', vehicle: 'jeepney', crop: [180, 105, 600, 525] },
  { file: 'demo/jeep-divisoria.jpg', label: 'Dyip: DIVISORIA (hindi naka-save)', vehicle: 'jeepney', crop: [180, 105, 600, 525] },
  { file: 'demo/tricycle-bagbag.jpg', label: 'Traysikel: BAGBAG TODA 127', vehicle: 'tricycle', crop: [215, 165, 645, 420] },
];

function loadImage(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
}

/**
 * A sample sign played as a short scene: the vehicle approaches (grows),
 * stops nearby, then leaves, on a loop. The sign reading is real OCR; only the
 * vehicle's movement is simulated, and the box is marked "demo".
 */
export async function sampleSource(sample) {
  const img = await loadImage(sample.file);
  const [cx, cy, cw, ch] = sample.crop;
  let t0 = null;   // the scene starts on the first frame, after the AI has loaded
  const W = 960, H = 720;
  return {
    kind: 'demo', label: sample.label,
    size: () => [W, H],
    draw(ctx, w, h) {
      if (t0 === null) t0 = performance.now();
      const t = ((performance.now() - t0) / 1000) % 21;
      // 0-7 s approaching, 7-15 s stopped about 3 m away, 15-21 s leaving to the right
      let scale, dx = 0;
      if (t < 7) scale = 0.22 + (t / 7) * 0.33;
      else if (t < 15) scale = 0.55;
      else { const k = (t - 15) / 6; scale = 0.55 - k * 0.3; dx = k * 0.3; }
      ctx.fillStyle = '#8fb8de'; ctx.fillRect(0, 0, w, h * 0.45);
      ctx.fillStyle = '#55555a'; ctx.fillRect(0, h * 0.45, w, h * 0.55);
      ctx.fillStyle = '#eee';
      for (let x = 0; x < w; x += w / 8) ctx.fillRect(x, h * 0.9, w / 16, h * 0.015);
      const vw = w * scale, vh = vw * (ch / cw);
      const vx = (w - vw) / 2 + dx * w, vy = h * 0.82 - vh;
      ctx.drawImage(img, cx, cy, cw, ch, vx, vy, vw, vh);
      return [{ box: [vx, vy, vw, vh], score: 1, vehicle: sample.vehicle, simulated: true }];
    },
    stop() {},
  };
}

/** A photo the commuter uploads: treated as one still vehicle if the detector finds none. */
export async function photoSource(file) {
  const url = URL.createObjectURL(file);
  const img = await loadImage(url);
  return {
    kind: 'demo', label: `Larawan: ${file.name}`,
    size: () => fitSize(img.naturalWidth, img.naturalHeight),
    draw(ctx, w, h) { ctx.drawImage(img, 0, 0, w, h); return [{ box: [w * 0.02, h * 0.02, w * 0.96, h * 0.96], score: 0.5, vehicle: 'jeepney', simulated: true }]; },
    stop() { URL.revokeObjectURL(url); },
  };
}

/** A video the commuter uploads (e.g. filmed at the roadside), played on a loop. */
export async function videoSource(file) {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.src = url; video.muted = true; video.loop = true; video.playsInline = true;
  await video.play();
  return {
    kind: 'demo', label: `Video: ${file.name}`,
    size: () => fitSize(video.videoWidth || 640, video.videoHeight || 480),
    draw(ctx, w, h) { ctx.drawImage(video, 0, 0, w, h); return [{ box: [w * 0.05, h * 0.05, w * 0.9, h * 0.9], score: 0.3, vehicle: 'jeepney', simulated: true }]; },
    stop() { video.pause(); URL.revokeObjectURL(url); },
  };
}

function fitSize(w, h, max = 960) {
  const k = Math.min(1, max / Math.max(w, h));
  return [Math.round(w * k), Math.round(h * k)];
}
