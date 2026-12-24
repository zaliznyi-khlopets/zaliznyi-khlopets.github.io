import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canLandOnTrain,
  didCrossTrigger,
  isSideBlockedByTop,
  resolveJunkCollision,
  resolveTunnelRoofCollision,
  resolveBridgeWind,
  resolvePowerSwitch,
  resolveChoiceGate,
  resolveBridgeGap,
  resolveLightningStrike,
  evalRoofKing,
  expressHeartCap,
  ironWillTuning,
  MAX_RUN_KG,
  expressDifficulty,
  PHYS,
} from '../src/game/patterns.js';
import { getExpressBiome, expressBossForLap, EXPRESS_BIOMES } from '../src/game/biomes.js';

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

test('на «Тарпані» і на ранці фастфуд та антибонуси не завдають шкоди', () => {
  assert.equal(resolveJunkCollision({ boostT: 4.5, ironT: 0 }), 'sweep_boost');
  assert.equal(resolveJunkCollision({ boostT: 4.5, ironT: 2.0 }), 'smash_iron');
  assert.equal(resolveJunkCollision({ boostT: 0, ironT: 2.0 }), 'smash_iron');
  assert.equal(resolveJunkCollision({ jetpackT: 3.0 }), 'sweep_boost');
  assert.equal(resolveJunkCollision({ boostT: 0, ironT: 0 }), 'harm');
});

test('підкат рятує на даху перед тунелем, а без захисту відбувається зіткнення', () => {
  assert.equal(resolveTunnelRoofCollision({ y: PHYS.ROOF, slideT: 0.4 }), 'duck');
  assert.equal(resolveTunnelRoofCollision({ y: PHYS.ROOF, boardT: 5 }), 'board_save');
  assert.equal(resolveTunnelRoofCollision({ y: PHYS.ROOF, shieldT: 2 }), 'shield_save');
  assert.equal(resolveTunnelRoofCollision({ y: PHYS.ROOF, jetpackT: 2 }), 'clear');
  assert.equal(resolveTunnelRoofCollision({ y: PHYS.ROOF, boostT: 2 }), 'clear');
  assert.equal(resolveTunnelRoofCollision({ y: 0 }), 'clear');
  assert.equal(resolveTunnelRoofCollision({ y: PHYS.ROOF }), 'crash');
});

test('боковий вітер на мостах: свайп назустріч (<=1.5с) або підкат дають попутний порив, зайнята колія дає sway, захист імунітет', () => {
  assert.deepEqual(
    resolveBridgeWind({ windDir: 1, playerLane: 1, lastSwipeDir: -1, swipeAge: 0.4 }),
    { outcome: 'slipstream', nextLane: 1, kgBonus: 2.5, willBonus: 12 },
  );
  assert.deepEqual(
    resolveBridgeWind({ windDir: 1, playerLane: 1, lastSwipeDir: -1, swipeAge: 1.48 }),
    { outcome: 'slipstream', nextLane: 1, kgBonus: 2.5, willBonus: 12 },
  );
  assert.deepEqual(
    resolveBridgeWind({ windDir: 1, playerLane: 1, lastSwipeDir: -1, swipeAge: 1.6 }),
    { outcome: 'pushed', nextLane: 2, kgBonus: 0, willBonus: 0 },
  );
  assert.deepEqual(
    resolveBridgeWind({ windDir: -1, playerLane: 2, slideT: 0.3 }),
    { outcome: 'slipstream', nextLane: 2, kgBonus: 2.5, willBonus: 12 },
  );
  assert.deepEqual(
    resolveBridgeWind({ windDir: 1, playerLane: 0, lastSwipeDir: 1, swipeAge: 0.2, nextLaneSafe: true }),
    { outcome: 'pushed', nextLane: 1, kgBonus: 0, willBonus: 0 },
  );
  // Зайнята сусідня колія попереду → sway (залишає гравця в своїй колії, не кидає під потяг)
  assert.deepEqual(
    resolveBridgeWind({ windDir: 1, playerLane: 1, nextLaneSafe: false }),
    { outcome: 'sway', nextLane: 1, kgBonus: 0, willBonus: 0 },
  );
  // Крайня колія → sway (не pushed в ту саму колію)
  assert.deepEqual(
    resolveBridgeWind({ windDir: 1, playerLane: 2, nextLaneSafe: true }),
    { outcome: 'sway', nextLane: 2, kgBonus: 0, willBonus: 0 },
  );
  assert.deepEqual(
    resolveBridgeWind({ windDir: -1, playerLane: 0, nextLaneSafe: true }),
    { outcome: 'sway', nextLane: 0, kgBonus: 0, willBonus: 0 },
  );
  assert.equal(
    resolveBridgeWind({ windDir: 1, playerLane: 1, ironT: 2 }).outcome,
    'immune',
  );
  assert.equal(
    resolveBridgeWind({ windDir: 1, playerLane: 1, boardT: 4 }).outcome,
    'immune',
  );
  assert.equal(
    resolveBridgeWind({ windDir: 1, playerLane: 1, jetpackT: 2 }).outcome,
    'immune',
  );
  assert.equal(
    resolveBridgeWind({ windDir: 1, playerLane: 1, shieldT: 2 }).outcome,
    'immune',
  );
});

