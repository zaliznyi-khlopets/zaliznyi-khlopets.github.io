// Слой данных сайта. Один контракт для моков и Supabase (S2).
// Supabase подключается переменными VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY (публичный anon/publishable ключ).
// Моки — только по ?mock=<режим> для ревью состояний: start | full | many | error | closed | slow.
//
// Контракт (что ждёт интерфейс):
//   getBoard()          → { startKg, goalKg, weighIns: [{ episode, kg, publishedAt }], finaleAt: ISO|null, finale: { kg }|null }
//   getForecastStats()  → { count, median|null, buckets: [{ kg, n }] (шаг 2 кг, 70…170), closed: bool }
//   submitForecast({ kg, nick }) → { kg, nick } | throws DataError(code: closed|duplicate|nick|network|unavailable)
//   getRecords(period)  → [{ nick, kg, distanceM }] (period: 'day' | 'week')
import { config } from './config.js';

export class DataError extends Error {
  constructor(code, message) { super(message || code); this.code = code; }
}

const URL_ = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
const mockMode = new URLSearchParams(location.search).get('mock');
export const mode = mockMode || (URL_ && KEY ? 'live' : 'none');

// ---------- Устройство: один прогноз с устройства ----------
export function deviceId() {
  let id = localStorage.getItem('zk:device');
  if (!id) { id = crypto.randomUUID?.() || String(Math.random()).slice(2) + Date.now(); localStorage.setItem('zk:device', id); }
  return id;
}
export const myForecast = {
  get() { try { return JSON.parse(localStorage.getItem('zk:forecast')); } catch { return null; } },
  set(v) { localStorage.setItem('zk:forecast', JSON.stringify(v)); },
};

// ---------- Supabase через PostgREST (без supabase-js: −40 КБ) ----------
async function rpc(name, body = {}) {
  if (!navigator.onLine) throw new DataError('network');
  let res;
  try {
    res = await fetch(`${URL_}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch { throw new DataError('network'); }
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new DataError(json?.message?.match(/^[a-z_]+$/)?.[0] || json?.hint || 'unavailable', json?.message);
  return json;
}

const live = {
  // shortcut: имена RPC и поля — по схеме S2 (20261203100000_core_schema.sql); сверить с docs/DATA.md, когда S2 его отдаст
  async getBoard() {
    const s = await rpc('get_public_state');
    return {
      startKg: Number(s.start_kg ?? config.startKg),
      goalKg: Number(s.goal_kg ?? config.goalKg),
      weighIns: (s.weigh_ins || []).map((w) => ({ episode: w.episode, kg: Number(w.weight_kg), publishedAt: w.publish_at })),
      finaleAt: s.finale_air_at || null,
      finale: s.finale_result_kg ? { kg: Number(s.finale_result_kg) } : null,
    };
  },
  async getForecastStats() {
    const s = await rpc('get_forecast_stats');
    return { count: s.count, median: s.median, buckets: (s.buckets || []).map((b) => ({ kg: Number(b.kg), n: b.n })), closed: !!s.closed };
  },
  async submitForecast({ kg, nick }) {
    await rpc('submit_forecast', { p_device_id: deviceId(), p_weight_kg: kg, p_nick: nick || null });
    return { kg, nick };
  },
  async getRecords(period) {
    const rows = await rpc('get_records', { p_period: period });
    return rows.map((r) => ({ nick: r.nick, kg: Number(r.kg), distanceM: r.distance_m }));
  },
};

// ---------- Моки ----------
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const FAKE = [190, 183.2, 179.6, 176.1, 173.8, 171.0, 169.4, 166.7, 164.9]; // вигадані, лише для ?mock
function fakeBuckets(total) {
  const b = [];
  for (let kg = 70; kg <= 170; kg += 2) {
    const z = (kg - 108) / 13;
    b.push({ kg, n: Math.round(total * 0.031 * Math.exp(-z * z / 2) * (1 + 0.25 * Math.sin(kg))) });
  }
  return b;
}
const NICKS = ['lozova_fan', 'Тарас', 'mama_kyryla', 'depo_kharkiv', 'Оля з Полтави', 'машиніст_2027', 'pavlo', 'Дуже_довгий_нік_оглядача', 'ekr1', 'zhenya'];

const mock = {
  async getBoard() {
    await wait(mockMode === 'slow' ? 4000 : 500);
    if (mockMode === 'error') throw new DataError('network');
    const n = mockMode === 'start' ? 1 : FAKE.length;
    const weighIns = FAKE.slice(0, n).map((kg, i) => ({ episode: i + 1, kg, publishedAt: new Date(Date.UTC(2026, 9, 4 + i * 7, 18)).toISOString() }));
    const finaleAt = mockMode === 'closed' ? new Date(Date.now() - 3600e3).toISOString() : mockMode === 'start' ? null : '2026-12-27T17:00:00Z';
    return { startKg: 190, goalKg: 90, weighIns, finaleAt, finale: null };
  },
  async getForecastStats() {
    await wait(mockMode === 'slow' ? 5000 : 700);
    if (mockMode === 'error') throw new DataError('network');
    const total = { start: 0, many: 10000 }[mockMode] ?? 1284;
    const buckets = total ? fakeBuckets(total) : [];
    return { count: total, median: total ? 108 : null, buckets, closed: mockMode === 'closed' };
  },
  async submitForecast({ kg, nick }) {
    await wait(900);
    if (mockMode === 'error') throw new DataError('network');
    if (nick && /хуй|бля|пизд|fuck/i.test(nick)) throw new DataError('nick');
    return { kg, nick };
  },
  async getRecords(period) {
    await wait(mockMode === 'slow' ? 4500 : 600);
    if (mockMode === 'error') throw new DataError('network');
    if (mockMode === 'start' || (period === 'day' && mockMode !== 'many' && mockMode !== 'full')) return [];
    const k = mockMode === 'many' ? 10 : 7;
    return NICKS.slice(0, k).map((nick, i) => ({ nick, kg: +(48.6 - i * 3.7 - (period === 'week' ? 0 : 6)).toFixed(1), distanceM: 9200 - i * 640 }));
  },
};

// Без бэкенда в проде: честное «только старт», прогноз не принимается
const none = {
  getBoard: async () => ({ startKg: config.startKg, goalKg: config.goalKg, weighIns: [{ episode: 1, kg: config.startKg, publishedAt: '2026-10-04T16:00:00Z' }], finaleAt: null, finale: null }),
  getForecastStats: async () => ({ count: 0, median: null, buckets: [], closed: false }),
  submitForecast: async () => { throw new DataError('unavailable'); },
  getRecords: async () => [],
};

export const api = mode === 'live' ? live : mockMode ? mock : none;
