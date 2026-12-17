// Тест логики бота на поддельных хранилище и Telegram. Запуск: node --test supabase/functions/tg-bot/
import { test } from "node:test";
import assert from "node:assert/strict";
import { handleUpdate, type Role, type Store } from "./bot.ts";
import type { AWindow } from "./analytics.ts";

const NOW = new Date("2026-12-03T10:00:00Z"); // четверг
const OWNER = 111, EDITOR = 222, STRANGER = 999;

const mk = (o: Partial<AWindow>): AWindow => ({
  visitors: 0, funnel: [], sources: { instagram: 0, threads: 0, tiktok: 0, telegram: 0, other: 0 }, d1: { of: 0, back: 0 }, d7: { of: 0, back: 0 },
  avenue: { seen: 0, clicks: 0, visitors: 0 }, extra: { forecasts: 0, shares: 0, train_clicks: 0 }, ...o,
});
const WIN_TODAY = mk({
  visitors: 10,
  funnel: [{ k: "open", n: 10 }, { k: "game_section", n: 8 }, { k: "game_start", n: 4 }, { k: "result", n: 3 }, { k: "train_click", n: 0 }, { k: "ticket", n: 0 }],
  sources: { instagram: 7, threads: 3, tiktok: 2, telegram: 0, other: 1 }, campaigns: [{ c: "ep11_train102", n: 4 }], d1: { of: 0, back: 0 }, avenue: { seen: 6, clicks: 2, visitors: 2 },
});
const WIN_WEEK = mk({ visitors: 70, funnel: [{ k: "open", n: 70 }, { k: "game_section", n: 0 }], d1: { of: 40, back: 10 }, d7: { of: 5, back: 1 } });

function setup() {
  const sent: { method: string; body: any }[] = [];
  const db = {
    chats: new Map<number, Role>([[OWNER, "owner"], [EDITOR, "editor"]]),
    codes: new Map<string, Role>([["ZK-GOOD", "owner"]]),
    weights: new Map<number, { weight_kg: number; publish_at: string }>([[9, { weight_kg: 172.0, publish_at: "2026-11-29T00:00:00Z" }]]),
    finale: { air_at: null as string | null, result_kg: null as number | null, result_publish_at: null as string | null },
    hidden: [] as string[],
    invites: 0,
    jar: { jar_kop: 1_234_500, jar_at: "2026-12-03T09:59:00Z", token_ok: false, synced_at: null, last_error: null, count: 0 },
    queue: [
      {
        id: "11111111-1111-4111-8111-111111111111",
        slug: "ep11-wanted",
        platforms: ["instagram", "threads"],
        caption: "Скинув 5 кг і поїхав додому через антибонус.",
        scheduled_at: "2026-12-18T17:00:00Z",
        status: "pending_approval",
      },
    ],
  };
  const store: Store = {
    getRole: async (c) => db.chats.get(c) ?? null,
    claimInvite: async (code, c) => {
      const r = db.codes.get(code);
      if (!r) return null;
      db.codes.delete(code);
      db.chats.set(c, r);
      return r;
    },
    createInvite: async () => `ZK-NEW${++db.invites}`,
    getWeight: async (e) => (db.weights.has(e) ? { episode: e, ...db.weights.get(e)! } : null),
    getPrevWeight: async (e) => {
      const prev = [...db.weights.keys()].filter((k) => k < e).sort((a, b) => b - a)[0];
      return prev === undefined ? null : { episode: prev, weight_kg: db.weights.get(prev)!.weight_kg };
    },
    upsertWeight: async (e, kg, at) => void db.weights.set(e, { weight_kg: kg, publish_at: at.toISOString() }),
    getFinale: async () => ({ ...db.finale }),
    setFinaleAir: async (at) => void (db.finale.air_at = at.toISOString()),
    setFinaleResult: async (kg, at) => {
      db.finale.result_kg = kg;
      db.finale.result_publish_at = at.toISOString();
    },
    hideNick: async (n) => {
      db.hidden.push(n);
      return n === "Вася" ? { records: 2, forecasts: 1 } : { records: 0, forecasts: 0 };
    },
    stats: async () => ({
      day: { visits: 10, game_start: 5, game_finish: 3, forecasts: 2, records: 1, sources: [{ source: "instagram", n: 7 }] },
      week: { visits: 70, game_start: 30, game_finish: 20, forecasts: 12, records: 8, sources: [] },
      totals: { forecasts: 12, records: 8 }, latest: { episode: 9, weight_kg: 172 },
      finale: { air_at: null, result_kg: null, result_publish_at: null, forecast_open: true },
    }),
    analytics: async () => ({ today: WIN_TODAY, week: WIN_WEEK, all: WIN_WEEK }),
    ownerChats: async () => [OWNER],
    donors: async () => ({
      donors: [
        { code: "ЗХ-4821", nick: "lozova_fan", kop: 25000, n: 2, seat: 3 },
        { code: "ЗХ-1002", nick: "<b>Оля</b>", kop: 5000, n: 1, seat: 7 },
      ],
      anon: { n: 5, kop: 123400 }, waiting: 4,
    }),
    jar: async () => db.jar,
    listQueue: async () => db.queue.filter((x) => x.status === "pending_approval" || x.status === "approved"),
    decideQueue: async (id, dec) => {
      const row = db.queue.find((x) => x.id === id);
      if (!row) return null;
      if (dec === "now") {
        row.status = "approved";
        row.scheduled_at = NOW.toISOString();
      } else {
        row.status = dec;
      }
      return { ...row };
    },
  };
  const tg = async (method: string, body: Record<string, unknown>) => void sent.push({ method, body });
  const deps = { store, tg, now: () => NOW };
  const say = (chat: number, text: string) => handleUpdate({ message: { chat: { id: chat, type: "private" }, text } }, deps);
  const press = (chat: number, data: string) =>
    handleUpdate({ callback_query: { id: "cb1", data, message: { chat: { id: chat }, message_id: 7 } } }, deps);
  const last = () => sent[sent.length - 1];
  return { db, sent, say, press, last };
}

