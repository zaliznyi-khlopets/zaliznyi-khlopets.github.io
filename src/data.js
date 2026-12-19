// Слой данных сайта. Контракт — docs/DATA.md (S2): RPC Supabase через голый fetch (без supabase-js: −40 КБ).
// Моки — только по ?mock=<режим> для ревью состояний: start | full | many | error | closed | final | slow.
//
// Что отдаёт этот модуль интерфейсу:
//   getBoard()          → { startKg, goalKg, weighIns: [{ episode, kg, airedOn }], finaleAt: ISO|null,
//                           forecastOpen, resultPublished, serverTime, fromCache }
//   getForecastStats()  → { count, median|null, buckets: [{ kg, n }] (шаг 2 кг) }
//   submitForecast({ kg, nick }) → { kg, nick } | throws DataError(code)
//   getMyForecast()     → { kg, nick } | null
//   getFinale()         → { resultPublished, resultKg, total, top: [{ pos, nick, kg, diff }], me }
//   getRecords(period)  → [{ nick, kg, distanceM }]
//   checkNick(nick)     → { nick } | { error }
//   (аналитика — отдельный модуль src/analytics.js: track(name, props))
import { config } from './config.js';

export class DataError extends Error {
  constructor(code, message) { super(message || code); this.code = code; }
}

// Публичный (publishable) ключ — его можно коммитить (CLAUDE.md, docs/DATA.md)
const URL_ = import.meta.env.VITE_SUPABASE_URL || 'https://ivdikiopsyhcqkggezid.supabase.co';
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_Vxo7SeXbTpAVy8qcKJgNgA_8P-uo9xP';
const mockMode = new URLSearchParams(location.search).get('mock');
export const mode = mockMode || 'live';
export const supa = { url: URL_, key: KEY }; // для analytics.js (batch + keepalive без supabase-js)

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* приватный режим */ } },
};

