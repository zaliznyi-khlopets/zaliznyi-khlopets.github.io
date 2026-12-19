import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXPRESS_BIOMES,
  getExpressBiome,
  expressBossForLap,
  resolveRoutePalette,
} from '../src/game/biomes.js';
import { ROUTE } from '../src/game/route.js';

const WEATHER_REQUIRED_KEYS = [
  'snowOn',
  'snowColor',
  'snowSize',
  'snowOpacity',
  'snowSpeedY',
  'snowDriftX',
  'snowSwirl',
  'dustColor',
  'dustSize',
  'dustOpacity',
  'dustSpeedY',
  'dustDriftX',
];

test('all 5 Express biomes have distinct ids, paletteIdx 5..9, and complete weather config', () => {
  assert.equal(EXPRESS_BIOMES.length, 5);
  const ids = new Set();
  const palettes = new Set();

  for (let lap = 1; lap <= EXPRESS_BIOMES.length; lap++) {
    const b = getExpressBiome(lap);
    assert.ok(b, `lap ${lap} should return a biome`);
    assert.equal(b.paletteIdx, 4 + lap);
    assert.ok(!ids.has(b.id), `duplicate biome id ${b.id}`);
    assert.ok(!palettes.has(b.paletteIdx), `duplicate paletteIdx ${b.paletteIdx}`);
    ids.add(b.id);
    palettes.add(b.paletteIdx);

    assert.ok(b.weather && typeof b.weather === 'object', `biome ${b.id} missing weather config`);
    for (const key of WEATHER_REQUIRED_KEYS) {
      assert.ok(key in b.weather, `biome ${b.id} weather missing key "${key}"`);
    }
    assert.equal(typeof b.weather.snowOn, 'boolean', `biome ${b.id} snowOn must be boolean`);
    assert.match(b.weather.snowColor, /^#[0-9a-f]{6}$/i);
    assert.match(b.weather.dustColor, /^#[0-9a-f]{6}$/i);
  }

  assert.equal(getExpressBiome(0), null);
  assert.equal(getExpressBiome(-1), null);
});

test('biome weather profiles match expected atmosphere types', () => {
  const byId = Object.fromEntries(EXPRESS_BIOMES.map((b) => [b.id, b]));
  assert.equal(byId.neon_kyiv.weather.snowOn, false);
  assert.ok(byId.neon_kyiv.weather.dustSpeedY > 0, 'neon sparks should rise');
  assert.equal(byId.crimson_steppe.weather.snowOn, false);
  assert.ok(Math.abs(byId.crimson_steppe.weather.dustDriftX) > 1.5, 'sunset embers should drift sideways');
  assert.equal(byId.arctic_aurora.weather.snowOn, true);
  assert.equal(byId.iron_storm.weather.snowOn, true);
  assert.ok(byId.iron_storm.weather.snowSpeedY >= 8, 'storm sleet should fall fast');
  assert.ok(byId.iron_storm.fogNear <= 34 && byId.iron_storm.fogFar <= 190, 'iron_storm should have tighter fog');
  assert.equal(byId.solar_eclipse.weather.snowOn, false);
  assert.ok(byId.solar_eclipse.weather.dustSpeedY > 0, 'solar ash should float upward');
});

test('resolveRoutePalette returns null when biomeLock is set so stations never override biome', () => {
  const lastAt = ROUTE.at(-1).at;
  assert.equal(resolveRoutePalette(0, ROUTE, 220, null), 0);
  assert.equal(resolveRoutePalette(-lastAt, ROUTE, 220, null), ROUTE.length - 1);

  for (let lap = 1; lap <= EXPRESS_BIOMES.length; lap++) {
    const biome = getExpressBiome(lap);
    assert.equal(resolveRoutePalette(0, ROUTE, 220, biome), null);
    assert.equal(resolveRoutePalette(-1500, ROUTE, 220, biome), null);
    assert.equal(resolveRoutePalette(-lastAt, ROUTE, 220, biome), null);
  }
});

test('expressBossForLap stays deterministic and within 1..3', () => {
  for (let lap = 1; lap <= 12; lap++) {
    const a = expressBossForLap(42, lap);
    const b = expressBossForLap(42, lap);
    assert.equal(a, b);
    assert.ok([1, 2, 3].includes(a));
  }
});
