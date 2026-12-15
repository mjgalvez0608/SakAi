# SakAi: An Accessible On-Device AI Travel Companion

**Team Key.py · Mindcraft: Human by Design Hackathon 2026**

SakAi is a free web app that helps blind, low-vision and residual-vision commuters, people
with mobility or memory needs, and seniors ride jeepneys and tricycles on their own. The phone
camera finds the vehicle, reads its route sign, tells the commuter whether it is approaching,
stopped nearby or leaving, and warns them before their drop-off. All AI runs on the phone:
no video leaves the device, no account, no API keys, no cost.

Live app: see the Vercel link in the repository's About section.

## Features

| Feature | Where in the code |
| --- | --- |
| Sign up and Log in kept on the phone (password stored only as a salted PBKDF2 hash); each account has its own routes and activity; guest mode | `js/auth.js` |
| Dashboard: free OpenStreetMap map with saved drop-offs and the road route, "Saan ka papunta?" search with voice, saved routes, past activity | `js/dashboard.js`, `js/activity.js` |
| Responsive: side menu on wide screens, drawer and bottom tabs on phones | `index.html`, `css/styles.css` |
| Vehicle detection (COCO-SSD: bus/truck/car = jeepney candidate, motorcycle = tricycle candidate) | `js/detector.js` |
| Approaching / stopped nearby / leaving, with direction (left, ahead, right) and rough distance | `js/tracker.js` |
| Sign reading: finds text bands on the vehicle (route board, via plate, TODA name, body number) and reads them with Tesseract.js | `js/ocr.js` |
| Fuzzy match to saved routes ("CUBA0" = "CUBAO"), via-street and body-number checks | `js/matcher.js` |
| Speaks only when 3 of the last 5 readings agree; says "hindi sigurado" and suggests asking at the door otherwise | `js/tracker.js`, `js/scanner.js` |
| Output modes that combine: speech, a vibration rhythm per route, a sound per route, full-screen cards with colour + shape | `js/feedback.js` |
| Low-vision design: Atkinson Hyperlegible type, colour-blind-safe palette (Okabe-Ito based) with every route also marked by a shape, large touch targets; follows the phone's text size, light/dark, increased contrast and reduced motion; TalkBack/VoiceOver mode | `css/styles.css`, `js/feedback.js` |
| Tilt cues so the phone faces the road at any height ("Ibaba nang kaunti", tick when good) | `js/tilt.js` |
| On board: says the drop-off, suggests sitting near the driver, GPS warning 1-2 stops before (strong vibration + voice), then "Para po" prompt | `js/ride.js` |
| Backup loud "PARA PO" on a button, a double tap in pocket mode, or a shake | `js/ride.js` |
| Dark screen while scanning, pocket mode on board (offered only to sighted commuters; blind and low-vision commuters use double-tap or shake), scans pause after 3 minutes, slower scanning below 20% battery, screen wake lock | `js/scanner.js`, `js/power.js` |
| "Naliligaw ako" sends location to family; one-tap SMS with route and body number | `js/safety.js` |
| Voice commands (hanap, sakay, para, tulong, biyahe, ulitin) and voice input for routes | `js/voice.js` |
| Demo mode: sample sign photos played as an approaching, stopping, leaving vehicle; or upload your own photo/video | `js/sources.js`, `demo/` |
| English by default; Filipino in Settings (screens and spoken alerts) | `js/i18n.js`, `js/lang-en.js`, `js/phrases.js` |
| Emergency contact asked at setup; automatic email to them on boarding, arrival and "I'm lost" with map link, vehicle (route + body number) and destination; queued while offline | `js/notify.js` |
| Skeleton loading while the AI models and map load | `index.html`, `css/styles.css` |
| Light, dark or auto theme (Ink, Navy, Royal blue, Lime palette); eye logo | `css/styles.css`, `icons/` |
| Installable PWA that works offline after the first scan | `manifest.webmanifest`, `sw.js` |

## Accounts and support (no server)

SakAi has no backend, so accounts live only on the commuter's phone. The team cannot see
anyone's account, password, trips or location. That is the privacy promise, and it means
support is built into the app (**Menu > Help & Support**):

| Issue | What the commuter does |
| --- | --- |
| Forgot password | At sign-up SakAi shows and reads aloud a 12-character **recovery code** (no look-alike letters). On Log in, "Nakalimutan ang password?" takes the email, the code and a new password, then gives a fresh code. |
| Lost the code | While still logged in: Help & Support > "Kumuha ng bagong recovery code". |
| Change password | Help & Support > "Palitan ang password". |
| New phone | "I-export ang account" saves one JSON file (hashes only, never the password). On the new phone: "Ilipat mula sa dating telepono" on the Log in screen. |
| Delete everything | Help & Support > "Burahin ang account" (asks for the password). |
| Anything else | The contact form opens the phone's email (or SMS) app with a pre-filled report: topic, message, app version, device and screen size. It never includes the password. |

Passwords and recovery codes are stored only as salted PBKDF2-SHA-256 hashes (150,000 rounds)
using the browser's Web Crypto API. The support email and SMS number are set in one place,
`js/config.js` (`SUPPORT_EMAIL`, `SUPPORT_SMS`); replace the placeholder before going live.
If a commuter loses both the password and the recovery code and has no export, the account
cannot be opened by anyone, including the team; they create a new account.

