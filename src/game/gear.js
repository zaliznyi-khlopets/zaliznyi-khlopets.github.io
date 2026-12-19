// Pure math & single-source-of-truth constants for Turbo-Jetpack ("Турбо-ранець") & Iron Armor ("Залізна броня").
// Zero Three.js dependency so unit tests can import it directly under Node.

export const MIN_GEAR_KG = 90;
export const MAX_GEAR_KG = 190;

// Measured directly from public/models/kirill.glb (heavy=0..1) in Actor.object orientation (+Z = back, -Z = forward):
//   - Upper/mid torso back surface: z = +0.222 m at 90 kg, z = +0.312..0.316 m at 190 kg
//   - Head mesh bbox: w=0.279 m, h=0.306 m, d=0.316 m; center relative to Head bone = (0, +0.127, +0.022)
export const BACK_MOUNT_Y = 1.22;
export const BACK_Z_90 = 0.212;
export const BACK_Z_190 = 0.308;

// Exact clearance behind IronTorso carapace:
//   - iron_armor.glb IronTorso rear max (+Z) = 0.1207 m (arc-reactor clamp spokes)
//   - jetpack.glb shoulder harness pads protrude -0.0314 m forward (-Z)
//   -> 0.121 + 0.036 = 0.157 m keeps BOTH parts 100% clear with zero z-fighting/clipping
export const ARMOR_CARAPACE_DEPTH = 0.121;
export const JETPACK_ARMOR_GAP = 0.036;
export const JETPACK_ARMOR_CLEARANCE = ARMOR_CARAPACE_DEPTH + JETPACK_ARMOR_GAP; // 0.157 m

// Head bone -> head mesh center offset in Actor.object coords
export const HELMET_OFFSET_Y = 0.127;
export const HELMET_OFFSET_Z = 0.022;

// Display tilt for track jetpack pickup clones
export const JETPACK_PICKUP_PITCH = (16 * Math.PI) / 180;

// Heroic mid-air Jump clip timestamp held while flying (frames ~8-11 of 34.4 @ 24fps)
export const JETPACK_FLIGHT_CLIP_T = 0.36;

// Flight pose Euler limits (radians)
export const JETPACK_BASE_PITCH = -0.34; // Forward dive lean (-X pitches nose/head toward -Z)
export const JETPACK_MAX_BANK = 0.26;    // Smooth lateral bank cap when switching lanes

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/**
 * Normalized body weight ratio [0..1] from 90 kg (lean) to 190 kg (heavy).
 */
export function weightRatio(kg = MAX_GEAR_KG) {
  return clamp((kg - MIN_GEAR_KG) / (MAX_GEAR_KG - MIN_GEAR_KG), 0, 1);
}

/**
 * Compute authoritative back Z-offset so gear sits flush against Kirill's back at any weight.
 */
export function backSurfaceZ(kg = MAX_GEAR_KG) {
  const h = weightRatio(kg);
  return BACK_Z_90 + (BACK_Z_190 - BACK_Z_90) * h;
}

/**
 * Compute weight-adaptive mount positions & mutual layering for IronTorso and Jetpack.
 * When both are active, jetpack is pushed cleanly behind the armor carapace so there is zero clipping/z-fighting.
 */
export function computeGearFit({ kg = MAX_GEAR_KG, ironOn = false, jetpackOn = false } = {}) {
  const baseZ = backSurfaceZ(kg);
  const armorZ = baseZ;
  const jetpackZ = ironOn ? baseZ + JETPACK_ARMOR_CLEARANCE : baseZ;

  // Slightly tuck mount height when heavy so carapace & tanks follow the fuller upper torso contour
  const h = weightRatio(kg);
  const mountY = BACK_MOUNT_Y - 0.02 * h;

  return {
    weightH: h,
    baseBackZ: baseZ,
    armor: {
      visible: !!ironOn,
      y: mountY,
      z: armorZ,
    },
    jetpack: {
      visible: !!jetpackOn,
      y: mountY,
      z: jetpackZ,
    },
    helmet: {
      visible: !!ironOn,
      offsetY: HELMET_OFFSET_Y,
      offsetZ: HELMET_OFFSET_Z,
    },
    layered: Boolean(ironOn && jetpackOn),
    clearance: ironOn && jetpackOn ? jetpackZ - armorZ : 0,
  };
}

/**
 * Compute authoritative airborne jetpack flight pose for Actor.object.
 * When `jetpackOn` is false, always returns a clean neutral reset state.
 */
export function computeFlightPose({ jetpackOn = false, vx = 0, bobPhase = 0 } = {}) {
  if (!jetpackOn) {
    return {
      active: false,
      pitch: 0,
      roll: 0,
      bobY: 0,
      clipTime: 0,
    };
  }

  // Negative pitch leans Kirill forward into flight (-Z); subtle oscillation gives lively thrust feel
  const pitch = clamp(JETPACK_BASE_PITCH + Math.sin(bobPhase * 2.2) * 0.04, -0.44, -0.22);
  // Bank smoothly into lane switches
  const roll = clamp(-vx * 0.018, -JETPACK_MAX_BANK, JETPACK_MAX_BANK) || 0;
  // Subtle aerodynamic hover bob while airborne
  const bobY = Math.sin(bobPhase * 3.1) * 0.07;

  return {
    active: true,
    pitch,
    roll,
    bobY,
    clipTime: JETPACK_FLIGHT_CLIP_T,
  };
}