test("чужой чат: полное молчание, неверный код тоже", async () => {
  const t = setup();
  await t.say(STRANGER, "168.4 ефір 10");
  await t.say(STRANGER, "/stats");
  await t.say(STRANGER, "/start ZK-WRONG");
  await t.say(STRANGER, "/start");
  assert.equal(t.sent.length, 0);
  assert.equal(t.db.chats.has(STRANGER), false);
});

test("чужая кнопка не меняет данные", async () => {
  const t = setup();
  await t.press(STRANGER, "w:100.0:10:now");
  assert.equal(t.sent.length, 0);
  assert.equal(t.db.weights.has(10), false);
});

test("верный одноразовый код делает владельцем и сгорает", async () => {
  const t = setup();
  await t.say(STRANGER, "/start ZK-GOOD");
  assert.equal(t.db.chats.get(STRANGER), "owner");
  assert.match(t.last().body.text, /власник/);
  await t.say(777, "/start ZK-GOOD");
  assert.equal(t.db.chats.has(777), false); // второй раз тот же код не сработает
});

test("вага: превью с кнопками, потом сохранение «зараз»", async () => {
  const t = setup();
  await t.say(OWNER, "168.4 ефір 10");
  const m = t.last();
  assert.equal(m.method, "sendMessage");
  assert.match(m.body.text, /Ефір 10: 168\.4 кг/);
  assert.match(m.body.text, /Було: 172\.0 кг \(ефір 9\), −3\.6 кг/);
  const kb = m.body.reply_markup.inline_keyboard[0];
  assert.equal(kb[0].callback_data, "w:168.4:10:now");
  assert.match(kb[1].text, /нд 23:59 \(06\.12\)/);
  // ничего не сохранено, пока не нажата кнопка
  assert.equal(t.db.weights.has(10), false);
  await t.press(OWNER, kb[0].callback_data);
  assert.equal(t.db.weights.get(10)!.weight_kg, 168.4);
  assert.equal(t.db.weights.get(10)!.publish_at, NOW.toISOString());
  assert.equal(t.sent.at(-2)!.method, "answerCallbackQuery");
  assert.equal(t.last().method, "editMessageText");
  assert.match(t.last().body.text, /збережено.*зараз/);
});

test("вага: кнопка «нд 23:59» сохраняет будущее время публикации", async () => {
  const t = setup();
  await t.say(OWNER, "168.4 ефір 10");
  await t.press(OWNER, t.last().body.reply_markup.inline_keyboard[0][1].callback_data);
  assert.equal(t.db.weights.get(10)!.publish_at, "2026-12-06T21:59:00.000Z"); // нд 23:59 Киев
});

