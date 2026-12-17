// Логика бота: без Deno/сети. Зависимости (хранилище, Telegram, часы) приходят снаружи — тестируется в Node/Deno.
import { type Cmd, parseCommand, type PublishSpec } from "./parse.ts";
import { fmtKyiv, kyivParts, kyivToUtc, nextSundayAt } from "./time.ts";
import { type Analytics, formatAnalytics } from "./analytics.ts";
import { GOAL_UAH, STATIONS, stationIndex } from "../_shared/donate-route.js";

export type Role = "owner" | "editor";
export type WeightRow = { episode: number; weight_kg: number; publish_at: string };
export type FinaleRow = { air_at: string | null; result_kg: number | null; result_publish_at: string | null };
export type Window = { visits: number; game_start: number; game_finish: number; forecasts: number; records: number; sources: { source: string; n: number }[] };
export type Stats = {
  day: Window; week: Window; totals: { forecasts: number; records: number };
  latest: { episode: number; weight_kg: number } | null;
  finale: { air_at: string | null; result_kg: number | null; result_publish_at: string | null; forecast_open: boolean };
};

export type Donors = {
  donors: { code: string; nick: string; kop: number; n: number; seat: number }[];
  anon: { n: number; kop: number };
  waiting: number;
};
export type Jar = { jar_kop: number; jar_at: string | null; token_ok: boolean; synced_at: string | null; last_error: string | null; count: number };
export type QueueItem = { id: string; slug: string; platforms: string[]; caption: string; scheduled_at: string; status: string };

export interface Store {
  donors(): Promise<Donors>;
  jar(): Promise<Jar>;
  getRole(chatId: number): Promise<Role | null>;
  claimInvite(code: string, chatId: number): Promise<Role | null>;
  createInvite(): Promise<string>;
  getWeight(episode: number): Promise<WeightRow | null>;
  getPrevWeight(episode: number): Promise<{ episode: number; weight_kg: number } | null>;
  upsertWeight(episode: number, kg: number, publishAt: Date): Promise<void>;
  getFinale(): Promise<FinaleRow>;
  setFinaleAir(at: Date): Promise<void>;
  setFinaleResult(kg: number, publishAt: Date): Promise<void>;
  hideNick(nick: string): Promise<{ records: number; forecasts: number }>;
  stats(): Promise<Stats>;
  analytics(): Promise<Analytics>;
  ownerChats(): Promise<number[]>;
  listQueue(): Promise<QueueItem[]>;
  decideQueue(id: string, decision: "approved" | "now" | "rejected"): Promise<QueueItem | null>;
}

