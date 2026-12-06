// Чиста логіка mono-jar: без мережі й Deno — тестується в Node/Deno (mono.test.ts).
import { codeFromComment, STATIONS, stationIndex } from "../_shared/donate-route.js";

export type StmtItem = { id: string; time: number; amount: number; balance?: number; comment?: string };
export type Op = { op_id: string; amount_kop: number; balance_kop: number | null; at: string; num: string | null; station: string };

/** id банки з /personal/client-info за sendId ('4TqAhs3AZQ' або 'jar/4TqAhs3AZQ'). */
export function findJarId(info: { jars?: { id: string; sendId?: string }[] } | null, sendId: string): string | null {
  const want = sendId.replace(/^jar\//, "");
  return info?.jars?.find((j) => String(j.sendId ?? "").replace(/^jar\//, "") === want)?.id ?? null;
}

/** Вхідні операції виписки → записи для mono_ingest, за часом. Імен і коментарів не беремо — лише код. */
export function toOps(items: StmtItem[]): Op[] {
  return items
    .filter((i) => i && typeof i.id === "string" && Number.isFinite(i.time) && Number.isFinite(i.amount) && i.amount > 0)
    .sort((a, b) => a.time - b.time || (a.id < b.id ? -1 : 1))
    .map((i) => {
      const before = Number.isFinite(i.balance) ? (i.balance as number) - i.amount : 0;
      return {
        op_id: i.id.slice(0, 64),
        amount_kop: Math.round(i.amount),
        balance_kop: Number.isFinite(i.balance) ? Math.round(i.balance as number) : null,
        at: new Date(i.time * 1000).toISOString(),
        num: codeFromComment(i.comment),
        station: STATIONS[stationIndex(before / 100, i.time * 1000)].id,
      };
    });
}

export const MAX_PAGE = 500; // monobank віддає не більше 500 операцій за запит
const DAY = 86400, BACK = 31 * DAY;

/**
 * Вікно виписки [from, to] у секундах. Звичайне — до доби (наздоганяє 31 день за пів години),
 * після повної сторінки (500) — 10 хвилин, щоб не загубити старіші операції.
 */
export function statementWindow(stmtFromIso: string | null, fullPage: boolean, nowSec: number): { from: number; to: number } {
  const from = Math.max(stmtFromIso ? Math.floor(Date.parse(stmtFromIso) / 1000) : nowSec - BACK, nowSec - BACK);
  return { from, to: Math.min(nowSec, from + (fullPage ? 600 : DAY)) };
}

/** Звідки читати наступного разу: повна сторінка — те саме from (вужчим вікном); інакше to − 2 хв (дублікати відсіє op_id). */
export function nextFrom(win: { from: number; to: number }, count: number): { from: number; fullPage: boolean } {
  if (count >= MAX_PAGE) return { from: win.from, fullPage: true };
  return { from: Math.max(win.from, win.to - 120), fullPage: false };
}
