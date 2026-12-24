import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_HEARTS, capHearts, prevDaySeed, readStreak, touchStreak,
  grantShareBonus, hasPendingShareBonus, consumeShareBonus, hasShareBonusToday,
  allDailyDone, rankBadgeText,
} from '../src/game/retention.js';

function makeMemStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
}

test('capHearts обмежує серця діапазоном [0, MAX_HEARTS]', () => {
  assert.equal(MAX_HEARTS, 3);
  assert.equal(capHearts(-2), 0);
  assert.equal(capHearts(1), 1);
  assert.equal(capHearts(3), 3);
  assert.equal(capHearts(9), 3);
});

test('prevDaySeed коректно переходить через межі місяця і року', () => {
  assert.equal(prevDaySeed(20261219), 20261218);
  assert.equal(prevDaySeed(20261201), 20261130);
  assert.equal(prevDaySeed(20270101), 20261231);
});

test('touchStreak та readStreak рахують серію підряд, щит з 2-го дня і скидання при пропуску', () => {
  const st = makeMemStorage();
  assert.deepEqual(readStreak(20261219, st), { count: 0, active: false, shieldBonus: false });

  const d1 = touchStreak(20261219, st);
  assert.deepEqual(d1, { count: 1, active: true, shieldBonus: false });
  assert.deepEqual(touchStreak(20261219, st), { count: 1, active: true, shieldBonus: false });

  // Наступного дня ще до старту забігу — бачимо, що серія 1 і сьогодні дасть щит
  assert.equal(readStreak(20261220, st).shieldBonus, true);
  const d2 = touchStreak(20261220, st);
  assert.deepEqual(d2, { count: 2, active: true, shieldBonus: true });

  // Пропуск 1 дня скидає серію
  const dGap = touchStreak(20261222, st);
  assert.deepEqual(dGap, { count: 1, active: true, shieldBonus: false });
});

test('grantShareBonus та consumeShareBonus видають одноразовий щит на день', () => {
  const st = makeMemStorage();
  assert.equal(hasShareBonusToday(20261219, st), false);
  assert.equal(grantShareBonus(20261219, st), true);
  assert.equal(grantShareBonus(20261219, st), false);
  assert.equal(hasShareBonusToday(20261219, st), true);
  assert.equal(hasPendingShareBonus(20261219, st), true);
  assert.equal(consumeShareBonus(20261219, st), true);
  assert.equal(consumeShareBonus(20261219, st), false);
  assert.equal(hasPendingShareBonus(20261219, st), false);
});

test('allDailyDone та rankBadgeText коректно формують статуси й бейдж для сторіс', () => {
  assert.equal(allDailyDone([]), false);
  assert.equal(allDailyDone([{ done: true }, { done: false }]), false);
  assert.equal(allDailyDone([{ done: true }, { done: true }, { done: true }]), true);

  assert.equal(rankBadgeText({ rankDay: 1, rankWeek: 2 }), '#1 У РЕЙТИНГУ ДНЯ!');
  assert.equal(rankBadgeText({ isLeader: true }), '#1 У РЕЙТИНГУ ДНЯ!');
  assert.equal(rankBadgeText({ rankDay: 2, rankWeek: 4 }), '№2 ЗА СЬОГОДНІ · №4 ЗА ТИЖДЕНЬ');
  assert.equal(rankBadgeText({ rankDay: 3 }), '№3 ЗА СЬОГОДНІ');
  assert.equal(rankBadgeText({ rankWeek: 7 }), '№7 ЗА ТИЖДЕНЬ');
  assert.equal(rankBadgeText({ bestRankBeaten: 1 }), '#1 У РЕЙТИНГУ ДНЯ!');
  assert.equal(rankBadgeText({ bestRankBeaten: 5 }), 'ТОП-5 ЗА СЬОГОДНІ');
  assert.equal(rankBadgeText({}), '');

  const emojiRe = /[\p{Extended_Pictographic}\u2600-\u27BF]/u;
  const samples = [
    { rankDay: 1, rankWeek: 2 },
    { isLeader: true },
    { rankDay: 2, rankWeek: 4 },
    { rankDay: 3 },
    { rankWeek: 7 },
    { bestRankBeaten: 1 },
    { bestRankBeaten: 5 },
    {},
  ];
  for (const s of samples) {
    assert.equal(emojiRe.test(rankBadgeText(s)), false, `unexpected emoji in ${JSON.stringify(s)}`);
  }
});
