import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLadder, evalChase, overtakeMessage, endChaseSummary } from '../src/game/chase.js';

const fmtKg = (n) => (Math.round(n * 10) / 10).toFixed(1).replace('.', ',');

test('buildLadder sorts daily entries ascending from lowest rank to #1 and skips invalid rows', () => {
  const ladder = buildLadder({
    mode: 'day',
    entries: [
      { rank: 1, nick: 'top1', kg: 52.4 },
      { rank: 2, nick: 'top2', kg: 34.0 },
      { rank: 3, nick: 'top3', kg: 18.2 },
      { rank: 4, nick: 'zero', kg: 0 },
      { rank: 5, nick: 'bad', kg: Number.NaN },
    ],
  });

  assert.deepEqual(
    ladder.map((t) => [t.tag, t.label, t.kg]),
    [
      ['#3', 'top3', 18.2],
      ['#2', 'top2', 34.0],
      ['#1', 'top1', 52.4],
    ],
  );
});

test('buildLadder merges friend challenge + board + event and deduplicates equal kg by priority', () => {
  const ladder = buildLadder({
    mode: 'day',
    rival: { nick: 'Олег', kg: 25.0 },
    entries: [
      { rank: 1, nick: 'Лідер', kg: 45.0 },
      { rank: 2, nick: 'Суперник', kg: 25.0 },
    ],
    bestKg: 25.0,
    eventActive: true,
  });

  assert.deepEqual(
    ladder.map((t) => [t.kind, t.tag, t.label, t.kg]),
    [
      ['friend', 'ВИКЛИК', 'Олег', 25.0],
      ['board', '#1', 'Лідер', 45.0],
    ],
  );
});

test('buildLadder handles offline/empty board with personal best + 45kg stamp and cold-start milestones', () => {
  const withBestAndEvent = buildLadder({
    mode: 'day',
    entries: [],
    bestKg: 22.5,
    eventActive: true,
  });
  assert.deepEqual(
    withBestAndEvent.map((t) => [t.kind, t.kg]),
    [
      ['best', 22.5],
      ['event', 45],
    ],
  );

  const coldStart = buildLadder({ mode: 'day', entries: [], bestKg: 0, eventActive: false });
  assert.deepEqual(
    coldStart.map((t) => t.kg),
    [15, 30, 45],
  );
});

test('evalChase tracks progress, hot zone <= 2.5kg, monotonic overtakes, multi-rank jump, and #1 crown state', () => {
  const ladder = buildLadder({
    mode: 'day',
    entries: [
      { rank: 1, nick: 'hero', kg: 30 },
      { rank: 2, nick: 'mid', kg: 20 },
      { rank: 3, nick: 'low', kg: 10 },
    ],
  });

  // 0 kg -> targets #3 (10 kg)
  const s0 = evalChase(ladder, 0, 0);
  assert.equal(s0.active, true);
  assert.equal(s0.isLeader, false);
  assert.equal(s0.target.rank, 3);
  assert.equal(s0.remaining, 10);
  assert.equal(s0.progress, 0);
  assert.equal(s0.hot, false);

  // 7.5 kg -> remaining 2.5 kg -> hot!
  const sHot = evalChase(ladder, 7.5, s0.passedCount);
  assert.equal(sHot.remaining, 2.5);
  assert.equal(sHot.progress, 0.75);
  assert.equal(sHot.hot, true);
  assert.deepEqual(sHot.passedNow, []);

  // Multi-rank jump: 22 kg overtakes #3 and #2 at once
  const sJump = evalChase(ladder, 22, sHot.passedCount);
  assert.equal(sJump.passedCount, 2);
  assert.deepEqual(sJump.passedNow.map((t) => t.rank), [3, 2]);
  assert.equal(sJump.target.rank, 1);
  assert.equal(sJump.remaining, 8);
  assert.equal(Math.round(sJump.progress * 100), 20);
  assert.equal(sJump.overtookBoardCount, 2);
  assert.equal(sJump.bestRankBeaten, 2);

  // Regained weight back to 19 kg (ate a burger): targets #2 again without re-triggering passedNow
  const sDrop = evalChase(ladder, 19, sJump.passedCount);
  assert.equal(sDrop.target.rank, 2);
  assert.equal(sDrop.passedCount, 2);
  assert.deepEqual(sDrop.passedNow, []);

  // 31.4 kg -> beats #1 -> leader crown mode!
  const sTop = evalChase(ladder, 31.4, sDrop.passedCount);
  assert.equal(sTop.isLeader, true);
  assert.equal(sTop.leadBy, 1.4);
  assert.equal(sTop.progress, 1);
  assert.equal(sTop.hot, false);
  assert.deepEqual(sTop.passedNow.map((t) => t.rank), [1]);
});

