import * as THREE from "three";
import { osmRoadSpline } from "./osmRoadSpline";
import {
  pbrAlloyMetal,
  pbrCarPaint,
  pbrChrome,
  pbrEmissiveTaillight,
  pbrGlass,
  pbrRubber,
  pbrStucco,
} from "./pbrMaterials";
import { markForBloom } from "./selectiveBloom";
import { markAsAutoForeground } from "./backgroundMotionBlur";
import {
  createGroundLightPoolMaterial,
  createVolumetricBeamMaterial,
} from "./volumetricLights";
import { createTyreSmokeSystem } from "./tyreSmokeSystem";
import {
  createBarrelVaultCanopyGeometry,
  createBeveledProfileGeometry,
  createCurvedCanopyGeometry,
  createRealWheel,
  createWheelArchFlareGeometry,
} from "./highPolyVehicleMeshes";

/**
 * Living Indian Road Traffic System with Realistic PBR Vehicles & Dynamic Headlights
 * Features:
 * - 1 Authentic Bajaj RE-style Green/Yellow Auto-Rickshaw (clearcoat enamel + canvas roof + chrome trim)
 * - 1 Modern Pearl-White Compact Cab (clearcoat metallic paint + tinted glass + alloy wheels + mirrors)
 * - Dynamic night headlight beams projecting forward onto the road
 * - Exact navigation along the curved OpenStreetMap road network via OsmRoadSpline
 */

export interface AutoMotionState {
  speedRatio: number; // 0 (cruising slow) -> 1 (fast sprint)
  position: THREE.Vector3;
  forward: THREE.Vector3;
  group: THREE.Group;
}

export interface RoadTrafficSystem {
  group: THREE.Group;
  update: (delta: number) => void;
  setNightMode: (isDark: boolean) => void;
  setWeatherMode: (isRaining: boolean) => void;
  getAutoMotionState: () => AutoMotionState;
  dispose: () => void;
}

interface TrafficMaterialSet {
  rubber: THREE.Material;
  rim: THREE.Material;
  chrome: THREE.Material;
  glass: THREE.Material;
  yellowPaint: THREE.Material;
  greenPaint: THREE.Material;
  whiteCarPaint: THREE.Material;
  canvasTop: THREE.Material;
  darkTrim: THREE.Material;
  headlight: THREE.Material;
  taillight: THREE.Material;
}

let cachedTrafficMats: TrafficMaterialSet | null = null;

function getTrafficMaterials(): TrafficMaterialSet {
  if (cachedTrafficMats) return cachedTrafficMats;
  cachedTrafficMats = {
    rubber: pbrRubber(),
    rim: pbrAlloyMetal(0xd4d4d8, 0.16),
    chrome: pbrChrome(0xf8fafc, { roughness: 0.025, envMapIntensity: 2.35 }),
    glass: pbrGlass(0x0f172a, { opacity: 0.92, roughness: 0.03, metalness: 0.25 }),
    yellowPaint: pbrCarPaint(0xeab308, { metalness: 0.48, roughness: 0.14, clearcoat: 1.0, clearcoatRoughness: 0.02 }),
    greenPaint: pbrCarPaint(0x15803d, { metalness: 0.52, roughness: 0.14, clearcoat: 1.0, clearcoatRoughness: 0.02 }),
    whiteCarPaint: pbrCarPaint(0xf8fafc, { metalness: 0.62, roughness: 0.12, clearcoat: 1.0, clearcoatRoughness: 0.02 }),
    canvasTop: pbrStucco(0x18181b, 2, 2, 0.88),
    darkTrim: new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.55, metalness: 0.35 }),
    headlight: pbrEmissiveTaillight(0xfef08a, { intensity: 3.1, segmented: false }),
    taillight: pbrEmissiveTaillight(0xef4444, { intensity: 3.4, segmented: true }),
  };
  return cachedTrafficMats;
}