test("вага: время в тексте — одна кнопка подтверждения; отмена ничего не пишет", async () => {
  const t = setup();
  await t.say(OWNER, "168.4 ефір 10 нд 21:30");
  const rows = t.last().body.reply_markup.inline_keyboard[0];
  assert.equal(rows.length, 2);
  await t.press(OWNER, "x");
  assert.equal(t.db.weights.has(10), false);
  assert.match(t.last().body.text, /Скасовано/);
  await t.press(OWNER, rows[0].callback_data);
  assert.equal(t.db.weights.get(10)!.publish_at, "2026-12-06T19:30:00.000Z");
});

test("вага: предупреждения о замене и большой разнице", async () => {
  const t = setup();
  await t.say(OWNER, "150.0 ефір 9");
  assert.match(t.last().body.text, /уже є: 172\.0/);
  await t.say(OWNER, "120.0 ефір 10");
  assert.match(t.last().body.text, /понад 15 кг/);
});

test("вага: плохой ввод даёт подсказку и ничего не пишет", async () => {
  const t = setup();
  await t.say(OWNER, "168.45 ефір 10");
  assert.match(t.last().body.text, /Вага має бути/);
  assert.equal(t.last().body.reply_markup, undefined);
});

test("фінал: дата сохраняется сразу, зима = UTC+2", async () => {
  const t = setup();
  await t.say(OWNER, "фінал 27.12 19:00");
  assert.equal(t.db.finale.air_at, "2026-12-27T17:00:00.000Z");
  assert.match(t.last().body.text, /нд 27\.12 19:00/);
  await t.say(OWNER, "фінал 01.01.2026 19:00");
  assert.match(t.last().body.text, /в минулому/);
});

test("фінал: підсумок через превью и кнопки; после даты эфира — «23:59 дня эфира»", async () => {
  const t = setup();
  await t.say(OWNER, "фінал 27.12 19:00");
  await t.say(OWNER, "фінал 104.6");
  const kb = t.last().body.reply_markup.inline_keyboard[0];
  assert.equal(kb[0].callback_data, "f:104.6:now");
  assert.match(kb[1].text, /нд 27\.12 23:59/);
  assert.equal(t.db.finale.result_kg, null); // до нажатия не пишем
  await t.press(OWNER, kb[1].callback_data);
  assert.equal(t.db.finale.result_kg, 104.6);
  assert.equal(t.db.finale.result_publish_at, "2026-12-27T21:59:00.000Z");
  assert.match(t.last().body.text, /Прогнози закрито/);
});

test("/del, /stats, /help", async () => {
  const t = setup();
  await t.say(OWNER, "/del Вася");
  assert.match(t.last().body.text, /рекордів 2, прогнозів 1/);
  await t.say(OWNER, "/del Невідомий");
  assert.match(t.last().body.text, /не знайдено/);
  await t.say(OWNER, "/stats");
  const txt = t.last().body.text;
  assert.match(txt, /Сьогодні<\/b>: 10 унікальних/);
  assert.match(txt, /2\. доскролив до гри: 8 \(80%\)/); // % від попереднього кроку
  assert.match(txt, /3\. почав гру: 4 \(50%\)/);
  assert.match(txt, /Instagram 7 · Threads 3 · TikTok 2 · Telegram 0 · інше 1/);
  assert.match(txt, /Кампанії: ep11_train102 4/);
  assert.match(txt, /D1 25% \(10 з 40\) · D7 20% \(1 з 5\)/);
  assert.match(txt, /Avenue: побачили 6, кліків 2/);
  assert.match(txt, /D1 — · D7 —/); // для «сьогодні» когорти ще немає
  assert.ok(txt.length < 4000);
  await t.say(OWNER, "/help");
  assert.match(t.last().body.text, /фінал 104\.6/);
});

test("/stats: редактору (Кирилу) аналітика недоступна", async () => {
  const t = setup();
  await t.say(EDITOR, "/stats");
  assert.match(t.last().body.text, /лише для власника/);
});

