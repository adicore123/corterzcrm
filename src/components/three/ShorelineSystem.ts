import * as THREE from "three";
import { shorelineCommonGlsl } from "@/shaders/shoreline.glsl";
import { foamGlsl } from "@/shaders/foam.glsl";

export interface ShorelineSystemHandle {
  mesh: THREE.Mesh;
  uniforms: {
    uTime: { value: number };
    uQuality: { value: number };
    uSunDir: { value: THREE.Vector3 };
  };
  dispose: () => void;
}

const shorelineRibbonVertex = /* glsl */ `
uniform float uTime;
varying vec3 vWorldPos;
varying float vShoreD;

${shorelineCommonGlsl}

void main() {
  vec4 worldBase = modelMatrix * vec4(position, 1.0);
  vec2 xz = worldBase.xz;
  float h = coastalTerrainHeight(xz) + 0.010;
  vWorldPos = vec3(xz.x, h, xz.y);
  vShoreD = signedShoreDistance(xz);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorldPos, 1.0);
}
`;

const shorelineRibbonFragment = /* glsl */ `
uniform float uTime;
uniform float uQuality;
uniform vec3 uSunDir;

varying vec3 vWorldPos;
varying float vShoreD;

${shorelineCommonGlsl}
${foamGlsl}

void main() {
  float surge = swashSurgeOffset(vWorldPos.x, uTime);
  float prevSurge = swashSurgeOffset(vWorldPos.x, uTime - 0.38);
  // 0 when incoming surge pushes up the sand, 1 when wave retreats and foam breaks apart
  float receding = smoothstep(0.05, -0.09, surge - prevSurge);

  // Thin crisp leading foam edge
  float frontDist = vShoreD - (surge * 0.74 - 0.10);
  float leadBand = exp(-pow(frontDist / mix(0.18, 0.13, receding), 2.0)) * mix(0.86, 0.44, receding);

  // Delicate trailing bubble lace left behind as the wave pulls back
  float trailBand = exp(-pow((vShoreD - (surge * 0.30 - 0.42)) / 0.28, 2.0)) * mix(0.45, 0.62, receding);

  int oct = uQuality >= 1.0 ? 4 : 3;
  float scale = mix(1.45, 2.05, receding);
  float foam = organicFoamWeb(vWorldPos.xz * scale, uTime * 0.78, max(leadBand, trailBand), oct);
  // Extra organic breakup when retreating
  float breakup = smoothstep(0.32, 0.72, valueNoise(vWorldPos.xz * 4.8 - vec2(0.0, uTime * 0.25)));
  foam *= mix(1.0, breakup, receding * 0.65);

  if (foam < 0.02) discard;

  float sunLit = clamp(uSunDir.y * 1.4 + 0.62, 0.68, 1.0);
  vec3 foamCol = vec3(0.97, 0.97, 0.95) * sunLit;
  gl_FragColor = vec4(foamCol, foam * 0.78);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/**
 * Dedicated shoreline swash & thin receding lacy foam system bridging OceanSurface and SandTerrain.
 */
export function createShorelineSystem(
  scene: THREE.Scene,
  sunDirection: THREE.Vector3,
  shaderQuality: number,
): ShorelineSystemHandle {
  const uniforms = {
    uTime: { value: 0 },
    uQuality: { value: shaderQuality },
    uSunDir: { value: sunDirection.clone() },
  };

  const geometry = new THREE.PlaneGeometry(110, 7.5, 140, 28);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, 0, -1.1);

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: shorelineRibbonVertex,
    fragmentShader: shorelineRibbonFragment,
    transparent: true,
    depthWrite: false,
    toneMapped: true,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 3;
  scene.add(mesh);

  return {
    mesh,
    uniforms,
    dispose() {
      scene.remove(mesh);
      geometry.dispose();
      material.dispose();
    },
  };
}
