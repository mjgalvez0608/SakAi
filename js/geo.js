// geo.js: distance helpers and a location watcher that can be simulated for demos.
export function metersBetween(a, b) {
  const R = 6371000, rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function currentPosition(timeout = 15000) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Walang GPS ang browser na ito'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }),
      reject, { enableHighAccuracy: true, timeout, maximumAge: 10000 });
  });
}

/** Real GPS watch. Returns a stop function. */
export function watch(onPos, onErr = () => {}) {
  if (!navigator.geolocation) { onErr(new Error('Walang GPS')); return () => {}; }
  const id = navigator.geolocation.watchPosition(
    (p) => onPos({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }),
    onErr, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
  return () => navigator.geolocation.clearWatch(id);
}

/** Demo: a jeepney ride that starts `startMeters` away and closes in on the drop-off. */
export function simulate(target, onPos, { startMeters = 1500, speed = 60 } = {}) {
  let left = startMeters;
  const bearing = Math.PI / 4;
  const step = () => {
    left = Math.max(0, left - speed);
    const dLat = (left * Math.cos(bearing)) / 111320;
    const dLng = (left * Math.sin(bearing)) / (111320 * Math.cos((target.lat * Math.PI) / 180));
    onPos({ lat: target.lat + dLat, lng: target.lng + dLng, acc: 10, simulated: true });
  };
  step();
  const id = setInterval(step, 1000);
  return () => clearInterval(id);
}
