import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ROOKIE_RUNS,
  resolveRookieEnabled,
  rookieConfig,
  getBossGuide,
  shouldShowBossGuide,
} from '../src/game/rookie.js';

test('resolveRookieEnabled defaults ON for first 3 runs and OFF afterwards', () => {
  for (let runs = 0; runs < ROOKIE_RUNS; runs++) {
    assert.equal(resolveRookieEnabled({ runs, pref: null }), true);
  }
  assert.equal(resolveRookieEnabled({ runs: ROOKIE_RUNS, pref: null }), false);
  assert.equal(resolveRookieEnabled({ runs: 12, pref: null }), false);
});

test('resolveRookieEnabled respects explicit user preference override', () => {
  assert.equal(resolveRookieEnabled({ runs: 0, pref: 'off' }), false);
  assert.equal(resolveRookieEnabled({ runs: 15, pref: 'on' }), true);
});

test('rookieConfig provides gentler speed, Second Wind heart, and calmer bosses', () => {
  const on = rookieConfig(true);
  assert.equal(on.enabled, true);
  assert.equal(on.startHearts, 1);
  assert.ok(on.speedK > 0.7 && on.speedK < 1);
  assert.ok(on.expressSpeedK > on.speedK && on.expressSpeedK < 1);
  assert.ok(on.coachPenK < 1);
  assert.equal(on.bossHpDelta, -1);
  assert.ok(on.bossCdK > 1);
  assert.ok(on.bossProjSpeedK < 1);

  const off = rookieConfig(false);
  assert.equal(off.enabled, false);
  assert.equal(off.startHearts, 0);
  assert.equal(off.speedK, 1);
  assert.equal(off.expressSpeedK, 1);
  assert.equal(off.coachPenK, 1);
  assert.equal(off.bossHpDelta, 0);
  assert.equal(off.bossCdK, 1);
  assert.equal(off.bossProjSpeedK, 1);
});

test('getBossGuide returns Ukrainian 3-bullet instructions for all 3 bosses', () => {
  for (const id of [1, 2, 3]) {
    const touchGuide = getBossGuide(id, { touch: true, winter: true });
    assert.equal(touchGuide.id, id);
    assert.ok(touchGuide.badge.includes(String(id)));
    assert.ok(touchGuide.title.length > 3);
    assert.ok(touchGuide.lead.length > 10);
    assert.equal(touchGuide.bullets.length, 3);

    const desktopGuide = getBossGuide(id, { touch: false, winter: false });
    assert.equal(desktopGuide.bullets.length, 3);
    if (id !== 3) {
      assert.ok(touchGuide.bullets[1].includes('Свайп'));
      assert.ok(desktopGuide.bullets[1].includes('Натисни'));
    }
  }
  assert.equal(getBossGuide(99), null);
});

test('shouldShowBossGuide shows once per boss ID', () => {
  assert.equal(shouldShowBossGuide(1, []), true);
  assert.equal(shouldShowBossGuide(2, [1]), true);
  assert.equal(shouldShowBossGuide(1, [1, 2]), false);
  assert.equal(shouldShowBossGuide(0, []), false);
});
