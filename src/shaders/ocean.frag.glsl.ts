import { shorelineCommonGlsl } from "./shoreline.glsl";
import { foamGlsl } from "./foam.glsl";

/**
 * Physically Calibrated Mediterranean Ocean Fragment Shader.
 * - Crystal-clear shallow water revealing warm sandy seabed & subtle caustics near shore
 * - Smooth Beer-Lambert progression: clear shallows -> natural turquoise -> deep Mediterranean blue
 * - Controlled angle-dependent Fresnel so grazing angles retain rich blue instead of silver washout
 * - Bounded specular sun shimmer & thin lacy receding shoreline foam
 */
export const oceanFragmentShader = /* glsl */ `
uniform float uTime;
uniform float uQuality;
uniform vec3 uSunDir;
uniform vec3 uCameraPos;

uniform vec3 uWaterlineColor;
uniform vec3 uShallowNearColor;
uniform vec3 uShallowFarColor;
uniform vec3 uMidColor;
uniform vec3 uDeepNearColor;
uniform vec3 uDeepFarColor;
uniform vec3 uCrestSssColor;
uniform vec3 uSubmergedSandColor;
uniform vec3 uSkyZenith;
uniform vec3 uSkyMid;
uniform vec3 uSkyHorizon;

varying vec3 vWorldPos;
varying vec3 vMacroNormal;
varying float vWaterDepth;
varying float vCrestFactor;
varying float vSwashEdge;

${shorelineCommonGlsl}
${foamGlsl}

// Multi-scale counter-scrolling normal ripples with domain warping (zero tiling)
vec3 computeDualScrollingNormal(vec2 xz, vec3 macroN, float depthMask, float quality) {
  float eps = 0.045;
  int oct = quality >= 1.8 ? 4 : (quality >= 0.9 ? 3 : 2);

  vec2 warp = vec2(
    valueNoise(xz * 0.36 + vec2(0.0, uTime * 0.05)),
    valueNoise(xz * 0.31 - vec2(uTime * 0.04, 0.0))
  ) * 0.34;

  // Map 1: medium shoreward swell ripples
  vec2 uv1 = (xz + warp) * 2.25 + vec2(uTime * 0.20, uTime * 0.34);
  // Map 2: fine cross-breeze capillary ripples at 37 deg rotation
  mat2 rot = mat2(0.7986, -0.6018, 0.6018, 0.7986);
  vec2 uv2 = (rot * (xz - warp)) * 5.90 + vec2(-uTime * 0.28, uTime * 0.24);
  // Map 3: micro breeze facets
  vec2 uv3 = (xz * 11.5) + vec2(uTime * 0.42, uTime * 0.31);

  float h0 = fbmFoam(uv1, oct) * 0.56 + fbmFoam(uv2, max(2, oct - 1)) * 0.32 + valueNoise(uv3) * 0.12;
  float hx = fbmFoam(uv1 + vec2(eps, 0.0), oct) * 0.56 + fbmFoam(uv2 + vec2(eps * 1.7, 0.0), max(2, oct - 1)) * 0.32 + valueNoise(uv3 + vec2(eps * 2.4, 0.0)) * 0.12;
  float hz = fbmFoam(uv1 + vec2(0.0, eps), oct) * 0.56 + fbmFoam(uv2 + vec2(0.0, eps * 1.7), max(2, oct - 1)) * 0.32 + valueNoise(uv3 + vec2(0.0, eps * 2.4)) * 0.12;

  float rippleStrength = mix(0.02, 0.125, depthMask);
  vec3 detail = normalize(vec3((h0 - hx) * rippleStrength / eps, 1.0, (h0 - hz) * rippleStrength / eps));
  return normalize(vec3(macroN.x + detail.x, macroN.y * detail.y, macroN.z + detail.z));
}

// Animated sunlight caustics projected onto the shallow sandy seabed
float computeProjectedCaustics(vec2 refractedXZ, float time) {
  mat2 rotA = mat2(0.866, -0.5, 0.5, 0.866);
  mat2 rotB = mat2(0.5, 0.866, -0.866, 0.5);
  vec2 p1 = (rotA * refractedXZ) * 3.1 + vec2(time * 0.30, -time * 0.24);
  vec2 p2 = (rotB * refractedXZ) * 4.3 + vec2(-time * 0.26, time * 0.34);
  vec2 p3 = refractedXZ * 2.0 + vec2(time * 0.16, time * 0.20);

  float c1 = 1.0 - abs(valueNoise(p1) * 2.0 - 1.0);
  float c2 = 1.0 - abs(valueNoise(p2) * 2.0 - 1.0);
  float c3 = 1.0 - abs(valueNoise(p3) * 2.0 - 1.0);
  float lattice = pow(clamp(c1 * c2 * 0.7 + c2 * c3 * 0.3, 0.0, 1.0), 2.2);
  return smoothstep(0.20, 0.80, lattice);
}

// Balanced Mediterranean sky reflection without white-out horizon glare
vec3 sampleSkyColor(vec3 dir, vec3 sunDir) {
  float elev = clamp(dir.y, 0.0, 1.0);
  vec3 sky = mix(uSkyHorizon, uSkyMid, smoothstep(0.0, 0.20, elev));
  sky = mix(sky, uSkyZenith, smoothstep(0.16, 0.68, elev));

  float sunCos = max(dot(dir, sunDir), 0.0);
  sky += vec3(0.85, 0.64, 0.38) * pow(sunCos, 18.0) * 0.18;
  sky += vec3(1.15, 0.92, 0.64) * pow(sunCos, 180.0) * 0.55;
  return sky;
}

void main() {
  if (vWaterDepth <= 0.0015) discard;

  float depth = max(vWaterDepth, 0.0);
  // Feather thin waterline smoothly into wet sand
  float shoreAlpha = smoothstep(0.0015, 0.085, depth);

  vec3 viewVec = uCameraPos - vWorldPos;
  float dist = length(viewVec);
  vec3 V = viewVec / max(dist, 0.001);
  vec3 L = normalize(uSunDir);

  float depthRippleMask = smoothstep(0.03, 0.85, depth) * (1.0 - smoothstep(32.0, 125.0, dist) * 0.55);
  vec3 N = computeDualScrollingNormal(vWorldPos.xz, normalize(vMacroNormal), depthRippleMask, uQuality);

  // Calibrated Schlick Fresnel:
  // Keeps shallow water transparent (sand shows through) and caps grazing reflection so deep blue reads cleanly
  float NdotV = max(dot(N, V), 0.04);
  float rawFresnel = 0.02 + 0.98 * pow(1.0 - NdotV, 5.0);
  float shallowTrans = smoothstep(0.08, 0.72, depth);
  float fresnel = clamp(rawFresnel * 0.48 * shallowTrans, 0.015, 0.46);

  vec3 R = reflect(-V, N);
  R.y = abs(R.y) * 0.88 + 0.04;
  vec3 skyReflection = sampleSkyColor(normalize(R), L);

  // Refracted warm sandy seabed visible through shallow transparent water + sunlight caustics
  vec2 refractedXZ = vWorldPos.xz + N.xz * clamp(depth * 0.34, 0.02, 0.40);
  float sandMicroGrain = valueNoise(refractedXZ * 18.0) * 0.10 + 0.95;
  float sandRipples = sin(refractedXZ.x * 4.5 + refractedXZ.y * 14.0) * 0.035;
  vec3 seabedSand = uSubmergedSandColor * (sandMicroGrain + sandRipples) * 0.96;

  float causticStrength = smoothstep(0.02, 0.18, depth) * exp(-depth * 1.15);
  float caustics = computeProjectedCaustics(refractedXZ, uTime);
  seabedSand += vec3(0.36, 0.33, 0.20) * caustics * causticStrength;

  // Depth-zone Mediterranean water color progression:
  // 0.0–0.25m: clear over sand (#D2F2EC tint)
  // 0.25–1.6m: natural turquoise (#3EC4BE -> #1EA3B2)
  // 1.6–4.8m: Mediterranean cyan-blue (#127EA3)
  // >4.8m: deep rich marine blue (#0B5683 -> #07395E)
  vec3 waterVolume = uWaterlineColor;
  waterVolume = mix(waterVolume, uShallowNearColor, smoothstep(0.08, 0.42, depth));
  waterVolume = mix(waterVolume, uShallowFarColor, smoothstep(0.38, 1.55, depth));
  waterVolume = mix(waterVolume, uMidColor, smoothstep(1.35, 3.40, depth));
  waterVolume = mix(waterVolume, uDeepNearColor, smoothstep(3.10, 5.40, depth));
  waterVolume = mix(waterVolume, uDeepFarColor, smoothstep(5.00, 9.20, depth));

  // Beer-Lambert transmittance: sand remains clearly visible through shallow near-shore water
  float absorption = 1.0 - exp(-depth * 0.92);
  vec3 transmitted = mix(seabedSand, waterVolume, absorption);

  // Subtle turquoise wave-crest subsurface scattering (SSS)
  float backLight = pow(max(0.0, dot(V, -L + N * 0.48)), 3.2);
  float crestThickness = clamp(vCrestFactor * 1.45 + (1.0 - absorption) * 0.22, 0.0, 1.0);
  vec3 sss = uCrestSssColor * backLight * crestThickness * 0.36;

  vec3 color = mix(transmitted + sss, skyReflection, fresnel);

  // Bounded solar glint path: localized sparkles without silvery ocean glare
  vec3 H = normalize(L + V);
  float NdotH = max(dot(N, H), 0.0);
  float sunSheen = pow(NdotH, 92.0) * 0.14;
  float tightGlitter = pow(NdotH, 300.0) * 0.62;
  float pinGlint = pow(NdotH, 960.0) * 1.85;

  float facetNoise = valueNoise(vWorldPos.xz * 28.0 + vec2(uTime * 1.5, -uTime * 1.2));
  float microSparkle = smoothstep(0.78, 0.96, facetNoise) * pow(NdotH, 145.0) * 1.15;

  color += vec3(1.22, 1.02, 0.74) * (sunSheen + tightGlitter + pinGlint + microSparkle) * smoothstep(0.06, 0.30, depth);

  // Thin shoreline foam that breaks into fine lacy webbing as the swash recedes
  float prevSwash = swashSurgeOffset(vWorldPos.x, uTime - 0.35);
  float receding = smoothstep(0.06, -0.09, vSwashEdge - prevSwash);
  int foamOctaves = uQuality >= 1.8 ? 4 : 3;
  float surfBore = exp(-pow((depth - 0.11) / 0.10, 2.0)) * mix(0.72, 0.36, receding);
  float swashLip = smoothstep(0.085, 0.006, depth) * mix(0.82, 0.42, receding);
  float crestWhitecap = smoothstep(0.32, 0.60, vCrestFactor) * 0.36;

  float foamDensity = clamp(max(surfBore, swashLip) + crestWhitecap, 0.0, 1.0);
  float foamMask = organicFoamWeb(vWorldPos.xz * mix(1.0, 1.35, receding), uTime, foamDensity, foamOctaves);
  foamMask *= mix(1.0, 0.72, receding);

  float sunN = clamp(dot(N, L) * 0.7 + 0.45, 0.45, 1.0);
  vec3 foamColor = mix(vec3(0.76, 0.83, 0.86), vec3(0.98, 0.97, 0.95), sunN);
  color = mix(color, foamColor, foamMask * 0.84);

  // Soft distant horizon blend (starts far offshore so deep blue stays rich and legible)
  float haze = 1.0 - exp(-max(0.0, dist - 44.0) * 0.011);
  vec3 horizonHaze = sampleSkyColor(normalize(vec3(V.x, 0.02, V.z)), L);
  color = mix(color, horizonHaze, clamp(haze, 0.0, 0.46));

  float finalAlpha = clamp(max(shoreAlpha, foamMask * 0.90), 0.0, 1.0);
  gl_FragColor = vec4(color, finalAlpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
