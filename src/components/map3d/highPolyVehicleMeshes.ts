import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Shared High-Poly Procedural Mesh Builders:
 * 1. Real Multi-Part Wheels (Lathe pneumatic rubber tire, merged alloy barrel + 5 radial spokes, brake rotor, caliper, chrome hub)
 * 2. Smooth Rounded Vehicle Bodies (ExtrudeGeometry spline silhouettes with multi-segment rounded bevels)
 * 3. Curved Canopies (arched barrel-vault rickshaw canopy, curved bazaar stall awnings, cambered aero roofs)
 */

const wheelGeoCache = new Map<
  string,
  {
    tire: THREE.BufferGeometry;
    alloyRim: THREE.BufferGeometry;
    rotor: THREE.BufferGeometry;
    hub: THREE.BufferGeometry;
  }
>();

export interface RealWheelMaterials {
  rubber: THREE.Material;
  rim: THREE.Material;
  chrome: THREE.Material;
  rotor?: THREE.Material;
  caliper?: THREE.Material;
}

const defaultRotorMat = new THREE.MeshStandardMaterial({
  color: 0x64748b,
  metalness: 0.85,
  roughness: 0.32,
});

function getWheelGeometrySet(radius: number, width: number, spokes = 5) {
  const key = `${radius.toFixed(3)}:${width.toFixed(3)}:${spokes}`;
  const existing = wheelGeoCache.get(key);
  if (existing) return existing;

  const rimR = radius * 0.66;
  const hw = width * 0.5;
  const treadR = radius;
  const shoulderR = radius * 0.94;
  const sideBulgeW = hw * 1.07;

  // Pneumatic tire Lathe profile around Y (later rotated onto X axis so Z rotation aligns rolling)
  const tirePts = [
    new THREE.Vector2(rimR * 0.98, -hw * 0.88),
    new THREE.Vector2(rimR + (radius - rimR) * 0.45, -sideBulgeW),
    new THREE.Vector2(shoulderR, -hw * 0.88),
    new THREE.Vector2(treadR, -hw * 0.68),
    new THREE.Vector2(treadR, hw * 0.68),
    new THREE.Vector2(shoulderR, hw * 0.88),
    new THREE.Vector2(rimR + (radius - rimR) * 0.45, sideBulgeW),
    new THREE.Vector2(rimR * 0.98, hw * 0.88),
  ];
  const tire = new THREE.LatheGeometry(tirePts, 32);
  tire.rotateZ(Math.PI / 2);
  tire.computeVertexNormals();

  // Machined recessed alloy outer barrel lip + inner dish
  const rimPts = [
    new THREE.Vector2(rimR * 0.84, -hw * 0.78),
    new THREE.Vector2(rimR, -hw * 0.86),
    new THREE.Vector2(rimR * 1.01, hw * 0.88),
    new THREE.Vector2(rimR * 0.88, hw * 0.90),
    new THREE.Vector2(rimR * 0.85, hw * 0.62),
  ];
  const rimBarrel = new THREE.LatheGeometry(rimPts, 28);
  rimBarrel.rotateZ(Math.PI / 2);
  rimBarrel.computeVertexNormals();

  // Merge recessed alloy barrel + all radial spokes into a single GPU draw call
  const spokeLen = rimR * 0.76;
  const alloyParts: THREE.BufferGeometry[] = [rimBarrel.toNonIndexed()];
  for (let s = 0; s < spokes; s++) {
    const sp = new THREE.BoxGeometry(width * 0.14, spokeLen, radius * 0.095);
    sp.translate(0, spokeLen * 0.5 + radius * 0.09, 0);
    sp.rotateX((s / spokes) * Math.PI * 2);
    alloyParts.push(sp.toNonIndexed());
    sp.dispose();
  }
  rimBarrel.dispose();
  const alloyRim = mergeGeometries(alloyParts, false);
  for (const part of alloyParts) part.dispose();

  // Ventilated inner brake disc rotor
  const rotor = new THREE.CylinderGeometry(rimR * 0.78, rimR * 0.78, width * 0.18, 24);
  rotor.rotateZ(Math.PI / 2);

  // Center-lock mirror chrome hub cap
  const hub = new THREE.CylinderGeometry(radius * 0.21, radius * 0.23, width * 0.98, 16);
  hub.rotateZ(Math.PI / 2);

  tire.userData.sharedCached = true;
  alloyRim.userData.sharedCached = true;
  rotor.userData.sharedCached = true;
  hub.userData.sharedCached = true;

  const set = { tire, alloyRim, rotor, hub };
  wheelGeoCache.set(key, set);
  return set;
}

/**
 * Builds a realistic multi-part 3D wheel (rounded Lathe rubber tire, merged alloy barrel + spokes,
 * steel brake rotor, optional brake caliper, and chrome hub) in just 4 draw calls.
 */