test('overtakeMessage returns expected text and audio tier for #1, friend, multi-rank, and single rank', () => {
  const crown = overtakeMessage([{ kind: 'board', rank: 1, label: 'hero', kg: 30 }], { isLeader: true });
  assert.deepEqual(crown, { text: '👑 НОВИЙ ЛІДЕР ДНЯ!', tone: 'crown' });

  const friend = overtakeMessage([{ kind: 'friend', rank: null, label: 'Олег', kg: 20 }], { isLeader: false });
  assert.deepEqual(friend, { text: 'Рекорд друга побито!', tone: 'crown' });

  const multi = overtakeMessage(
    [
      { kind: 'board', rank: 4, label: 'a', kg: 10 },
      { kind: 'board', rank: 3, label: 'b', kg: 15 },
    ],
    { isLeader: false },
  );
  assert.deepEqual(multi, { text: 'Обійшов 2 · ти вже #3!', tone: 'rank' });

  const single = overtakeMessage([{ kind: 'board', rank: 5, label: 'Тарас', kg: 12 }], { isLeader: false });
  assert.deepEqual(single, { text: 'Обійшов #5 Тарас!', tone: 'rank' });
});

test('endChaseSummary formats close-gap, rank-overtake, and #1 crown hooks cleanly', () => {
  const ladder = buildLadder({
    mode: 'day',
    entries: [
      { rank: 1, nick: 'hero', kg: 30 },
      { rank: 2, nick: 'mid', kg: 20 },
    ],
  });

  const close = endChaseSummary(ladder, 18.2, fmtKg);
  assert.equal(close.done, false);
  assert.match(close.text, /До #2 \(mid\) бракувало лише 1,8 кг/);

  const overtook = endChaseSummary(ladder, 24.5, fmtKg);
  assert.equal(overtook.done, true);
  assert.equal(overtook.text, 'Обійшов 1 у топі · до #1 (hero) ще 5,5 кг');

  const leader = endChaseSummary(ladder, 32.3, fmtKg);
  assert.equal(leader.done, true);
  assert.equal(leader.text, '👑 Ти побив рекорд дня (+2,3 кг)! Запиши нік у топ');
});

test('evalChase перемикає ціль без зависання на порозі 0,1 кг і відразу фіксує обгін', () => {
  const ladder = buildLadder({
    mode: 'day',
    entries: [
      { rank: 4, nick: '♥Віка♥', kg: 100.0 },
      { rank: 3, nick: 'Ліля', kg: 200.0 },
    ],
  });
  const justBefore = evalChase(ladder, 99.9, 0);
  assert.equal(justBefore.target.label, '♥Віка♥');
  assert.equal(justBefore.remaining, 0.1);
  assert.equal(justBefore.passedNow.length, 0);

  const onOver = evalChase(ladder, 100.1, justBefore.passedCount);
  assert.equal(onOver.passedNow.length, 1);
  assert.equal(onOver.passedNow[0].label, '♥Віка♥');
  assert.equal(onOver.target.label, 'Ліля');
  assert.equal(onOver.remaining, 99.9);

  // Навіть якщо passedCount уже оновився — target уже не ♥Віка♥
  const after = evalChase(ladder, 100.2, onOver.passedCount);
  assert.equal(after.target.label, 'Ліля');
  assert.notEqual(after.target.label, '♥Віка♥');
});
