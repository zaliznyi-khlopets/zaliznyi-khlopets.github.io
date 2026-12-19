import test from 'node:test';
import assert from 'node:assert/strict';
import { canLandOnTrain, isSideBlockedByTop, resolveJunkCollision, MAX_RUN_KG, expressDifficulty } from '../src/game/patterns.js';

test('звичайний стрибок із землі (~2.45 м) не застрибує на глухий вагон (3.57 м)', () => {
  assert.equal(canLandOnTrain(3.57, 0, 0), false);
  assert.equal(canLandOnTrain(3.57, 2.45, 2.45), false);
  assert.equal(canLandOnTrain(4.86, 2.45, 2.45), false);
});

test('стрибок із поїзда на поїзд і приземлення з подвійного стрибка працюють з допуском', () => {
  assert.equal(canLandOnTrain(3.57, 3.57, 3.57), true);
  assert.equal(canLandOnTrain(3.57, 3.0, 3.2), true);
  assert.equal(canLandOnTrain(4.1, 3.57, 3.57), true);
  assert.equal(canLandOnTrain(4.86, 4.3, 4.5), true);
});

test('анти-тунель за prevY не пропускає дах при швидкому падінні на низькому FPS', () => {
  assert.equal(canLandOnTrain(3.57, 2.4, 4.2), true);
  assert.equal(canLandOnTrain(4.86, 3.8, 5.2), true);
  assert.equal(canLandOnTrain(3.57, 1.9, 2.2), false);
});

test('перехід вбік між дахами дозволений, а на рівні землі бічний удар зберігається', () => {
  assert.equal(isSideBlockedByTop(3.57, 0), true);
  assert.equal(isSideBlockedByTop(3.57, 2.1), true);
  assert.equal(isSideBlockedByTop(3.57, 3.57), false);
  assert.equal(isSideBlockedByTop(4.2, 3.57), false);
});

test('на «Тарпані» фастфуд і антибонуси не завдають шкоди', () => {
  assert.equal(resolveJunkCollision({ boostT: 4.5, ironT: 0 }), 'sweep_boost');
  assert.equal(resolveJunkCollision({ boostT: 4.5, ironT: 2.0 }), 'smash_iron');
  assert.equal(resolveJunkCollision({ boostT: 0, ironT: 2.0 }), 'smash_iron');
  assert.equal(resolveJunkCollision({ boostT: 0, ironT: 0 }), 'harm');
});

test('потолок забігу 50000 кг і плавне ускладнення Експресу після 2-го кола', () => {
  assert.equal(MAX_RUN_KG, 50000);
  const lap1 = expressDifficulty(1, 3000);
  const lap2 = expressDifficulty(2, 4500);
  const lap4 = expressDifficulty(4, 7000);
  const lap8 = expressDifficulty(8, 12000);

  assert.equal(lap1.bossInterval, 900);
  assert.equal(lap2.bossInterval, 900);
  assert.equal(lap2.bossAttackMinCd, 1.05);

  assert.ok(lap4.speedDiffK > lap2.speedDiffK);
  assert.ok(lap4.bossInterval < lap2.bossInterval);
  assert.ok(lap4.bossHpBonus > lap2.bossHpBonus);
  assert.ok(lap4.bossAttackMinCd < lap2.bossAttackMinCd);
  assert.ok(lap4.kgMult > lap2.kgMult);

  assert.ok(lap8.speedDiffK <= 1.80);
  assert.ok(lap8.bossInterval >= 520);
  assert.equal(lap8.bossHpBonus, 6);
  assert.ok(lap8.bossAttackMinCd >= 0.72);
  assert.ok(lap8.bossProjSpeed <= 38);
});
