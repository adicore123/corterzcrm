import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { toWebglTextureUrl } from "@/components/catalog/catalog-utils";
import { shorelineCommonGlsl } from "@/shaders/shoreline.glsl";

export interface ProductModelConfig {
  mode: "3d" | "photo";
  model3dUrl?: string;
  imageUrl?: string;
  isMobile: boolean;
  sunDirection: THREE.Vector3;
  centerStage?: boolean;
  onStatusChange?: (status: "loading" | "ready" | "error") => void;
  onFootprintChange?: (centerXZ: THREE.Vector2, span: number) => void;
}

export interface ProductModelHandle {
  group: THREE.Group;
  updateLayout: (isMobile: boolean) => void;
  syncSunDirection: (sunDirection: THREE.Vector3) => void;
  tick: (timeSec: number, cameraPos?: THREE.Vector3) => void;
  dispose: () => void;
}

function evalCoastalHeightJS(x: number, z: number): number {
  const shoreZ = -1.45
    + 0.38 * Math.sin(x * 0.11 + 0.4)
    + 0.19 * Math.sin(x * 0.27 - 1.1)
    + 0.08 * Math.cos(x * 0.61 + 2.0);
  const d = z - shoreZ;
  if (d < 0) return -5.4 * (1.0 - Math.exp(d * 0.16)) + 0.055 * d;
  const duneUndulation = Math.sin(x * 0.22 + 0.8) * Math.cos(z * 0.31 - 0.4) * 0.028 * Math.min(1, Math.max(0, d / 2.5));
  return 0.31 * (1.0 - Math.exp(-d * 0.68)) + duneUndulation;
}

const cutoutProductVertex = /* glsl */ `
uniform sampler2D uMap;
uniform float uHasAlpha;

varying vec2 vUv;
varying vec3 vWorldPos;

float sampleAlpha(vec2 uv) {
  vec4 s = texture2D(uMap, clamp(uv, 0.001, 0.999));
  if (uHasAlpha > 0.5) return s.a;
  float lum = dot(s.rgb, vec3(0.299, 0.587, 0.114));
  return 1.0 - smoothstep(0.84, 0.96, lum);
}

void main() {
  vUv = uv;
  float aC = sampleAlpha(uv);
  float aN = sampleAlpha(uv + vec2(0.0, 0.025));
  float aS = sampleAlpha(uv - vec2(0.0, 0.025));
  float aE = sampleAlpha(uv + vec2(0.025, 0.0));
  float aW = sampleAlpha(uv - vec2(0.025, 0.0));
  float thickness = clamp((aC + aN + aS + aE + aW) * 0.2, 0.0, 1.0);

  vec3 displaced = position + vec3(0.0, 0.0, thickness * 0.064);
  vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
  vWorldPos = worldPos.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

/**
 * Calibrated Linear-to-sRGB Volumetric Relief Fragment Shader:
 * - Properly encodes Linear -> ToneMapped -> sRGB via Three.js chunks so dark tires, frame & fork
 *   are NEVER gamma-crushed to black
 * - Adds front-quarter fill light + warm sand bounce to reveal tire treads, fork stanchions & frame details
 * - Subtle tire contact grounding at the sand line
 */
const cutoutProductFragment = /* glsl */ `
uniform sampler2D uMap;
uniform vec2 uTexel;
uniform float uHasAlpha;
uniform vec3 uSunDir;
uniform vec3 uCameraPos;

varying vec2 vUv;
varying vec3 vWorldPos;

float luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

float studioBackdropAlpha(vec4 s, vec2 uv) {
  if (uHasAlpha > 0.5) return s.a;
  float maxC = max(s.r, max(s.g, s.b));
  float minC = min(s.r, min(s.g, s.b));
  float sat = (maxC - minC) / max(maxC, 0.001);
  float lum = luma(s.rgb);
  float edgeDist = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
  // Threshold calibrated for linear RGB texture values (~0.80 linear ≈ 0.90 sRGB)
  float paperWhite = smoothstep(0.76, 0.95, lum) * (1.0 - smoothstep(0.02, 0.14, sat));
  float borderBoost = 1.0 - smoothstep(0.0, 0.12, edgeDist);
  return s.a * (1.0 - clamp(paperWhite * (0.86 + 0.14 * borderBoost), 0.0, 1.0));
}