export interface Deps {
  store: Store;
  tg: (method: string, body: Record<string, unknown>) => Promise<unknown>;
  now: () => Date;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const kgs = (n: number) => n.toFixed(1);

export const HELP = [
  "<b>Команди</b>",
  "<code>168.4 ефір 10</code> — вага за ефір (спитаю, коли опублікувати)",
  "<code>168.4 ефір 10 нд 23:59</code> або <code>… зараз</code> або <code>… 06.12 23:59</code> — одразу з часом",
  "<code>фінал 27.12 19:00</code> — дата й час ефіру фіналу (на цей момент закривається прогноз)",
  "<code>фінал 104.6</code> — підсумок фіналу (теж спитаю, коли відкрити)",
  "/stats — аналітика: сьогодні / 7 днів / весь час (лише власник)",
  "/jar — банка, ціль і станція маршруту",
  "/queue — черга постів на публікацію (лише власник)",
  "/donors — донатери з точними сумами (лише власник)",
  "/del нік — прибрати нік із рекордів і прогнозів",
  "/invite — код для Кирила (він надсилає боту /start код)",
  "/help — ця довідка",
].join("\n");

export function formatStats(s: Stats): string {
  const w = (t: string, x: Window) =>
    `<b>${t}</b>: ${x.visits} візитів, ${x.game_start} стартів гри, ${x.game_finish} фінішів, ${x.forecasts} прогнозів, ${x.records} рекордів` +
    (x.sources.length ? `\nДжерела: ${x.sources.map((a) => `${esc(a.source)} ${a.n}`).join(", ")}` : "");
  const f = s.finale;
  const fin = f.result_kg !== null
    ? `підсумок ${kgs(f.result_kg)} кг, відкриється ${f.result_publish_at ? fmtKyiv(new Date(f.result_publish_at)) : "?"}`
    : f.air_at ? `ефір ${fmtKyiv(new Date(f.air_at))}, прогноз ${f.forecast_open ? "відкритий" : "закритий"}` : "дату ефіру ще не задано";
  return [
    "📊 <b>Статистика</b>",
    w("24 години", s.day),
    w("7 днів", s.week),
    `Усього: ${s.totals.forecasts} прогнозів, ${s.totals.records} рекордів`,
    s.latest ? `Вага на сайті: ${kgs(s.latest.weight_kg)} кг (ефір ${s.latest.episode})` : "Ваги на сайті ще немає",
    `Фінал: ${fin}`,
  ].join("\n");
}

const uah = (kop: number) => `${Math.floor(kop / 100).toLocaleString("uk-UA").replace(/\s/g, " ")} ₴`;

export function formatJar(j: Jar, now: Date): string {
  const total = j.jar_kop / 100;
  const i = stationIndex(total, now.getTime());
  const st = STATIONS[i], next = STATIONS[i + 1];
  const lines = [
    "🚂 <b>Маршрут до фіналу</b>",
    `Банка: <b>${uah(j.jar_kop)}</b> з ${uah(GOAL_UAH * 100)} (${Math.min(100, Math.floor((total / GOAL_UAH) * 100))}%)`,
    `Станція: ${esc(st.name)} — «${esc(st.title)}»`,
    next ? `Далі: ${esc(next.name)} — ще ${uah(Math.max(0, next.uah * 100 - j.jar_kop))}` : "Кінцева: Київ 🎉",
    `Донатів у виписці: ${j.count}`,
    j.token_ok
      ? `Квитки прив'язуються ✅${j.synced_at ? ` (виписка ${fmtKyiv(new Date(j.synced_at))})` : ""}`
      : "Квитки чекають ⏸ — немає MONO_TOKEN або monobank його не прийняв",
  ];
  if (j.jar_at) lines.push(`Сума оновлена ${fmtKyiv(new Date(j.jar_at))}`);
  if (j.last_error && j.last_error !== "full_page") lines.push(`⚠️ ${esc(j.last_error)}`);
  return lines.join("\n");
}

export function formatDonors(d: Donors): string {
  const head = `💛 <b>Донатери</b> (з кодом: ${d.donors.length})`;
  const tail = [
    `Без коду: ${d.anon.n} на ${uah(d.anon.kop)}`,
    `Кодів чекають оплати: ${d.waiting}`,
  ];
  const rows: string[] = [];
  let len = head.length + tail.join("\n").length + 40;
  for (const x of d.donors) {
    const row = `№${x.seat} <code>${esc(x.code)}</code> ${esc(x.nick)} — ${uah(x.kop)}${x.n > 1 ? ` (${x.n} донати)` : ""}`;
    if (len + row.length > 3800) { rows.push(`… і ще ${d.donors.length - rows.length}`); break; } // ліміт Telegram 4096
    rows.push(row); len += row.length + 1;
  }
  return [head, ...(rows.length ? rows : ["Поки нікого з кодом."]), "", ...tail].join("\n");
}

/** Спека публикации -> (код для callback, момент). 'now' или 'e<секунды>'. */
function resolveSpec(spec: PublishSpec, now: Date): Date {
  if (spec.kind === "now") return now;
  if (spec.kind === "sunday") return nextSundayAt(now, spec.hh, spec.mm);
  return kyivToUtc(spec.year ?? kyivParts(now).y, spec.month, spec.day, spec.hh, spec.mm);
}
const whenCode = (spec: PublishSpec, at: Date) => (spec.kind === "now" ? "now" : `e${Math.floor(at.getTime() / 1000)}`);
function parseWhen(code: string, now: Date): Date | null {
  if (code === "now") return now;
  const m = code.match(/^e(\d{9,11})$/);
  return m ? new Date(+m[1] * 1000) : null;
}
const whenText = (at: Date, now: Date) => (at.getTime() <= now.getTime() + 60_000 ? "зараз" : fmtKyiv(at));

export async function handleUpdate(update: any, deps: Deps): Promise<void> {
  const cb = update?.callback_query;
  if (cb) {
    await handleCallback(cb, deps);
    return;
  }
  const msg = update?.message;
  if (!msg || msg.chat?.type !== "private" || typeof msg.text !== "string") return;
  const chatId: number = msg.chat.id;
  const cmd = parseCommand(msg.text);
  const reply = (text: string, extra: Record<string, unknown> = {}) =>
    deps.tg("sendMessage", { chat_id: chatId, text, parse_mode: "HTML", ...extra });

  const role = await deps.store.getRole(chatId);
  if (!role) {
    // чужим не отвечаем, кроме верного одноразового кода
    if (cmd.type === "start" && cmd.code) {
      const got = await deps.store.claimInvite(cmd.code, chatId);
      if (got) await reply(`${got === "owner" ? "Вітаю, ти власник бота." : "Готово, ти в команді."}\n\n${HELP}`);
    }
    return;
  }

  try {
    await runCommand(cmd, role, reply, deps);
  } catch (e) {
    console.error("command failed", e instanceof Error ? e.message : e);
    await reply("⚠️ Не вийшло, спробуй ще раз.");
  }
}

async function runCommand(cmd: Cmd, role: Role, reply: (t: string, x?: Record<string, unknown>) => Promise<unknown>, deps: Deps) {
  const { store, now } = deps;
  switch (cmd.type) {
    case "start":
    case "help":
      return reply(HELP);
    case "stats":
      if (role !== "owner") return reply("Статистика лише для власника.");
      return reply(formatAnalytics(await store.analytics()));
    case "jar":
      return reply(formatJar(await store.jar(), now()));
    case "queue": {
      if (role !== "owner") return reply("Черга публікацій лише для власника.");
      const items = await store.listQueue();
      if (!items.length) return reply("Черга порожня. Нові пости з’являться тут після enqueue.");
      const shown = items.slice(0, 5);
      const lines = [
        "📅 <b>Черга публікацій</b>",
        ...shown.map((x) => {
          const mark = x.status === "approved" ? "✅" : "⏳";
          const preview = esc(x.caption.replace(/\s+/g, " ").slice(0, 60));
          return `${mark} <code>${esc(x.slug)}</code> · ${esc(x.platforms.join(", "))} · ${fmtKyiv(new Date(x.scheduled_at))}\n${preview}`;
        }),
      ];
      const pending = items.find((x) => x.status === "pending_approval");
      if (pending) {
        return reply(
          lines.join("\n\n"),
          kb([
            [btn("✅ За графіком", `cq:ok:${pending.id}`), btn("🚀 Зараз", `cq:now:${pending.id}`)],
            [btn("✖ Відхилити", `cq:no:${pending.id}`)],
          ]),
        );
      }
      return reply(lines.join("\n\n"));
    }
    case "donors":
      if (role !== "owner") return reply("Список з сумами бачить лише власник.");
      return reply(formatDonors(await store.donors()));
    case "invite": {
      if (role !== "owner") return reply("Код може створити лише власник.");
      const code = await store.createInvite();
      return reply(`Код для Кирила (одноразовий): <code>${code}</code>\nНехай відкриє бота й надішле: <code>/start ${code}</code>`);
    }
    case "del": {
      const r = await store.hideNick(cmd.nick);
      return reply(r.records + r.forecasts === 0
        ? `Нік «${esc(cmd.nick)}» не знайдено.`
        : `Прибрано «${esc(cmd.nick)}»: рекордів ${r.records}, прогнозів ${r.forecasts}.`);
    }
    case "invalid":
      return reply(`🤔 ${esc(cmd.hint)}`);
    case "unknown":
      return reply("Не зрозумів. Ось що вмію:\n\n" + HELP);
    case "weight": {
      const n = now();
      const [prev, same] = await Promise.all([store.getPrevWeight(cmd.episode), store.getWeight(cmd.episode)]);
      const lines = [`📋 <b>Ефір ${cmd.episode}: ${kgs(cmd.kg)} кг</b>`];
      if (prev) {
        const d = cmd.kg - prev.weight_kg;
        lines.push(`Було: ${kgs(prev.weight_kg)} кг (ефір ${prev.episode}), ${d <= 0 ? "−" : "+"}${kgs(Math.abs(d))} кг`);
        if (Math.abs(d) > 15) lines.push("⚠️ Різниця понад 15 кг — перевір, чи не друкарська помилка.");
      }
      if (same) lines.push(`⚠️ Ефір ${cmd.episode} уже є: ${kgs(same.weight_kg)} кг — буде замінено.`);
      const base = `w:${kgs(cmd.kg)}:${cmd.episode}`;
      if (cmd.publish) {
        const at = resolveSpec(cmd.publish, n);
        lines.push(`Опублікую: ${whenText(at, n)}`);
        return reply(lines.join("\n"), kb([[btn(`✅ Так, ${whenText(at, n)}`, `${base}:${whenCode(cmd.publish, at)}`), btn("✖ Скасувати", "x")]]));
      }
      const sun = nextSundayAt(n, 23, 59);
      lines.push("Коли опублікувати?");
      return reply(lines.join("\n"), kb([[btn("Зараз", `${base}:now`), btn(`нд 23:59 (${fmtKyiv(sun).slice(3, 8)})`, `${base}:e${Math.floor(sun.getTime() / 1000)}`)], [btn("✖ Скасувати", "x")]]));
    }
    case "finale_date": {
      const n = now();
      const at = kyivToUtc(cmd.year ?? kyivParts(n).y, cmd.month, cmd.day, cmd.hh, cmd.mm);
      if (at.getTime() < n.getTime() - 86_400_000) return reply("🤔 Ця дата вже в минулому. Вкажи рік, якщо потрібно: фінал 27.12.2026 19:00");
      await store.setFinaleAir(at);
      return reply(`✅ Ефір фіналу: ${fmtKyiv(at)} (Київ).\nУ цей момент прийом прогнозів закриється, на сайті буде відлік.`);
    }
    case "finale_result": {
      const n = now();
      const f = await store.getFinale();
      const lines = [`🏁 <b>Підсумок фіналу: ${kgs(cmd.kg)} кг</b>`, "Щойно збережу, прийом прогнозів закриється (навіть якщо відкрию результат пізніше)."];
      if (f.result_kg !== null) lines.push(`⚠️ Підсумок уже є: ${kgs(f.result_kg)} кг — буде замінено.`);
      if (cmd.publish) {
        const at = resolveSpec(cmd.publish, n);
        lines.push(`Відкрию на сайті: ${whenText(at, n)}`);
        return reply(lines.join("\n"), kb([[btn(`✅ Так, ${whenText(at, n)}`, `f:${kgs(cmd.kg)}:${whenCode(cmd.publish, at)}`), btn("✖ Скасувати", "x")]]));
      }
      // «після ефіру» = 23:59 дня ефіру фіналу (ефір іде до півночі), якщо дата задана; інакше найближча неділя
      let later = nextSundayAt(n, 23, 59);
      if (f.air_at) {
        const p = kyivParts(new Date(f.air_at));
        const cand = kyivToUtc(p.y, p.m, p.d, 23, 59);
        if (cand.getTime() > n.getTime()) later = cand;
      }
      lines.push("Коли відкрити результат?");
      return reply(lines.join("\n"), kb([[btn("Зараз", `f:${kgs(cmd.kg)}:now`), btn(`${fmtKyiv(later)}`, `f:${kgs(cmd.kg)}:e${Math.floor(later.getTime() / 1000)}`)], [btn("✖ Скасувати", "x")]]));
    }
  }
}

const btn = (text: string, data: string) => ({ text, callback_data: data });
const kb = (rows: { text: string; callback_data: string }[][]) => ({ reply_markup: { inline_keyboard: rows } });

async function handleCallback(cb: any, deps: Deps) {
  const chatId: number | undefined = cb.message?.chat?.id;
  const messageId: number | undefined = cb.message?.message_id;
  const { store, tg, now } = deps;
  const role = chatId !== undefined ? await store.getRole(chatId) : null;
  if (chatId === undefined || messageId === undefined || !role) return; // чужим молчим
  await tg("answerCallbackQuery", { callback_query_id: cb.id });
  const edit = (text: string) => tg("editMessageText", { chat_id: chatId, message_id: messageId, text, parse_mode: "HTML", reply_markup: { inline_keyboard: [] } });
  const data: string = String(cb.data ?? "");
  try {
    if (data === "x") return await edit("Скасовано.");
    const n = now();
    let m = data.match(/^w:(\d{2,3}\.\d):(\d{1,2}):(now|e\d{9,11})$/);
    if (m) {
      const [kg, ep] = [+m[1], +m[2]];
      const at = parseWhen(m[3], n)!;
      await store.upsertWeight(ep, kg, at);
      return await edit(`✅ Ефір ${ep}: <b>${kgs(kg)} кг</b> збережено. На сайті: ${whenText(at, n)}.`);
    }
    m = data.match(/^f:(\d{2,3}\.\d):(now|e\d{9,11})$/);
    if (m) {
      const kg = +m[1];
      const at = parseWhen(m[2], n)!;
      await store.setFinaleResult(kg, at);
      return await edit(`✅ Підсумок фіналу <b>${kgs(kg)} кг</b> збережено. Прогнози закрито, результат і топ-10 на сайті: ${whenText(at, n)}.`);
    }
    m = data.match(/^cq:(ok|now|no):([0-9a-f-]{36})$/);
    if (m) {
      if (role !== "owner") return await edit("Лише власник може керувати чергою.");
      const dec = m[1] === "ok" ? "approved" : m[1] === "now" ? "now" : "rejected";
      const row = await store.decideQueue(m[2], dec);
      if (!row) return await edit("Пост у черзі не знайдено.");
      const msg = dec === "approved"
        ? `✅ Пост <code>${esc(row.slug)}</code> схвалено за графіком (${fmtKyiv(new Date(row.scheduled_at))}).`
        : dec === "now"
        ? `🚀 Пост <code>${esc(row.slug)}</code> поставлено на негайну публікацію.`
        : `✖ Пост <code>${esc(row.slug)}</code> відхилено.`;
      return await edit(msg);
    }
    await edit("Ця кнопка застаріла.");
  } catch (e) {
    console.error("callback failed", e instanceof Error ? e.message : e);
    await edit("⚠️ Не вийшло, спробуй ще раз.");
  }
}
