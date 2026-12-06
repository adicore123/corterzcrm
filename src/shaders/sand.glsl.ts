import { shorelineCommonGlsl } from "./shoreline.glsl";
import { foamGlsl } from "./foam.glsl";

/**
 * Calibrated Mediterranean Sand Terrain Shaders:
 * - Warm sunlit beige dry sand with fine mineral texture and gentle wind ripples
 * - Darker wet sand with restrained sheen (no mirror washout)
 * - Accurate, tight contact shadows directly beneath rear & front tires (wide + close-up)
 */
export const sandVertexShader = /* glsl */ `
uniform vec2 uProductXZ;
uniform float uProductSpan;

varying vec3 vWorldPos;
varying vec3 vTerrainNormal;
varying float vTireDepression;

${shorelineCommonGlsl}

float computeTireTrackRelief(vec2 xz, out float trackMaskOut) {
  vec2 rel = xz - uProductXZ;
  float halfWheelbase = uProductSpan * 0.31;

  // Tire contact sink (1.4 cm) & gentle displaced sand rim directly beneath rear & front tires
  float dRear = length(vec2((rel.x + halfWheelbase) * 1.6, rel.y * 3.8));
  float dFront = length(vec2((rel.x - halfWheelbase) * 1.6, rel.y * 3.8));
  float wheelSink = (exp(-dRear * dRear * 10.5) + exp(-dFront * dFront * 10.5)) * 0.014;
  float wheelRim = (exp(-pow(dRear - 0.32, 2.0) * 34.0) + exp(-pow(dFront - 0.32, 2.0) * 34.0)) * 0.006;

  // Subtle rolling tire trail leading from the beach edge to the bike
  float trailProgress = clamp((uProductXZ.x + halfWheelbase - xz.x) / 6.5, 0.0, 1.0);
  float inTrailX = smoothstep(uProductXZ.x + halfWheelbase + 0.10, uProductXZ.x + halfWheelbase - 0.14, xz.x)
    * (1.0 - smoothstep(4.8, 7.2, uProductXZ.x - xz.x));

  float curveY1 = uProductXZ.y - 0.04 * sin(trailProgress * 3.14159) + 0.12 * trailProgress * trailProgress;
  float curveY2 = curveY1 + 0.055 * sin(trailProgress * 4.2);

  float dist1 = abs(xz.y - curveY1);
  float dist2 = abs(xz.y - curveY2);

  float groove1 = exp(-pow(dist1 / 0.046, 2.0)) * inTrailX;
  float groove2 = exp(-pow(dist2 / 0.044, 2.0)) * inTrailX * 0.82;
  float rim1 = exp(-pow((dist1 - 0.066) / 0.028, 2.0)) * inTrailX;
  float rim2 = exp(-pow((dist2 - 0.064) / 0.028, 2.0)) * inTrailX * 0.82;

  float trailGroove = max(groove1, groove2);
  float trailRim = max(rim1, rim2);

  trackMaskOut = clamp(trailGroove + (wheelSink / 0.014), 0.0, 1.0);
  return -wheelSink + wheelRim - trailGroove * 0.010 + trailRim * 0.004;
}

float sandSurfaceHeight(vec2 xz, out float trackMask) {
  float h = coastalTerrainHeight(xz);
  return h + computeTireTrackRelief(xz, trackMask);
}

void main() {
  vec4 worldBase = modelMatrix * vec4(position, 1.0);
  vec2 xz = worldBase.xz;
  float trackMask = 0.0;
  float dummy = 0.0;
  float h = sandSurfaceHeight(xz, trackMask);

  float eps = 0.045;
  float hx = sandSurfaceHeight(xz + vec2(eps, 0.0), dummy);
  float hz = sandSurfaceHeight(xz + vec2(0.0, eps), dummy);
  vTerrainNormal = normalize(vec3(h - hx, eps, h - hz));
  vTireDepression = trackMask;

  vec3 displaced = vec3(xz.x, h, xz.y);
  vWorldPos = displaced;
  gl_Position = projectionMatrix * viewMatrix * vec4(displaced, 1.0);
}
`;

