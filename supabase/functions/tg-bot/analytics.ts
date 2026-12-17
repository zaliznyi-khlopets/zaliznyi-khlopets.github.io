// /stats: аналітика сайту й гри (таблиця analytics_events, агрегат public.bot_analytics). Окремий файл, щоб не мішати з рештою бота.
export type AWindow = {
  visitors: number;
  funnel: { k: string; n: number }[];
  sources: { instagram: number; threads?: number; tiktok: number; telegram: number; other: number };
  campaigns?: { c: string; n: number }[];
  d1: { of: number; back: number };
  d7: { of: number; back: number };
  avenue: { seen: number; clicks: number; visitors: number };
  pwa?: { prompts: number; clicks: number; installs: number; opens: number };
  extra: { forecasts: number; shares: number; train_clicks: number };
};
export type Analytics = { today: AWindow; week: AWindow; all: AWindow };

const STEP: Record<string, string> = {
  open: "відкрив сайт",
  game_section: "доскролив до гри",
  game_start: "почав гру",
  result: "дійшов до результату",
  train_click: "«Сісти на потяг»",
  ticket: "отримав квиток",
};
const pct = (n: number, of: number) => (of > 0 ? `${Math.round((n / of) * 100)}%` : "—");

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function block(title: string, w: AWindow): string {
  const f = w.funnel.map((s, i) => `${i + 1}. ${STEP[s.k] ?? s.k}: ${s.n}${i ? ` (${pct(s.n, w.funnel[i - 1].n)})` : ""}`);
  const s = w.sources;
  const ret = (x: { of: number; back: number }) => (x.of > 0 ? `${pct(x.back, x.of)} (${x.back} з ${x.of})` : "—");
  return [
    `<b>${title}</b>: ${w.visitors} унікальних`,
    ...f,
    `Джерела: Instagram ${s.instagram} · Threads ${s.threads ?? 0} · TikTok ${s.tiktok} · Telegram ${s.telegram} · інше ${s.other}`,
    ...(w.campaigns?.length ? [`Кампанії: ${w.campaigns.map((x) => `${esc(x.c)} ${x.n}`).join(" · ")}`] : []),
    `Повернення: D1 ${ret(w.d1)} · D7 ${ret(w.d7)}`,
    `Avenue: побачили ${w.avenue.seen}, кліків ${w.avenue.clicks} (${w.avenue.visitors} унік.)`,
    ...(w.pwa ? [`Додаток (PWA): показано ${w.pwa.prompts} · кліків ${w.pwa.clicks} · встановили ${w.pwa.installs} · запусків ${w.pwa.opens}`] : []),
  ].join("\n");
}

export function formatAnalytics(a: Analytics): string {
  return ["📊 <b>Статистика</b> (% від попереднього кроку)", block("Сьогодні", a.today), block("7 днів", a.week), block("Увесь час", a.all)].join("\n\n");
}
