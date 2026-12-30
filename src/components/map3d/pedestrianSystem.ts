import * as THREE from "three";
import { osmRoadSpline } from "./osmRoadSpline";

/**
 * GPU-Instanced Living Pedestrian & Citizen Simulation System
 *
 * Renders a lively crowd of 18 articulated Indian shoppers and pedestrians strolling
 * along the curved sidewalks in only 9 GPU `InstancedMesh` draw calls total, with
 * zero per-frame object allocations and realistic trigonometric walk cycles.
 */

export interface PedestrianSystem {
  group: THREE.Group;
  update: (delta: number) => void;
  dispose: () => void;
}

interface PedestrianAgent {
  s: number;
  isLeft: boolean;
  lateralOffset: number;
  scale: number;
  speed: number;
  direction: 1 | -1;
  phase: number;
  minS: number;
  maxS: number;
  isWindowShopping: boolean;
  shopTimer: number;
}

// Authentic Indian high-street clothing & skin tone palettes
const CLOTHING_COLORS = [
  { top: 0x2563eb, bottom: 0xd97706, skin: 0xc68642, hair: 0x18181b }, // Blue kurta, beige pyjama
  { top: 0xe11d48, bottom: 0x0f172a, skin: 0xe0ac69, hair: 0x18181b }, // Crimson kurta, dark jeans
  { top: 0x059669, bottom: 0xf8fafc, skin: 0x8d5524, hair: 0x18181b }, // Emerald kurta, white pyjama
  { top: 0xf59e0b, bottom: 0x334155, skin: 0xf1c27d, hair: 0x18181b }, // Mustard shirt, slate
  { top: 0x7c3aed, bottom: 0xfef08a, skin: 0xc68642, hair: 0x18181b }, // Purple & gold
  { top: 0x0284c7, bottom: 0x1e293b, skin: 0xe0ac69, hair: 0x18181b }, // Sky blue, denim
  { top: 0xea580c, bottom: 0x475569, skin: 0x8d5524, hair: 0x18181b }, // Saffron shirt, charcoal trousers
  { top: 0xdb2777, bottom: 0xfef3c7, skin: 0xc68642, hair: 0x1c1917 }, // Magenta kurti, cream
  { top: 0x0d9488, bottom: 0x1e293b, skin: 0xe0ac69, hair: 0x18181b }, // Teal shirt, navy pants
];