## Run it locally

No build step. Any static file server works.

```bash
# from this folder
npx http-server -p 8080        # or: python3 -m http.server 8080
```

Open http://localhost:8080. Camera, GPS and motion sensors need HTTPS or `localhost`, so to test
on a phone use the deployed link (or `npx localtunnel --port 8080`).

## Try the demo (no jeepney needed)

1. On first open, pick the commuter's needs and tap **Tapos, simulan**. Four sample trips are
   added (Cubao, Quiapo via España, SM North, Bagbag TODA 127).
2. In **Hanap**, open **Demo mode** and tap a sample:
   - **CUBAO**: "Cubao, papalapit…", then "Cubao, nakahinto, sa harap, mga 3 metro", then "Cubao, paalis na".
   - **QUIAPO via Sta. Mesa**: the saved trip needs via España, so SakAi says
     "Quiapo, hindi sigurado kung via España. Itanong sa pinto: Dadaan po ba sa España?"
   - **BAGBAG TODA 127**: reads the TODA name and the body number.
   - **DIVISORIA**: not a saved route, so SakAi stays silent.
3. In **Sakay**, tick **Demo: gayahin ang GPS** and pick a drop-off to hear the boarding
   reminder, the early warning, the "Para po" prompt and the arrival.

The sign reading in demo mode is real on-device OCR. Only the vehicle's movement is simulated,
and its box is drawn dashed and labelled "demo".

## Deploy (Vercel, free Hobby plan)

It is a static site with no build step.

- From GitHub: on https://vercel.com/new import this repository, keep Framework Preset
  "Other", leave Build Command empty, and press Deploy.
- From a computer: run `npx vercel --prod` in this folder.

`vercel.json` sets long caching for the AI files and the WebAssembly MIME type.

## Project structure

```
index.html            screens and accessible markup
css/styles.css        high-contrast styles that follow phone settings
js/app.js             navigation and wiring
js/auth.js            on-device accounts: sign up, log in, recovery code, export/import, delete
js/config.js          app version and support contacts
js/dashboard.js       map, search, routes, past activity
js/activity.js        activity history
js/icons.js           Lucide icons, inlined
js/scanner.js         roadside pipeline: frame > detect > track > OCR > match > agree > alert
js/detector.js        TensorFlow.js + COCO-SSD
js/ocr.js             text-band finder + Tesseract.js
js/tracker.js         motion state, direction, distance, frame agreement
js/matcher.js         fuzzy matching and place-name autocorrect
js/feedback.js        speech, vibration, sounds, cards, screen-reader output
js/phrases.js         everything SakAi says (Filipino), in one place
js/ride.js            on-board drop-off warnings and PARA PO backup
js/tilt.js            tilt cues
js/geo.js             GPS helpers and GPS simulation for demos
js/safety.js          "Naliligaw ako" and family SMS
js/notify.js          automatic emails to the emergency contact (FormSubmit, no key)
js/i18n.js            English/Filipino switch
js/lang-en.js         English text for every Filipino phrase
js/voice.js           voice input and commands
js/power.js           battery saver and wake lock
js/sources.js         live camera and demo sources
js/storage.js         settings and trips in localStorage
sw.js                 offline cache
vendor/               TensorFlow.js, COCO-SSD model, Tesseract.js (served locally)
demo/                 sample jeepney/tricycle photos (Canva AI-generated vehicles, route signs added by the team)
```

## External resources

| Resource | Use | License |
| --- | --- | --- |
| TensorFlow.js 4.22 | runs the detection model in the browser | Apache 2.0 |
| COCO-SSD 2.2.3, lite_mobilenet_v2 weights | pre-trained vehicle detection | Apache 2.0 |
| Tesseract.js 5.1.1 and tesseract.js-core | on-device sign reading (WebAssembly) | Apache 2.0 |
| Tesseract English trained data (4.0.0_best_int) | OCR language model | Apache 2.0 |
| Web Speech API (speechSynthesis, SpeechRecognition) | voice output, voice input | browser built-in |
| Vibration, Geolocation, Device Orientation/Motion, Media Capture (camera), Screen Wake Lock, Battery Status, Web Share APIs | phone features | browser built-in |
| Web Audio API, Web Crypto API | per-route sounds; password hashing | browser built-in |
| Leaflet 1.9.4 | map display | BSD-2-Clause |
| OpenStreetMap tiles (tile.openstreetmap.org) | map images, needs internet | ODbL, free with attribution |
| OSRM public demo server (router.project-osrm.org) | road route line on the map; falls back to a straight line | free, BSD-2-Clause software |
| Atkinson Hyperlegible font (Braille Institute) | low-vision-friendly type | SIL Open Font License |
| FormSubmit (formsubmit.co) | free form-to-email relay for emergency-contact emails; no account or API key; the contact confirms the first email once | free service |
| Canva AI image generation | realistic jeepney and tricycle photos for demo mode | Canva content license |
| Lucide icons | interface icons | ISC |
| Vercel (free Hobby plan) and GitHub | hosting and source code | free tier |
| NCDA PWD statistics via Inquirer (June 2025) | problem statement | cited |

Notes: the map tiles and route line need internet; everything else works offline. Speech recognition is only used for voice input; on Chrome the browser may process that
audio with its own speech service. Everything else, including all camera frames, stays on the phone.
No paid services or API keys are used anywhere.