function makeTrafficWheel(mats: TrafficMaterialSet, radius = 0.24, width = 0.14): THREE.Group {
  return createRealWheel(
    { rubber: mats.rubber, rim: mats.rim, chrome: mats.chrome },
    radius,
    width,
    { spokes: 5 }
  );
}

/**
 * High-Poly Indian Auto-Rickshaw (3-Wheeler) with Rounded Body, Curved Barrel-Vault Canopy & Real Wheels
 */
function createAutoRickshaw(
  mats: TrafficMaterialSet,
  outerBeamMat: THREE.ShaderMaterial,
  coreBeamMat: THREE.ShaderMaterial,
  poolMat: THREE.ShaderMaterial
): { group: THREE.Group; wheels: THREE.Group[] } {
  const group = new THREE.Group();
  group.name = "auto_rickshaw";
  const wheels: THREE.Group[] = [];

  // Smooth rounded green lower chassis & swept front apron
  const lowerHullGeo = createBeveledProfileGeometry(
    [
      [-1.12, 0.20],
      [0.72, 0.20],
      [1.14, 0.34],
      [1.10, 0.62],
      [0.86, 0.80],
      [0.54, 0.64],
      [0.18, 0.56],
      [-1.08, 0.58],
    ],
    1.30,
    0.10,
    5,
    20
  );
  group.add(new THREE.Mesh(lowerHullGeo, mats.greenPaint));

  // Rounded front wheel mudguard dome
  const frontFender = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
    mats.greenPaint
  );
  frontFender.scale.set(0.75, 0.85, 1.15);
  frontFender.position.set(0, 0.26, 0.86);
  group.add(frontFender);

  // Wrap-around mirror chrome front & rear bumpers
  const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.1, 0.14), mats.chrome);
  bumper.position.set(0, 0.24, 1.19);
  group.add(bumper);

  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.1, 0.12), mats.chrome);
  rearBumper.position.set(0, 0.24, -1.18);
  group.add(rearBumper);

  // Rounded yellow clearcoat passenger cabin tub
  const cabinTubGeo = createBeveledProfileGeometry(
    [
      [-1.08, 0.56],
      [0.36, 0.56],
      [0.44, 0.96],
      [0.32, 1.12],
      [-0.96, 1.12],
    ],
    1.26,
    0.09,
    4,
    18
  );
  group.add(new THREE.Mesh(cabinTubGeo, mats.yellowPaint));

  // Curved barrel-vault woven canvas canopy roof
  const curvedCanopyGeo = createBarrelVaultCanopyGeometry(1.34, 1.98, 0.21, 0.06, 20);
  const canvasTop = new THREE.Mesh(curvedCanopyGeo, mats.canvasTop);
  canvasTop.position.set(0, 1.14, 0.04);
  group.add(canvasTop);

  // Tinted physical windshield glass + pillars
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.4, 0.06), mats.glass);
  windshield.position.set(0, 0.94, 0.72);
  windshield.rotation.x = -0.25;
  group.add(windshield);

  for (const px of [-0.52, 0.52]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.48, 0.055), mats.darkTrim);
    pillar.position.set(px, 0.92, 0.72);
    pillar.rotation.x = -0.25;
    group.add(pillar);
  }

  // Front Headlight with chrome bezel
  const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 14), mats.chrome);
  bezel.rotation.x = Math.PI / 2;
  bezel.position.set(0, 0.52, 1.16);
  group.add(bezel);

  const light = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.07, 14), mats.headlight);
  light.rotation.x = Math.PI / 2;
  light.position.set(0, 0.52, 1.17);
  markForBloom(light);
  group.add(light);

  // Dual Coaxial Volumetric Headlight Beams (+Z forward through light fog)
  const beamLength = 10.2;
  const outerBeamGeo = new THREE.CylinderGeometry(0.09, 2.4, beamLength, 20, 4, true);
  outerBeamGeo.rotateX(-Math.PI / 2);
  const outerBeam = new THREE.Mesh(outerBeamGeo, outerBeamMat);
  outerBeam.position.set(0, 0.38, 1.16 + beamLength / 2);
  outerBeam.rotation.x = 0.032;
  group.add(outerBeam);

  const coreBeamGeo = new THREE.CylinderGeometry(0.06, 1.05, beamLength * 0.92, 16, 4, true);
  coreBeamGeo.rotateX(-Math.PI / 2);
  const coreBeam = new THREE.Mesh(coreBeamGeo, coreBeamMat);
  coreBeam.position.set(0, 0.38, 1.16 + (beamLength * 0.92) / 2);
  coreBeam.rotation.x = 0.032;
  group.add(coreBeam);

  const carPoolGeo = new THREE.PlaneGeometry(4.4, 7.6);
  carPoolGeo.rotateX(-Math.PI / 2);
  const carPool = new THREE.Mesh(carPoolGeo, poolMat);
  carPool.position.set(0, 0.03, 5.4);
  group.add(carPool);

  // Rear Taillights
  for (const side of [-1, 1]) {
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.04), mats.taillight);
    tail.position.set(side * 0.48, 0.45, -1.16);
    markForBloom(tail);
    group.add(tail);
  }

  // Real Multi-Spoke Wheels: 1 front, 2 rear
  const frontWheel = makeTrafficWheel(mats, 0.24, 0.14);
  frontWheel.position.set(0, 0.24, 0.85);
  group.add(frontWheel);
  wheels.push(frontWheel);

  for (const side of [-1, 1]) {
    const rearWheel = makeTrafficWheel(mats, 0.24, 0.14);
    rearWheel.position.set(side * 0.62, 0.24, -0.65);
    group.add(rearWheel);
    wheels.push(rearWheel);
  }

  return { group, wheels };
}

