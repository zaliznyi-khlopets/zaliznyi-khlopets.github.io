// Досягнення і щоденні завдання. Усе локально (localStorage), без мережі й персональних даних.
import { rng } from './rng.js';
import { ROUTE } from './route.js';

// станції — за назвою: маршрут може отримати нові зупинки
const at = (name) => Math.max(0, ROUTE.findIndex((s) => s.name === name));
const KH = at('Харків'), KY = at('Київ');

const store = {
  get(k, def) { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* приватний режим */ } },
};

// test(r, ctx): r — RunResult з reason і stats; ctx — { beatFriend }
export const ACHIEVEMENTS = [
  { id: 'noburger', title: 'Без жодного бургера', text: 'До Харкова — жодної шкідливої їжі', test: (r) => r.station >= KH && r.stats.junk === 0 },
  { id: 'nonstop', title: 'До Харкова без зупинок', text: 'Жодного спотикання до Харкова', test: (r) => r.stats.cleanTo >= KH },
  { id: 'driver', title: 'Машиніст', text: 'Три «Тарпани» за один забіг', test: (r) => r.stats.tarpans >= 3 },
  { id: 'newlife', title: 'Нове життя', text: 'Добігти до кінцевої', test: (r) => r.reason === 'finish' },
  { id: 'minus50', title: 'Мінус пів центнера', text: 'Скинути 50 кг за забіг', test: (r) => r.kg >= 50 },
  { id: 'iron', title: 'Залізний режим', text: 'Комбо ×1,75: 32 корисних підряд', test: (r) => r.stats.maxCombo >= 32 },
  { id: 'roofer', title: 'Дахолаз', text: '300 м по дахах вагонів', test: (r) => r.stats.roofM >= 300 },
  { id: 'limbo', title: 'Під дротами', text: '12 підкатів під балками за забіг', test: (r) => r.stats.slides >= 12 },
  { id: 'second', title: 'Друге дихання', text: 'Вирватися з рук тренера', test: (r) => r.stats.hearts >= 1 },
  { id: 'kyiv', title: 'Київ мій', text: 'Добігти до Києва', test: (r) => r.station >= KY },
  { id: 'boss_slayer', title: 'Бос-кілер', text: 'Здолати боса на станції', test: (r) => (r.stats?.bosses || 0) >= 1 },
  { id: 'all_bosses', title: 'Залізний локомотив', text: 'Здолати всіх 3 босів за один забіг', test: (r) => (r.stats?.bosses || 0) >= 3 },
  { id: 'parry_master', title: 'Відбив!', text: 'Відбити атаку боса назад у ціль', test: (r) => (r.stats?.parries || 0) >= 1 },
  { id: 'iron_will', title: 'Залізна воля', text: 'Активувати Залізний режим ульти', test: (r) => (r.stats?.ironModes || 0) >= 1 },
  { id: 'bridge_flyer', title: 'Політ над прірвою', text: 'Перелетіти обрив мосту з трампліна', test: (r) => (r.stats?.bridgeGaps || 0) >= 1 },
  { id: 'thor_armor', title: 'Перевантаження броні', text: 'Спіймати блискавку в Залізній броні', test: (r) => (r.stats?.thorOverloads || 0) >= 1 },
  { id: 'roof_king', title: 'Король дахів', text: 'Пробігти 3+ вагони підряд по дахах', test: (r) => (r.stats?.roofKing || 0) >= 1 },
  { id: 'friend', title: 'Твоя черга була', text: 'Побити рекорд друга за посиланням', test: (r, c) => !!c.beatFriend },
];

export function unlocked() { return store.get('zk:ach', {}); }

/** Перевірити забіг → нові досягнення (масив), записати їх. */
export function checkRun(r, ctx = {}) {
  const have = unlocked(), fresh = [];
  for (const a of ACHIEVEMENTS) if (!have[a.id] && a.test(r, ctx)) { have[a.id] = Date.now(); fresh.push(a); }
  if (fresh.length) store.set('zk:ach', have);
  return fresh;
}