test('ідеальна стрілка і подвійні ворота вибору дають коректні нагороди', () => {
  assert.equal(resolvePowerSwitch({ jumping: true }).outcome, 'perfect');
  assert.equal(resolvePowerSwitch({ swipeAge: 0.2 }).outcome, 'perfect');
  assert.equal(resolvePowerSwitch({ jumping: false, swipeAge: 1.5 }).outcome, 'switch');
  assert.equal(resolvePowerSwitch({ jumping: true, boosted: true }).outcome, 'none');

  const safe = resolveChoiceGate('safe');
  assert.equal(safe.kgBonus, 3.0);
  assert.equal(safe.willBonus, 20);
  assert.equal(safe.grant, null);

  const riskNoBoard = resolveChoiceGate('risk', { hasBoard: false });
  assert.equal(riskNoBoard.kgBonus, 6.0);
  assert.equal(riskNoBoard.grant, 'board');

  const riskWithBoard = resolveChoiceGate('risk', { hasBoard: true });
  assert.equal(riskWithBoard.grant, 'magnet');
});

test('обрив мосту, блискавки (перевантаження броні) і Король дахів працюють коректно', () => {
  assert.equal(resolveBridgeGap({ y: 2.2 }).outcome, 'cleared');
  assert.equal(resolveBridgeGap({ jetpackT: 1 }).outcome, 'cleared');
  assert.equal(resolveBridgeGap({ ironT: 1 }).outcome, 'iron_clear');
  assert.equal(resolveBridgeGap({ boardT: 1 }).outcome, 'board_save');
  assert.equal(resolveBridgeGap({ shieldT: 1 }).outcome, 'shield_save');
  assert.equal(resolveBridgeGap({ y: 0 }).outcome, 'crash');

  assert.deepEqual(
    resolveLightningStrike({ playerLane: 1, strikeLane: 1, ironT: 2 }),
    { outcome: 'overload', kgBonus: 5.0, willBonus: 0, ironExtend: 2.0 },
  );
  assert.equal(resolveLightningStrike({ playerLane: 0, strikeLane: 1 }).outcome, 'dodge');
  assert.equal(resolveLightningStrike({ playerLane: 0, strikeLane: 2 }).outcome, 'safe');
  assert.equal(resolveLightningStrike({ playerLane: 1, strikeLane: 1, boardT: 2 }).outcome, 'board_save');
  assert.equal(resolveLightningStrike({ playerLane: 1, strikeLane: 1 }).outcome, 'zap');

  assert.deepEqual(evalRoofKing(2), { active: false, streak: 2, kgBonusMult: 1.0 });
  assert.deepEqual(evalRoofKing(3), { active: true, streak: 3, kgBonusMult: 1.5 });
});

test('анти-безсмертя: ліміт сердець і баланс Залізного режиму стискаються по колах', () => {
  assert.equal(expressHeartCap(0), 3);
  assert.equal(expressHeartCap(1), 2);
  assert.equal(expressHeartCap(2), 2);
  assert.equal(expressHeartCap(3), 1);
  assert.equal(expressHeartCap(8), 1);

  const l0 = ironWillTuning(0, 0);
  const l1Max = ironWillTuning(1, 3);
  const l6 = ironWillTuning(6, 3);
  assert.ok(l1Max.duration > l0.duration);
  assert.ok(l6.duration < l1Max.duration);
  assert.ok(l6.duration >= 2.6);
  assert.ok(l6.chargeScale < l0.chargeScale);
  assert.ok(l6.chargeScale >= 0.45);
  assert.ok(l6.lockoutSec > l0.lockoutSec);
});

test('біоми Експресу та порядок босів змінюються детерміновано по колах', () => {
  assert.equal(getExpressBiome(0), null);
  const seenIds = new Set();
  for (let lap = 1; lap <= EXPRESS_BIOMES.length; lap++) {
    const b = getExpressBiome(lap);
    assert.ok(b && b.paletteIdx === 4 + lap);
    seenIds.add(b.id);
  }
  assert.equal(seenIds.size, EXPRESS_BIOMES.length);
  assert.equal(getExpressBiome(6).id, getExpressBiome(1).id);

  const b1 = expressBossForLap(20261219, 1);
  const b2 = expressBossForLap(20261219, 2);
  const b3 = expressBossForLap(20261219, 3);
  assert.equal(b1, expressBossForLap(20261219, 1));
  assert.deepEqual([b1, b2, b3].sort(), [1, 2, 3]);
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

test('swept trigger didCrossTrigger ловить перетин на високій швидкості й низькому FPS', () => {
  // v = 48 м/с, dt = 0.05 с -> крок 2.4 м: вузька точкова перевірка |target - d| < 1.35 пропустила б
  assert.equal(Math.abs(297.0 - 298.4) < 1.35, false);
  assert.equal(didCrossTrigger(296.0, 298.4, 297.0, 1.55, 1.0), true);
  // Прямий дотик до переднього краю та переліт крізь увесь трамплін
  assert.equal(didCrossTrigger(294.0, 295.45, 297.0, 1.55, 1.0), true);
  assert.equal(didCrossTrigger(290.0, 305.0, 297.0, 1.55, 1.0), true);
  // Відрізок далеко до або після зони тригера відхиляється
  assert.equal(didCrossTrigger(290.0, 295.4, 297.0, 1.55, 1.0), false);
  assert.equal(didCrossTrigger(298.1, 302.0, 297.0, 1.55, 1.0), false);
  // Короткий крок точно по центру і зворотний порядок аргументів
  assert.equal(didCrossTrigger(298.4, 296.0, 297.0, 1.55, 1.0), true);
});
