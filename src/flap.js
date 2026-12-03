// Перекидное табло (split-flap). Цифры прокручиваются по кругу до нужной, как на вокзале.
import { sound } from './sound.js';

const DIGITS = '0123456789';
const HALF = 60; // мс на пол-оборота (DESIGN.md → Движение)
const STAGGER = 40;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function cell(ch) {
  const el = document.createElement('span');
  el.className = 'flap' + (ch === ',' ? ' flap--narrow' : '');
  el.innerHTML =
    '<span class="flap__half flap__half--top"><span></span></span>' +
    '<span class="flap__half flap__half--bottom"><span></span></span>';
  el._ch = ch;
  paint(el, ch);
  return el;
}

function paint(el, ch) {
  const [top, bottom] = el.children;
  top.firstChild.textContent = ch;
  bottom.firstChild.textContent = ch;
  el._ch = ch;
}

// Без кадров (скрытый webview, 3D компилируется) .finished не наступает — не ждём дольше 3 полуоборотов
const done = (anim) => Promise.race([anim.finished, new Promise((r) => setTimeout(r, HALF * 3))]);

// Один переворот: верх старого падает, низ нового опускается
async function flipOnce(el, next) {
  const cur = el._ch;
  const [top, bottom] = el.children;
  top.firstChild.textContent = next; // под падающей створкой уже новый символ
  const ft = top.cloneNode(true); ft.classList.add('flap__half--flip'); ft.firstChild.textContent = cur;
  const fb = bottom.cloneNode(true); fb.classList.add('flap__half--flip'); fb.firstChild.textContent = next;
  fb.style.transform = 'rotateX(90deg)';
  el.append(ft, fb);
  sound.click();
  await done(ft.animate([{ transform: 'rotateX(0)' }, { transform: 'rotateX(-90deg)', filter: 'brightness(.6)' }], { duration: HALF, easing: 'cubic-bezier(.5,0,1,.6)' }));
  ft.remove();
  await done(fb.animate([{ transform: 'rotateX(90deg)', filter: 'brightness(1.4)' }, { transform: 'rotateX(0)' }], { duration: HALF, easing: 'cubic-bezier(0,.4,.5,1)' }));
  bottom.firstChild.textContent = next;
  fb.remove();
  el._ch = next;
}

function path(from, to) {
  if (from === to) return [];
  if (DIGITS.includes(to)) {
    let i = DIGITS.includes(from) ? DIGITS.indexOf(from) : -1;
    const steps = [];
    do { i = (i + 1) % 10; steps.push(DIGITS[i]); } while (DIGITS[i] !== to);
    return steps;
  }
  return [to];
}

/** Ставит текст на табло. Длина фиксирована data-len, недостающее слева — пустые плашки. */
export async function setFlaps(root, text, { label, animate = true } = {}) {
  const len = Number(root.dataset.len || text.length);
  // числа прижаты вправо (как вес на табло), слова — влево
  const chars = (/^[\d,\s]+$/.test(text) ? text.padStart(len, ' ').slice(-len) : text.padEnd(len, ' ').slice(0, len)).split('');
  if (root.children.length !== len) root.replaceChildren(...chars.map(() => cell('—')));
  if (label) root.setAttribute('aria-label', label);
  const cells = [...root.children];
  if (!animate || reduced() || document.hidden) {
    cells.forEach((c, i) => { paint(c, chars[i]); c.classList.toggle('flap--narrow', chars[i] === ','); });
    return;
  }
  root._run = (root._run || 0) + 1;
  const run = root._run;
  await Promise.race([document.fonts?.ready, new Promise((r) => setTimeout(r, 1500))]); // крутим после подмены шрифта: одна раскладка вместо двух
  // Полная прокрутка ≈ 1,4 с. Если кадры голодают (слабый GPU, 3D компилируется) — дощёлкиваем сразу:
  // вес на табло важнее анимации.
  const deadline = performance.now() + len * STAGGER + 20 * HALF + 1000;
  await Promise.all(cells.map(async (c, i) => {
    c.classList.toggle('flap--narrow', chars[i] === ',');
    await new Promise((r) => setTimeout(r, i * STAGGER));
    for (const ch of path(c._ch, chars[i])) {
      if (root._run !== run) return; // пришло новое значение — бросаем старую прокрутку
      if (performance.now() > deadline) { paint(c, chars[i]); return; }
      await flipOnce(c, ch);
    }
  }));
}

/** Состояние «загрузка»: прочерки на всех плашках */
export function flapsLoading(root) {
  const len = Number(root.dataset.len || 3);
  root.replaceChildren(...Array.from({ length: len }, () => cell('—')));
  // вес «164,9»: место под запятую узкое сразу — без сдвига вёрстки, когда придут цифры
  if (len === 5) root.children[3].classList.add('flap--narrow');
}

export const fmtKg = (kg, digits = 1) => kg.toFixed(digits).replace('.', ',');