/**
 * High-Poly Compact Indian Sedan / Cab with Round Sculpted Body, Curved Greenhouse & Real Wheels
 */
function createCompactCar(
  mats: TrafficMaterialSet,
  outerBeamMat: THREE.ShaderMaterial,
  coreBeamMat: THREE.ShaderMaterial,
  poolMat: THREE.ShaderMaterial
): { group: THREE.Group; wheels: THREE.Group[] } {
  const group = new THREE.Group();
  group.name = "compact_car";
  const wheels: THREE.Group[] = [];

  // Dark underbody rocker trim
  const rocker = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.12, 3.52), mats.darkTrim);
  rocker.position.y = 0.2;
  group.add(rocker);

  // Smooth Rounded Beveled Lower Sedan Hull (tapered hood, arched fenders, sculpted trunk deck)
  const sedanBodyGeo = createBeveledProfileGeometry(
    [
      [-1.78, 0.24],
      [1.76, 0.24],
      [1.82, 0.42],
      [1.64, 0.56],
      [0.78, 0.68],
      [-0.86, 0.70],
      [-1.64, 0.66],
      [-1.80, 0.48],
    ],
    1.68,
    0.11,
    5,
    24
  );
  group.add(new THREE.Mesh(sedanBodyGeo, mats.whiteCarPaint));

  // Smooth Curved Glass Greenhouse Dome
  const greenhouseGeo = createBeveledProfileGeometry(
    [
      [-1.12, 0.64],
      [0.86, 0.64],
      [0.24, 1.07],
      [-0.72, 1.07],
    ],
    1.42,
    0.09,
    4,
    20
  );
  group.add(new THREE.Mesh(greenhouseGeo, mats.glass));

  // Sleek Arched Roof Cap hugging greenhouse crown
  const roofGeo = createCurvedCanopyGeometry(1.36, 1.48, 0.06, 0.055, 16, 0.0);
  const roof = new THREE.Mesh(roofGeo, mats.whiteCarPaint);
  roof.position.set(0, 1.09, -0.22);
  group.add(roof);

  // Sculpted Wheel Arch Fender Flares
  const archGeo = createWheelArchFlareGeometry(0.32, 0.2);
  for (const side of [-1, 1]) {
    for (const frontBack of [-1, 1]) {
      const arch = new THREE.Mesh(archGeo, mats.whiteCarPaint);
      arch.position.set(side * 0.80, 0.27, frontBack * 1.15);
      group.add(arch);
    }
  }

  // Sculpted Mirror Chrome Front & Rear Bumpers + Grille Surround & Window Belt Trim
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.16, 0.06), mats.darkTrim);
  grille.position.set(0, 0.38, 1.81);
  group.add(grille);

  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.11, 0.14), mats.chrome);
  frontBumper.position.set(0, 0.24, 1.83);
  group.add(frontBumper);

  const chromeTrim = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.05, 0.07), mats.chrome);
  chromeTrim.position.set(0, 0.48, 1.82);
  group.add(chromeTrim);

  // Rear Mirror Chrome Bumper & Twin Exhaust Tips
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.11, 0.14), mats.chrome);
  rearBumper.position.set(0, 0.24, -1.83);
  group.add(rearBumper);

  for (const side of [-1, 1]) {
    const beltTrim = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 2.05), mats.chrome);
    beltTrim.position.set(side * 0.85, 0.64, -0.18);
    group.add(beltTrim);

    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.14, 10), mats.chrome);
    exhaust.rotation.x = Math.PI / 2;
    exhaust.position.set(side * 0.56, 0.17, -1.88);
    group.add(exhaust);

    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.12), mats.whiteCarPaint);
    mirror.position.set(side * 0.88, 0.72, 0.48);
    group.add(mirror);
  }

  // Front Headlights (+Z forward)
  for (const side of [-1, 1]) {
    const light = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.11, 0.05), mats.headlight);
    light.position.set(side * 0.62, 0.48, 1.80);
    markForBloom(light);
    group.add(light);

    const beamLength = 10.6;
    const outerBeamGeo = new THREE.CylinderGeometry(0.09, 2.15, beamLength, 18, 4, true);
    outerBeamGeo.rotateX(-Math.PI / 2);
    const outerBeam = new THREE.Mesh(outerBeamGeo, outerBeamMat);
    outerBeam.position.set(side * 0.56, 0.36, 1.81 + beamLength / 2);
    outerBeam.rotation.x = 0.032;
    group.add(outerBeam);

    const coreBeamGeo = new THREE.CylinderGeometry(0.06, 0.95, beamLength * 0.9, 14, 4, true);
    coreBeamGeo.rotateX(-Math.PI / 2);
    const coreBeam = new THREE.Mesh(coreBeamGeo, coreBeamMat);
    coreBeam.position.set(side * 0.56, 0.36, 1.81 + (beamLength * 0.9) / 2);
    coreBeam.rotation.x = 0.032;
    group.add(coreBeam);
  }

  const carPoolGeo = new THREE.PlaneGeometry(5.2, 8.6);
  carPoolGeo.rotateX(-Math.PI / 2);
  const carPool = new THREE.Mesh(carPoolGeo, poolMat);
  carPool.position.set(0, 0.03, 6.2);
  group.add(carPool);

  // Rear Taillights (-Z rear)
  for (const side of [-1, 1]) {
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.11, 0.05), mats.taillight);
    tail.position.set(side * 0.62, 0.5, -1.80);
    markForBloom(tail);
    group.add(tail);
  }

  // 4 Real Multi-Spoke Alloy Wheels
  for (const side of [-1, 1]) {
    for (const frontBack of [-1, 1]) {
      const wheel = makeTrafficWheel(mats, 0.27, 0.16);
      wheel.position.set(side * 0.82, 0.27, frontBack * 1.15);
      group.add(wheel);
      wheels.push(wheel);
    }
  }

  return { group, wheels };
}

