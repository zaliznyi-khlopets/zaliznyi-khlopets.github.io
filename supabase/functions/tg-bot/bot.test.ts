// Тест логики бота на поддельных хранилище и Telegram. Запуск: node --test supabase/functions/tg-bot/
import { test } from "node:test";
import assert from "node:assert/strict";
import { handleUpdate, type Role, type Store } from "./bot.ts";

const NOW = new Date("2026-12-03T10:00:00Z"); // четверг
const OWNER = 111, EDITOR = 222, STRANGER = 999;

function setup() {
  const sent: { method: string; body: any }[] = [];
  const db = {
    chats: new Map<number, Role>([[OWNER, "owner"], [EDITOR, "editor"]]),
    codes: new Map<string, Role>([["ZK-GOOD", "owner"]]),
    weights: new Map<number, { weight_kg: number; publish_at: string }>([[9, { weight_kg: 172.0, publish_at: "2026-11-29T00:00:00Z" }]]),
    finale: { air_at: null as string | null, result_kg: null as number | null, result_publish_at: null as string | null },
    hidden: [] as string[],
    invites: 0,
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
    ownerChats: async () => [OWNER],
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
  assert.match(kb[1].text, /нд 21:30 \(06\.12\)/);
  // ничего не сохранено, пока не нажата кнопка
  assert.equal(t.db.weights.has(10), false);
  await t.press(OWNER, kb[0].callback_data);
  assert.equal(t.db.weights.get(10)!.weight_kg, 168.4);
  assert.equal(t.db.weights.get(10)!.publish_at, NOW.toISOString());
  assert.equal(t.sent.at(-2)!.method, "answerCallbackQuery");
  assert.equal(t.last().method, "editMessageText");
  assert.match(t.last().body.text, /збережено.*зараз/);
});

test("вага: кнопка «нд 21:30» сохраняет будущее время публикации", async () => {
  const t = setup();
  await t.say(OWNER, "168.4 ефір 10");
  await t.press(OWNER, t.last().body.reply_markup.inline_keyboard[0][1].callback_data);
  assert.equal(t.db.weights.get(10)!.publish_at, "2026-12-06T19:30:00.000Z"); // нд 21:30 Киев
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

test("фінал: підсумок через превью и кнопки; после даты эфира — «21:30 дня эфира»", async () => {
  const t = setup();
  await t.say(OWNER, "фінал 27.12 19:00");
  await t.say(OWNER, "фінал 104.6");
  const kb = t.last().body.reply_markup.inline_keyboard[0];
  assert.equal(kb[0].callback_data, "f:104.6:now");
  assert.match(kb[1].text, /нд 27\.12 21:30/);
  assert.equal(t.db.finale.result_kg, null); // до нажатия не пишем
  await t.press(OWNER, kb[1].callback_data);
  assert.equal(t.db.finale.result_kg, 104.6);
  assert.equal(t.db.finale.result_publish_at, "2026-12-27T19:30:00.000Z");
  assert.match(t.last().body.text, /Прогнози закрито/);
});

test("/del, /stats, /help", async () => {
  const t = setup();
  await t.say(OWNER, "/del Вася");
  assert.match(t.last().body.text, /рекордів 2, прогнозів 1/);
  await t.say(OWNER, "/del Невідомий");
  assert.match(t.last().body.text, /не знайдено/);
  await t.say(OWNER, "/stats");
  assert.match(t.last().body.text, /10 візитів.*instagram 7/s);
  await t.say(OWNER, "/help");
  assert.match(t.last().body.text, /фінал 104\.6/);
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
    { store: { getRole: async () => "owner", stats: async () => { throw new Error("db down"); } } as unknown as Store, tg: async (m, b) => void t.sent.push({ method: m, body: b }), now: () => NOW },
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
