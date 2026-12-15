// auth.js: Sign up and Log in, kept entirely on this phone.
// There is no server, so accounts let several people (or a family helper) share one phone,
// each with their own routes and activity. Passwords are never stored: only a salted
// PBKDF2-SHA-256 hash made with the browser's Web Crypto API.
const ACCOUNTS = 'sakai.accounts.v1';
const SESSION = 'sakai.session.v1';
const GUEST = 'guest';

function accounts() { try { return JSON.parse(localStorage.getItem(ACCOUNTS)) || {}; } catch { return {}; } }
function save(a) { localStorage.setItem(ACCOUNTS, JSON.stringify(a)); }
const norm = (email) => email.trim().toLowerCase();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function hash(password, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 150000 }, key, 256);
  return b64(bits);
}

/** Who is signed in: an email, 'guest', or null. */
export function current() { return localStorage.getItem(SESSION); }
export function currentName() { const c = current(); return c && c !== GUEST ? (accounts()[c] || {}).name || '' : ''; }
export function hasAccounts() { return Object.keys(accounts()).length > 0; }
/** Storage key suffix so each account keeps its own routes and activity. */
export function scope() { const c = current(); return !c || c === GUEST ? '' : `.${c}`; }

export async function signUp({ name, email, password }) {
  const e = norm(email);
  if (!name.trim()) throw new Error('Ilagay ang pangalan mo.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new Error('Mukhang mali ang email. Halimbawa: juan@gmail.com');
  if (password.length < 6) throw new Error('Gawing 6 na letra o numero man lang ang password.');
  const all = accounts();
  if (all[e]) throw new Error('May account na ang email na ito. Mag-log in na lang.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  all[e] = { name: name.trim(), salt: b64(salt), hash: await hash(password, salt), created: Date.now() };
  save(all);
  localStorage.setItem(SESSION, e);
}

export async function logIn({ email, password }) {
  const e = norm(email);
  const acc = accounts()[e];
  if (!acc) throw new Error('Walang account na may ganitong email sa teleponong ito. Mag-sign up muna.');
  if ((await hash(password, unb64(acc.salt))) !== acc.hash) throw new Error('Mali ang password. Subukan ulit.');
  localStorage.setItem(SESSION, e);
}

export function continueAsGuest() { localStorage.setItem(SESSION, GUEST); }
export function logOut() { localStorage.removeItem(SESSION); }