// ---------------------------------------------------------------- щоденні завдання: три на день, однакові в усіх (від дати)
const POOL = [
  { id: 'broccoli', text: (n) => `Збери ${n} броколі`, n: [25, 40, 60], stat: (r) => r.stats.broccoli, sum: true },
  { id: 'water', text: (n) => `Випий ${n} пляшок води`, n: [30, 50, 70], stat: (r) => r.stats.water, sum: true },
  { id: 'dist', text: (n) => `Пробіжи ${fmtM(n)} сумарно`, n: [3000, 5000, 8000], stat: (r) => r.distance, sum: true },
  { id: 'tarpan', text: (n) => `Проїдь на «Тарпані» ${n} ${n === 1 ? 'раз' : 'рази'}`, n: [1, 2, 3], stat: (r) => r.stats.tarpans, sum: true },
  { id: 'kg', text: (n) => `Скинь ${n} кг за один забіг`, n: [30, 45, 60], stat: (r) => r.kg, sum: false },
  { id: 'slides', text: (n) => `${n} підкатів під балками`, n: [8, 15, 25], stat: (r) => r.stats.slides, sum: true },
  { id: 'clean', text: (n) => `Комбо з ${n} корисних підряд`, n: [15, 25, 40], stat: (r) => r.stats.maxCombo, sum: false },
  { id: 'station', text: (n) => `Добіжи до ${ROUTE[n].gen}`, n: [KH, KY, KY], stat: (r) => r.station, sum: false },
  { id: 'roof', text: (n) => `${n} м по дахах`, n: [150, 250, 400], stat: (r) => Math.round(r.stats.roofM), sum: true },
  { id: 'hops', text: (n) => `Перестрибни ${n} перешкод`, n: [15, 25, 40], stat: (r) => r.stats.hops, sum: true },
  { id: 'boss', text: (n) => `Здолай ${n} ${n === 1 ? 'боса' : 'босів'}`, n: [1, 2, 3], stat: (r) => r.stats?.bosses || 0, sum: true },
  { id: 'parry', text: (n) => `Відбий ${n} ${n === 1 ? 'удар' : 'удари'} боса`, n: [1, 2, 3], stat: (r) => r.stats?.parries || 0, sum: true },
];
const fmtM = (m) => `${new Intl.NumberFormat('uk-UA').format(m)} м`;

/** Завдання дня за seed «Рейсу дня»: [{ id, text, goal, have, done }]. */
export function dailyTasks(daySeed) {
  const r = rng(daySeed * 31 + 7);
  const pool = [...POOL], out = [];
  for (let i = 0; i < 3; i++) {
    const t = pool.splice(r.int(pool.length), 1)[0];
    const goal = t.n[i];
    out.push({ id: t.id, text: t.text(goal), goal, sum: t.sum });
  }
  const prog = store.get(`zk:daily:${daySeed}`, {});
  for (const t of out) { t.have = prog[t.id] || 0; t.done = t.have >= t.goal; }
  return out;
}

/** Зарахувати забіг у завдання дня → [{ …завдання, before, justDone }]. Лічиться будь-який забіг цього дня. */
export function addToDaily(daySeed, r) {
  const tasks = dailyTasks(daySeed);
  const prog = store.get(`zk:daily:${daySeed}`, {});
  for (const t of tasks) {
    const p = POOL.find((x) => x.id === t.id), v = p.stat(r) || 0;
    t.before = t.have;
    t.have = Math.min(t.goal, t.sum ? t.have + v : Math.max(t.have, v));
    t.justDone = !t.done && t.have >= t.goal;
    t.done = t.have >= t.goal;
    prog[t.id] = t.have;
  }
  store.set(`zk:daily:${daySeed}`, prog);
  return tasks;
}