export function createRealWheel(
  mats: RealWheelMaterials,
  radius = 0.28,
  width = 0.18,
  opts: { spokes?: number; caliperSide?: -1 | 1; showCaliper?: boolean } = {}
): THREE.Group {
  const spokes = opts.spokes ?? 5;
  const geos = getWheelGeometrySet(radius, width, spokes);
  const wheelGroup = new THREE.Group();

  wheelGroup.add(new THREE.Mesh(geos.tire, mats.rubber));
  wheelGroup.add(new THREE.Mesh(geos.alloyRim, mats.rim));
  wheelGroup.add(new THREE.Mesh(geos.rotor, mats.rotor ?? defaultRotorMat));
  wheelGroup.add(new THREE.Mesh(geos.hub, mats.chrome));

  if (opts.showCaliper && mats.caliper) {
    const side = opts.caliperSide ?? 1;
    const caliper = new THREE.Mesh(
      new THREE.BoxGeometry(width * 0.28, radius * 0.34, radius * 0.24),
      mats.caliper
    );
    caliper.position.set(side * width * 0.12, radius * 0.22, radius * 0.26);
    wheelGroup.add(caliper);
  }

  return wheelGroup;
}

/**
 * Extrudes a smooth 2D side silhouette (drawn in +Z forward, +Y up coordinates)
 * into a centered, beveled, smoothly rounded 3D vehicle hull along the X axis.
 */
export function createBeveledProfileGeometry(
  profilePoints: Array<[number, number]>,
  totalWidth: number,
  bevelSize = 0.12,
  bevelSegments = 5,
  curveSegments = 24
): THREE.BufferGeometry {
  const spline = new THREE.SplineCurve(profilePoints.map(([z, y]) => new THREE.Vector2(z, y)));
  const sampled = spline.getPoints(curveSegments * 2);

  const shape = new THREE.Shape();
  shape.moveTo(sampled[0].x, sampled[0].y);
  for (let i = 1; i < sampled.length; i++) {
    shape.lineTo(sampled[i].x, sampled[i].y);
  }
  shape.closePath();

  const innerDepth = Math.max(0.08, totalWidth - bevelSize * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: true,
    bevelThickness: bevelSize,
    bevelSize: bevelSize * 0.75,
    bevelSegments,
    curveSegments,
  });

  // Center along Z_geo, then rotate -PI/2 around Y so (+shape.x -> +Z front, shape.y -> +Y up, Z_geo -> X width)
  geo.translate(0, 0, -innerDepth / 2);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a smooth curved arched canopy geometry (used for Indian bazaar stall awnings,
 * auto-rickshaw barrel-vault soft tops, and cambered carport roofs).
 * Cross-section arches gracefully from -Z back to +Z front, extruded across width X.
 */
export function createCurvedCanopyGeometry(
  width: number,
  depth: number,
  archRise = 0.22,
  thickness = 0.06,
  curveSegments = 18,
  frontDrop = 0.12
): THREE.BufferGeometry {
  const halfD = depth * 0.5;
  const topPts: THREE.Vector2[] = [];
  const botPts: THREE.Vector2[] = [];

  for (let i = 0; i <= curveSegments; i++) {
    const t = i / curveSegments;
    const z = -halfD + t * depth;
    const archY = Math.sin(t * Math.PI) * archRise - Math.pow(t, 2.2) * frontDrop;
    topPts.push(new THREE.Vector2(z, archY + thickness * 0.5));
    botPts.push(new THREE.Vector2(z, archY - thickness * 0.5));
  }

  const shape = new THREE.Shape();
  shape.moveTo(topPts[0].x, topPts[0].y);
  for (let i = 1; i < topPts.length; i++) {
    shape.lineTo(topPts[i].x, topPts[i].y);
  }
  for (let i = botPts.length - 1; i >= 0; i--) {
    shape.lineTo(botPts[i].x, botPts[i].y);
  }
  shape.closePath();

  const bevel = Math.min(0.03, thickness * 0.4);
  const innerDepth = Math.max(0.1, width - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments,
  });

  geo.translate(0, 0, -innerDepth / 2);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * High-poly domed arched barrel canopy along the X axis (curves over side pillars `-X` to `+X`)
 * ideal for traditional auto-rickshaw canvas tops and curved bazaar archways.
 */