void main() {
  vec4 center = texture2D(uMap, vUv);
  float alpha = studioBackdropAlpha(center, vUv);
  if (alpha < 0.03) discard;

  vec4 sN = texture2D(uMap, vUv + vec2(0.0, uTexel.y * 1.6));
  vec4 sS = texture2D(uMap, vUv - vec2(0.0, uTexel.y * 1.6));
  vec4 sE = texture2D(uMap, vUv + vec2(uTexel.x * 1.6, 0.0));
  vec4 sW = texture2D(uMap, vUv - vec2(uTexel.x * 1.6, 0.0));

  float aN = studioBackdropAlpha(sN, vUv);
  float aS = studioBackdropAlpha(sS, vUv);
  float aE = studioBackdropAlpha(sE, vUv);
  float aW = studioBackdropAlpha(sW, vUv);
  float smoothAlpha = clamp(alpha * 0.58 + (aN + aS + aE + aW) * 0.105, 0.0, 1.0);

  // Reconstruct subtle 3D tube/tire normal
  float bevelX = (aW - aE) * 0.55 + (luma(sW.rgb) - luma(sE.rgb)) * 0.35;
  float bevelY = (aS - aN) * 0.55 + (luma(sS.rgb) - luma(sN.rgb)) * 0.35;
  vec3 N = normalize(vec3(bevelX * 1.15, bevelY * 1.15, 1.0));

  vec3 L = normalize(uSunDir);
  vec3 V = normalize(uCameraPos - vWorldPos);
  vec3 H = normalize(L + V);

  // Front-quarter fill light ensures camera-facing tires, fork & dark frame are clearly sculpted
  vec3 fillDir = normalize(vec3(0.45, 0.35, 0.82));
  float frontFill = max(0.0, dot(N, fillDir));
  float sunKey = max(0.0, dot(N, L));
  float skyTop = clamp(0.5 + 0.5 * N.y, 0.0, 1.0);
  float sandBounceMask = smoothstep(0.44, 0.02, vUv.y) * clamp(0.5 - 0.5 * N.y, 0.25, 1.0);

  // Gentle shadow lift in linear space targeting dark rubber tires, black frame & fork tubes
  float baseLum = luma(center.rgb);
  float darkLiftMask = 1.0 - smoothstep(0.015, 0.22, baseLum);
  vec3 liftedBase = center.rgb + vec3(0.022, 0.024, 0.027) * darkLiftMask * (0.65 + 0.35 * frontFill);

  vec3 gradedColor = liftedBase * (0.96 + 0.11 * sunKey + 0.09 * frontFill);

  // Subtle warm sun rim on sunward edges
  float sunRim = clamp((smoothAlpha - aW) * 0.45 + (smoothAlpha - aN) * 0.32, 0.0, 1.0);
  gradedColor += vec3(0.08, 0.065, 0.042) * sunRim;

  // Soft Mediterranean sky top fill
  gradedColor += vec3(0.014, 0.022, 0.032) * skyTop * (0.35 + 0.65 * darkLiftMask);

  // Warm sand bounce on lower tires, crank & lower fork
  gradedColor = mix(
    gradedColor,
    gradedColor * vec3(1.04, 1.00, 0.92) + vec3(0.024, 0.019, 0.011),
    sandBounceMask * 0.42
  );

  // Controlled clearcoat & alloy highlight
  float clearcoatSpec = pow(max(0.0, dot(N, H)), 44.0) * 0.055 * smoothstep(0.06, 0.55, baseLum);
  gradedColor += vec3(1.0, 0.96, 0.88) * clearcoatSpec;

  // Subtle tire-sand contact occlusion right at the bottom 3% contact patch
  float tireGroundAO = smoothstep(0.0, 0.034, vUv.y);
  gradedColor *= mix(0.76, 1.0, tireGroundAO);

  gl_FragColor = vec4(gradedColor, smoothAlpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const wetSandReflectionFragment = /* glsl */ `
uniform sampler2D uMap;
uniform float uHasAlpha;
uniform float uTime;

varying vec2 vUv;

void main() {
  if (vUv.y > 0.40) discard;
  float ripple = sin(vUv.y * 36.0 + uTime * 1.8) * 0.003 * vUv.y;
  vec2 sampleUv = clamp(vec2(vUv.x + ripple, vUv.y), 0.001, 0.999);
  vec4 s = texture2D(uMap, sampleUv);
  float a = uHasAlpha > 0.5 ? s.a : (1.0 - smoothstep(0.78, 0.95, dot(s.rgb, vec3(0.2126, 0.7152, 0.0722))));
  if (a < 0.05) discard;

  float fade = exp(-vUv.y * 7.2) * (1.0 - smoothstep(0.0, 0.40, vUv.y));
  vec3 tinted = mix(s.rgb * 0.65, vec3(0.32, 0.25, 0.17), 0.48);
  // Very subtle grounding reflection so dry sand stays clean and natural
  gl_FragColor = vec4(tinted, a * fade * 0.09);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const shadowProjectionVertex = /* glsl */ `
uniform vec2 uPhotoSize;
uniform vec3 uSunDir;

varying vec2 vUv;

${shorelineCommonGlsl}

void main() {
  vUv = uv;
  float heightOnPlane = max(0.0, uv.y - 0.04) * uPhotoSize.y;
  float localX = (uv.x - 0.5) * uPhotoSize.x;

  vec4 rootWorld = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vec3 sun = normalize(uSunDir);
  // Bounded projection length so mid-high sun creates a tight, grounded cast shadow
  float cotElev = clamp(1.0 / max(sun.y, 0.30), 1.0, 2.4);

  vec2 projectedXZ = rootWorld.xz + vec2(
    localX - sun.x * heightOnPlane * cotElev * 0.42,
    -sun.z * heightOnPlane * cotElev * 0.38
  );
  float sandY = coastalTerrainHeight(projectedXZ) + 0.008;
  gl_Position = projectionMatrix * viewMatrix * vec4(projectedXZ.x, sandY, projectedXZ.y, 1.0);
}
`;

const shadowProjectionFragment = /* glsl */ `
uniform sampler2D uMap;
uniform float uHasAlpha;
varying vec2 vUv;

void main() {
  vec4 s = texture2D(uMap, vUv);
  float a = uHasAlpha > 0.5 ? s.a : (1.0 - smoothstep(0.78, 0.95, dot(s.rgb, vec3(0.2126, 0.7152, 0.0722))));
  if (a < 0.08) discard;
  float distanceSoftness = 1.0 - smoothstep(0.0, 0.88, vUv.y) * 0.68;
  // Natural soft warm-cool coastal cast shadow (never muddy black)
  gl_FragColor = vec4(vec3(0.11, 0.13, 0.16), a * 0.30 * distanceSoftness);
}
`;

export function createProductModel(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  config: ProductModelConfig,
): ProductModelHandle {
  const group = new THREE.Group();
  scene.add(group);

  let disposed = false;
  let glbObject: THREE.Group | null = null;
  let photoMesh: THREE.Mesh | null = null;
  let shadowMesh: THREE.Mesh | null = null;
  let reflectionMesh: THREE.Mesh | null = null;
  let loadedTexture: THREE.Texture | null = null;
  let draco: DRACOLoader | null = null;
  let ktx2: KTX2Loader | null = null;

  const targetAnchor = (isMobile: boolean) => {
    const x = config.centerStage || isMobile ? 0.0 : -0.92;
    const z = isMobile ? 1.72 : 1.82;
    const y = evalCoastalHeightJS(x, z);
    return new THREE.Vector3(x, y, z);
  };

  const applyAnchor = (isMobile: boolean, span = 1.82) => {
    const pos = targetAnchor(isMobile);
    group.position.copy(pos);
    config.onFootprintChange?.(new THREE.Vector2(pos.x, pos.z), span);
  };

  applyAnchor(config.isMobile, 1.82);

  if (config.mode === "3d" && config.model3dUrl) {
    config.onStatusChange?.("loading");
    draco = new DRACOLoader().setDecoderPath("/3d/decoders/draco/");
    ktx2 = new KTX2Loader().setTranscoderPath("/3d/decoders/basis/");
    ktx2.detectSupport(renderer);
    const loader = new GLTFLoader().setDRACOLoader(draco).setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);

    loader.load(
      config.model3dUrl,
      (gltf) => {
        if (disposed) return;
        glbObject = gltf.scene;
        const bounds = new THREE.Box3().setFromObject(glbObject);
        if (bounds.isEmpty()) {
          config.onStatusChange?.("error");
          return;
        }
        const size = bounds.getSize(new THREE.Vector3());
        const center = bounds.getCenter(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z, 0.01);
        const targetSpan = config.isMobile ? 1.42 : 1.66;
        const scale = targetSpan / maxDim;

        glbObject.scale.setScalar(scale);
        glbObject.position.set(
          -center.x * scale,
          (-bounds.min.y) * scale - 0.014,
          -center.z * scale,
        );
        glbObject.rotation.y = -0.34;
        glbObject.traverse((node) => {
          if (node instanceof THREE.Mesh) {
            node.castShadow = true;
            node.receiveShadow = true;
            // Ensure dark PBR materials receive rich environmental reflection
            const mats = Array.isArray(node.material) ? node.material : [node.material];
            for (const m of mats) {
              if (m instanceof THREE.MeshStandardMaterial) {
                m.envMapIntensity = Math.max(m.envMapIntensity || 1, 1.25);
              }
            }
          }
        });
        group.add(glbObject);
        applyAnchor(config.isMobile, targetSpan);
        config.onStatusChange?.("ready");
      },
      undefined,
      () => {
        if (!disposed) config.onStatusChange?.("error");
      },
    );
  } else if (config.imageUrl) {
    config.onStatusChange?.("loading");
    const resolvedSrc = toWebglTextureUrl(config.imageUrl);
    const hasCutoutAlpha = resolvedSrc.includes("/catalog/exhibits/")
      || resolvedSrc.includes("/catalog/variants/")
      || resolvedSrc.toLowerCase().endsWith(".png");

    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (disposed) return;
      const tex = new THREE.Texture(img);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      tex.needsUpdate = true;
      loadedTexture = tex;

      const w = img.naturalWidth || img.width || 4;
      const h = img.naturalHeight || img.height || 3;
      const aspect = Math.max(0.65, Math.min(2.1, w / h));
      const baseHeight = config.isMobile ? 1.44 : 1.66;
      const baseWidth = baseHeight * aspect;

      const reliefGeo = new THREE.PlaneGeometry(baseWidth, baseHeight, 48, 36);
      const photoMat = new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: tex },
          uTexel: { value: new THREE.Vector2(1 / w, 1 / h) },
          uHasAlpha: { value: hasCutoutAlpha ? 1.0 : 0.0 },
          uSunDir: { value: config.sunDirection.clone() },
          uCameraPos: { value: new THREE.Vector3(0, 1.4, 6.5) },
        },
        vertexShader: cutoutProductVertex,
        fragmentShader: cutoutProductFragment,
        transparent: true,
        side: THREE.DoubleSide,
        toneMapped: true,
      });

      photoMesh = new THREE.Mesh(reliefGeo, photoMat);
      photoMesh.position.set(0, baseHeight * 0.455, 0);
      photoMesh.renderOrder = 6;
      group.add(photoMesh);

      const shadowGeo = new THREE.PlaneGeometry(1, 1, 24, 24);
      const shadowMat = new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: tex },
          uPhotoSize: { value: new THREE.Vector2(baseWidth, baseHeight) },
          uSunDir: { value: config.sunDirection.clone() },
          uHasAlpha: { value: hasCutoutAlpha ? 1.0 : 0.0 },
        },
        vertexShader: shadowProjectionVertex,
        fragmentShader: shadowProjectionFragment,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
      shadowMesh.renderOrder = 4;
      group.add(shadowMesh);

      const reflGeo = new THREE.PlaneGeometry(baseWidth, baseHeight, 1, 1);
      const reflMat = new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: tex },
          uHasAlpha: { value: hasCutoutAlpha ? 1.0 : 0.0 },
          uTime: { value: 0 },
        },
        vertexShader: cutoutProductVertex,
        fragmentShader: wetSandReflectionFragment,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: true,
      });
      reflectionMesh = new THREE.Mesh(reflGeo, reflMat);
      reflectionMesh.scale.y = -0.32;
      reflectionMesh.position.set(0, -baseHeight * 0.14, 0.03);
      reflectionMesh.renderOrder = 5;
      group.add(reflectionMesh);

      applyAnchor(config.isMobile, baseWidth);
      config.onStatusChange?.("ready");
    };
    img.onerror = () => {
      if (!disposed) config.onStatusChange?.("error");
    };
    img.src = resolvedSrc;
  } else {
    config.onStatusChange?.("ready");
  }

  return {
    group,
    updateLayout(isMobile: boolean) {
      applyAnchor(isMobile, isMobile ? 1.48 : 1.78);
    },
    syncSunDirection(nextSunDir: THREE.Vector3) {
      if (photoMesh) {
        const mat = photoMesh.material as THREE.ShaderMaterial;
        mat.uniforms.uSunDir.value.copy(nextSunDir);
      }
      if (shadowMesh) {
        const mat = shadowMesh.material as THREE.ShaderMaterial;
        mat.uniforms.uSunDir.value.copy(nextSunDir);
      }
    },
    tick(timeSec: number, cameraPos?: THREE.Vector3) {
      if (glbObject) {
        glbObject.position.y = -0.014 + Math.sin(timeSec * 0.9) * 0.002;
      }
      if (photoMesh && cameraPos) {
        const mat = photoMesh.material as THREE.ShaderMaterial;
        mat.uniforms.uCameraPos.value.copy(cameraPos);
        const dx = cameraPos.x - group.position.x;
        const dz = Math.max(1.0, cameraPos.z - group.position.z);
        const camAzimuth = Math.atan2(dx, dz);
        photoMesh.rotation.y = THREE.MathUtils.clamp(camAzimuth * 0.48, -0.18, 0.18);
      }
      if (reflectionMesh) {
        const mat = reflectionMesh.material as THREE.ShaderMaterial;
        mat.uniforms.uTime.value = timeSec;
      }
    },
    dispose() {
      disposed = true;
      scene.remove(group);
      if (glbObject) {
        glbObject.traverse((node) => {
          if (node instanceof THREE.Mesh) {
            node.geometry.dispose();
            for (const mat of Array.isArray(node.material) ? node.material : [node.material]) {
              mat.dispose();
            }
          }
        });
      }
      if (photoMesh) {
        photoMesh.geometry.dispose();
        (photoMesh.material as THREE.Material).dispose();
      }
      if (shadowMesh) {
        shadowMesh.geometry.dispose();
        (shadowMesh.material as THREE.Material).dispose();
      }
      if (reflectionMesh) {
        reflectionMesh.geometry.dispose();
        (reflectionMesh.material as THREE.Material).dispose();
      }
      loadedTexture?.dispose();
      draco?.dispose();
      ktx2?.dispose();
    },
  };
}
