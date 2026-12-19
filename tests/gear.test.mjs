import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MIN_GEAR_KG,
  MAX_GEAR_KG,
  BACK_Z_90,
  BACK_Z_190,
  ARMOR_CARAPACE_DEPTH,
  JETPACK_ARMOR_CLEARANCE,
  HELMET_OFFSET_Y,
  HELMET_OFFSET_Z,
  JETPACK_FLIGHT_CLIP_T,
  JETPACK_BASE_PITCH,
  JETPACK_MAX_BANK,
  weightRatio,
  backSurfaceZ,
  computeGearFit,
  computeFlightPose,
} from '../src/game/gear.js';

test('weight ratio clamps cleanly between 90 kg and 190 kg', () => {
  assert.equal(weightRatio(60), 0);
  assert.equal(weightRatio(MIN_GEAR_KG), 0);
  assert.equal(weightRatio(140), 0.5);
  assert.equal(weightRatio(MAX_GEAR_KG), 1);
  assert.equal(weightRatio(240), 1);
});

test('weight-adaptive back Z-offset grows monotonically from 90 kg to 190 kg', () => {
  const z90 = backSurfaceZ(90);
  const z140 = backSurfaceZ(140);
  const z190 = backSurfaceZ(190);
  assert.equal(z90, BACK_Z_90);
  assert.equal(z190, BACK_Z_190);
  assert.ok(z90 < z140 && z140 < z190, `expected ${z90} < ${z140} < ${z190}`);
  assert.ok(Math.abs(z140 - (z90 + z190) / 2) < 1e-9);
});

test('single equipment mounts flush against Kirill back at both weight extremes', () => {
  const leanArmor = computeGearFit({ kg: 90, ironOn: true, jetpackOn: false });
  const heavyArmor = computeGearFit({ kg: 190, ironOn: true, jetpackOn: false });
  assert.equal(leanArmor.armor.visible, true);
  assert.equal(leanArmor.jetpack.visible, false);
  assert.equal(leanArmor.layered, false);
  assert.equal(leanArmor.armor.z, BACK_Z_90);
  assert.equal(heavyArmor.armor.z, BACK_Z_190);
  assert.equal(leanArmor.helmet.offsetY, HELMET_OFFSET_Y);
  assert.equal(leanArmor.helmet.offsetZ, HELMET_OFFSET_Z);

  const leanJp = computeGearFit({ kg: 90, ironOn: false, jetpackOn: true });
  assert.equal(leanJp.jetpack.visible, true);
  assert.equal(leanJp.armor.visible, false);
  assert.equal(leanJp.jetpack.z, BACK_Z_90);
});

test('mutual layering pushes jetpack cleanly behind IronTorso without overlap', () => {
  for (const kg of [90, 140, 190]) {
    const fit = computeGearFit({ kg, ironOn: true, jetpackOn: true });
    assert.equal(fit.layered, true);
    assert.ok(fit.clearance >= ARMOR_CARAPACE_DEPTH, `clearance ${fit.clearance} < carapace depth ${ARMOR_CARAPACE_DEPTH}`);
    assert.ok(Math.abs(fit.jetpack.z - (fit.armor.z + JETPACK_ARMOR_CLEARANCE)) < 1e-9);
    assert.ok(fit.jetpack.z > fit.armor.z + ARMOR_CARAPACE_DEPTH);
  }
});

test('flight pose pitches forward, banks smoothly, and clamps extreme lateral velocity', () => {
  const level = computeFlightPose({ jetpackOn: true, vx: 0, bobPhase: 0 });
  assert.equal(level.active, true);
  assert.equal(level.pitch, JETPACK_BASE_PITCH);
  assert.ok(level.pitch < -0.2, 'expected forward dive pitch');
  assert.equal(level.roll, 0);
  assert.equal(level.clipTime, JETPACK_FLIGHT_CLIP_T);

  const hardLeft = computeFlightPose({ jetpackOn: true, vx: -99, bobPhase: 0.4 });
  const hardRight = computeFlightPose({ jetpackOn: true, vx: 99, bobPhase: 0.4 });
  assert.equal(hardLeft.roll, JETPACK_MAX_BANK);
  assert.equal(hardRight.roll, -JETPACK_MAX_BANK);
  assert.ok(hardLeft.pitch >= -0.44 && hardLeft.pitch <= -0.22);
  assert.ok(Math.abs(hardLeft.bobY) <= 0.071);
});

test('deactivating gear returns clean neutral flight reset and hides both attachments', () => {
  const offFit = computeGearFit({ kg: 150, ironOn: false, jetpackOn: false });
  assert.equal(offFit.armor.visible, false);
  assert.equal(offFit.jetpack.visible, false);
  assert.equal(offFit.helmet.visible, false);
  assert.equal(offFit.layered, false);
  assert.equal(offFit.clearance, 0);

  const offPose = computeFlightPose({ jetpackOn: false, vx: 25, bobPhase: 1.7 });
  assert.deepEqual(offPose, {
    active: false,
    pitch: 0,
    roll: 0,
    bobY: 0,
    clipTime: 0,
  });
});
