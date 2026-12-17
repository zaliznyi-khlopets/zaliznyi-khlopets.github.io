// «Рейс дня»: seed с сервера, отправка рекорда (submit_record), очередь на офлайн. Контракт — docs/DATA.md.
import { rpc, deviceId, DataError } from '../data.js';
import { localSeed } from './rng.js';

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* приватный режим */ } },
};
const offline = () => !navigator.onLine;

/** seed трассы на сегодня: get_state().day.seed, фолбэк — дата по Киеву. */
export async function daySeed() {
  try {
    const s = await rpc('get_state');
    store.set('zk:state', s);
    return { seed: Number(s.day.seed), online: true };
  } catch {
    return { seed: localSeed(), online: false };
  }
}

/** Лидер и топ дня для билета и живой гонки в HUD. */
export async function dayLeader() {
  try {
    const r = await rpc('get_leaderboard', { p_period: 'day', p_limit: 20, p_device_id: deviceId() });
    const entries = (r.entries || [])
      .map((e, i) => ({ rank: Number(e.pos) || (i + 1), nick: e.nick || 'Гість', kg: Number(e.kg) }))
      .filter((e) => Number.isFinite(e.kg) && e.kg > 0);
    return {
      leader: entries[0] || null,
      entries,
      me: r.me ? { pos: r.me.pos, kg: Number(r.me.kg) } : null,
      total: r.total || entries.length,
    };
  } catch { return null; }
}

export const nick = {
  get: () => store.get('zk:nick') || '',
  set: (v) => store.set('zk:nick', v),
};

export function bestToday(seed) { return store.get(`zk:best:${seed}`); }
export function saveBest(seed, run) {
  const b = bestToday(seed);
  if (!b || run.kg > b.kg) { store.set(`zk:best:${seed}`, { kg: run.kg, distance: run.distance }); return true; }
  return false;
}

const QUEUE = 'zk:records-queue';
/** Отправить рекорд. → { ok, rankDay, rankWeek, nick } | throws DataError(code). Офлайн — в очередь (code 'queued'). */
export async function submitRecord(run, nickname) {
  const body = {
    p_device_id: deviceId(), p_nick: nickname, p_kg: Math.round(run.kg * 10) / 10,
    p_distance_m: Math.round(run.distance), p_duration_ms: Math.round(run.durationMs), p_seed: run.seed,
  };
  if (offline()) { queue(body); throw new DataError('queued'); }
  try {
    const r = await rpc('submit_record', body, { retryBusy: 2 });
    return { ok: true, nick: r.nick, rankDay: r.rank_day, rankWeek: r.rank_week };
  } catch (e) {
    if (e.code === 'network' || e.code === 'server') { queue(body); throw new DataError('queued'); }
    throw e;
  }
}

function queue(body) {
  const q = store.get(QUEUE) || [];
  q.push({ ...body, queuedAt: Date.now() });
  store.set(QUEUE, q.slice(-5));
}

/** Досылаем очередь, когда сеть вернулась. Старый seed сервер отклонит (bad_seed) — такие выбрасываем. */
export async function flushQueue() {
  const q = store.get(QUEUE) || [];
  if (!q.length || offline()) return;
  const left = [];
  for (const { queuedAt, ...body } of q) {
    try { await rpc('submit_record', body); } catch (e) { if (e.code === 'network' || e.code === 'server' || e.code === 'busy') left.push({ ...body, queuedAt }); }
  }
  store.set(QUEUE, left);
}

export const NICK_ERRORS = {
  nick_empty: 'Напиши нік — хоч одну літеру',
  nick_too_long: 'Нік до 20 символів',
  nick_chars: 'Цей нік не підійде, спробуй інший',
  nick_rejected: 'Цей нік не підійде, спробуй інший',
};
