import * as THREE from "three";
import { osmRoadSpline } from "./osmRoadSpline";
import { createCurvedCanopyGeometry } from "./highPolyVehicleMeshes";
import { pbrAlloyMetal, pbrStucco, pbrWood } from "./pbrMaterials";
import { markForBloom } from "./selectiveBloom";

/**
 * GPU-Instanced Bazaar Street Props (Festive String Lights & Roadside Indian Stalls)
 *
 * Renders hundreds of overhead catenary string-light bulbs, wire chords, sockets,
 * night glow halos, and 10 multi-part roadside Indian stalls along `osmRoadSpline`
 * using batched `THREE.InstancedMesh` draw calls (~11 draw calls total).
 */

export interface BazaarInstancedProps {
  group: THREE.Group;
  setNightMode: (isDark: boolean) => void;
  setWeatherMode: (isRaining: boolean) => void;
  update: (delta: number) => void;
  dispose: () => void;
}

interface BulbTransform {
  matrix: THREE.Matrix4;
  baseScale: number;
  phase: number;
}

export function createBazaarInstancedProps(initialDark = false): BazaarInstancedProps {
  const group = new THREE.Group();
  group.name = "gpu_instanced_bazaar_props";

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const instancedMeshes: THREE.InstancedMesh[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const makeInst = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    count: number,
    opts: { castShadow?: boolean; receiveShadow?: boolean } = {}
  ): THREE.InstancedMesh => {
    const inst = new THREE.InstancedMesh(geo, mat, count);
    inst.frustumCulled = false; // Required for MapLibre custom Mercator projection
    inst.castShadow = Boolean(opts.castShadow);
    inst.receiveShadow = Boolean(opts.receiveShadow);
    instancedMeshes.push(inst);
    return inst;
  };

  // Scratch math objects (used during build & animation with zero GC)
  const dummyObj = new THREE.Object3D();
  const upVec = new THREE.Vector3(0, 1, 0);
  const segDir = new THREE.Vector3();
  const segMid = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpPos = new THREE.Vector3();
  const tmpScale = new THREE.Vector3();
  const tmpColor = new THREE.Color();

  // ───────────────────────────────────────────────────────────────────────────
  // 1. GPU-INSTANCED ROADSIDE INDIAN BAZAAR STALLS (10 stalls -> 7 draw calls)
  // ───────────────────────────────────────────────────────────────────────────
  // Staggered along both sidewalk verges (±5.25m), cleanly outside the 4.45m curb/sidewalk
  // and spaced between street trees ([16, 30, 46, 62, 78, 96] & [22, 37, 53, 69, 86, 105])
  const rawStallDefs: Array<{ s: number; side: -1 | 1; kind: number }> = [
    { s: 23.0, side: -1, kind: 0 }, // Chai Tapri
    { s: 29.0, side: 1, kind: 1 },  // Marigold & Garland Stall
    { s: 38.0, side: -1, kind: 2 }, // Fresh Fruit Cart
    { s: 45.0, side: 1, kind: 3 },  // Street Chaat Counter
    { s: 54.0, side: -1, kind: 4 }, // Cold Drink & Kulfi Kiosk
    { s: 61.0, side: 1, kind: 0 },
    { s: 70.0, side: -1, kind: 1 },
    { s: 77.0, side: 1, kind: 2 },
    { s: 87.0, side: -1, kind: 3 },
    { s: 95.0, side: 1, kind: 4 },
  ];
  const stallDefs = rawStallDefs.filter((d) => d.s < osmRoadSpline.totalLength - 12);

  const stallCount = stallDefs.length;

  const counterPalettes = [
    0x0f766e, // Vintage tea-stall teal
    0xb45309, // Rich Burma teak wood
    0x9a3412, // Terracotta brick red
    0x1e3a8a, // Deep bazaar indigo
    0x854d0e, // Warm mustard ochre
  ];
  const canopyPalettes = [
    0xea580c, // Saffron marigold tarp
    0xdc2626, // Crimson festival canopy
    0x059669, // Emerald market awning
    0xd97706, // Turmeric gold tarp
    0x0284c7, // Vibrant bazaar blue
  ];
  const trimPalettes = [0xfef3c7, 0xfde047, 0xf8fafc, 0xfdba74, 0xe0f2fe];
  const cratePalettes = [
    0xf59e0b, // Mango / Marigold crate
    0xef4444, // Tomato / Rose basket
    0x22c55e, // Fresh greens / lime
    0xcbd5e1, // Steel tea kettle / urn
    0xd97706, // Brass samovar / jar
  ];

  // Geometries
  const counterGeo = trackGeo(new THREE.BoxGeometry(2.65, 1.05, 1.35));
  const postGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.04, 2.38, 8));
  const canopyGeo = trackGeo(createCurvedCanopyGeometry(2.96, 1.94, 0.24, 0.055, 18, 0.14));
  const valanceGeo = trackGeo(new THREE.BoxGeometry(2.95, 0.20, 0.06));
  const crateGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.34, 0.42));
  const stallBulbGeo = trackGeo(new THREE.SphereGeometry(0.11, 8, 6));
  const stallShadowGeo = trackGeo(new THREE.PlaneGeometry(3.3, 2.2));
  stallShadowGeo.rotateX(-Math.PI / 2);

  // Materials (white base albedo so instanceColor provides exact rich variety)
  const counterMat = trackMat(pbrWood(0xffffff, 2, 2));
  counterMat.roughness = 0.78;
  const postMat = trackMat(pbrAlloyMetal(0x475569, 0.42));
  const canopyMat = trackMat(pbrStucco(0xffffff, 2, 1, 0.74));
  const valanceMat = trackMat(pbrStucco(0xffffff, 2, 1, 0.7));
  const crateMat = trackMat(pbrStucco(0xffffff, 1, 1, 0.62));
  const stallBulbMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: new THREE.Color(0xfbbf24),
      emissiveIntensity: initialDark ? 2.6 : 0.25,
      roughness: 0.25,
    })
  );
  const stallShadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x020617,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    })
  );

  const counterInst = makeInst(counterGeo, counterMat, stallCount, { castShadow: true, receiveShadow: true });
  const postsInst = makeInst(postGeo, postMat, stallCount * 4, { castShadow: true });
  const canopyInst = makeInst(canopyGeo, canopyMat, stallCount, { castShadow: true });
  const valanceInst = makeInst(valanceGeo, valanceMat, stallCount);
  const cratesInst = makeInst(crateGeo, crateMat, stallCount * 4);
  const stallBulbInst = makeInst(stallBulbGeo, stallBulbMat, stallCount);
  markForBloom(stallBulbInst);
  const stallShadowInst = makeInst(stallShadowGeo, stallShadowMat, stallCount);

  const stallPivot = new THREE.Object3D();
  const childHelper = new THREE.Object3D();
  const combinedMat = new THREE.Matrix4();

  // Record front-eave endpoints for optional stall-front festoon strands
  const stallFrontStrands: Array<{ a: THREE.Vector3; b: THREE.Vector3; bulbs: number; sag: number }> = [];

  for (let i = 0; i < stallCount; i++) {
    const def = stallDefs[i];
    const pose = osmRoadSpline.getPoseAtDistance(def.s);
    const lateral = def.side * 5.25;
    const stallPos = pose.position.clone().addScaledVector(pose.normal, lateral);

    // Local +Z of stall faces toward the sidewalk/street
    const rotY = def.side === -1 ? pose.heading + Math.PI / 2 : pose.heading - Math.PI / 2;

    stallPivot.position.set(stallPos.x, 0.04, stallPos.z);
    stallPivot.rotation.set(0, rotY, 0);
    stallPivot.scale.set(1, 1, 1);
    stallPivot.updateMatrix();

    // Counter
    childHelper.position.set(0, 0.525, 0);
    childHelper.rotation.set(0, 0, 0);
    childHelper.scale.set(1, 1, 1);
    childHelper.updateMatrix();
    combinedMat.multiplyMatrices(stallPivot.matrix, childHelper.matrix);
    counterInst.setMatrixAt(i, combinedMat);
    counterInst.setColorAt(i, tmpColor.setHex(counterPalettes[def.kind % counterPalettes.length]));

    // 4 Support Posts
    const postOffsets: Array<[number, number]> = [
      [-1.24, -0.58],
      [1.24, -0.58],
      [-1.24, 0.62],
      [1.24, 0.62],
    ];
    for (let p = 0; p < 4; p++) {
      childHelper.position.set(postOffsets[p][0], 1.19, postOffsets[p][1]);
      childHelper.rotation.set(0, 0, 0);
      childHelper.scale.set(1, 1, 1);
      childHelper.updateMatrix();
      combinedMat.multiplyMatrices(stallPivot.matrix, childHelper.matrix);
      postsInst.setMatrixAt(i * 4 + p, combinedMat);
    }

    // Curved Barrel-Arch Bazaar Canopy
    childHelper.position.set(0, 2.36, 0.06);
    childHelper.rotation.set(0.06, 0, 0);
    childHelper.scale.set(1, 1, 1);
    childHelper.updateMatrix();
    combinedMat.multiplyMatrices(stallPivot.matrix, childHelper.matrix);
    canopyInst.setMatrixAt(i, combinedMat);
    canopyInst.setColorAt(i, tmpColor.setHex(canopyPalettes[(def.kind + i) % canopyPalettes.length]));

    // Front Valance Lip
    childHelper.position.set(0, 2.17, 0.94);
    childHelper.rotation.set(0, 0, 0);
    childHelper.scale.set(1, 1, 1);
    childHelper.updateMatrix();
    combinedMat.multiplyMatrices(stallPivot.matrix, childHelper.matrix);
    valanceInst.setMatrixAt(i, combinedMat);
    valanceInst.setColorAt(i, tmpColor.setHex(trimPalettes[(def.kind + i) % trimPalettes.length]));

    // Countertop Crates / Tea Kettle / Displays (4 per stall)
    for (let c = 0; c < 4; c++) {
      const cx = -0.9 + c * 0.6;
      const cz = 0.22 + (c % 2 === 0 ? 0.14 : -0.1);
      const sy = c === 0 ? 1.35 : 0.9 + ((i + c) % 3) * 0.25;
      childHelper.position.set(cx, 1.05 + 0.17 * sy, cz);
      childHelper.rotation.set(0, ((i + c) * 0.4) % 0.6 - 0.3, 0);
      childHelper.scale.set(0.95, sy, 0.95);
      childHelper.updateMatrix();
      combinedMat.multiplyMatrices(stallPivot.matrix, childHelper.matrix);
      cratesInst.setMatrixAt(i * 4 + c, combinedMat);
      cratesInst.setColorAt(i * 4 + c, tmpColor.setHex(cratePalettes[(def.kind + c) % cratePalettes.length]));
    }

    // Center Warm Stall Work Bulb
    childHelper.position.set(0, 2.12, 0.18);
    childHelper.rotation.set(0, 0, 0);
    childHelper.scale.set(1, 1, 1);
    childHelper.updateMatrix();
    combinedMat.multiplyMatrices(stallPivot.matrix, childHelper.matrix);
    stallBulbInst.setMatrixAt(i, combinedMat);

    // AO Shadow Decal
    childHelper.position.set(0, -0.02, 0.05);
    childHelper.rotation.set(0, 0, 0);
    childHelper.scale.set(1, 1, 1);
    childHelper.updateMatrix();
    combinedMat.multiplyMatrices(stallPivot.matrix, childHelper.matrix);
    stallShadowInst.setMatrixAt(i, combinedMat);

    // Stall front festoon strand endpoints in world space
    const leftLocal = new THREE.Vector3(-1.35, 2.14, 0.96).applyMatrix4(stallPivot.matrix);
    const rightLocal = new THREE.Vector3(1.35, 2.14, 0.96).applyMatrix4(stallPivot.matrix);
    stallFrontStrands.push({ a: leftLocal, b: rightLocal, bulbs: 5, sag: 0.14 });
  }

  for (const inst of [counterInst, postsInst, canopyInst, valanceInst, cratesInst, stallBulbInst, stallShadowInst]) {
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    group.add(inst);
  }

  // ───────────────────────────────────────────────────────────────────────────
  // 2. GPU-INSTANCED FESTIVE STRING LIGHTS (Cables + Poles + Sockets + Bulbs + Glow Halos)
  // ───────────────────────────────────────────────────────────────────────────
  interface StrandSpec {
    a: THREE.Vector3;
    b: THREE.Vector3;
    bulbs: number;
    sag: number;
    bulbScale: number;
  }

  const strands: StrandSpec[] = [];
  const auxPolePositions: Array<{ pos: THREE.Vector3; height: number }> = [];

  // Existing lamp poles are at s = [14, 36, 58, 80] on both ±4.0m verges.
  // Zigzag overhead festoon spans across s = 14 .. 106, adding grounded support poles wherever no lamp stands.
  const existingLampSs = new Set([14.0, 36.0, 58.0, 80.0]);
  const rawZigzagAnchors: Array<{ s: number; side: -1 | 1 }> = [
    { s: 14.0, side: -1 },
    { s: 25.0, side: 1 },
    { s: 36.0, side: -1 },
    { s: 47.0, side: 1 },
    { s: 58.0, side: -1 },
    { s: 69.0, side: 1 },
    { s: 80.0, side: -1 },
    { s: 93.0, side: 1 },
    { s: 106.0, side: -1 },
  ];
  const zigzagAnchors = rawZigzagAnchors.filter((a) => a.s < osmRoadSpline.totalLength - 8);

  const overheadPoleHeight = 5.15;
  const anchorPts: THREE.Vector3[] = [];
  for (const anc of zigzagAnchors) {
    const pose = osmRoadSpline.getPoseAtDistance(anc.s);
    const p = pose.position.clone().addScaledVector(pose.normal, anc.side * 4.0);
    anchorPts.push(new THREE.Vector3(p.x, overheadPoleHeight, p.z));
    if (!existingLampSs.has(anc.s)) {
      auxPolePositions.push({ pos: p, height: overheadPoleHeight });
    }
  }

  for (let i = 0; i < anchorPts.length - 1; i++) {
    strands.push({
      a: anchorPts[i],
      b: anchorPts[i + 1],
      bulbs: 15,
      sag: 0.88,
      bulbScale: 1.0,
    });
  }

  // Courtyard Gate Welcome Festoon Span framing Nerqiva Studio entrance
  const gateLeft = new THREE.Vector3(-12.4, 3.25, 14.2);
  const gateRight = new THREE.Vector3(12.4, 3.25, 14.2);
  auxPolePositions.push({ pos: new THREE.Vector3(-12.4, 0, 14.2), height: 3.3 });
  auxPolePositions.push({ pos: new THREE.Vector3(12.4, 0, 14.2), height: 3.3 });
  strands.push({
    a: gateLeft,
    b: gateRight,
    bulbs: 18,
    sag: 0.52,
    bulbScale: 0.95,
  });

  // Mini festoon strands along every roadside stall eave
  for (const st of stallFrontStrands) {
    strands.push({
      a: st.a,
      b: st.b,
      bulbs: st.bulbs,
      sag: st.sag,
      bulbScale: 0.72,
    });
  }

  // Compute exact wire chords and bulb positions along parabolic catenaries
  interface WireChord {
    p1: THREE.Vector3;
    p2: THREE.Vector3;
  }
  const wireChords: WireChord[] = [];
  const bulbSpecs: Array<{ pos: THREE.Vector3; scale: number; phase: number; colorHex: number }> = [];
  const festiveBulbColors = [0xfef08a, 0xfbbf24, 0xfde68a, 0xfb923c, 0xfef9c3];

  for (let sIdx = 0; sIdx < strands.length; sIdx++) {
    const strand = strands[sIdx];
    const pointCount = strand.bulbs + 2;
    let prevPt: THREE.Vector3 | null = null;

    for (let k = 0; k < pointCount; k++) {
      const t = k / (pointCount - 1);
      const pt = new THREE.Vector3().lerpVectors(strand.a, strand.b, t);
      // Parabolic catenary droop: max sag at t = 0.5
      pt.y -= 4 * strand.sag * t * (1 - t);

      if (prevPt) {
        wireChords.push({ p1: prevPt, p2: pt });
      }
      prevPt = pt;

      // Endpoints tie to poles/eaves; interior points carry sockets + glowing bulbs
      if (k > 0 && k < pointCount - 1) {
        bulbSpecs.push({
          pos: pt.clone(),
          scale: strand.bulbScale,
          phase: (sIdx * 1.1 + k * 0.45) % (Math.PI * 2),
          colorHex: festiveBulbColors[(sIdx + k) % festiveBulbColors.length],
        });
      }
    }
  }

  // Auxiliary Support Poles InstancedMesh (ensures zero floating cables)
  if (auxPolePositions.length > 0) {
    const auxPoleGeo = trackGeo(new THREE.CylinderGeometry(0.05, 0.065, 1.0, 8));
    auxPoleGeo.translate(0, 0.5, 0);
    const auxPoleMat = trackMat(pbrAlloyMetal(0x1e293b, 0.48));
    const auxPoleInst = makeInst(auxPoleGeo, auxPoleMat, auxPolePositions.length, { castShadow: true });

    for (let i = 0; i < auxPolePositions.length; i++) {
      const ap = auxPolePositions[i];
      dummyObj.position.set(ap.pos.x, 0, ap.pos.z);
      dummyObj.rotation.set(0, 0, 0);
      dummyObj.scale.set(1, ap.height, 1);
      dummyObj.updateMatrix();
      auxPoleInst.setMatrixAt(i, dummyObj.matrix);
    }
    auxPoleInst.instanceMatrix.needsUpdate = true;
    group.add(auxPoleInst);
  }

  // Wire Chord InstancedMesh
  const wireGeo = trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 1.0, 5));
  const wireMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.78,
      metalness: 0.15,
    })
  );
  const wireInst = makeInst(wireGeo, wireMat, wireChords.length);
  for (let i = 0; i < wireChords.length; i++) {
    const { p1, p2 } = wireChords[i];
    segDir.subVectors(p2, p1);
    const len = segDir.length();
    if (len < 1e-4) continue;
    segDir.divideScalar(len);
    segMid.addVectors(p1, p2).multiplyScalar(0.5);
    tmpQuat.setFromUnitVectors(upVec, segDir);
    tmpScale.set(1, len, 1);
    dummyObj.matrix.compose(segMid, tmpQuat, tmpScale);
    wireInst.setMatrixAt(i, dummyObj.matrix);
  }
  wireInst.instanceMatrix.needsUpdate = true;
  group.add(wireInst);

  // Bulb Sockets InstancedMesh
  const socketGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.044, 0.09, 6));
  const socketMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.7,
      metalness: 0.2,
    })
  );
  const socketInst = makeInst(socketGeo, socketMat, bulbSpecs.length);

  // Festoon Glass Bulbs InstancedMesh
  const bulbGeo = trackGeo(new THREE.SphereGeometry(0.095, 8, 6));
  const bulbMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(0xffb84d),
      emissiveIntensity: initialDark ? 2.6 : 0.22,
      roughness: 0.22,
      metalness: 0.05,
    })
  );
  const bulbInst = makeInst(bulbGeo, bulbMat, bulbSpecs.length);
  markForBloom(bulbInst);

  // Night Atmospheric Glow Halos InstancedMesh (Additive blending)
  const haloGeo = trackGeo(new THREE.SphereGeometry(0.28, 8, 6));
  const haloMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: initialDark ? 0.32 : 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const haloInst = makeInst(haloGeo, haloMat, bulbSpecs.length);

  const bulbTransforms: BulbTransform[] = [];
  tmpQuat.identity();

  for (let i = 0; i < bulbSpecs.length; i++) {
    const b = bulbSpecs[i];
    // Socket sits directly on wire
    tmpPos.set(b.pos.x, b.pos.y - 0.045 * b.scale, b.pos.z);
    tmpScale.set(b.scale, b.scale, b.scale);
    dummyObj.matrix.compose(tmpPos, tmpQuat, tmpScale);
    socketInst.setMatrixAt(i, dummyObj.matrix);

    // Bulb hangs right below socket
    tmpPos.set(b.pos.x, b.pos.y - 0.14 * b.scale, b.pos.z);
    const bMat = new THREE.Matrix4().compose(tmpPos, tmpQuat, tmpScale);
    bulbInst.setMatrixAt(i, bMat);
    bulbInst.setColorAt(i, tmpColor.setHex(b.colorHex));

    haloInst.setMatrixAt(i, bMat);

    bulbTransforms.push({
      matrix: bMat,
      baseScale: b.scale,
      phase: b.phase,
    });
  }

  socketInst.instanceMatrix.needsUpdate = true;
  bulbInst.instanceMatrix.needsUpdate = true;
  if (bulbInst.instanceColor) bulbInst.instanceColor.needsUpdate = true;
  haloInst.instanceMatrix.needsUpdate = true;

  group.add(socketInst);
  group.add(bulbInst);
  group.add(haloInst);

  // ───────────────────────────────────────────────────────────────────────────
  // 3. DAY / NIGHT / RAIN ATMOSPHERE + TWINKLE UPDATE
  // ───────────────────────────────────────────────────────────────────────────
  let currentIsDark = initialDark;
  let currentIsRaining = false;

  const applyAtmosphere = () => {
    const bulbEmissive = currentIsDark ? (currentIsRaining ? 2.9 : 2.5) : 0.22;
    bulbMat.emissiveIntensity = bulbEmissive;
    stallBulbMat.emissiveIntensity = currentIsDark ? (currentIsRaining ? 2.8 : 2.4) : 0.25;

    haloInst.visible = currentIsDark;
    haloMat.opacity = currentIsDark ? (currentIsRaining ? 0.42 : 0.30) : 0.0;

    // Damp canopy sheen during rain
    canopyMat.roughness = currentIsRaining ? 0.32 : 0.74;
    counterMat.roughness = currentIsRaining ? 0.38 : 0.78;
  };

  applyAtmosphere();

  const setNightMode = (isDark: boolean) => {
    currentIsDark = isDark;
    applyAtmosphere();
  };

  const setWeatherMode = (isRaining: boolean) => {
    currentIsRaining = isRaining;
    applyAtmosphere();
  };

  let elapsed = 0;
  const update = (delta: number) => {
    if (!currentIsDark) return;
    elapsed += Math.min(delta, 0.1);

    // Subtle festive filament shimmer across night halos in GPU batch
    const baseOpacity = currentIsRaining ? 0.40 : 0.28;
    haloMat.opacity = baseOpacity + Math.sin(elapsed * 2.6) * 0.05;

    // Gentle per-bulb breathing halo scale every frame (zero allocation)
    for (let i = 0; i < bulbTransforms.length; i++) {
      const bt = bulbTransforms[i];
      const pulse = bt.baseScale * (0.9 + 0.16 * Math.sin(elapsed * 3.2 + bt.phase));
      bt.matrix.decompose(tmpPos, tmpQuat, tmpScale);
      tmpScale.set(pulse, pulse, pulse);
      dummyObj.matrix.compose(tmpPos, tmpQuat, tmpScale);
      haloInst.setMatrixAt(i, dummyObj.matrix);
    }
    haloInst.instanceMatrix.needsUpdate = true;
  };

  const dispose = () => {
    for (const inst of instancedMeshes) {
      inst.dispose();
    }
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    group.clear();
  };

  return { group, setNightMode, setWeatherMode, update, dispose };
}