export function createBarrelVaultCanopyGeometry(
  width: number,
  length: number,
  archRise = 0.2,
  thickness = 0.065,
  curveSegments = 18
): THREE.BufferGeometry {
  const halfW = width * 0.5;
  const topPts: THREE.Vector2[] = [];
  const botPts: THREE.Vector2[] = [];

  for (let i = 0; i <= curveSegments; i++) {
    const t = i / curveSegments;
    const x = -halfW + t * width;
    const y = Math.sin(t * Math.PI) * archRise;
    topPts.push(new THREE.Vector2(x, y + thickness * 0.5));
    botPts.push(new THREE.Vector2(x, y - thickness * 0.5));
  }

  const shape = new THREE.Shape();
  shape.moveTo(topPts[0].x, topPts[0].y);
  for (let i = 1; i < topPts.length; i++) shape.lineTo(topPts[i].x, topPts[i].y);
  for (let i = botPts.length - 1; i >= 0; i--) shape.lineTo(botPts[i].x, botPts[i].y);
  shape.closePath();

  const bevel = 0.035;
  const innerLen = Math.max(0.1, length - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerLen,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments,
  });
  geo.translate(0, 0, -innerLen / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates curved sculpted fender/wheel-arch blisters for high-poly vehicles.
 */
export function createWheelArchFlareGeometry(radius = 0.42, width = 0.26): THREE.BufferGeometry {
  const geo = new THREE.TorusGeometry(radius, width * 0.28, 12, 24, Math.PI);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

export interface MergeStaticOptions {
  preserveNames?: Set<string>;
  skipSet?: Set<THREE.Object3D>;
  trackGeo?: <T extends THREE.BufferGeometry>(geo: T) => T;
}

/**
 * Batches static child meshes within a THREE.Group by identical material, render layer,
 * shadow flags, reflection flags, and geometry attribute signature while preserving any
 * named customization/animation nodes.
 */
export function mergeStaticMeshesByMaterial(
  root: THREE.Group,
  options?: MergeStaticOptions
): void {
  root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const preserveNames = options?.preserveNames;
  const skipSet = options?.skipSet;

  const isPreservedBranch = (obj: THREE.Object3D): boolean => {
    let cur: THREE.Object3D | null = obj;
    while (cur && cur !== root) {
      if (skipSet?.has(cur) || cur.userData?.noMerge) return true;
      if (preserveNames && cur.name && preserveNames.has(cur.name)) return true;
      cur = cur.parent;
    }
    return false;
  };

  interface Bucket {
    material: THREE.Material;
    layersMask: number;
    castShadow: boolean;
    receiveShadow: boolean;
    frustumCulled: boolean;
    excludePlanar: boolean;
    meshes: THREE.Mesh[];
    matrices: THREE.Matrix4[];
  }

  const buckets = new Map<string, Bucket>();

  root.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    if ((m as THREE.InstancedMesh).isInstancedMesh || (m as THREE.SkinnedMesh).isSkinnedMesh) return;
    if (!m.geometry || Array.isArray(m.material) || !m.material) return;
    if (m.geometry.morphAttributes && Object.keys(m.geometry.morphAttributes).length > 0) return;
    if (isPreservedBranch(m)) return;

    const relMat = new THREE.Matrix4().multiplyMatrices(rootInv, m.matrixWorld);
    if (relMat.determinant() <= 1e-6) return;

    const attrSig = Object.keys(m.geometry.attributes).sort().join(",");
    const excludePlanar = Boolean(m.userData?.excludeFromPlanarReflection);
    const key = [
      m.material.uuid,
      m.layers.mask,
      m.castShadow ? 1 : 0,
      m.receiveShadow ? 1 : 0,
      m.frustumCulled ? 1 : 0,
      excludePlanar ? 1 : 0,
      attrSig,
    ].join("::");

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        material: m.material,
        layersMask: m.layers.mask,
        castShadow: m.castShadow,
        receiveShadow: m.receiveShadow,
        frustumCulled: m.frustumCulled,
        excludePlanar,
        meshes: [],
        matrices: [],
      };
      buckets.set(key, bucket);
    }
    bucket.meshes.push(m);
    bucket.matrices.push(relMat);
  });

  for (const bucket of buckets.values()) {
    if (bucket.meshes.length < 2) continue;

    const bakedGeos: THREE.BufferGeometry[] = [];
    let failed = false;

    for (let i = 0; i < bucket.meshes.length; i++) {
      const src = bucket.meshes[i].geometry;
      const g = src.index ? src.toNonIndexed() : src.clone();
      g.applyMatrix4(bucket.matrices[i]);
      bakedGeos.push(g);
    }

    const merged = mergeGeometries(bakedGeos, false);
    for (const g of bakedGeos) g.dispose();

    if (!merged) {
      failed = true;
    }

    if (!failed && merged) {
      options?.trackGeo?.(merged);
      const mergedMesh = new THREE.Mesh(merged, bucket.material);
      mergedMesh.layers.mask = bucket.layersMask;
      mergedMesh.castShadow = bucket.castShadow;
      mergedMesh.receiveShadow = bucket.receiveShadow;
      mergedMesh.frustumCulled = bucket.frustumCulled;
      if (bucket.excludePlanar) {
        mergedMesh.userData.excludeFromPlanarReflection = true;
      }
      mergedMesh.userData.mergedStaticBatch = true;

      for (const m of bucket.meshes) {
        if (m.parent) m.parent.remove(m);
        if (m.geometry && !m.geometry.userData?.sharedCached) {
          m.geometry.dispose();
        }
      }
      root.add(mergedMesh);
    }
  }
}
