// Утримання гравця (чистий ESM без DOM/Three.js): серія днів, ліміт сердець, бонус за шер і бейдж рангу для сторіс.

export const MAX_HEARTS = 3;
export const DAILY_COMPLETE_MULT = 1.15;

export const capHearts = (n) => Math.max(0, Math.min(MAX_HEARTS, Math.floor(Number(n) || 0)));

const STREAK_KEY = 'zk:streak';
const SHARE_BONUS_KEY = 'zk:shareBonus';

function defaultStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function readJson(key, storage = defaultStorage()) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJson(key, val, storage = defaultStorage()) {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(val));
  } catch { /* приватний режим */ }
}

/** Попередній календарний день у форматі YYYYMMDD (без проблем часових поясів). */
export function prevDaySeed(seed) {
  const n = Number(seed) || 0;
  const s = String(n);
  if (s.length !== 8) return 0;
  const y = Number(s.slice(0, 4));
  const m = Number(s.slice(4, 6)) - 1;
  const d = Number(s.slice(6, 8));
  const dt = new Date(Date.UTC(y, m, d - 1));
  return dt.getUTCFullYear() * 10000 + (dt.getUTCMonth() + 1) * 100 + dt.getUTCDate();
}

export function readStreak(daySeed, storage = defaultStorage()) {
  const cur = readJson(STREAK_KEY, storage);
  const today = Number(daySeed) || 0;
  if (!cur || !Number.isFinite(cur.lastDay) || !Number.isFinite(cur.count)) {
    return { count: 0, active: false, shieldBonus: false };
  }
  if (cur.lastDay === today) {
    const count = Math.max(1, Math.floor(cur.count));
    return { count, active: true, shieldBonus: count >= 2 };
  }
  if (cur.lastDay === prevDaySeed(today)) {
    const count = Math.max(1, Math.floor(cur.count));
    return { count, active: false, shieldBonus: count + 1 >= 2 };
  }
  return { count: 0, active: false, shieldBonus: false };
}

export function touchStreak(daySeed, storage = defaultStorage()) {
  const today = Number(daySeed) || 0;
  if (!today) return { count: 1, active: true, shieldBonus: false };
  const cur = readJson(STREAK_KEY, storage);
  let count = 1;
  if (cur && cur.lastDay === today) {
    count = Math.max(1, Math.floor(Number(cur.count) || 1));
  } else if (cur && cur.lastDay === prevDaySeed(today)) {
    count = Math.max(1, Math.floor(Number(cur.count) || 1)) + 1;
  }
  writeJson(STREAK_KEY, { lastDay: today, count }, storage);
  return { count, active: true, shieldBonus: count >= 2 };
}

export function hasShareBonusToday(daySeed, storage = defaultStorage()) {
  const cur = readJson(SHARE_BONUS_KEY, storage);
  return Boolean(cur && cur.day === Number(daySeed));
}

export function grantShareBonus(daySeed, storage = defaultStorage()) {
  const today = Number(daySeed) || 0;
  if (!today) return false;
  const cur = readJson(SHARE_BONUS_KEY, storage);
  if (cur && cur.day === today) return false;
  writeJson(SHARE_BONUS_KEY, { day: today, used: false }, storage);
  return true;
}

export function hasPendingShareBonus(daySeed, storage = defaultStorage()) {
  const cur = readJson(SHARE_BONUS_KEY, storage);
  return Boolean(cur && cur.day === Number(daySeed) && !cur.used);
}

export function consumeShareBonus(daySeed, storage = defaultStorage()) {
  const cur = readJson(SHARE_BONUS_KEY, storage);
  if (!cur || cur.day !== Number(daySeed) || cur.used) return false;
  writeJson(SHARE_BONUS_KEY, { day: Number(daySeed), used: true }, storage);
  return true;
}

export function allDailyDone(tasks) {
  return Array.isArray(tasks) && tasks.length > 0 && tasks.every((t) => Boolean(t?.done));
}

export function rankBadgeText({ rankDay, rankWeek, bestRankBeaten, isLeader } = {}) {
  const rd = Number(rankDay) || 0;
  const rw = Number(rankWeek) || 0;
  if (rd === 1 || (isLeader && !rd)) return '👑 #1 У РЕЙТИНГУ ДНЯ!';
  if (rd > 0 && rw > 0) return `🏆 №${rd} ЗА СЬОГОДНІ · №${rw} ЗА ТИЖДЕНЬ`;
  if (rd > 0) return `🏆 №${rd} ЗА СЬОГОДНІ`;
  if (rw > 0) return `🏆 №${rw} ЗА ТИЖДЕНЬ`;
  if (Number(bestRankBeaten) === 1) return '👑 #1 У РЕЙТИНГУ ДНЯ!';
  if (Number(bestRankBeaten) > 0 && Number(bestRankBeaten) <= 10) {
    return `🏆 ТОП-${bestRankBeaten} ЗА СЬОГОДНІ`;
  }
  return '';
}
