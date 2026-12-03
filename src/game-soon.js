// «Гра прибуває незабаром»: статус на табло перещёлкивается между словами
import { setFlaps } from './flap.js';
import { icons } from './icons.js';

document.querySelectorAll('[data-icon]').forEach((el) => { el.outerHTML = icons[el.dataset.icon] || ''; });

const status = document.querySelector('[data-word="status"]');
const words = ['ПРИБУВАЄ', 'НЕЗАБАРОМ', 'У ДОРОЗІ'];
let i = 0;
setFlaps(status, words[0], { animate: false });
setFlaps(document.querySelector('[data-word="platform"]'), '1', { animate: false });
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  setInterval(() => { if (!document.hidden) setFlaps(status, words[++i % words.length]); }, 3600);
}