test("/jar: сума, ціль, станція, статус прив'язки", async () => {
  const t = setup();
  await t.say(EDITOR, "/jar");
  const txt = t.last().body.text;
  assert.match(txt, /12\s345 ₴<\/b> з 50\s000 ₴ \(24%\)/);
  assert.match(txt, /Станція: Полтава — «Зимовий рейс»/);
  assert.match(txt, /Далі: Миргород — ще 7\s655 ₴/);
  assert.match(txt, /Квитки чекають/);
  t.db.jar = { ...t.db.jar, jar_kop: 5_000_000, token_ok: true, synced_at: "2026-12-03T09:59:00Z", count: 300 };
  await t.say(OWNER, "/jar");
  assert.match(t.last().body.text, /Кінцева: Київ/);
  assert.match(t.last().body.text, /прив'язуються ✅/);
});

test("/donors: лише власник, точні суми, ніки екрановано", async () => {
  const t = setup();
  await t.say(EDITOR, "/donors");
  assert.match(t.last().body.text, /лише власник/);
  await t.say(OWNER, "/donors");
  const txt = t.last().body.text;
  assert.match(txt, /№3 <code>ЗХ-4821<\/code> lozova_fan — 250 ₴ \(2 донати\)/);
  assert.match(txt, /&lt;b&gt;Оля&lt;\/b&gt; — 50 ₴/);
  assert.match(txt, /Без коду: 5 на 1\s234 ₴/);
  assert.match(txt, /чекають оплати: 4/);
});

test("/invite только у владельца", async () => {
  const t = setup();
  await t.say(EDITOR, "/invite");
  assert.match(t.last().body.text, /лише власник/);
  assert.equal(t.db.invites, 0);
  await t.say(OWNER, "/invite");
  assert.match(t.last().body.text, /ZK-NEW1/);
});

test("ошибка хранилища: пользователь получает сообщение, а не тишину", async () => {
  const t = setup();
  const orig = console.error;
  console.error = () => {};
  t.db.chats.set(OWNER, "owner");
  const boom = handleUpdate(
    { message: { chat: { id: OWNER, type: "private" }, text: "/stats" } },
    { store: { getRole: async () => "owner", analytics: async () => { throw new Error("db down"); } } as unknown as Store, tg: async (m, b) => void t.sent.push({ method: m, body: b }), now: () => NOW },
  );
  await boom;
  console.error = orig;
  assert.match(t.last().body.text, /Не вийшло/);
});

test("не личные чаты и не текст игнорируются", async () => {
  const t = setup();
  await handleUpdate({ message: { chat: { id: OWNER, type: "group" }, text: "/stats" } }, { store: {} as Store, tg: async () => {}, now: () => NOW });
  await handleUpdate({ message: { chat: { id: OWNER, type: "private" }, sticker: {} } }, { store: {} as Store, tg: async () => {}, now: () => NOW });
  assert.equal(t.sent.length, 0);
});

test("/queue: владелец видит пост с кнопками, редактор получает отказ", async () => {
  const t = setup();
  await t.say(EDITOR, "/queue");
  assert.match(t.last().body.text, /лише для власника/);
  await t.say(OWNER, "/queue");
  const m = t.last();
  assert.match(m.body.text, /ep11-wanted/);
  assert.equal(m.body.reply_markup.inline_keyboard[0][0].callback_data, "cq:ok:11111111-1111-4111-8111-111111111111");
});

test("кнопки очереди cq:ok / cq:now / cq:no: только владелец меняет статус", async () => {
  const t = setup();
  const id = "11111111-1111-4111-8111-111111111111";
  await t.press(EDITOR, `cq:ok:${id}`);
  assert.match(t.last().body.text, /Лише власник/);
  assert.equal(t.db.queue[0].status, "pending_approval");

  await t.press(OWNER, `cq:ok:${id}`);
  assert.equal(t.db.queue[0].status, "approved");
  assert.match(t.last().body.text, /схвалено за графіком/);

  await t.press(OWNER, `cq:now:${id}`);
  assert.equal(t.db.queue[0].status, "approved");
  assert.equal(t.db.queue[0].scheduled_at, NOW.toISOString());
  assert.match(t.last().body.text, /негайну публікацію/);

  await t.press(OWNER, `cq:no:${id}`);
  assert.equal(t.db.queue[0].status, "rejected");
  assert.match(t.last().body.text, /відхилено/);
});
