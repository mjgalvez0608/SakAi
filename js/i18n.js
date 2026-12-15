// i18n.js: English by default, Filipino as an option in Settings.
// The app's source text is Filipino; EN maps each Filipino phrase to its English one.
// In English mode every static text node and label is swapped once, and a
// MutationObserver swaps text that the app renders later. Text with live values
// (route names, metres) goes through t('… {0} …', value) in the code.
import EN from './lang-en.js';

const KEY = 'sakai.lang';
const ATTRS = ['placeholder', 'aria-label', 'alt', 'title'];

export function lang() { return localStorage.getItem(KEY) === 'fil' ? 'fil' : 'en'; }
export function setLang(l) {
  if (l === lang()) return;
  localStorage.setItem(KEY, l === 'fil' ? 'fil' : 'en');
  location.reload();   // simplest way to re-render every screen in the new language
}
export const speechLang = () => (lang() === 'fil' ? 'fil-PH' : 'en-PH');

const fill = (s, args) => s.replace(/\{(\d)\}/g, (m, i) => (args[i] ?? ''));

/** Translate one phrase. Filipino mode returns it as written. */
export function t(fil, ...args) {
  const s = lang() === 'fil' ? fil : (EN[fil] ?? EN[fil.trim()] ?? fil);
  return args.length ? fill(s, args) : s;
}

function swapText(node) {
  const raw = node.nodeValue; const key = raw.trim();
  if (!key) return;
  const en = EN[key] ?? EN[key.replace(/\s+/g, ' ')];
  if (en != null && en !== key) node.nodeValue = raw.replace(key, en);
}
function swapAttrs(el) {
  for (const a of ATTRS) {
    const v = el.getAttribute(a);
    if (v && EN[v] != null) el.setAttribute(a, EN[v]);
  }
}
function walk(root) {
  if (root.nodeType === 3) { swapText(root); return; }
  if (root.nodeType !== 1 || root.closest?.('script,style,[data-no-i18n]')) return;
  swapAttrs(root);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let n;
  while ((n = w.nextNode())) {
    if (n.nodeType === 3) { if (!n.parentElement.closest('script,style,[data-no-i18n]')) swapText(n); }
    else swapAttrs(n);
  }
}

export function start() {
  document.documentElement.lang = lang() === 'fil' ? 'fil' : 'en';
  if (lang() === 'fil') return;
  walk(document.body);
  document.title = t(document.title);
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'childList') m.addedNodes.forEach(walk);
      else if (m.type === 'attributes') swapAttrs(m.target);
    }
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ATTRS });
}
