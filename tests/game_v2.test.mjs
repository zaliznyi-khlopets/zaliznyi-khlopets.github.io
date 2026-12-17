// Залізний хлопець 2.0: детермінізм перків і пороги скінів Депо.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PERKS, SKINS, pickPerkPair, isSkinUnlocked } from '../src/game/perks.js';

test('pickPerkPair детермінований для однакового seed і bossIdx', () => {
  const a = pickPerkPair(20261217, 1, new Set());
  const b = pickPerkPair(20261217, 1, new Set());
  assert.equal(a.length, 2);
  assert.notEqual(a[0].id, a[1].id);
  assert.equal(a[0].id, b[0].id);
  assert.equal(a[1].id, b[1].id);
});

test('pickPerkPair виключає вже взяті перки і коректно падає у запасні', () => {
  const owned = new Set(PERKS.slice(0, 4).map((p) => p.id));
  const pair = pickPerkPair(20261217, 2, owned);
  assert.equal(pair.length, 2);
  assert.notEqual(pair[0].id, pair[1].id);
  assert.ok(!owned.has(pair[0].id) && !owned.has(pair[1].id));

  const allOwned = new Set(PERKS.map((p) => p.id));
  const fallback = pickPerkPair(20261217, 3, allOwned);
  assert.equal(fallback.length, 2);
  assert.notEqual(fallback[0].id, fallback[1].id);
  assert.deepEqual(fallback.map((p) => p.id), ['secondWind', 'expressFuel']);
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
