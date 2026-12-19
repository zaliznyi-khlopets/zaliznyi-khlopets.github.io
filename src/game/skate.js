// Pure math & single-source-of-truth constants for the rail skateboard ("Рейковий скейт").
// Zero Three.js dependency so unit tests can import it directly under Node.

export const DECK_TOP_Y = 0.17; // Exact central flat grip-tape top surface in public/models/rail_skate.glb
export const BASE_MODEL_YAW = Math.PI; // kirill.glb faces +Z, runner travels toward -Z
export const SKATE_STANCE_OFFSET = 0.72; // Sideways athletic skate stance (~41 deg)
export const SKATE_STANCE_YAW = BASE_MODEL_YAW + SKATE_STANCE_OFFSET;
export const SKATE_PICKUP_PITCH = (22 * Math.PI) / 180; // ~22 deg display tilt for track pickups
export const SKATE_SPARK_INTERVAL = 1 / 11; // ~11 Hz grind sparks behind rear wheels (Intel HD 520 friendly)

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/**
 * Compute authoritative pose offsets for Kirill and the rail skateboard.
 * When `boardOn` is false, always returns a clean neutral reset state.
 */
export function computeSkatePose({
  boardOn = false,
  grounded = true,
  slideT = 0,
  vx = 0,
  vy = 0,
} = {}) {
  if (!boardOn) {
    return {
      modelY: 0,
      modelYaw: BASE_MODEL_YAW,
      modelPitch: 0,
      modelRoll: 0,
      boardY: 0,
      boardPitch: 0,
      boardRoll: 0,
      stance: 'off',
    };
  }

  const sliding = grounded && slideT > 0;
  // Carve roll responds smoothly to lane velocity while keeping tires & shoes readable
  const carveRoll = clamp(-vx * 0.016, -0.22, 0.22) || 0;
  // In Three.js right-handed coords (nose at -Z), +rotX pitches the nose UP on ollie takeoff
  const olliePitch = (grounded ? 0 : clamp(vy * 0.022, -0.18, 0.34)) || 0;

  return {
    modelY: sliding ? DECK_TOP_Y - 0.02 : DECK_TOP_Y,
    modelYaw: SKATE_STANCE_YAW,
    // Subtle crouch lean forward during slide; slight air balance when jumping
    modelPitch: sliding ? -0.12 : grounded ? -0.04 : -olliePitch * 0.35,
    modelRoll: carveRoll * 0.6,
    boardY: 0, // Wheels sit flush at y = 0 when grounded on rails
    boardPitch: olliePitch,
    boardRoll: carveRoll,
    stance: sliding ? 'slide' : grounded ? 'ride' : 'air',
  };
}
