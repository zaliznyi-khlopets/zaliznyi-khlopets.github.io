// «Маршрут до фіналу» і «Квиток на потяг»: дані для сайту і гри. Конфіг станцій — один на всіх:
// supabase/functions/_shared/donate-route.js (його ж імпортують Edge Functions).
//   getRoute()        → { totalUah, count, linked, passengers: [{ nick, tier, seat }], at, fromCache } (кеш у localStorage)
//   isUnlocked(id)    → чи відкрита станція (за останнім відомим станом або датою-запобіжником); синхронно
//   createTicket(nick)→ { code, nick } | throws DataError
//   getTicket(code)   → { status: 'waiting'|'small'|'boarded', tier, seat, station, ... }
//   myTicket          → квиток цього телефона в localStorage
import { rpc, deviceId, mode, DataError } from './data.js';
import { STATIONS, stationOpen } from '../supabase/functions/_shared/donate-route.js';

export { STATIONS, GOAL_UAH, TIERS, TIER_ORDER, TIER_RANK, tierAtLeast, EVENT_GOAL_KG, EVENT_STAGES, JAR, PAY, stationIndex, trainPos } from '../supabase/functions/_shared/donate-route.js';

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* приватний режим */ } },
};
const q = new URLSearchParams(location.search);
const mockMode = mode === 'live' ? null : mode;

let skew = 0;
export const nowMs = () => Date.now() + skew;

function mapRoute(r) {
  if (r.server_time) skew = Date.parse(r.server_time) - Date.now();
  return {
    totalUah: Math.floor((r.total_kop || 0) / 100),
    count: r.count || 0,
    linked: !!r.linked,
    at: r.jar_at || null,
    passengers: (r.passengers || []).map((p) => ({ nick: p.nick, tier: p.tier, seat: p.seat })),
  };
}

/** Останній відомий стан (для isUnlocked без мережі). */
export const cachedRoute = () => { const c = store.get('zk:route'); return c ? mapRoute(c) : null; };

export async function getRoute() {
  if (mockMode) return mockRoute();
  try {
    const r = await rpc('get_route');
    store.set('zk:route', r);
    return mapRoute(r);
  } catch (e) {
    const c = cachedRoute();
    if (c) return { ...c, fromCache: true };
    throw e;
  }
}

/** Чи відкрита станція маршруту: сума з останнього стану (або 0) чи дата-запобіжник. Для сайту і гри. */
export function isUnlocked(id, route = cachedRoute()) {
  if (mockMode && q.has('unlock')) return q.get('unlock').split(',').includes(id);
  return stationOpen(id, route?.totalUah || 0, nowMs());
}

/** Картка банки «На нове життя»: посилання send.monobank.ua не працює, переказ лише за номером (src/card.js). */
export const CARD = '4874 1000 2330 5322';

// ---------- Квиток ----------
export const myTicket = {
  get: () => store.get('zk:ticket'),
  set: (v) => store.set('zk:ticket', v),
};

export async function createTicket(nick) {
  if (mockMode) {
    await new Promise((r) => setTimeout(r, 600));
    if (/хуй|бля|пизд|fuck/i.test(nick)) throw new DataError('nick_rejected');
    return { code: 'ЗХ-4821', nick: nick.trim().replace(/\s+/g, ' ') };
  }
  const r = await rpc('create_ticket', { p_device_id: deviceId(), p_nick: nick }, { retryBusy: 1 });
  return { code: r.code, nick: r.nick };
}

export async function getTicket(code) {
  if (mockMode) {
    const st = q.get('ticket') || 'waiting';
    return { code, nick: myTicket.get()?.nick || 'lozova_fan', status: st, tier: st === 'boarded' ? (q.get('tier') || 'wagon') : null,
      seat: st === 'small' || st === 'boarded' ? 47 : null, station: 'kharkiv', at: '2026-12-06T19:40:00Z', linked: mockMode !== 'start' };
  }
  const r = await rpc('get_ticket', { p_device_id: deviceId(), p_code: code });
  return { code: r.code, nick: r.nick, status: r.status, tier: r.tier, seat: r.seat, station: r.station, at: r.at, linked: !!r.linked };
}

export async function getMyDonorTier() {
  if (mockMode) {
    const t = myTicket.get();
    return t?.tier ? { tier: t.tier, kop: 0, nick: t.nick || '' } : null;
  }
  try {
    const r = await rpc('get_my_donor_tier', { p_device_id: deviceId() });
    return { tier: r.tier || null, kop: Number(r.kop || 0), nick: r.nick || '' };
  } catch {
    return null;
  }
}

/** Вагон і місце у вагоні для квитка: 36 місць у вагоні, як у плацкарті. */
export const wagonOf = (seat) => ({ wagon: Math.floor((seat - 1) / 36) + 1, place: ((seat - 1) % 36) + 1 });
export const stationName = (id) => STATIONS.find((s) => s.id === id)?.name || 'Лозова';

// ---------- Моки для ревʼю станів (?mock=start|full|many|final|error, &pax=N) ----------
const MOCK_NICKS = ['lozova_fan', 'Тарас', 'mama_kyryla', 'depo_kharkiv', 'Оля з Полтави', 'машиніст_2027', 'pavlo', 'Дуже_довгий_нік_пас', 'ekr1', 'zhenya',
  'Сашко', 'kyiv_night', 'Іра', 'loco_vl80', 'тітка_Галя', 'Dmytro', 'Настя', 'stb_fan_no1', 'Вітя', 'rail_bro'];
async function mockRoute() {
  await new Promise((r) => setTimeout(r, mockMode === 'slow' ? 3000 : 400));
  if (mockMode === 'error') throw new DataError('network');
  const totalUah = Number(q.get('uah')) || ({ start: 0, full: 16225, many: 43650, final: 50000, closed: 30600 }[mockMode] ?? 16225);
  const n = q.has('pax') ? Number(q.get('pax')) * 3 : mockMode === 'start' ? 0 : mockMode === 'many' ? 180 : 23; // ?pax=N — N пасажирів рівня wagon
  const passengers = Array.from({ length: Math.min(n, 500) }, (_, i) => ({ nick: MOCK_NICKS[i % MOCK_NICKS.length] + (i >= MOCK_NICKS.length ? `_${i}` : ''), tier: i % 3 ? 'honor' : 'wagon', seat: i * 2 + 1 }));
  return { totalUah, count: n ? n * 2 + 7 : 0, linked: mockMode !== 'start', at: new Date().toISOString(), passengers };
}
