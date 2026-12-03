// Киевское время без внешних библиотек (Intl). Чистый модуль, тестируется в Node/Deno.
const TZ = "Europe/Kyiv";
const dtf = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric",
  hour: "numeric", minute: "numeric", weekday: "short",
});
const WD: Record<string, string> = { Sun: "нд", Mon: "пн", Tue: "вт", Wed: "ср", Thu: "чт", Fri: "пт", Sat: "сб" };

export type Parts = { y: number; m: number; d: number; h: number; mi: number; wd: string };

export function kyivParts(date: Date): Parts {
  const o: Record<string, string> = {};
  for (const p of dtf.formatToParts(date)) o[p.type] = p.value;
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour, mi: +o.minute, wd: o.weekday };
}

/** Момент (UTC), в который киевские часы показывают y-m-d h:mi. День может «переполняться» (d=35 -> следующий месяц). */
export function kyivToUtc(y: number, m: number, d: number, h: number, mi: number): Date {
  const target = Date.UTC(y, m - 1, d, h, mi);
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const p = kyivParts(new Date(guess));
    guess += target - Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi);
  }
  return new Date(guess);
}

/** Ближайшее воскресенье hh:mm по Киеву строго в будущем (сегодня, если воскресенье и время ещё не прошло). */
export function nextSundayAt(now: Date, hh: number, mm: number): Date {
  const p = kyivParts(now);
  const dow = new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();
  const ahead = (7 - dow) % 7;
  const cand = kyivToUtc(p.y, p.m, p.d + ahead, hh, mm);
  return cand.getTime() > now.getTime() ? cand : kyivToUtc(p.y, p.m, p.d + ahead + 7, hh, mm);
}

const pad = (n: number) => String(n).padStart(2, "0");

/** «нд 06.12 21:30» (Київ) */
export function fmtKyiv(date: Date): string {
  const p = kyivParts(date);
  return `${WD[p.wd] ?? p.wd} ${pad(p.d)}.${pad(p.m)} ${pad(p.h)}:${pad(p.mi)}`;
}