export const sandFragmentShader = /* glsl */ `
uniform float uTime;
uniform float uQuality;
uniform vec3 uSunDir;
uniform vec3 uCameraPos;
uniform vec2 uProductXZ;
uniform float uProductSpan;

uniform vec3 uDrySandColor;
uniform vec3 uDryCrestColor;
uniform vec3 uWetSandColor;
uniform vec3 uWetSaturatedColor;
uniform vec3 uSkyZenith;
uniform vec3 uSkyMid;
uniform vec3 uSkyHorizon;

varying vec3 vWorldPos;
varying vec3 vTerrainNormal;
varying float vTireDepression;

${shorelineCommonGlsl}
${foamGlsl}

vec3 sampleSandSky(vec3 dir, vec3 sunDir) {
  float elev = clamp(dir.y, 0.0, 1.0);
  vec3 sky = mix(uSkyHorizon, uSkyMid, smoothstep(0.0, 0.25, elev));
  sky = mix(sky, uSkyZenith, smoothstep(0.22, 0.78, elev));
  float sunCos = max(dot(dir, sunDir), 0.0);
  sky += vec3(0.92, 0.72, 0.46) * pow(sunCos, 24.0) * 0.22;
  sky += vec3(1.15, 0.90, 0.62) * pow(sunCos, 160.0) * 0.45;
  return sky;
}

float computeTireTreadPattern(vec2 xz) {
  vec2 rel = xz - uProductXZ;
  float halfWheelbase = uProductSpan * 0.31;
  float inTrailX = smoothstep(uProductXZ.x + halfWheelbase + 0.10, uProductXZ.x + halfWheelbase - 0.12, xz.x)
    * (1.0 - smoothstep(4.8, 7.2, uProductXZ.x - xz.x));
  if (inTrailX <= 0.001) return 0.0;

  float trailProgress = clamp((uProductXZ.x + halfWheelbase - xz.x) / 6.5, 0.0, 1.0);
  float curveY1 = uProductXZ.y - 0.04 * sin(trailProgress * 3.14159) + 0.12 * trailProgress * trailProgress;
  float curveY2 = curveY1 + 0.055 * sin(trailProgress * 4.2);

  float dy1 = xz.y - curveY1;
  float dy2 = xz.y - curveY2;
  float g1 = exp(-pow(abs(dy1) / 0.040, 2.4));
  float g2 = exp(-pow(abs(dy2) / 0.038, 2.4)) * 0.82;

  float lug1 = smoothstep(-0.2, 0.45, sin(xz.x * 86.0 + abs(dy1) * 52.0));
  float lug2 = smoothstep(-0.2, 0.45, sin(xz.x * 86.0 + abs(dy2) * 52.0 + 1.4));
  return clamp(max(g1 * lug1, g2 * lug2) * inTrailX, 0.0, 1.0);
}

void main() {
  vec2 xz = vWorldPos.xz;
  float shoreDist = signedShoreDistance(xz);
  float wetReach = swashWetnessReach(xz.x, uTime);

  vec2 macroWarp = vec2(
    fbmFoam(xz * 0.38, 2) - 0.5,
    fbmFoam(xz * 0.41 + 11.7, 2) - 0.5
  ) * 0.42;

  float edgeNoise = (fbmFoam((xz + macroWarp) * 1.4, 2) - 0.5) * 0.24;
  float wetness = 1.0 - smoothstep(wetReach - 0.45, wetReach + 0.54, shoreDist + edgeNoise);
  wetness = clamp(wetness, 0.0, 1.0);
  float waterFilm = smoothstep(0.36, 0.92, wetness);

  // Subtle wind-formed sand ripples
  vec2 warpedXZ = xz + macroWarp * 0.52;
  float ripplePhase = warpedXZ.x * 4.2 + warpedXZ.y * 14.2 + sin(warpedXZ.x * 1.6 + warpedXZ.y * 0.85) * 2.0;
  float windRipple = sin(ripplePhase) * 0.5 + 0.5;
  float windRippleDx = cos(ripplePhase) * 4.2;
  float windRippleDz = cos(ripplePhase) * 14.2;

  // Fine mineral sand grain
  mat2 rotStoc = mat2(0.819, -0.573, 0.573, 0.819);
  float grainFine = valueNoise(xz * 48.0) * 0.6 + valueNoise((rotStoc * xz) * 78.0) * 0.4;
  float grainMicro = valueNoise(xz * 130.0);
  float grainMed = fbmFoam((xz + macroWarp) * 5.8, uQuality >= 1.0 ? 3 : 2);

  float treadBlocks = computeTireTreadPattern(xz);

  float rippleFactor = (1.0 - wetness * 0.82) * (1.0 - clamp(vTireDepression, 0.0, 1.0) * 0.72);
  vec3 N = normalize(vTerrainNormal + vec3(
    ((grainFine - 0.5) * 0.068 + (grainMicro - 0.5) * 0.035 - windRippleDx * 0.0036) * rippleFactor + (treadBlocks - 0.5) * 0.07 * vTireDepression,
    0.0,
    ((grainMed - 0.5) * 0.045 - windRippleDz * 0.0038) * rippleFactor
  ));

  vec3 L = normalize(uSunDir);
  vec3 viewVec = uCameraPos - vWorldPos;
  float dist = length(viewVec);
  vec3 V = viewVec / max(dist, 0.001);

  // Warm Mediterranean beige dry sand (#EBD7B2) transitioning cleanly to darker wet sand (#B6976A)
  vec3 dryAlbedo = mix(uDrySandColor, uDryCrestColor, windRipple * 0.42)
    * (0.95 + 0.08 * grainMed + 0.04 * grainFine);
  vec3 wetAlbedo = mix(uWetSandColor, uWetSaturatedColor, waterFilm)
    * (0.95 + 0.08 * grainMed);
  vec3 albedo = mix(dryAlbedo, wetAlbedo, wetness);

  // Subtle darkening in compacted tire tracks
  float trackCompaction = clamp(vTireDepression * 0.08 + treadBlocks * 0.07, 0.0, 0.14);
  albedo *= (1.0 - trackCompaction);

  // Subtle shells & pebbles along the tide line
  float tideBand = exp(-pow((shoreDist - (wetReach + 0.18)) / 0.34, 2.0));
  float shellCell = hash21(floor(xz * 36.0));
  float shellMask = smoothstep(0.95, 0.993, shellCell) * tideBand;
  float pebbleMask = smoothstep(0.945, 0.988, hash21(floor(xz * 24.0 + 7.1))) * tideBand;
  albedo = mix(albedo, vec3(0.92, 0.89, 0.82), shellMask * 0.72);
  albedo = mix(albedo, vec3(0.42, 0.38, 0.33), pebbleMask * 0.46);

  // Warm, bright Mediterranean coastal illumination (never dark or muddy in shadow)
  float wrappedNdotL = clamp((dot(N, L) + 0.32) / 1.32, 0.0, 1.0);
  vec3 sunRadiance = vec3(1.06, 0.97, 0.84);
  vec3 skyAmbient = vec3(0.46, 0.49, 0.51);
  vec3 diffuse = albedo * (sunRadiance * wrappedNdotL * 0.82 + skyAmbient * 0.62);

  // Restrained wet-sand sheen (wet sand catches sky softly without mirror glare)
  float NdotV = max(dot(N, V), 0.04);
  float wetFresnel = (0.02 + 0.98 * pow(1.0 - NdotV, 5.0)) * smoothstep(0.18, 0.88, wetness);
  vec3 R = reflect(-V, N);
  R.y = abs(R.y) * 0.85 + 0.04;
  vec3 wetSkyRefl = sampleSandSky(normalize(R), L);

  vec3 H = normalize(L + V);
  float specPower = mix(18.0, 140.0, waterFilm);
  float spec = pow(max(dot(N, H), 0.0), specPower) * mix(0.015, 0.36, wetness);

  // Delicate quartz glints on sunlit dry sand
  float sparkA = uQuality >= 1.0
    ? smoothstep(0.970, 0.997, hash21(floor(xz * 96.0))) * (1.0 - wetness * 0.90) * wrappedNdotL * 0.24
    : 0.0;
  float sparkB = uQuality >= 1.8
    ? smoothstep(0.980, 0.999, hash21(floor(xz * 176.0 + 19.3))) * (1.0 - wetness) * wrappedNdotL * 0.30
    : 0.0;

  vec3 color = mix(diffuse, wetSkyRefl, wetFresnel * 0.26)
    + vec3(1.14, 0.96, 0.74) * (spec + sparkA + sparkB);

  // Delicate dissolving foam lace left on freshly wetted sand
  float residualZone = exp(-pow((shoreDist - wetReach * 0.48) / 0.30, 2.0)) * wetness * 0.44;
  float residualFoam = organicFoamWeb(xz * 1.45, uTime * 0.30, residualZone, 3);
  color = mix(color, vec3(0.95, 0.95, 0.93), residualFoam * 0.56);

  // Accurate Contact Shadow directly beneath rear & front tires + soft grounded penumbra
  // Holds up crisply in both wide beach view and close-up inspection
  vec2 rel = xz - uProductXZ;
  float halfWheelbase = uProductSpan * 0.31;

  // Tight dark contact patches right where rubber meets sand
  float tireCoreRear = exp(-pow((rel.x + halfWheelbase) / 0.22, 2.0) - pow(rel.y / 0.075, 2.0));
  float tireCoreFront = exp(-pow((rel.x - halfWheelbase) / 0.22, 2.0) - pow(rel.y / 0.075, 2.0));

  // Soft outer penumbra around each wheel
  float tireSoftRear = exp(-pow((rel.x + halfWheelbase) / 0.36, 2.0) - pow(rel.y / 0.145, 2.0));
  float tireSoftFront = exp(-pow((rel.x - halfWheelbase) / 0.36, 2.0) - pow(rel.y / 0.145, 2.0));

  // Subtle elongated frame shadow connecting the two wheelbases
  float chassisAO = exp(-pow(rel.x / (uProductSpan * 0.42), 2.0) - pow(rel.y / 0.19, 2.0));

  float contactShadow = clamp(
    (tireCoreRear + tireCoreFront) * 0.56 +
    (tireSoftRear + tireSoftFront) * 0.22 +
    chassisAO * 0.15,
    0.0,
    0.72
  );
  // Natural warm-neutral sand shadow (avoid harsh dark blue-black smear)
  vec3 shadowTint = mix(vec3(1.0), vec3(0.32, 0.30, 0.29), contactShadow);
  color *= shadowTint;

  // Subtle aerial perspective far down the shoreline
  float haze = 1.0 - exp(-max(0.0, dist - 42.0) * 0.011);
  color = mix(color, sampleSandSky(normalize(vec3(V.x, 0.025, V.z)), L), clamp(haze, 0.0, 0.42));

  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
