// Залізний хлопець 3.0: дерево білдів (3 гілки, Lv 1–3, синергії), контракти Експресу і пороги скінів Депо.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PERKS, BRANCHES, OVERDRIVE_CONTRACT, TACTICAL_CLEAR, SKINS, pickPerkPair, computeBuildSynergies, isSkinUnlocked } from '../src/game/perks.js';

test('pickPerkPair детермінований для однакового seed і bossIdx', () => {
  const a = pickPerkPair(20261217, 1, new Map());
  const b = pickPerkPair(20261217, 1, new Map());
  assert.equal(a.length, 2);
  assert.notEqual(a[0].id, a[1].id);
  assert.equal(a[0].id, b[0].id);
  assert.equal(a[1].id, b[1].id);
  assert.equal(a[0].nextLv, 1);
  assert.equal(a[0].isUpgrade, false);
});

test('pickPerkPair пропонує апгрейди до Lv 3, виключає maxed скіли й падає в контракти Експресу', () => {
  const partial = new Map([
    [PERKS[0].id, 1],
    [PERKS[1].id, 3],
    [PERKS[2].id, 3],
    [PERKS[3].id, 3],
  ]);
  const pair = pickPerkPair(20261217, 2, partial);
  assert.equal(pair.length, 2);
  assert.notEqual(pair[0].id, pair[1].id);
  for (const p of pair) {
    assert.ok((partial.get(p.id) || 0) < 3, `maxed perk ${p.id} must not be offered`);
  }

  // Підтримує Set для зворотної сумісності
  const fromSet = pickPerkPair(20261217, 2, new Set([PERKS[0].id]));
  assert.equal(fromSet.length, 2);

  // Коли залишився 1 немаксений скіл — повертає його + tacticalClear
  const almostAll = new Map(PERKS.map((p) => [p.id, 3]));
  almostAll.set(PERKS[0].id, 2);
  const oneLeft = pickPerkPair(20261217, 3, almostAll);
  assert.equal(oneLeft[0].id, PERKS[0].id);
  assert.equal(oneLeft[0].nextLv, 3);
  assert.equal(oneLeft[0].isUpgrade, true);
  assert.equal(oneLeft[1].id, 'tacticalClear');

  // Коли всі 9 скілів Lv 3 — повертає два ризиковані контракти без безсмертя
  const allMaxed = new Map(PERKS.map((p) => [p.id, 3]));
  const fallback = pickPerkPair(20261217, 4, allMaxed);
  assert.equal(fallback.length, 2);
  assert.notEqual(fallback[0].id, fallback[1].id);
  assert.deepEqual(fallback.map((p) => p.id), ['overdriveContract', 'tacticalClear']);
});

test('computeBuildSynergies рахує очки по 3 гілках і вмикає синергію від 3 очок', () => {
  const empty = computeBuildSynergies(new Map());
  assert.deepEqual(empty.active, []);

  const lv = new Map([
    ['doubleJump', 2],
    ['hoverMaster', 1],
    ['turboDumbbell', 2],
    ['broccoliMagnet', 3],
  ]);
  const syn = computeBuildSynergies(lv);
  assert.deepEqual(syn.points, { agility: 3, strength: 2, greed: 3 });
  assert.deepEqual(syn.active, ['agility', 'greed']);
});

test('пороги відкриття скінів у Депо відповідають умовам 2.0', () => {
  const base = { totalKg: 0, bossesTotal: 0, maxBosses: 0, runs: 0 };
  assert.equal(isSkinUnlocked(SKINS.find((s) => s.id === 'default'), base), true);
  assert.equal(isSkinUnlocked(SKINS.find((s) => s.id === 'christmas'), base), false);
  assert.equal(isSkinUnlocked(SKINS.find((s) => s.id === 'neon'), base), false);
  assert.equal(isSkinUnlocked(SKINS.find((s) => s.id === 'gold'), base), false);
  assert.equal(isSkinUnlocked(SKINS.find((s) => s.id === 'tarpan_night'), base), false);

  assert.equal(isSkinUnlocked('christmas', { ...base, runs: 1 }), true);
  assert.equal(isSkinUnlocked('neon', { ...base, bossesTotal: 1 }), true);
  assert.equal(isSkinUnlocked('gold', { ...base, maxBosses: 3 }), true);
  assert.equal(isSkinUnlocked('tarpan_night', { ...base, totalKg: 500 }), true);
});

test('тексти перків, гілок, контрактів і скінів не містять довгих/середніх тире та емодзі', () => {
  const dashRe = /[\u2013\u2014]/;
  const emojiRe = /\p{Extended_Pictographic}/u;
  const strings = [];
  for (const b of Object.values(BRANCHES)) strings.push(b.name, b.synergyTitle, b.synergyDesc);
  for (const p of [...PERKS, OVERDRIVE_CONTRACT, TACTICAL_CLEAR]) {
    strings.push(p.title, p.tag, p.desc, ...(p.levels || []));
  }
  for (const s of SKINS) strings.push(s.name, s.hint);
  for (const text of strings) {
    assert.equal(dashRe.test(text), false, `unexpected dash in: ${text}`);
    assert.equal(emojiRe.test(text), false, `unexpected emoji in: ${text}`);
  }
});
