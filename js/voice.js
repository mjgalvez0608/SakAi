// voice.js: voice input for saving routes and for commands.
// Uses the browser's built-in speech recognition (free, no API key). On Chrome the
// browser itself may send the audio to its speech service; everything else stays on the phone.
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export const supported = !!SR;

export function listenOnce({ lang = 'fil-PH' } = {}) {
  return new Promise((resolve, reject) => {
    if (!SR) return reject(new Error('Walang voice input ang browser na ito'));
    const r = new SR();
    r.lang = lang; r.interimResults = false; r.maxAlternatives = 3;
    let done = false;
    r.onresult = (e) => { done = true; resolve(Array.from(e.results[0]).map((a) => a.transcript)); };
    r.onerror = (e) => { if (!done) reject(new Error(e.error)); };
    r.onend = () => { if (!done) resolve([]); };
    r.start();
  });
}

// Spoken commands understood anywhere in the app.
const COMMANDS = [
  { action: 'scan', words: ['hanap', 'hanapin', 'scan', 'find', 'maghanap'] },
  { action: 'stop', words: ['tigil', 'stop', 'hinto', 'itigil'] },
  { action: 'ride', words: ['sakay', 'nakasakay', 'board', 'sumakay'] },
  { action: 'para', words: ['para'] },
  { action: 'lost', words: ['naliligaw', 'tulong', 'help', 'lost'] },
  { action: 'trips', words: ['biyahe', 'ruta', 'route', 'trip'] },
  { action: 'settings', words: ['ayos', 'settings', 'setting'] },
  { action: 'home', words: ['dashboard', 'home', 'simula'] },
  { action: 'repeat', words: ['ulitin', 'ulit', 'repeat'] },
];

export function parseCommand(alternatives) {
  for (const alt of alternatives) {
    const t = alt.toLowerCase();
    for (const c of COMMANDS) if (c.words.some((w) => t.includes(w))) return { action: c.action, text: alt };
  }
  return null;
}
