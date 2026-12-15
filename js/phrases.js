import { lang } from './i18n.js';
// phrases.js: what SakAi says, in Filipino. Kept in one place so it is easy to translate.
const EN = lang() === 'en';
export const STATE = EN
  ? { approaching: 'approaching', stopped: 'stopped', leaving: 'leaving', passing: 'passing', unknown: 'seen' }
  : { approaching: 'papalapit', stopped: 'nakahinto', leaving: 'paalis na', passing: 'dumadaan', unknown: 'nakita' };
export const DIRECTION = EN
  ? { left: 'on the left', right: 'on the right', ahead: 'ahead' }
  : { left: 'sa kaliwa', right: 'sa kanan', ahead: 'sa harap' };
export const VEHICLE = EN ? { jeepney: 'jeepney', tricycle: 'tricycle' } : { jeepney: 'dyip', tricycle: 'traysikel' };

export function distance(m) {
  if (m <= 2) return EN ? 'very close' : 'napakalapit';
  if (m > 40) return EN ? 'still far' : 'malayo pa';
  return EN ? `about ${m} meters` : `mga ${m} metro`;
}

/** "Cubao, nakahinto, sa kanan, mga 3 metro." */
export function sentence(routeName, mo) {
  const parts = [titleCase(routeName), STATE[mo.state] || STATE.unknown];
  if (mo.state !== 'leaving') parts.push(DIRECTION[mo.direction], distance(mo.meters));
  return parts.join(', ') + '.';
}

export function titleCase(s) {
  return String(s).toLowerCase().replace(/(^|\s|\.)(\p{L})/gu, (m, a, b) => a + b.toUpperCase())
    .replace(/\b(Sm|Toda|Edsa|Lrt|Mrt|Up)\b/g, (w) => w.toUpperCase());
}
