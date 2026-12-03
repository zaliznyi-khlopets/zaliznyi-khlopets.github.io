// Запуск: node --test supabase/functions/tg-bot/   (или deno test)
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCommand } from "./parse.ts";
import { fmtKyiv, kyivToUtc, nextSundayAt } from "./time.ts";

test("вага за ефір", () => {
  assert.deepEqual(parseCommand("168.4 ефір 10"), { type: "weight", kg: 168.4, episode: 10, publish: null });
  assert.deepEqual(parseCommand("168,4 ефір 10"), { type: "weight", kg: 168.4, episode: 10, publish: null });
  assert.deepEqual(parseCommand("ефір 11 170"), { type: "weight", kg: 170, episode: 11, publish: null });
  assert.deepEqual(parseCommand("  172.0 кг эфир 9  "), { type: "weight", kg: 172, episode: 9, publish: null });
  assert.deepEqual(parseCommand("168.4 ефір 10 зараз"), { type: "weight", kg: 168.4, episode: 10, publish: { kind: "now" } });
  assert.deepEqual(parseCommand("168.4 ефір 10 нд 21:30"), { type: "weight", kg: 168.4, episode: 10, publish: { kind: "sunday", hh: 21, mm: 30 } });
  assert.deepEqual(parseCommand("168.4 ефір 10 06.12 21:30"), {
    type: "weight", kg: 168.4, episode: 10, publish: { kind: "at", day: 6, month: 12, year: undefined, hh: 21, mm: 30 },
  });
});

test("вага: плохие значения", () => {
  assert.equal(parseCommand("168.45 ефір 10").type, "invalid"); // два знака после точки
  assert.equal(parseCommand("20 ефір 10").type, "invalid"); // слишком мало
  assert.equal(parseCommand("500 ефір 10").type, "invalid");
  assert.equal(parseCommand("168.4 ефір 99").type, "invalid");
  assert.equal(parseCommand("168.4 ефір 10 32.13 19:00").type, "invalid"); // невозможная дата
  assert.equal(parseCommand("ефір 10").type, "invalid"); // нет веса
  assert.equal(parseCommand("168.4").type, "unknown"); // без слова «ефір» не гадаем
});

test("фінал: дата", () => {
  assert.deepEqual(parseCommand("фінал 27.12 19:00"), { type: "finale_date", day: 27, month: 12, year: undefined, hh: 19, mm: 0 });
  assert.deepEqual(parseCommand("Фінал 27.12.2026 в 19:30"), { type: "finale_date", day: 27, month: 12, year: 2026, hh: 19, mm: 30 });
  assert.deepEqual(parseCommand("фінал 27.12"), { type: "finale_date", day: 27, month: 12, year: undefined, hh: 19, mm: 0 });
  assert.equal(parseCommand("фінал 27.12 25:00").type, "invalid");
});

test("фінал: підсумок", () => {
  assert.deepEqual(parseCommand("фінал 104.6"), { type: "finale_result", kg: 104.6, publish: null });
  assert.deepEqual(parseCommand("финал 104,6 кг"), { type: "finale_result", kg: 104.6, publish: null });
  assert.deepEqual(parseCommand("фінал 104.6 нд 21:30"), { type: "finale_result", kg: 104.6, publish: { kind: "sunday", hh: 21, mm: 30 } });
  assert.deepEqual(parseCommand("фінал 99"), { type: "finale_result", kg: 99, publish: null });
  assert.equal(parseCommand("фінал").type, "invalid");
  assert.equal(parseCommand("фінал 10.6").type, "finale_date"); // 10 червня: дата, не вага (вага < 40 бессмысленна)
});

test("служебные команды", () => {
  assert.deepEqual(parseCommand("/start ZK-ABC"), { type: "start", code: "ZK-ABC" });
  assert.deepEqual(parseCommand("/start"), { type: "start", code: undefined });
  assert.deepEqual(parseCommand("/stats"), { type: "stats" });
  assert.deepEqual(parseCommand("/stats@zk_bot"), { type: "stats" });
  assert.deepEqual(parseCommand("/help"), { type: "help" });
  assert.deepEqual(parseCommand("/del Вася Пупкін"), { type: "del", nick: "Вася Пупкін" });
  assert.equal(parseCommand("/del").type, "invalid");
  assert.equal(parseCommand("/foo").type, "unknown");
  assert.equal(parseCommand("привіт").type, "unknown");
});

test("киевское время и зима/лето", () => {
  // зима: UTC+2
  assert.equal(kyivToUtc(2026, 12, 27, 19, 0).toISOString(), "2026-12-27T17:00:00.000Z");
  // лето: UTC+3 (04.10.2026 ещё лето, переход 25.10)
  assert.equal(kyivToUtc(2026, 10, 4, 19, 0).toISOString(), "2026-10-04T16:00:00.000Z");
  // сутки с переходом
  assert.equal(kyivToUtc(2026, 10, 25, 12, 0).toISOString(), "2026-10-25T10:00:00.000Z");
  assert.equal(fmtKyiv(new Date("2026-12-06T19:30:00Z")), "нд 06.12 21:30");
});

test("ближайшее воскресенье 21:30", () => {
  // чт 03.12.2026 -> нд 06.12 21:30 Киев = 19:30 UTC
  assert.equal(nextSundayAt(new Date("2026-12-03T10:00:00Z"), 21, 30).toISOString(), "2026-12-06T19:30:00.000Z");
  // в воскресенье до 21:30 — сегодня
  assert.equal(nextSundayAt(new Date("2026-12-06T10:00:00Z"), 21, 30).toISOString(), "2026-12-06T19:30:00.000Z");
  // в воскресенье после 21:30 — через неделю
  assert.equal(nextSundayAt(new Date("2026-12-06T20:00:00Z"), 21, 30).toISOString(), "2026-12-13T19:30:00.000Z");
  // переход через конец месяца
  assert.equal(nextSundayAt(new Date("2026-12-29T10:00:00Z"), 21, 30).toISOString(), "2027-01-03T19:30:00.000Z");
});
