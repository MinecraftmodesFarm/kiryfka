// Коллекционные подарки: собственные анимированные SVG.
import { h, svg } from './util.js';
export const RARITY = { common: 'Обычный', rare: 'Редкий', epic: 'Эпический', legendary: 'Легендарный' };
const g = (id, a, b) => `<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>`;
const ART = {
  spark: `${g('g-spark', '#e9d5ff', '#8b5cf6')}<path class="a-spin" d="M50 12l9 29 29 9-29 9-9 29-9-29-29-9 29-9z" fill="url(#g-spark)"/><circle class="a-blink" cx="80" cy="20" r="4" fill="#fff"/><circle class="a-blink d2" cx="18" cy="76" r="3" fill="#c4b5fd"/>`,
  cube: `<g class="a-float"><path d="M50 14l32 18-32 18-32-18z" fill="#c4b5fd"/><path d="M18 32l32 18v36L18 68z" fill="#7c3aed"/><path d="M82 32L50 50v36l32-18z" fill="#4c1d95"/><path d="M50 50v36M18 32l32 18 32-18" stroke="#f0abfc" stroke-width="1.500" fill="none"/></g>`,
  planet: `${g('g-planet', '#67e8f9', '#4f46e5')}<circle cx="50" cy="50" r="24" fill="url(#g-planet)"/><ellipse class="a-wobble" cx="50" cy="52" rx="42" ry="11" fill="none" stroke="#f0abfc" stroke-width="4"/><circle class="a-orbit" cx="50" cy="12" r="5" fill="#fde68a"/>`,
  crystal: `${g('g-crys', '#f5d0fe', '#6d28d9')}<g class="a-float"><path d="M50 8l22 26-22 58-22-58z" fill="url(#g-crys)"/><path d="M28 34h44M50 8L40 34l10 58 10-58z" stroke="#fff" stroke-opacity=".6" fill="none"/></g><path class="a-blink" d="M78 62l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" fill="#fff"/>`,
  jelly: `${g('g-jelly', '#f9a8d4', '#7c3aed')}<g class="a-float"><path d="M20 48c0-42 60-42 60 0-10 6-18-3-30 2-12-5-20 4-30-2z" fill="url(#g-jelly)"/><g class="a-sway" stroke="#d8b4fe" stroke-width="3" fill="none" stroke-linecap="round"><path d="M32 52q-8 14 0 30"/><path d="M45 53q8 16-1 36"/><path d="M58 53q-8 16 2 34"/><path d="M69 52q8 13 0 27"/></g><circle cx="40" cy="34" r="3" fill="#fff"/><circle cx="60" cy="34" r="3" fill="#fff"/></g>`,
  phoenix: `${g('g-phx', '#fde047', '#e11d48')}<g class="a-float"><path class="a-flap" d="M50 46C36 20 18 18 6 24c14 6 12 26 36 36z" fill="url(#g-phx)"/><path class="a-flap r" d="M50 46c14-26 32-28 44-22-14 6-12 26-36 36z" fill="url(#g-phx)"/><path d="M50 26c8 6 10 18 8 34L50 92l-8-32c-2-16 0-28 8-34z" fill="#fb923c"/><circle cx="50" cy="30" r="8" fill="#fde047"/><circle cx="53" cy="28" r="1.800" fill="#431407"/></g>`,
  crown: `${g('g-crown', '#fef08a', '#d97706')}<circle class="a-pulse" cx="50" cy="52" r="42" fill="#a855f7" opacity=".25"/><g class="a-float"><path d="M14 30l20 18 16-30 16 30 20-18-8 46H22z" fill="url(#g-crown)"/><rect x="22" y="78" width="56" height="8" rx="3" fill="#b45309"/><circle cx="50" cy="62" r="8" fill="#7c3aed"/><circle cx="31" cy="65" r="4" fill="#22d3ee"/><circle cx="69" cy="65" r="4" fill="#22d3ee"/></g>`,
};
export const giftArt = type => svg(`<svg viewBox="0 0 100 100">${ART[type] || ART.spark}</svg>`, 'gift-art');
export function giftCard(def, extra = [], onclick) {
  return h('button.gift', { class: def.rarity, onclick, type: 'button' }, giftArt(def.type), h('b', def.name), h('small', RARITY[def.rarity]), extra);
}
