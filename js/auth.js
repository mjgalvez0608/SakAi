// auth.js: Sign up and Log in, kept entirely on this phone.
// There is no server, so accounts let several people (or a family helper) share one phone,
// each with their own routes and activity. Passwords and recovery codes are never stored:
// only salted PBKDF2-SHA-256 hashes made with the browser's Web Crypto API.
// Because the team cannot see accounts, support is self-service: a recovery code for a
// forgotten password, change password, export/import to move phones, and delete.
const ACCOUNTS = 'sakai.accounts.v1';
const SESSION = 'sakai.session.v1';
const GUEST = 'guest';

function accounts() { try { return JSON.parse(localStorage.getItem(ACCOUNTS)) || {}; } catch { return {}; } }
function save(a) { localStorage.setItem(ACCOUNTS, JSON.stringify(a)); }
const norm = (email) => email.trim().toLowerCase();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function hash(secret, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 150000 }, key, 256);
  return b64(bits);
}
async function hashed(secret) { const salt = crypto.getRandomValues(new Uint8Array(16)); return { salt: b64(salt), hash: await hash(secret, salt) }; }
async function matches(secret, rec) { return rec && (await hash(secret, unb64(rec.salt))) === rec.hash; }

// Recovery codes avoid look-alike characters (0/O, 1/I/L) so they are easy to read aloud.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newRecoveryCode() {
  const r = crypto.getRandomValues(new Uint8Array(12));
  const chars = [...r].map((n) => ALPHABET[n % ALPHABET.length]).join('');
  return chars.match(/.{4}/g).join('-');
}
const cleanCode = (c) => c.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');

function checkPassword(p) { if (p.length < 6) throw new Error('Gawing 6 na letra o numero man lang ang password.'); }

/** Who is signed in: an email, 'guest', or null. */
export function current() { return localStorage.getItem(SESSION); }
export function isGuest() { return current() === GUEST; }
export function currentName() { const c = current(); return c && c !== GUEST ? (accounts()[c] || {}).name || '' : ''; }
export function currentEmail() { const c = current(); return c && c !== GUEST ? c : ''; }
export function hasAccounts() { return Object.keys(accounts()).length > 0; }
/** Storage key suffix so each account keeps its own routes and activity. */
export function scope(email = current()) { return !email || email === GUEST ? '' : `.${email}`; }

/** Creates the account and returns its recovery code (shown once). */
export async function signUp({ name, email, password }) {
  const e = norm(email);
  if (!name.trim()) throw new Error('Ilagay ang pangalan mo.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new Error('Mukhang mali ang email. Halimbawa: juan@gmail.com');
  checkPassword(password);
  const all = accounts();
  if (all[e]) throw new Error('May account na ang email na ito. Mag-log in na lang.');
  const code = newRecoveryCode();
  all[e] = { name: name.trim(), pw: await hashed(password), recovery: await hashed(cleanCode(code)), created: Date.now() };
  save(all);
  localStorage.setItem(SESSION, e);
  return code;
}

export async function logIn({ email, password }) {
  const e = norm(email);
  const acc = accounts()[e];
  if (!acc) throw new Error('Walang account na may ganitong email sa teleponong ito. Mag-sign up muna, o ilipat ang account mula sa dating telepono.');
  if (!(await matches(password, acc.pw))) throw new Error('Mali ang password. Subukan ulit, o pindutin ang Nakalimutan ang password.');
  localStorage.setItem(SESSION, e);
}

/** Forgotten password: the recovery code sets a new password. Returns a fresh recovery code. */
export async function recover({ email, code, password }) {
  const e = norm(email);
  const all = accounts();
  const acc = all[e];
  if (!acc) throw new Error('Walang account na may ganitong email sa teleponong ito.');
  if (!(await matches(cleanCode(code), acc.recovery))) throw new Error('Hindi tugma ang recovery code. Tingnan ulit ang naka-save mong code.');
  checkPassword(password);
  const fresh = newRecoveryCode();
  acc.pw = await hashed(password);
  acc.recovery = await hashed(cleanCode(fresh));
  save(all);
  localStorage.setItem(SESSION, e);
  return fresh;
}

export async function changePassword(oldPw, newPw) {
  const e = currentEmail(); const all = accounts(); const acc = all[e];
  if (!acc) throw new Error('Walang naka-log in na account.');
  if (!(await matches(oldPw, acc.pw))) throw new Error('Mali ang kasalukuyang password.');
  checkPassword(newPw);
  acc.pw = await hashed(newPw); save(all);
}

export async function newCode(password) {
  const e = currentEmail(); const all = accounts(); const acc = all[e];
  if (!acc || !(await matches(password, acc.pw))) throw new Error('Mali ang password.');
  const code = newRecoveryCode();
  acc.recovery = await hashed(cleanCode(code)); save(all);
  return code;
}

/** Everything for this account in one JSON file, to move to a new phone. Hashes only, never the password. */
export function exportAccount() {
  const e = currentEmail();
  const s = scope();
  return {
    format: 'sakai-account', version: 1, exportedAt: new Date().toISOString(),
    email: e || null, account: e ? accounts()[e] : null,
    data: localStorage.getItem(`sakai.v1${s}`), activity: localStorage.getItem(`sakai.activity.v1${s}`),
  };
}

export function importAccount(obj) {
  if (!obj || obj.format !== 'sakai-account') throw new Error('Hindi ito SakAi account file.');
  if (obj.email && obj.account) {
    const all = accounts();
    if (all[obj.email] && all[obj.email].created !== obj.account.created) throw new Error('May ibang account na may parehong email sa teleponong ito.');
    all[obj.email] = obj.account; save(all);
  }
  const s = obj.email ? `.${obj.email}` : '';
  if (obj.data) localStorage.setItem(`sakai.v1${s}`, obj.data);
  if (obj.activity) localStorage.setItem(`sakai.activity.v1${s}`, obj.activity);
  localStorage.setItem(SESSION, obj.email || GUEST);
  return obj.email || 'guest';
}

export async function deleteAccount(password) {
  const e = currentEmail(); const all = accounts(); const acc = all[e];
  if (e && !(await matches(password, acc.pw))) throw new Error('Mali ang password. Hindi binura ang account.');
  const s = scope();
  localStorage.removeItem(`sakai.v1${s}`); localStorage.removeItem(`sakai.activity.v1${s}`);
  if (e) { delete all[e]; save(all); }
  localStorage.removeItem(SESSION);
}

export function continueAsGuest() { localStorage.setItem(SESSION, GUEST); }
export function logOut() { localStorage.removeItem(SESSION); }
