import * as THREE from "three";
import type { CoastalLightingMode } from "./AtmosphericSky";
import { SCENE_CONFIG } from "./scene.config";

export interface SunLightingHandle {
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  fillLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  syncSunDirection: (sunDirection: THREE.Vector3, mode: CoastalLightingMode) => void;
  dispose: () => void;
}

/**
 * Balanced Mediterranean sun + front-quarter fill lighting.
 * Softens harsh glare and lifts shadows on dark tires, frame tubes, and fork.
 */
export function createSunLighting(
  scene: THREE.Scene,
  sunDirection: THREE.Vector3,
): SunLightingHandle {
  const day = SCENE_CONFIG.moods.daylight;

  const sunLight = new THREE.DirectionalLight(day.sunLightColor, day.sunLightIntensity);
  sunLight.position.copy(sunDirection).multiplyScalar(28);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.02;
  Object.assign(sunLight.shadow.camera, {
    left: -5.5,
    right: 5.5,
    top: 5.5,
    bottom: -5.5,
    near: 1,
    far: 55,
  });
  sunLight.shadow.camera.updateProjectionMatrix();

  // Bright sky-to-warm-sand hemisphere fill
  const hemiLight = new THREE.HemisphereLight(day.skyFillColor, day.sandBounceColor, day.hemiIntensity);

  // Dedicated front-quarter studio-grade fill from the beach/camera side to illuminate tires, frame & fork
  const fillLight = new THREE.DirectionalLight(0xfff5e6, 1.48);
  fillLight.position.set(5.5, 4.8, 9.2);

  // Subtle cool sea rim light to separate dark frame edges from the horizon
  const rimLight = new THREE.DirectionalLight(0x98d8ec, 0.72);
  rimLight.position.set(-7.5, 4.2, -9.5);

  scene.add(sunLight, hemiLight, fillLight, rimLight);

  return {
    sunLight,
    hemiLight,
    fillLight,
    rimLight,
    syncSunDirection(nextSunDir: THREE.Vector3, mode: CoastalLightingMode) {
      sunLight.position.copy(nextSunDir).multiplyScalar(28);
      const cfg = SCENE_CONFIG.moods[mode];
      sunLight.color.set(cfg.sunLightColor);
      sunLight.intensity = cfg.sunLightIntensity;
      hemiLight.color.set(cfg.skyFillColor);
      hemiLight.groundColor.set(cfg.sandBounceColor);
      hemiLight.intensity = cfg.hemiIntensity;
      fillLight.color.setHex(mode === "golden" ? 0xffe8c8 : 0xfff5e6);
      fillLight.intensity = mode === "golden" ? 1.42 : 1.48;
      rimLight.color.setHex(mode === "golden" ? 0xffcfa0 : 0x98d8ec);
    },
    dispose() {
      scene.remove(sunLight, hemiLight, fillLight, rimLight);
      sunLight.dispose();
      hemiLight.dispose();
      fillLight.dispose();
      rimLight.dispose();
    },
  };
}
