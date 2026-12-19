import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DECK_TOP_Y,
  BASE_MODEL_YAW,
  SKATE_STANCE_OFFSET,
  SKATE_STANCE_YAW,
  SKATE_RIDE_SQUAT_T,
  SKATE_TUCK_SQUAT_T,
  SKATE_PICKUP_PITCH,
  SKATE_SPARK_INTERVAL,
  computeSkatePose,
} from '../src/game/skate.js';

test('skate constants match Blender rail_skate.glb single source of truth', () => {
  assert.equal(DECK_TOP_Y, 0.17);
  assert.equal(BASE_MODEL_YAW, Math.PI);
  assert.equal(SKATE_STANCE_OFFSET, 1.35);
  assert.ok(Math.abs(SKATE_STANCE_YAW - (Math.PI + 1.35)) < 1e-6);
  assert.ok(SKATE_TUCK_SQUAT_T > SKATE_RIDE_SQUAT_T);
  assert.ok(SKATE_PICKUP_PITCH > 0.35 && SKATE_PICKUP_PITCH < 0.42);
  assert.ok(SKATE_SPARK_INTERVAL >= 1 / 12 && SKATE_SPARK_INTERVAL <= 1 / 9);
});

test('riding stance lifts model onto deck top and rotates sideways', () => {
  const pose = computeSkatePose({ boardOn: true, grounded: true, slideT: 0, vx: 0, vy: 0 });
  assert.equal(pose.modelY, DECK_TOP_Y);
  assert.equal(pose.modelYaw, SKATE_STANCE_YAW);
  assert.equal(pose.boardY, 0);
  assert.equal(pose.boardPitch, 0);
  assert.equal(pose.boardRoll, 0);
  assert.equal(pose.squatTime, SKATE_RIDE_SQUAT_T);
  assert.equal(pose.stance, 'ride');
});

test('carve roll clamps smoothly with extreme lateral velocity', () => {
  const left = computeSkatePose({ boardOn: true, grounded: true, vx: -50, vy: 0 });
  const right = computeSkatePose({ boardOn: true, grounded: true, vx: 50, vy: 0 });
  assert.equal(left.boardRoll, 0.22);
  assert.equal(right.boardRoll, -0.22);
  assert.ok(left.modelRoll > 0 && left.modelRoll < left.boardRoll);
  assert.ok(right.modelRoll < 0 && right.modelRoll > right.boardRoll);
});

test('ollie pitch raises nose on jump ascent and dips gently on descent', () => {
  const up = computeSkatePose({ boardOn: true, grounded: false, vx: 0, vy: 12 });
  const down = computeSkatePose({ boardOn: true, grounded: false, vx: 0, vy: -12 });
  const peak = computeSkatePose({ boardOn: true, grounded: false, vx: 0, vy: 40 });
  assert.equal(up.stance, 'air');
  assert.ok(up.boardPitch > 0.1, `expected nose-up pitch, got ${up.boardPitch}`);
  assert.ok(down.boardPitch < 0, `expected slight nose-down pitch, got ${down.boardPitch}`);
  assert.equal(peak.boardPitch, 0.34);
  assert.equal(up.modelY, DECK_TOP_Y);
});

test('slide stance uses deep crouched tuck and keeps feet planted on deck', () => {
  const pose = computeSkatePose({ boardOn: true, grounded: true, slideT: 0.4, vx: 0, vy: 0 });
  assert.equal(pose.stance, 'slide');
  assert.equal(pose.modelY, DECK_TOP_Y);
  assert.equal(pose.squatTime, SKATE_TUCK_SQUAT_T);
  assert.ok(pose.modelPitch < -0.15);
});

test('deactivating board performs a clean full reset', () => {
  const reset = computeSkatePose({ boardOn: false, grounded: false, slideT: 0.5, vx: 20, vy: 15 });
  assert.deepEqual(reset, {
    modelY: 0,
    modelYaw: BASE_MODEL_YAW,
    modelPitch: 0,
    modelRoll: 0,
    boardY: 0,
    boardPitch: 0,
    boardRoll: 0,
    squatTime: 0,
    stance: 'off',
  });
});