export function createPedestrianSystem(
  streetLength: number = 89.35,
  sidewalkOffset: number = 3.8,
  startZ: number = 18.0
): PedestrianSystem {
  const group = new THREE.Group();
  group.name = "gpu_instanced_pedestrian_system";

  const minS = Math.max(16.0, startZ);
  const maxS = Math.min(Math.max(streetLength, osmRoadSpline.totalLength) - 10.0, osmRoadSpline.totalLength - 8.0);
  const pedestrianCount = 18;
  const curbTopY = 0.125; // Sidewalk surface top height

  // Build pivot-centered geometries so each limb swings cleanly from hip/shoulder in 1 matrix multiply
  const cap = (r: number, l: number) => new THREE.CapsuleGeometry(r, l, 2, 6);

  const waistGeo = new THREE.CylinderGeometry(0.14, 0.16, 0.18, 8);
  waistGeo.translate(0, 0.06, 0);

  const torsoGeo = cap(0.16, 0.24);
  torsoGeo.translate(0, 0.31, 0);

  const headGeo = new THREE.IcosahedronGeometry(0.175, 1);

  const hairGeo = new THREE.SphereGeometry(0.186, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55);
  hairGeo.rotateX(-0.25);
  hairGeo.translate(0, 0.02, -0.015);

  // Arm pivot at shoulder (0, 0, 0): upper sleeve + skin forearm
  const armUpperGeo = cap(0.048, 0.17);
  armUpperGeo.translate(0, -0.11, 0);

  const armForeGeo = cap(0.04, 0.16);
  armForeGeo.translate(0, -0.31, 0);

  // Leg pivot at hip (0, 0, 0): trouser leg + shoe
  const legGeo = cap(0.072, 0.42);
  legGeo.translate(0, -0.29, 0);

  const shoeGeo = new THREE.BoxGeometry(0.135, 0.08, 0.23);
  shoeGeo.translate(0, -0.58, 0.04);

  const shadowGeo = new THREE.CircleGeometry(0.36, 12);
  shadowGeo.rotateX(-Math.PI / 2);

  const geometries: THREE.BufferGeometry[] = [
    waistGeo,
    torsoGeo,
    headGeo,
    hairGeo,
    armUpperGeo,
    armForeGeo,
    legGeo,
    shoeGeo,
    shadowGeo,
  ];

  const citizenMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0.04,
  });

  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x090d16,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
  });

  const materials: THREE.Material[] = [citizenMat, shadowMat];

  const makeInst = (geo: THREE.BufferGeometry, mat: THREE.Material, count: number) => {
    const inst = new THREE.InstancedMesh(geo, mat, count);
    inst.frustumCulled = false; // Required for MapLibre custom Mercator projection
    group.add(inst);
    return inst;
  };

  // 9 GPU InstancedMesh batches for all 18 citizens
  const waistInst = makeInst(waistGeo, citizenMat, pedestrianCount);
  const torsoInst = makeInst(torsoGeo, citizenMat, pedestrianCount);
  const headInst = makeInst(headGeo, citizenMat, pedestrianCount);
  const hairInst = makeInst(hairGeo, citizenMat, pedestrianCount);
  const armUpperInst = makeInst(armUpperGeo, citizenMat, pedestrianCount * 2);
  const armForeInst = makeInst(armForeGeo, citizenMat, pedestrianCount * 2);
  const legInst = makeInst(legGeo, citizenMat, pedestrianCount * 2);
  const shoeInst = makeInst(shoeGeo, citizenMat, pedestrianCount * 2);
  const shadowInst = makeInst(shadowGeo, shadowMat, pedestrianCount);

  const instancedMeshes = [
    waistInst,
    torsoInst,
    headInst,
    hairInst,
    armUpperInst,
    armForeInst,
    legInst,
    shoeInst,
    shadowInst,
  ];

  const agents: PedestrianAgent[] = [];
  const tmpColor = new THREE.Color();
  const shoeColor = new THREE.Color(0x18181b);

  // Center pedestrian walking lane safely on sidewalk pavers (sidewalk spans 3.2m..4.45m)
  const baseLaneOffset = Math.max(3.65, Math.min(4.05, sidewalkOffset));

  for (let i = 0; i < pedestrianCount; i++) {
    const palette = CLOTHING_COLORS[i % CLOTHING_COLORS.length];
    const isLeft = i % 2 === 0;
    const lateralJitter = ((i * 37) % 10 - 5) * 0.045; // Deterministic even spread across sidewalk width
    const offset = baseLaneOffset + lateralJitter;

    const segment = (maxS - minS) / pedestrianCount;
    const s = minS + i * segment + (segment * 0.25 + ((i * 19) % 10) * 0.04 * segment);
    const direction: 1 | -1 = i % 3 === 0 ? -1 : 1;
    const speed = 1.15 + ((i * 17) % 10) * 0.055; // Varied natural Indian street stroll
    const scale = 0.92 + ((i * 13) % 7) * 0.025;

    // Assign per-instance garment & skin colors once
    waistInst.setColorAt(i, tmpColor.setHex(palette.bottom));
    torsoInst.setColorAt(i, tmpColor.setHex(palette.top));
    headInst.setColorAt(i, tmpColor.setHex(palette.skin));
    hairInst.setColorAt(i, tmpColor.setHex(palette.hair));

    for (const armIdx of [i * 2, i * 2 + 1]) {
      armUpperInst.setColorAt(armIdx, tmpColor.setHex(palette.top));
      armForeInst.setColorAt(armIdx, tmpColor.setHex(palette.skin));
      legInst.setColorAt(armIdx, tmpColor.setHex(palette.bottom));
      shoeInst.setColorAt(armIdx, shoeColor);
    }

    agents.push({
      s: Math.min(maxS, Math.max(minS, s)),
      isLeft,
      lateralOffset: offset,
      scale,
      speed,
      direction,
      phase: (i * 1.37) % (Math.PI * 2),
      minS,
      maxS,
      isWindowShopping: false,
      shopTimer: 0,
    });
  }

  for (const inst of instancedMeshes) {
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  }

  // Reusable scratch math objects for zero-GC animation ticks
  const rootPos = new THREE.Vector3();
  const rootQuat = new THREE.Quaternion();
  const rootScale = new THREE.Vector3();
  const rootMat = new THREE.Matrix4();
  const hipMat = new THREE.Matrix4();
  const localMat = new THREE.Matrix4();
  const worldMat = new THREE.Matrix4();
  const localPos = new THREE.Vector3();
  const localQuat = new THREE.Quaternion();
  const localScale = new THREE.Vector3(1, 1, 1);
  const localEuler = new THREE.Euler();
  const yAxis = new THREE.Vector3(0, 1, 0);

  const syncMatrices = (delta: number, advance: boolean) => {
    const clampedDelta = Math.min(delta, 0.1);

    for (let i = 0; i < agents.length; i++) {
      const p = agents[i];

      if (advance) {
        if (p.isWindowShopping) {
          p.shopTimer -= clampedDelta;
          if (p.shopTimer <= 0) {
            p.isWindowShopping = false;
          }
        } else {
          // Occasional natural browse pause near stalls / storefronts
          if (Math.random() < 0.0018) {
            p.isWindowShopping = true;
            p.shopTimer = 2.5 + Math.random() * 3.5;
          } else {
            p.s += p.speed * p.direction * clampedDelta;
            p.phase += p.speed * 3.6 * clampedDelta;

            if (p.direction === 1 && p.s > p.maxS) p.s = p.minS;
            else if (p.direction === -1 && p.s < p.minS) p.s = p.maxS;
          }
        }
      }

      const pose = osmRoadSpline.getPoseAtDistance(p.s);
      const lateral = p.isLeft ? -p.lateralOffset : p.lateralOffset;
      rootPos.copy(pose.position).addScaledVector(pose.normal, lateral);

      const walkHeading = p.direction === 1 ? pose.heading : pose.heading + Math.PI;
      const facingYaw = p.isWindowShopping
        ? (p.isLeft ? pose.heading - Math.PI / 2 : pose.heading + Math.PI / 2)
        : walkHeading;

      // Ground contact shadow flush on sidewalk top
      rootQuat.setFromAxisAngle(yAxis, facingYaw);
      rootScale.set(p.scale, p.scale, p.scale);
      rootPos.y = curbTopY + 0.008;
      rootMat.compose(rootPos, rootQuat, rootScale);
      shadowInst.setMatrixAt(i, rootMat);

      // Root character transform
      const sVal = p.isWindowShopping ? 0 : Math.sin(p.phase);
      const bob = p.isWindowShopping ? 0 : Math.abs(Math.cos(p.phase)) * 0.04;
      rootPos.y = curbTopY;
      rootMat.compose(rootPos, rootQuat, rootScale);

      // Hips center transform
      localPos.set(0, 0.65 + bob, 0);
      localQuat.identity();
      localMat.compose(localPos, localQuat, localScale);
      hipMat.multiplyMatrices(rootMat, localMat);

      // Waist & Torso share hip/body frame
      waistInst.setMatrixAt(i, hipMat);
      torsoInst.setMatrixAt(i, hipMat);

      // Head & Hair (subtle look around / window-shopper nod)
      localPos.set(0, 0.72, 0);
      localEuler.set(0, Math.sin(p.phase * 0.5) * 0.12, 0);
      localQuat.setFromEuler(localEuler);
      localMat.compose(localPos, localQuat, localScale);
      worldMat.multiplyMatrices(hipMat, localMat);
      headInst.setMatrixAt(i, worldMat);
      hairInst.setMatrixAt(i, worldMat);

      // Left & Right Arms (swing opposite legs)
      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        const side = sideIdx === 0 ? -1 : 1;
        const swingAngle = side === -1 ? sVal * 0.45 : -sVal * 0.45;
        localPos.set(side * 0.215, 0.5, 0);
        localEuler.set(swingAngle, 0, side * 0.08);
        localQuat.setFromEuler(localEuler);
        localMat.compose(localPos, localQuat, localScale);
        worldMat.multiplyMatrices(hipMat, localMat);

        const instIdx = i * 2 + sideIdx;
        armUpperInst.setMatrixAt(instIdx, worldMat);
        armForeInst.setMatrixAt(instIdx, worldMat);
      }

      // Left & Right Legs + Shoes
      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        const side = sideIdx === 0 ? -1 : 1;
        const legSwing = side === -1 ? -sVal * 0.55 : sVal * 0.55;
        localPos.set(side * 0.085, 0.0, 0);
        localEuler.set(legSwing, 0, 0);
        localQuat.setFromEuler(localEuler);
        localMat.compose(localPos, localQuat, localScale);
        worldMat.multiplyMatrices(hipMat, localMat);

        const instIdx = i * 2 + sideIdx;
        legInst.setMatrixAt(instIdx, worldMat);
        shoeInst.setMatrixAt(instIdx, worldMat);
      }
    }

    for (const inst of instancedMeshes) {
      inst.instanceMatrix.needsUpdate = true;
    }
  };

  // Populate initial transforms before first render frame
  syncMatrices(0, false);

  const update = (delta: number) => {
    syncMatrices(delta, true);
  };

  const dispose = () => {
    for (const inst of instancedMeshes) inst.dispose();
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    group.clear();
  };

  return { group, update, dispose };
}
