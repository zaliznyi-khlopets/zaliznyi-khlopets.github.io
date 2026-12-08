// Запуск: node --test supabase/functions/mono-jar/ (або deno test -A --no-check)
import { test } from "node:test";
import assert from "node:assert/strict";
import { findJarId, nextFrom, statementWindow, toOps } from "./mono.ts";
import { codeFromComment, stationIndex, stationOpen, trainPos } from "../_shared/donate-route.js";

const BEFORE_FINAL = Date.parse("2026-12-10T12:00:00Z");
const AFTER_FINAL = Date.parse("2026-12-28T00:00:00+02:00");

test("код з коментаря: кирилиця, латиниця, трійка, без дефіса; сміття — null", () => {
  for (const c of ["ЗХ-4821", "зх 4821", "ZX4821", "3Х-4821", "Слава Кирилу! ЗХ—4821 ❤️", "код: зх_4821"]) assert.equal(codeFromComment(c), "4821", c);
  assert.equal(codeFromComment("ЗХ-48217"), "48217");
  assert.equal(codeFromComment("Тримайся! 4821"), null);
  assert.equal(codeFromComment("РЗХ-4821"), null);
  assert.equal(codeFromComment("ЗХ-12"), null);
  assert.equal(codeFromComment(undefined), null);
});

test("станції: сума або дата-запобіжник", () => {
  assert.equal(stationOpen("kharkiv", 4999, BEFORE_FINAL), false);
  assert.equal(stationOpen("kharkiv", 5000, BEFORE_FINAL), true);
  assert.equal(stationOpen("kyiv", 49999, BEFORE_FINAL), false);
  assert.equal(stationOpen("kyiv", 50000, BEFORE_FINAL), true);
  assert.equal(stationOpen("kyiv", 0, AFTER_FINAL), true);
  assert.equal(stationOpen("nope", 1e9, AFTER_FINAL), false);
  assert.equal(stationIndex(0, BEFORE_FINAL), 0);
  assert.equal(stationIndex(13000, BEFORE_FINAL), 2);
  assert.equal(stationIndex(0, AFTER_FINAL), 7);
  assert.equal(trainPos(2500, BEFORE_FINAL), 0.5);
  assert.equal(trainPos(50000, BEFORE_FINAL), 7);
  assert.equal(trainPos(250000, BEFORE_FINAL), 7);
  assert.equal(trainPos(0, AFTER_FINAL), 7);
});

test("jarId за sendId", () => {
  const info = { jars: [{ id: "A", sendId: "jar/zzz" }, { id: "B", sendId: "jar/4TqAhs3AZQ" }] };
  assert.equal(findJarId(info, "4TqAhs3AZQ"), "B");
  assert.equal(findJarId(info, "nope"), null);
  assert.equal(findJarId(null, "4TqAhs3AZQ"), null);
});

test("виписка → операції: лише вхідні, за часом, станція на момент донату, без імен і коментарів", () => {
  const t0 = Math.floor(BEFORE_FINAL / 1000);
  const ops = toOps([
    { id: "op3", time: t0 + 30, amount: 20000, balance: 1_020_000, comment: "ЗХ-4821", description: "Від: Іван Іванов" } as never,
    { id: "op1", time: t0, amount: 5000, balance: 5000, comment: "Тримайся" },
    { id: "out", time: t0 + 10, amount: -100000, balance: 0 },
    { id: "op2", time: t0 + 20, amount: 995000, balance: 1_000_000 },
  ]);
  assert.deepEqual(ops.map((o) => o.op_id), ["op1", "op2", "op3"]);
  assert.equal(ops[0].num, null);
  assert.equal(ops[2].num, "4821");
  assert.equal(ops[2].station, "kharkiv"); // до донату в банці 10 000 ₴: Харків (5 000), ще не Полтава (12 000)
  assert.equal(ops[1].station, "lozova");
  for (const o of ops) assert.deepEqual(Object.keys(o).sort(), ["amount_kop", "at", "balance_kop", "num", "op_id", "station"]);
});

test("вікно виписки: старт за 31 день, доба, після повної сторінки — 10 хвилин", () => {
  const now = 2_000_000_000;
  const w = statementWindow(null, false, now);
  assert.equal(w.from, now - 31 * 86400);
  assert.equal(w.to - w.from, 86400);
  const n = nextFrom(w, 12);
  assert.equal(n.fullPage, false);
  assert.equal(n.from, w.to - 120);
  const full = nextFrom(w, 500);
  assert.deepEqual(full, { from: w.from, fullPage: true });
  const w2 = statementWindow(new Date(full.from * 1000).toISOString(), true, now);
  assert.equal(w2.to - w2.from, 600);
  const live = statementWindow(new Date((now - 30) * 1000).toISOString(), false, now);
  assert.equal(live.to, now);
});
