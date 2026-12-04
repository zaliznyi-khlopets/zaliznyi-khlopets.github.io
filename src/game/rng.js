// Детерминированный генератор (mulberry32): одна трасса «Рейса дня» на всех по seed = YYYYMMDD (Киев).
export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.int = (n) => Math.floor(next() * n);
  next.pick = (arr) => arr[Math.floor(next() * arr.length)];
  next.chance = (p) => next() < p;
  next.range = (lo, hi) => lo + next() * (hi - lo);
  return next;
}

/** Сегодняшний seed по Киеву (если сервер недоступен). */
export function localSeed(date = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  return Number(p.replaceAll('-', ''));
}
