// loader.js: loads the large AI libraries only when the commuter first scans.
// They are served from this site (vendor/), so after the first scan they work offline.
const loaded = new Map();
export function loadScript(src) {
  if (!loaded.has(src)) {
    loaded.set(src, new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = resolve; s.onerror = () => reject(new Error(`Hindi ma-load: ${src}`));
      document.head.appendChild(s);
    }));
  }
  return loaded.get(src);
}
export const base = new URL('../', import.meta.url).href;   // site root, works in a sub-folder too
