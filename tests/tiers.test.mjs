import test from 'node:test';
import assert from 'node:assert/strict';
import { TIERS, TIER_ORDER, tierAtLeast, EVENT_GOAL_KG, EVENT_STAGES } from '../supabase/functions/_shared/donate-route.js';
import { isSkinUnlocked } from '../src/game/perks.js';

test('TIERS та tierAtLeast працюють ієрархічно від honor до legend', () => {
  assert.deepEqual(TIERS, { honor: 50, wagon: 200, gold: 500, vip: 1000, legend: 2000 });
  assert.deepEqual(TIER_ORDER, ['honor', 'wagon', 'gold', 'vip', 'legend']);

  assert.equal(tierAtLeast(null, 'honor'), false);
  assert.equal(tierAtLeast('wagon', 'honor'), true);
  assert.equal(tierAtLeast('wagon', 'gold'), false);
  assert.equal(tierAtLeast('gold', 'gold'), true);
  assert.equal(tierAtLeast('vip', 'gold'), true);
  assert.equal(tierAtLeast('vip', 'legend'), false);
  assert.equal(tierAtLeast('legend', 'vip'), true);
  assert.equal(tierAtLeast('legend', 'legend'), true);
});

test('донатні скіни vip_gold і tarpan_prime відкриваються строго за своїми рівнями', () => {
  const base = { totalKg: 0, bossesTotal: 0, maxBosses: 0, runs: 0, donorTier: null };
  assert.equal(isSkinUnlocked('vip_gold', base), false);
  assert.equal(isSkinUnlocked('tarpan_prime', base), false);

  assert.equal(isSkinUnlocked('vip_gold', { ...base, donorTier: 'gold' }), false);
  assert.equal(isSkinUnlocked('vip_gold', { ...base, donorTier: 'vip' }), true);
  assert.equal(isSkinUnlocked('tarpan_prime', { ...base, donorTier: 'vip' }), false);

  assert.equal(isSkinUnlocked('vip_gold', { ...base, donorTier: 'legend' }), true);
  assert.equal(isSkinUnlocked('tarpan_prime', { ...base, donorTier: 'legend' }), true);
});

test('ціль колективного івенту піднята до 500 000 кг у 3 етапи', () => {
  assert.equal(EVENT_GOAL_KG, 500000);
  assert.deepEqual(EVENT_STAGES.map((s) => s.kg), [100000, 250000, 500000]);
});
