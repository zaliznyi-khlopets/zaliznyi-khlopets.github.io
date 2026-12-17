// Колективний івент після 11 ефіру: «Народні −5 000 кг у відповідь на антибонус» (живий лічильник із Supabase).
import { api, now } from './data.js';
import { plural } from './board.js';

const $ = (s, r = document) => r.querySelector(s);
const nf = new Intl.NumberFormat('uk-UA');
const NBSP = ' ';

let cdTimer = 0;

export async function initEvent() {
  const card = $('[data-event]');
  if (!card) return;
  let ev;
  try {
    ev = await api.getEvent();
  } catch {
    return;
  }
  if (!ev || !ev.ok || (!ev.active && !(ev.total_kg > 0))) return;

  const goal = Math.max(1, Number(ev.goal_kg) || 5000);
  const kg = Math.max(0, Math.round(Number(ev.total_kg) || 0));
  const runs = Math.max(0, Number(ev.runs) || 0);
  const players = Math.max(0, Number(ev.players) || 0);
  const heroes = Math.max(0, Number(ev.heroes) || 0);

  if (kg >= goal) {
    $('[data-ev-title]', card).textContent = `Ціль −${nf.format(goal)}${NBSP}кг пробита! Б’ємо рекорд далі`;
  }
  if (!ev.active) {
    $('[data-ev-badge]', card).textContent = 'Підсумок івенту · Проти антибонусу';
    $('[data-ev-timer]', card).textContent = 'Завершено';
  }
  $('[data-ev-kg]', card).textContent = `−${nf.format(kg)}${NBSP}кг`;
  $('[data-ev-goal]', card).textContent = `із ${nf.format(goal)}${NBSP}кг`;
  $('[data-ev-bar]', card).style.transform = `scaleX(${Math.min(1, kg / goal).toFixed(4)})`;

  const parts = [
    `${nf.format(runs)}${NBSP}${plural(runs, 'забіг', 'забіги', 'забігів')}`,
    `${nf.format(players)}${NBSP}${plural(players, 'гравець', 'гравці', 'гравців')}`,
  ];
  if (heroes > 0) parts.push(`${nf.format(heroes)} повторили −45${NBSP}кг`);
  $('[data-ev-meta]', card).textContent = parts.join(' · ');

  card.hidden = false;
  card.setAttribute('data-in', '');

  if (ev.active && ev.ends_at) {
    const endMs = Date.parse(ev.ends_at);
    const timerEl = $('[data-ev-timer]', card);
    const tick = () => {
      const ms = endMs - now();
      if (ms <= 0) {
        timerEl.textContent = 'Фініш івенту';
        clearInterval(cdTimer);
        return;
      }
      const d = Math.floor(ms / 864e5), h = Math.floor(ms / 36e5) % 24, m = Math.floor(ms / 6e4) % 60;
      timerEl.textContent = d > 0 ? `Залишилось ${d} д ${String(h).padStart(2, '0')} год` : `Залишилось ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    };
    clearInterval(cdTimer);
    tick();
    cdTimer = setInterval(tick, 30000);
  }
}