// ---------- Устройство: один прогноз с устройства ----------
export function deviceId() {
  let id = null;
  try { id = localStorage.getItem('zk:device'); } catch { /* приватный режим */ }
  if (!id || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) {
    id = (crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')).replace(/[^A-Za-z0-9_-]/g, '');
    try { localStorage.setItem('zk:device', id); } catch { /* живёт до перезагрузки */ }
  }
  return id;
}
export const myForecast = {
  get: () => store.get('zk:forecast'),
  set: (v) => store.set('zk:forecast', v),
};

// Серверное время: отсчёт до финала не зависит от часов телефона
let skew = 0;
export const now = () => Date.now() + skew;

// ---------- Supabase RPC ----------
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export async function rpc(name, body = {}, { retryBusy = 0 } = {}) { // экспорт — для игры (src/game/net.js)
  if (!navigator.onLine) throw new DataError('network');
  let res;
  try {
    res = await fetch(`${URL_}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch { throw new DataError('network'); }
  if (!res.ok) throw new DataError('server');
  const json = await res.json().catch(() => null);
  if (!json) throw new DataError('server');
  if (json.ok === false) {
    if (json.error === 'busy' && retryBusy > 0) { await wait(2500); return rpc(name, body, { retryBusy: retryBusy - 1 }); }
    const err = new DataError(json.error || 'server');
    err.data = json;
    throw err;
  }
  return json;
}

function mapState(s, sync = true) {
  if (sync) skew = new Date(s.server_time).getTime() - Date.now();
  const weighIns = (s.weights || []).map((w) => ({ episode: w.episode, kg: Number(w.weight_kg), airedOn: w.aired_on }));
  return {
    startKg: weighIns[0]?.kg ?? config.startKg,
    goalKg: config.goalKg,
    weighIns: weighIns.length ? weighIns : [{ episode: 1, kg: config.startKg, airedOn: '2026-10-04' }],
    finaleAt: s.finale?.air_at || null,
    forecastOpen: s.finale?.forecast_open !== false,
    resultPublished: !!s.finale?.result_published,
    serverTime: s.server_time,
  };
}

const live = {
  /** Последнее табло из localStorage — показать вес сразу, до ответа сервера. Часы по кэшу не сверяем. */
  cachedBoard() { const c = store.get('zk:state'); return c ? mapState(c, false) : null; },
  async getBoard() {
    try {
      const s = await rpc('get_state');
      store.set('zk:state', s);
      return mapState(s);
    } catch (e) {
      const cached = store.get('zk:state'); // офлайн: последнее известное табло
      if (cached) return { ...mapState(cached), fromCache: true };
      throw e;
    }
  },
  async getForecastStats() {
    const s = await rpc('get_forecast_stats');
    return { count: s.total || 0, median: s.median == null ? null : Number(s.median), buckets: (s.bins || []).map(([kg, n]) => ({ kg: Number(kg), n })) };
  },
  async submitForecast({ kg, nick }) {
    try {
      const r = await rpc('submit_forecast', { p_device_id: deviceId(), p_weight_kg: kg, p_nick: nick || null }, { retryBusy: 2 });
      return { kg: Number(r.forecast.weight_kg), nick: r.forecast.nick || '' };
    } catch (e) {
      if (e.code === 'already_submitted' && e.data?.forecast) e.forecast = { kg: Number(e.data.forecast.weight_kg), nick: e.data.forecast.nick || '' };
      throw e;
    }
  },
  async getMyForecast() {
    const r = await rpc('get_my_forecast', { p_device_id: deviceId() });
    return r.found ? { kg: Number(r.forecast.weight_kg), nick: r.forecast.nick || '', at: r.forecast.created_at } : null;
  },
  async getFinale() {
    const r = await rpc('get_finale', { p_device_id: deviceId() });
    if (!r.result_published) return { resultPublished: false };
    const m = (x) => x && { pos: x.pos, nick: x.nick || 'Гість', kg: Number(x.weight_kg), diff: Number(x.diff_kg) };
    return { resultPublished: true, resultKg: Number(r.result_kg), total: r.total, top: (r.top || []).map(m), me: m(r.me) };
  },
  async getRecords(period) {
    const r = await rpc('get_leaderboard', { p_period: period, p_limit: 20, p_device_id: deviceId() });
    return (r.entries || []).map((e) => ({ nick: e.nick || 'Гість', kg: Number(e.kg), distanceM: e.distance_m, honor: !!e.honor, tier: e.tier || (e.honor ? 'honor' : null) }));
  },
  getEvent: () => rpc('get_event'),
  checkNick: (nick) => rpc('check_nick', { p_nick: nick }).catch((e) => ({ error: e.code })),
};

// ---------- Моки (только для ревью состояний) ----------
const FAKE = [190, 183.2, 179.6, 176.1, 173.8, 171.0, 169.4, 166.7, 164.9]; // вигадані, лише для ?mock
const EP11 = [190, 183, 180, 176, 175, 169, 166, 162, 156, 155, 150, 145]; // реальні ефіри 0–11 для ?mock=ep11
function fakeBuckets(total) {
  const b = [];
  for (let kg = 70; kg <= 170; kg += 2) {
    const z = (kg - 108) / 13;
    b.push({ kg, n: Math.round(total * 0.031 * Math.exp(-z * z / 2) * (1 + 0.25 * Math.sin(kg))) });
  }
  return b;
}
const NICKS = ['lozova_fan', 'Тарас', 'mama_kyryla', 'depo_kharkiv', 'Оля з Полтави', 'машиніст_2027', 'pavlo', 'Дуже_довгий_нік_оглядача', 'ekr1', 'zhenya'];
const slow = (ms) => wait(mockMode === 'slow' ? ms * 7 : ms);
const failIfError = () => { if (mockMode === 'error') throw new DataError('network'); };

const mock = {
  cachedBoard: () => null,
  async getBoard() {
    await slow(500); failIfError();
    const list = mockMode === 'ep11' ? EP11 : FAKE.slice(0, mockMode === 'start' ? 1 : FAKE.length);
    const weighIns = list.map((kg, i) => ({ episode: mockMode === 'ep11' ? i : i + 1, kg, airedOn: new Date(Date.UTC(2026, 8, (mockMode === 'ep11' ? 27 : 34) + i * 7)).toISOString().slice(0, 10) }));
    const past = mockMode === 'closed' || mockMode === 'final';
    const finaleAt = past ? new Date(Date.now() - 3600e3).toISOString() : mockMode === 'start' ? null : '2027-01-03T17:00:00Z';
    return { startKg: 190, goalKg: 90, weighIns, finaleAt, forecastOpen: !past, resultPublished: mockMode === 'final', serverTime: new Date().toISOString() };
  },
  async getForecastStats() {
    await slow(700); failIfError();
    if (mockMode !== 'final') return { count: 0, median: null, buckets: [] };
    const total = 1284;
    return { count: total, median: 108, buckets: fakeBuckets(total) };
  },
  async submitForecast({ kg, nick }) {
    await wait(900); failIfError();
    if (nick && /хуй|бля|пизд|fuck/i.test(nick)) throw new DataError('nick_rejected');
    return { kg, nick };
  },
  getMyForecast: async () => null,
  async getFinale() {
    await slow(400);
    if (mockMode !== 'final') return { resultPublished: false };
    const top = NICKS.slice(0, 10).map((nick, i) => ({ pos: i + 1, nick, kg: +(104.6 + (i % 2 ? 1 : -1) * i * 0.3).toFixed(1), diff: +(i * 0.3).toFixed(1) }));
    return { resultPublished: true, resultKg: 104.6, total: 1284, top, me: { pos: 57, nick: 'Гість', kg: 110, diff: 5.4 } };
  },
  async getRecords(period) {
    await slow(600); failIfError();
    if (mockMode === 'start' || (period === 'day' && mockMode !== 'many' && mockMode !== 'full' && mockMode !== 'ep11')) return [];
    const k = mockMode === 'many' ? 10 : 7;
    return NICKS.slice(0, k).map((nick, i) => ({ nick, kg: +(48.6 - i * 3.7 - (period === 'week' ? 0 : 6)).toFixed(1), distanceM: 9200 - i * 640, honor: i % 3 === 1, tier: i === 0 ? 'legend' : i === 1 ? 'vip' : i % 3 === 1 ? 'honor' : null }));
  },
  getEvent: async () => ({
    ok: true, id: 'antibonus_ep11', active: true,
    starts_at: '2026-12-17T00:00:00+02:00', ends_at: '2026-12-21T23:59:59+02:00',
    server_time: new Date().toISOString(), goal_kg: 500000, total_kg: 74567, runs: 337, players: 147, heroes: 127,
  }),
  checkNick: async (nick) => (/хуй|бля|пизд|fuck/i.test(nick) ? { error: 'nick_rejected' } : { nick: nick.trim().replace(/\s+/g, ' ') }),
};

export const api = mockMode ? mock : live;