export function createRoadTrafficSystem(roadLength: number, roadAngle: number, initialDark = false): RoadTrafficSystem {
  const group = new THREE.Group();
  group.name = "living_road_traffic_system";

  const mats = getTrafficMaterials();
  const outerBeamMat = createVolumetricBeamMaterial(0xfef08a, 0.0, 1.45);
  const coreBeamMat = createVolumetricBeamMaterial(0xfffbeb, 0.0, 1.95);
  const poolMat = createGroundLightPoolMaterial(0xfde68a, 0.0);

  const minS = 4.0;
  const maxS = osmRoadSpline.totalLength - 4.0;
  const laneOffset = 1.25;

  const auto = createAutoRickshaw(mats, outerBeamMat, coreBeamMat, poolMat);
  markAsAutoForeground(auto.group);
  group.add(auto.group);

  const cab = createCompactCar(mats, outerBeamMat, coreBeamMat, poolMat);
  group.add(cab.group);

  const tyreSmoke = createTyreSmokeSystem(72);
  group.add(tyreSmoke.mesh);

  const autoBaseSpeed = 4.6;
  const cabSpeed = 6.8;
  let autoS = minS + 22.0;
  let cabS = maxS - 14.0;
  let currentAutoSpeed = autoBaseSpeed;
  let smokeEmitTimer = 0;
  const rearWheelLocal = new THREE.Vector3();
  const wheelWorldPos = new THREE.Vector3();
  const emitVel = new THREE.Vector3();
  const autoWorldPos = new THREE.Vector3();
  const autoForwardDir = new THREE.Vector3();

  group.rotation.y = roadAngle;

  let currentIsDark = initialDark;
  let currentIsRaining = false;

  const applyLighting = () => {
    const beamVisible = currentIsDark || currentIsRaining;
    outerBeamMat.visible = beamVisible;
    coreBeamMat.visible = beamVisible;
    poolMat.visible = beamVisible;
    tyreSmoke.setWeatherMode(currentIsRaining, currentIsDark);

    if (currentIsDark) {
      outerBeamMat.uniforms.uIntensity.value = currentIsRaining ? 0.42 : 0.32;
      coreBeamMat.uniforms.uIntensity.value = currentIsRaining ? 0.52 : 0.40;
      poolMat.uniforms.uIntensity.value = currentIsRaining ? 0.36 : 0.24;
    } else if (currentIsRaining) {
      outerBeamMat.uniforms.uIntensity.value = 0.16;
      coreBeamMat.uniforms.uIntensity.value = 0.20;
      poolMat.uniforms.uIntensity.value = 0.12;
    } else {
      outerBeamMat.uniforms.uIntensity.value = 0.0;
      coreBeamMat.uniforms.uIntensity.value = 0.0;
      poolMat.uniforms.uIntensity.value = 0.0;
    }
  };

  applyLighting();

  const setNightMode = (isDark: boolean) => {
    currentIsDark = isDark;
    applyLighting();
  };

  const setWeatherMode = (isRaining: boolean) => {
    currentIsRaining = isRaining;
    applyLighting();
  };

  let elapsed = 0;
  const update = (delta: number) => {
    elapsed += Math.min(delta, 0.1);
    outerBeamMat.uniforms.uTime.value = elapsed;
    coreBeamMat.uniforms.uTime.value = elapsed;
    poolMat.uniforms.uTime.value = elapsed;
    // Auto-rickshaw slows cleanly near ends and accelerates briskly along the open corridor (triggering motion blur)
    const rampIn = THREE.MathUtils.smoothstep(autoS, 14.0, 28.0);
    const rampOut = 1.0 - THREE.MathUtils.smoothstep(autoS, maxS - 26.0, maxS - 8.0);
    const sprintFactor = rampIn * rampOut;
    currentAutoSpeed = autoBaseSpeed + sprintFactor * 8.4; // 4.6 m/s slow -> 13.0 m/s fast sprint
    autoS += currentAutoSpeed * delta;
    if (autoS > maxS) {
      autoS = minS;
    }
    const autoPose = osmRoadSpline.getPoseAtDistance(autoS);
    auto.group.position.copy(autoPose.position).addScaledVector(autoPose.normal, -laneOffset);
    auto.group.rotation.y = autoPose.heading;

    const autoDistFade =
      Math.min(1.0, Math.max(0.0, (autoS - minS) / 10.0)) *
      Math.min(1.0, Math.max(0.0, (maxS - autoS) / 14.0));
    const autoScale = Math.max(0.001, autoDistFade);
    auto.group.scale.set(autoScale, autoScale, autoScale);

    for (const w of auto.wheels) {
      w.rotation.x -= currentAutoSpeed * delta * 4.2;
    }

    const cabSpeedFactor = THREE.MathUtils.smoothstep(cabS, 4.0, 24.0) * 0.4 + 0.6;
    const currentCabSpeed = cabSpeed * cabSpeedFactor;
    cabS -= currentCabSpeed * delta;
    if (cabS < minS) {
      cabS = maxS;
    }
    const cabPose = osmRoadSpline.getPoseAtDistance(cabS);
    cab.group.position.copy(cabPose.position).addScaledVector(cabPose.normal, laneOffset);
    cab.group.rotation.y = cabPose.heading + Math.PI;

    const cabDistFade =
      Math.min(1.0, Math.max(0.0, (cabS - minS) / 10.0)) *
      Math.min(1.0, Math.max(0.0, (maxS - cabS) / 14.0));
    const cabScale = Math.max(0.001, cabDistFade);
    cab.group.scale.set(cabScale, cabScale, cabScale);

    for (const w of cab.wheels) {
      w.rotation.x -= currentCabSpeed * delta * 3.8;
    }

    // Emit rolling rear-tyre smoke / wet road mist spray along vehicle trajectory
    smokeEmitTimer += delta;
    if (smokeEmitTimer >= 0.065) {
      smokeEmitTimer = 0;
      const sprayCount = currentIsRaining ? 2 : 1;

      if (autoScale > 0.6) {
        for (const wx of [-0.62, 0.62]) {
          rearWheelLocal.set(wx, 0.14, -0.78);
          wheelWorldPos.copy(rearWheelLocal).applyAxisAngle(THREE.Object3D.DEFAULT_UP, autoPose.heading).add(auto.group.position);
          emitVel.copy(autoPose.tangent).multiplyScalar(-1.2);
          tyreSmoke.emit(wheelWorldPos, emitVel, sprayCount, 0.16);
        }
      }

      if (cabScale > 0.6) {
        for (const wx of [-0.82, 0.82]) {
          rearWheelLocal.set(wx, 0.14, -1.25);
          wheelWorldPos.copy(rearWheelLocal).applyAxisAngle(THREE.Object3D.DEFAULT_UP, cabPose.heading + Math.PI).add(cab.group.position);
          emitVel.copy(cabPose.tangent).multiplyScalar(1.4);
          tyreSmoke.emit(wheelWorldPos, emitVel, sprayCount, 0.2);
        }
      }
    }

    tyreSmoke.update(delta);
  };

  const getAutoMotionState = (): AutoMotionState => {
    auto.group.updateMatrixWorld(true);
    auto.group.getWorldPosition(autoWorldPos);
    auto.group.getWorldDirection(autoForwardDir);
    const speedRatio = THREE.MathUtils.clamp((currentAutoSpeed - 8.2) / 4.8, 0, 1);
    return {
      speedRatio,
      position: autoWorldPos,
      forward: autoForwardDir,
      group: auto.group,
    };
  };

  const dispose = () => {
    tyreSmoke.dispose();
    outerBeamMat.dispose();
    coreBeamMat.dispose();
    poolMat.dispose();
    group.clear();
  };

  return { group, update, setNightMode, setWeatherMode, getAutoMotionState, dispose };
}
