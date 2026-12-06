import * as THREE from "three";

/**
 * Centralized 3D Scene Configuration (scene.config.ts)
 * Calibrated for CORTEZ Mediterranean Showcase:
 * - Warm sunlit Mediterranean beige dry sand, darker restrained-sheen wet sand
 * - Depth-calibrated water: transparent shallows over sand -> natural turquoise -> deep blue horizon
 * - Balanced off-axis sun elevation & front-quarter fill so bike tires, frame, and fork read cleanly
 */

export function srgbToLinearVec3(hex: string): THREE.Vector3 {
  const c = new THREE.Color(hex).convertSRGBToLinear();
  return new THREE.Vector3(c.r, c.g, c.b);
}

export function srgbToLinearColor(hex: string): THREE.Color {
  return new THREE.Color(hex).convertSRGBToLinear();
}

export const SCENE_CONFIG = {
  brand: {
    primaryRed: "#bf1619",
    deepSeaInk: "#0B2433",
    warmIvory: "#FAF6EE",
    warmSandSurface: "#F2EADB",
  },

  /**
   * A. WATER — Clear Mediterranean, depth & angle calibrated
   * - 0–0.25 m waterline: crystal-clear over sand, light aqua #D2F2EC
   * - 0.25–1.6 m shallows: natural turquoise #3EC4BE -> #1EA3B2
   * - 1.6–5.0 m mid: Mediterranean cyan-blue #127EA3
   * - >5.0 m deep/horizon: rich deep blue #0B5683 -> #07395E
   */
  water: {
    waterlineHex: "#D2F2EC",
    shallowNearHex: "#3EC4BE",
    shallowFarHex: "#1EA3B2",
    midHex: "#127EA3",
    deepNearHex: "#0B5683",
    deepFarHex: "#07395E",
    crestSssHex: "#2EC4BA",
    foamBrightHex: "#FCFBF7",
    foamShadowHex: "#C7DBE0",
    fresnelF0: 0.02,
    swashPeriodSec: 7.6,
    absorptionK: 0.92,
    gerstnerWaves: [
      { dir: [0.06, 0.998], steepness: 0.22, wavelength: 9.8, amplitude: 0.095 },
      { dir: [-0.18, 0.984], steepness: 0.19, wavelength: 6.4, amplitude: 0.066 },
      { dir: [0.22, 0.975], steepness: 0.17, wavelength: 4.1, amplitude: 0.042 },
      { dir: [-0.09, 0.996], steepness: 0.15, wavelength: 2.6, amplitude: 0.026 },
    ],
  },

  /**
   * B. SAND — Fine warm Mediterranean beige sand
   * - Dry: #EBD7B2 (warm beige, matte grain)
   * - Wet: #B6976A (darker warm wet sand, restrained sheen)
   * - Saturated waterline film: #96784E
   */
  sand: {
    dryHex: "#EBD7B2",
    dryCrestHex: "#F4E6C8",
    wetHex: "#B6976A",
    wetSaturatedHex: "#96784E",
    dryRoughness: 0.92,
    wetRoughness: 0.34,
    tireTrackWidthM: 0.078,
    tireSinkDepthM: 0.014,
    tireRimHeightM: 0.006,
  },

  /**
   * C. SKY, SUN & LIGHT MOODS
   * Off-axis sun elevation prevents blinding silver ocean washout and lights dry sand naturally.
   */
  moods: {
    daylight: {
      id: "daylight" as const,
      label: "אור יום",
      sunElevationDeg: 19.5,
      sunAzimuthDeg: 24.0,
      turbidity: 1.9,
      rayleigh: 1.25,
      mieCoefficient: 0.0009,
      mieDirectionalG: 0.76,
      exposure: 1.06,
      sunLightColor: "#FFF7EA",
      sunLightIntensity: 2.35,
      skyFillColor: "#CBE8F8",
      sandBounceColor: "#ECD9B8",
      hemiIntensity: 1.75,
      skyZenithHex: "#1E66AD",
      skyMidHex: "#559FD4",
      skyHorizonHex: "#CFE4EF",
      sunHaloHex: "#FFE8B3",
      sunCoronaHex: "#FFBE6E",
    },
    golden: {
      id: "golden" as const,
      label: "אור שקיעה",
      sunElevationDeg: 10.5,
      sunAzimuthDeg: 22.0,
      turbidity: 3.1,
      rayleigh: 1.85,
      mieCoefficient: 0.0019,
      mieDirectionalG: 0.81,
      exposure: 1.04,
      sunLightColor: "#FFDBA6",
      sunLightIntensity: 2.45,
      skyFillColor: "#C8DEF0",
      sandBounceColor: "#E3C497",
      hemiIntensity: 1.65,
      skyZenithHex: "#1E5288",
      skyMidHex: "#6994BC",
      skyHorizonHex: "#EBD5B7",
      sunHaloHex: "#FFC87A",
      sunCoronaHex: "#F49042",
    },
  },

  /**
   * D & E. CAMERA, MOTION & BIKE RIG LIMITS
   */
  camera: {
    desktopFov: 29,
    mobilePortraitFov: 34,
    near: 0.1,
    far: 520,
    minHeightAboveSand: 0.38,
    maxCutoutAzimuthRad: THREE.MathUtils.degToRad(18),
    entranceDurationSec: 2.0,
    presetTransitionSec: 1.35,
    idleAutoOrbitDelaySec: 6.0,
    idleAutoOrbitSpeedRad: 0.24,
    moodTransitionSec: 1.5,
  },
} as const;
