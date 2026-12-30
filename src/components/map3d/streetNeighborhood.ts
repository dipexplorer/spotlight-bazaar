import * as THREE from "three";
import { createTreeMesh, createStreetLightMesh } from "@/components/map/osm3dBuildings";
import { osmRoadSpline } from "./osmRoadSpline";
import { createBazaarInstancedProps } from "./bazaarInstancedProps";
import { mergeStaticMeshesByMaterial } from "./highPolyVehicleMeshes";
import {
  getWindowEmissiveMap,
  pbrAlloyMetal,
  pbrCrackedAsphalt,
  pbrGlass,
  pbrPaintedOldWall,
  pbrStonePaver,
  pbrStucco,
  pbrTurf,
  pbrWood,
} from "./pbrMaterials";
import { markForBloom } from "./selectiveBloom";
import { createWetRoadReflectionMaterial } from "./planarReflection";
import {
  createAtmosphericLightFogMaterial,
  createGroundLightPoolMaterial,
  createVolumetricBeamMaterial,
} from "./volumetricLights";

/**
 * GTA VI-Style Realistic 3D Street Neighborhood Environment
 * Features:
 * - Volumetric 3D modern buildings with dynamic interior window illumination
 * - Night streetlights with warm volumetric light cones and pavement light pools
 * - Rooftop aviation warning beacons
 * - Asphalt road with painted yellow dashed centerlines and pedestrian zebra crossing
 * - Manicured green lawns and roadside Indian trees
 */

export interface StreetNeighborhood {
  group: THREE.Group;
  setNightMode: (isDark: boolean) => void;
  setWeatherMode: (isRaining: boolean) => void;
  setPlanarReflectionTexture: (tex: THREE.Texture) => void;
  update: (delta: number) => void;
  dispose: () => void;
}

export function createStreetNeighborhood(
  roadLength: number,
  roadAngle: number,
  initialDark = false
): StreetNeighborhood {
  const group = new THREE.Group();
  group.name = "gta_street_neighborhood";

  const materials: THREE.Material[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };

  // 1. Textured PBR Materials for Neighborhood Buildings & Ambient Greenery
  const turfMat = trackMat(pbrTurf(0xffffff, 4, 4));
  turfMat.color.setHex(initialDark ? 0x0f291e : 0x245838);

  const concreteDarkMat = trackMat(pbrStonePaver(0xffffff, 3, 2, 0.15));
  concreteDarkMat.color.setHex(initialDark ? 0x1e2530 : 0x334155);
  concreteDarkMat.roughness = 0.75;

  const limestoneWarmMat = trackMat(
    pbrPaintedOldWall(0xffffff, 3, 2, { exposedBrickUndercoat: false, roughness: 0.88 })
  );
  limestoneWarmMat.color.setHex(initialDark ? 0x333842 : 0xe2e8f0);

  const woodAccentMat = trackMat(pbrWood(0xb45309, 2, 2));

  // Dynamic Physical Building Windows: Day (Reflective Blue Sky Glass) / Night (Emissive Room Grid + Bloom)
  const nightWindowEmissiveMap = getWindowEmissiveMap(0xfde047);
  const glassWindowMat = trackMat(
    pbrGlass(initialDark ? 0xffffff : 0x38bdf8, {
      transparent: false,
      opacity: 1.0,
      roughness: initialDark ? 0.32 : 0.08,
      metalness: initialDark ? 0.2 : 0.85,
    })
  );
  glassWindowMat.emissive = new THREE.Color(initialDark ? 0xfde047 : 0x0369a1);
  glassWindowMat.emissiveMap = initialDark ? nightWindowEmissiveMap : null;
  glassWindowMat.emissiveIntensity = initialDark ? 2.4 : 0.14;

  const roofEquipmentMat = trackMat(pbrAlloyMetal(0x64748b, 0.42));

  const wallBoundaryMat = trackMat(
    pbrPaintedOldWall(0xffffff, 4, 1, { exposedBrickUndercoat: true, roughness: 0.86 })
  );
  wallBoundaryMat.color.setHex(initialDark ? 0x1e293b : 0x64748b);

  const wetRoadReflMat = trackMat(createWetRoadReflectionMaterial(initialDark));

  // Volumetric Streetlight Cones & Radial Ground Pools (soft additive fog scatter)
  const lightConeMat = trackMat(createVolumetricBeamMaterial(0xfef08a, initialDark ? 0.34 : 0.0, 1.55));
  const lightPoolMat = trackMat(createGroundLightPoolMaterial(0xfde68a, initialDark ? 0.28 : 0.0));
  const lightFogMat = trackMat(createAtmosphericLightFogMaterial(0x7dd3fc, initialDark ? 0.16 : 0.0));

  const beaconRedMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xef4444,
    })
  );

  // Road Corridor Alignment: Spline-contoured Cracked Asphalt Surface along the OpenStreetMap minor street
  const roadCorridorHalfWidth = 3.2; // 6.4m corridor matching OpenStreetMap minor street
  const crackedAsphaltMat = trackMat(
    pbrCrackedAsphalt(0xffffff, 1, 1, { roadMarkings: true, roughness: 0.94, metalness: 0.05 })
  );
  crackedAsphaltMat.color.setHex(initialDark ? 0x181f2c : 0x262e3d);

  // 1b. Pedestrian Sidewalks, Plot Courtyard & Ambient Occlusion Ground Materials (PBR Textured)
  const sidewalkMat = trackMat(pbrStonePaver(0xffffff, 2, 6, 0.08));
  sidewalkMat.color.setHex(initialDark ? 0x1f2733 : 0xcbd5e1);
  sidewalkMat.roughness = 0.82;

  const curbEdgeMat = trackMat(pbrStonePaver(0xffffff, 2, 2, 0.12));
  curbEdgeMat.color.setHex(initialDark ? 0x2d3748 : 0x94a3b8);
  curbEdgeMat.roughness = 0.75;

  const plazaMat = trackMat(pbrStonePaver(0xffffff, 4, 3, 0.1));
  plazaMat.color.setHex(initialDark ? 0x1a2230 : 0xe2e8f0);
  plazaMat.roughness = 0.78;

  const planterMat = trackMat(pbrTurf(0xffffff, 2, 2));
  planterMat.color.setHex(initialDark ? 0x142018 : 0x245838);

  const aoShadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x020617,
      transparent: true,
      opacity: 0.40,
      depthWrite: false,
    })
  );

  // ───────────────────────────────────────────────────────────────────────────
  // 1c. SPLINE-CONTOURED 3D CURBSIDE SIDEWALKS (Both Left & Right)
  // ───────────────────────────────────────────────────────────────────────────
  function buildCurbsideSidewalk(isLeft: boolean): THREE.Mesh {
    const sStart = 2.0;
    const sEnd = osmRoadSpline.totalLength - 4.0;
    const step = 2.0;
    const numSteps = Math.floor((sEnd - sStart) / step) + 1;

    const innerDist = roadCorridorHalfWidth; // 3.2m
    const outerDist = roadCorridorHalfWidth + 1.25; // 4.45m
    const curbHeight = 0.12;

    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    let vertexOffset = 0;

    for (let i = 0; i < numSteps; i++) {
      const s = Math.min(sEnd, sStart + i * step);
      const pose = osmRoadSpline.getPoseAtDistance(s);

      const sideSign = isLeft ? -1 : 1;
      const innerOffset = sideSign * innerDist;
      const outerOffset = sideSign * outerDist;

      const pInnerBot = pose.position.clone().addScaledVector(pose.normal, innerOffset);
      const pInnerTop = pInnerBot.clone();
      pInnerTop.y += curbHeight;

      const pOuterTop = pose.position.clone().addScaledVector(pose.normal, outerOffset);
      pOuterTop.y += curbHeight;

      positions.push(pInnerBot.x, pInnerBot.y, pInnerBot.z);
      positions.push(pInnerTop.x, pInnerTop.y, pInnerTop.z);
      positions.push(pOuterTop.x, pOuterTop.y, pOuterTop.z);

      const curbNorm = pose.normal.clone().multiplyScalar(-sideSign);
      normals.push(curbNorm.x, curbNorm.y, curbNorm.z);
      normals.push(0, 1, 0);
      normals.push(0, 1, 0);

      uvs.push(0, s * 0.25);
      uvs.push(0.2, s * 0.25);
      uvs.push(1.0, s * 0.25);

      if (i < numSteps - 1) {
        const v0 = vertexOffset;
        const v1 = vertexOffset + 1;
        const v2 = vertexOffset + 2;
        const nv0 = vertexOffset + 3;
        const nv1 = vertexOffset + 4;
        const nv2 = vertexOffset + 5;

        // Curb face quad (v0, v1, nv1, nv0)
        indices.push(v0, v1, nv1);
        indices.push(v0, nv1, nv0);

        // Sidewalk top surface quad (v1, v2, nv2, nv1)
        indices.push(v1, v2, nv2);
        indices.push(v1, nv2, nv1);
      }
      vertexOffset += 3;
    }

    const geo = trackGeo(new THREE.BufferGeometry());
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, sidewalkMat);
    mesh.receiveShadow = true;
    return mesh;
  }

  function buildCrackedRoadSurface(): THREE.Mesh {
    const sStart = 2.0;
    const sEnd = osmRoadSpline.totalLength - 4.0;
    const step = 2.0;
    const numSteps = Math.floor((sEnd - sStart) / step) + 1;
    const roadWidth = roadCorridorHalfWidth * 2; // 6.4m

    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i < numSteps; i++) {
      const s = Math.min(sEnd, sStart + i * step);
      const pose = osmRoadSpline.getPoseAtDistance(s);
      const vCoord = s / roadWidth; // 1:1 square UV repeat per 6.4m segment

      const pLeft = pose.position.clone().addScaledVector(pose.normal, -roadCorridorHalfWidth);
      const pRight = pose.position.clone().addScaledVector(pose.normal, roadCorridorHalfWidth);

      positions.push(pLeft.x, pLeft.y + 0.015, pLeft.z);
      positions.push(pRight.x, pRight.y + 0.015, pRight.z);

      normals.push(0, 1, 0, 0, 1, 0);
      uvs.push(0, vCoord, 1, vCoord);

      if (i < numSteps - 1) {
        const b = i * 2;
        indices.push(b, b + 1, b + 3);
        indices.push(b, b + 3, b + 2);
      }
    }

    const geo = trackGeo(new THREE.BufferGeometry());
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);

    const mesh = new THREE.Mesh(geo, crackedAsphaltMat);
    mesh.receiveShadow = true;
    mesh.userData.excludeFromPlanarReflection = true;
    mesh.userData.noMerge = true;
    return mesh;
  }

  const roadSurfaceMesh = buildCrackedRoadSurface();
  group.add(roadSurfaceMesh);

  // Wet Road Planar Reflection Overlay sharing the curved road spline geometry
  const wetRoadReflMesh = new THREE.Mesh(roadSurfaceMesh.geometry, wetRoadReflMat);
  wetRoadReflMesh.position.y = 0.003;
  wetRoadReflMesh.frustumCulled = false;
  wetRoadReflMesh.userData.excludeFromPlanarReflection = true;
  wetRoadReflMesh.userData.noMerge = true;
  group.add(wetRoadReflMesh);

  // Atmospheric Light Fog Mist Ribbon hugging the curved street corridor (gives headlights real mist to pierce)
  function buildLightFogRibbon(heightY: number, halfWidth: number): THREE.Mesh {
    const sStart = 4.0;
    const sEnd = osmRoadSpline.totalLength - 6.0;
    const step = 3.0;
    const numSteps = Math.floor((sEnd - sStart) / step) + 1;

    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i < numSteps; i++) {
      const s = Math.min(sEnd, sStart + i * step);
      const pose = osmRoadSpline.getPoseAtDistance(s);
      const vCoord = (s - sStart) / Math.max(1, sEnd - sStart);

      const pLeft = pose.position.clone().addScaledVector(pose.normal, -halfWidth);
      const pRight = pose.position.clone().addScaledVector(pose.normal, halfWidth);

      positions.push(pLeft.x, pLeft.y + heightY, pLeft.z);
      positions.push(pRight.x, pRight.y + heightY, pRight.z);
      normals.push(0, 1, 0, 0, 1, 0);
      uvs.push(0, vCoord, 1, vCoord);

      if (i < numSteps - 1) {
        const b = i * 2;
        indices.push(b, b + 1, b + 3);
        indices.push(b, b + 3, b + 2);
      }
    }

    const geo = trackGeo(new THREE.BufferGeometry());
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);

    const fogMesh = new THREE.Mesh(geo, lightFogMat);
    fogMesh.frustumCulled = false;
    fogMesh.userData.excludeFromPlanarReflection = true;
    return fogMesh;
  }

  group.add(buildLightFogRibbon(0.55, 6.2));
  group.add(buildLightFogRibbon(1.45, 7.0));

  const leftSidewalk = buildCurbsideSidewalk(true);
  group.add(leftSidewalk);

  const rightSidewalk = buildCurbsideSidewalk(false);
  group.add(rightSidewalk);

  // Commercial Plot Landscaped Courtyard Base (flanks cleanly up to gate without overlapping central wet asphalt corridor)
  const plazaGeo = trackGeo(new THREE.BoxGeometry(26.0, 0.08, 12.2));
  const plazaMesh = new THREE.Mesh(plazaGeo, plazaMat);
  plazaMesh.position.set(0, 0.04, 4.1);
  plazaMesh.receiveShadow = true;
  group.add(plazaMesh);

  // Courtyard Planters / Perimeter Curb
  for (const side of [-1, 1]) {
    const planterGeo = trackGeo(new THREE.BoxGeometry(0.8, 0.35, 16.0));
    const planterMesh = new THREE.Mesh(planterGeo, concreteDarkMat);
    planterMesh.position.set(side * 12.6, 0.18, 7.0);
    group.add(planterMesh);

    const bushGeo = trackGeo(new THREE.BoxGeometry(0.6, 0.45, 15.6));
    const bushMesh = new THREE.Mesh(bushGeo, planterMat);
    bushMesh.position.set(side * 12.6, 0.35, 7.0);
    group.add(bushMesh);
  }

  // Soft Ambient Occlusion Shadow Decals beneath buildings
  const bldgShadowGeo = trackGeo(new THREE.PlaneGeometry(18.0, 16.0));
  bldgShadowGeo.rotateX(-Math.PI / 2);
  const leftBldgShadow = new THREE.Mesh(bldgShadowGeo, aoShadowMat);
  leftBldgShadow.position.set(-26.0, 0.015, 6.0);
  leftBldgShadow.userData.excludeFromPlanarReflection = true;
  group.add(leftBldgShadow);

  const rightBldgShadow = new THREE.Mesh(bldgShadowGeo, aoShadowMat);
  rightBldgShadow.position.set(26.0, 0.015, 6.0);
  rightBldgShadow.userData.excludeFromPlanarReflection = true;
  group.add(rightBldgShadow);

  const villaShadowGeo = trackGeo(new THREE.PlaneGeometry(22.0, 16.0));
  villaShadowGeo.rotateX(-Math.PI / 2);
  const villaShadow = new THREE.Mesh(villaShadowGeo, aoShadowMat);
  villaShadow.position.set(0, 0.015, 7.0);
  villaShadow.userData.excludeFromPlanarReflection = true;
  group.add(villaShadow);

  // Tree Ambient Occlusion Shadow Decal Geometry
  const treeShadowGeo = trackGeo(new THREE.CircleGeometry(2.4, 16));
  treeShadowGeo.rotateX(-Math.PI / 2);

  // ───────────────────────────────────────────────────────────────────────────
  // 2. PROCEDURAL 3D NEIGHBORING BUILDINGS
  // ───────────────────────────────────────────────────────────────────────────
  const beaconLights: THREE.Mesh[] = [];

  function createNeighborBuilding(
    width: number,
    depth: number,
    height: number,
    floors = 2,
    hasBalcony = true
  ): THREE.Group {
    const bGroup = new THREE.Group();

    // Granite ground plinth
    const plinthGeo = trackGeo(new THREE.BoxGeometry(width + 0.3, 0.42, depth + 0.3));
    const plinthMesh = new THREE.Mesh(plinthGeo, concreteDarkMat);
    plinthMesh.position.set(0, 0.21, 0);
    bGroup.add(plinthMesh);

    const bodyGeo = trackGeo(new THREE.BoxGeometry(width, height, depth));
    const bodyMesh = new THREE.Mesh(bodyGeo, limestoneWarmMat);
    bodyMesh.position.set(0, height / 2, 0);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    bGroup.add(bodyMesh);

    // Architectural corner & mid-bay RCC structural pilasters
    const pilasterGeo = trackGeo(new THREE.BoxGeometry(0.45, height + 0.25, 0.45));
    for (const px of [-width * 0.48, -width * 0.16, width * 0.16, width * 0.48]) {
      for (const pz of [-depth * 0.48, depth * 0.48]) {
        const pil = new THREE.Mesh(pilasterGeo, concreteDarkMat);
        pil.position.set(px, height / 2, pz);
        bGroup.add(pil);
      }
    }

    // Horizontal cornice bands per floor
    const floorH = height / floors;
    const bandGeo = trackGeo(new THREE.BoxGeometry(width + 0.22, 0.22, depth + 0.22));
    for (let f = 1; f <= floors; f++) {
      const band = new THREE.Mesh(bandGeo, concreteDarkMat);
      band.position.set(0, f * floorH, 0);
      bGroup.add(band);
    }

    // Multi-bay recessed windows with overhanging sun-shade chajjas & sills
    const bayXs = [-width * 0.32, 0, width * 0.32];
    const bayWinW = width * 0.24;
    const winGeo = trackGeo(new THREE.BoxGeometry(bayWinW, floorH * 0.46, 0.16));
    const chajjaGeo = trackGeo(new THREE.BoxGeometry(bayWinW + 0.36, 0.12, 0.48));
    const sillGeo = trackGeo(new THREE.BoxGeometry(bayWinW + 0.22, 0.10, 0.28));
    const sideWinGeo = trackGeo(new THREE.BoxGeometry(0.16, floorH * 0.42, depth * 0.26));
    const sideChajjaGeo = trackGeo(new THREE.BoxGeometry(0.44, 0.12, depth * 0.29));

    for (let f = 0; f < floors; f++) {
      const wy = (f + 0.56) * floorH;
      for (const bx of bayXs) {
        for (const zSign of [1, -1]) {
          const zFace = zSign * (depth / 2 + 0.04);
          const win = new THREE.Mesh(winGeo, glassWindowMat);
          win.position.set(bx, wy, zFace);
          markForBloom(win);
          bGroup.add(win);

          const chajja = new THREE.Mesh(chajjaGeo, concreteDarkMat);
          chajja.position.set(bx, wy + floorH * 0.27, zSign * (depth / 2 + 0.18));
          bGroup.add(chajja);

          const sill = new THREE.Mesh(sillGeo, concreteDarkMat);
          sill.position.set(bx, wy - floorH * 0.26, zSign * (depth / 2 + 0.09));
          bGroup.add(sill);
        }
      }

      for (const bz of [-depth * 0.24, depth * 0.24]) {
        for (const xSign of [-1, 1]) {
          const sWin = new THREE.Mesh(sideWinGeo, glassWindowMat);
          sWin.position.set(xSign * (width / 2 + 0.04), wy, bz);
          markForBloom(sWin);
          bGroup.add(sWin);

          const sChajja = new THREE.Mesh(sideChajjaGeo, concreteDarkMat);
          sChajja.position.set(xSign * (width / 2 + 0.18), wy + floorH * 0.25, bz);
          bGroup.add(sChajja);
        }
      }

      if (f === 0) {
        // Ground-floor commercial canopy beam
        const canopy = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(width * 0.94, 0.18, 1.35)), woodAccentMat);
        canopy.position.set(0, floorH - 0.15, depth / 2 + 0.65);
        bGroup.add(canopy);
      }

      if (f === 1) {
        // Warm timber architectural louver panel accent
        const slatGeo = trackGeo(new THREE.BoxGeometry(width * 0.26, floorH * 0.56, 0.22));
        const slatMesh = new THREE.Mesh(slatGeo, woodAccentMat);
        slatMesh.position.set(width * 0.32, wy, depth / 2 + 0.10);
        bGroup.add(slatMesh);
      }
    }

    if (hasBalcony) {
      // Open-rail cantilevered concrete balcony (deck + metal/timber rail + vertical balusters)
      const deckGeo = trackGeo(new THREE.BoxGeometry(width * 0.48, 0.18, 1.35));
      const deck = new THREE.Mesh(deckGeo, concreteDarkMat);
      deck.position.set(-width * 0.16, floorH + 0.08, depth / 2 + 0.65);
      bGroup.add(deck);

      const railGeo = trackGeo(new THREE.BoxGeometry(width * 0.48, 0.08, 0.08));
      const rail = new THREE.Mesh(railGeo, roofEquipmentMat);
      rail.position.set(-width * 0.16, floorH + 0.95, depth / 2 + 1.28);
      bGroup.add(rail);

      const postGeo = trackGeo(new THREE.CylinderGeometry(0.035, 0.035, 0.85, 6));
      for (let bp = -3; bp <= 3; bp++) {
        const post = new THREE.Mesh(postGeo, roofEquipmentMat);
        post.position.set(-width * 0.16 + bp * (width * 0.072), floorH + 0.52, depth / 2 + 1.28);
        bGroup.add(post);
      }
    }

    const parapetGeo = trackGeo(new THREE.BoxGeometry(width + 0.25, 0.65, depth + 0.25));
    const parapetMesh = new THREE.Mesh(parapetGeo, concreteDarkMat);
    parapetMesh.position.set(0, height + 0.32, 0);
    bGroup.add(parapetMesh);

    // Rooftop Mechanical Units: Raised tank stand + ribbed Sintex tank + AC condenser unit
    const standGeo = trackGeo(new THREE.BoxGeometry(2.4, 0.4, 2.4));
    const stand = new THREE.Mesh(standGeo, concreteDarkMat);
    stand.position.set(-width * 0.25, height + 0.65, -depth * 0.2);
    bGroup.add(stand);

    const tankGeo = trackGeo(new THREE.CylinderGeometry(1.12, 1.15, 1.85, 16));
    const tank = new THREE.Mesh(tankGeo, roofEquipmentMat);
    tank.position.set(-width * 0.25, height + 1.75, -depth * 0.2);
    bGroup.add(tank);

    const acGeo = trackGeo(new THREE.BoxGeometry(1.35, 0.95, 0.95));
    const ac = new THREE.Mesh(acGeo, roofEquipmentMat);
    ac.position.set(width * 0.25, height + 0.88, -depth * 0.15);
    bGroup.add(ac);

    // Rooftop Blinking Aviation Warning Beacon
    const beaconGeo = trackGeo(new THREE.SphereGeometry(0.22, 10, 8));
    const beacon = new THREE.Mesh(beaconGeo, beaconRedMat);
    beacon.position.set(0, height + 1.85, 0);
    markForBloom(beacon);
    bGroup.add(beacon);
    beaconLights.push(beacon);

    return bGroup;
  }

  // Left Building (X = -26m, Z = 6m)
  const leftBuilding = createNeighborBuilding(16.0, 14.0, 9.5, 2, true);
  leftBuilding.position.set(-26.0, 0, 6.0);
  group.add(leftBuilding);

  const leftWallGeo = trackGeo(new THREE.BoxGeometry(16.0, 1.4, 0.3));
  const leftWall = new THREE.Mesh(leftWallGeo, wallBoundaryMat);
  leftWall.position.set(-26.0, 0.7, 14.5);
  group.add(leftWall);

  // Right Building (X = +26m, Z = 6m)
  const rightBuilding = createNeighborBuilding(16.0, 14.0, 10.0, 2, false);
  rightBuilding.position.set(26.0, 0, 6.0);
  group.add(rightBuilding);

  const rightWallGeo = trackGeo(new THREE.BoxGeometry(16.0, 1.4, 0.3));
  const rightWall = new THREE.Mesh(rightWallGeo, wallBoundaryMat);
  rightWall.position.set(26.0, 0.7, 14.5);
  group.add(rightWall);

  const hedgeGeo = trackGeo(new THREE.BoxGeometry(15.0, 0.8, 0.5));
  const hedge = new THREE.Mesh(hedgeGeo, turfMat);
  hedge.position.set(26.0, 0.4, 15.0);
  group.add(hedge);

  // ───────────────────────────────────────────────────────────────────────────
  // 3. ASYMMETRICAL ORGANIC INDIAN STREET TREES & STREETLIGHTS (SPLINE-CONTOURED)
  // ───────────────────────────────────────────────────────────────────────────
  // Staggered, non-symmetrical tree placement strictly contoured along the curved OSM road spline
  // Guarantees zero encroachment onto the asphalt regardless of road bends
  const leftTreeSs = [16.0, 30.0, 46.0, 62.0, 78.0, 96.0, 114.0];
  const rightTreeSs = [22.0, 37.0, 53.0, 69.0, 86.0, 105.0, 124.0];
  const speciesList: ("gulmohar" | "neem" | "ashoka")[] = ["gulmohar", "neem", "ashoka", "neem", "gulmohar"];

  let tIdx = 0;
  // Left side trees (staggered along -normal)
  for (const s of leftTreeSs) {
    if (s > osmRoadSpline.totalLength - 10.0) break;
    const species = speciesList[tIdx % speciesList.length];
    const tree = createTreeMesh(species);
    const scale = 0.88 + (Math.sin(s * 1.5) + 1) * 0.16; // 0.88 to 1.20 natural scale
    tree.scale.set(scale, scale, scale);

    const pose = osmRoadSpline.getPoseAtDistance(s);
    const lateralDist = -(roadCorridorHalfWidth + 1.8 + (Math.sin(s * 2.3) * 0.35));
    const treePos = pose.position.clone().addScaledVector(pose.normal, lateralDist);
    tree.position.set(treePos.x, 0, treePos.z);
    tree.rotation.y = (s * 0.53) % (Math.PI * 2);
    group.add(tree);

    // Soft ambient occlusion ground contact shadow
    const tShadow = new THREE.Mesh(treeShadowGeo, aoShadowMat);
    tShadow.position.set(treePos.x, 0.015, treePos.z);
    tShadow.userData.excludeFromPlanarReflection = true;
    group.add(tShadow);

    tIdx++;
  }

  // Right side trees (staggered along +normal)
  for (const s of rightTreeSs) {
    if (s > osmRoadSpline.totalLength - 10.0) break;
    const species = speciesList[(tIdx + 1) % speciesList.length];
    const tree = createTreeMesh(species);
    const scale = 0.85 + (Math.cos(s * 1.7) + 1) * 0.17;
    tree.scale.set(scale, scale, scale);

    const pose = osmRoadSpline.getPoseAtDistance(s);
    const lateralDist = roadCorridorHalfWidth + 1.8 + (Math.cos(s * 2.1) * 0.35);
    const treePos = pose.position.clone().addScaledVector(pose.normal, lateralDist);
    tree.position.set(treePos.x, 0, treePos.z);
    tree.rotation.y = (s * 0.71) % (Math.PI * 2);
    group.add(tree);

    // Soft ambient occlusion ground contact shadow
    const tShadow = new THREE.Mesh(treeShadowGeo, aoShadowMat);
    tShadow.position.set(treePos.x, 0.015, treePos.z);
    tShadow.userData.excludeFromPlanarReflection = true;
    group.add(tShadow);

    tIdx++;
  }

  // Modern Architectural Streetlights with Physics-Based Downward Expanding Cones
  // Placed strictly along the road normal on the verge (curbOffset = 4.0m)
  // Arm overhangs inward (1.14m), placing lantern head at 2.86m from centerline (over gutter/curb)
  // NEVER encroaches into the road asphalt.
  const coneHeight = 5.8;
  const coneRadiusTop = 0.08;
  const coneRadiusBottom = 2.9;
  const coneGeo = trackGeo(new THREE.CylinderGeometry(coneRadiusTop, coneRadiusBottom, coneHeight, 20, 4, true));
  const poolGeo = trackGeo(new THREE.PlaneGeometry(coneRadiusBottom * 2.1, coneRadiusBottom * 2.1));
  poolGeo.rotateX(-Math.PI / 2);

  const lampDistances = [14.0, 36.0, 58.0, 80.0];
  const curbOffset = roadCorridorHalfWidth + 0.8; // 4.0m from road centerline (safely on the verge)

  for (const s of lampDistances) {
    const pose = osmRoadSpline.getPoseAtDistance(s);

    for (const side of [-1, 1]) {
      const lamp = createStreetLightMesh();
      lamp.scale.set(0.95, 0.95, 0.95);

      // Pole position on verge
      const polePos = pose.position.clone().addScaledVector(pose.normal, side * curbOffset);
      lamp.position.set(polePos.x, 0, polePos.z);

      // Arm extends along local +X in createStreetLightMesh.
      // For left side (side === -1), pointing along +normal points inward toward road centerline.
      // For right side (side === 1), pointing along -normal points inward toward road centerline.
      lamp.rotation.y = side === -1 ? pose.heading : pose.heading + Math.PI;
      group.add(lamp);

      // Overhanging lantern head world position (arm extends inward by 1.14m)
      const bulbOffset = side * (curbOffset - 1.14);
      const bulbPos = pose.position.clone().addScaledVector(pose.normal, bulbOffset);

      // Downward Volumetric Light Beam: Narrow at lantern head (Y=5.8m), wide at pavement (Y=0m)
      const cone = new THREE.Mesh(coneGeo, lightConeMat);
      cone.position.set(bulbPos.x, coneHeight / 2, bulbPos.z);
      cone.userData.excludeFromPlanarReflection = true;
      group.add(cone);

      // Warm Illuminated Pavement Pool directly below the lantern head
      const pool = new THREE.Mesh(poolGeo, lightPoolMat);
      pool.position.set(bulbPos.x, 0.04, bulbPos.z);
      pool.userData.excludeFromPlanarReflection = true;
      group.add(pool);
    }
  }

  // Batch all static neighborhood buildings, trees, tree shadows, lamps, volumetric cones, sidewalks & curbs
  // by shared material so Night reflection/bloom passes draw ~15 batches instead of ~170+ individual parts.
  mergeStaticMeshesByMaterial(group, {
    skipSet: new Set(beaconLights),
    trackGeo,
  });

  // GPU-Instanced Bazaar String Lights & Roadside Indian Stalls
  const bazaarInstancedProps = createBazaarInstancedProps(initialDark);
  group.add(bazaarInstancedProps.group);

  // Dynamic Day/Night & Weather-Responsive Atmospheric Lighting & Material State
  let currentIsDark = initialDark;
  let currentIsRaining = false;

  const applyAtmosphere = () => {
    // Turf: darkens and softens when wet
    turfMat.color.setHex(
      currentIsDark
        ? (currentIsRaining ? 0x081710 : 0x0f291e)
        : (currentIsRaining ? 0x1b422a : 0x245838)
    );
    turfMat.roughness = currentIsRaining ? 0.60 : 0.88;

    // Concrete & Curb: slick wet asphalt effect with specular reflection
    concreteDarkMat.color.setHex(
      currentIsDark
        ? (currentIsRaining ? 0x121720 : 0x1e2530)
        : (currentIsRaining ? 0x1e293b : 0x334155)
    );
    concreteDarkMat.roughness = currentIsRaining ? 0.22 : 0.75;
    concreteDarkMat.metalness = currentIsRaining ? 0.35 : 0.15;

    limestoneWarmMat.color.setHex(
      currentIsDark
        ? (currentIsRaining ? 0x22262d : 0x333842)
        : (currentIsRaining ? 0xcbd5e1 : 0xe2e8f0)
    );
    limestoneWarmMat.roughness = currentIsRaining ? 0.40 : 0.85;

    wallBoundaryMat.color.setHex(currentIsDark ? 0x1e293b : 0x64748b);

    // Cracked Asphalt Road Deck & Wet Planar Reflection Intensity
    crackedAsphaltMat.color.setHex(
      currentIsDark
        ? (currentIsRaining ? 0x10141c : 0x181f2c)
        : (currentIsRaining ? 0x18202c : 0x262e3d)
    );
    crackedAsphaltMat.roughness = currentIsRaining ? 0.22 : 0.94;
    crackedAsphaltMat.metalness = currentIsRaining ? 0.35 : 0.05;

    wetRoadReflMat.uniforms.uWetness.value = currentIsDark
      ? (currentIsRaining ? 0.95 : 0.78)
      : (currentIsRaining ? 0.58 : 0.06);
    wetRoadReflMat.uniforms.uRainStrength.value = currentIsRaining ? 1.0 : 0.22;

    // Sidewalks & Curb Edge: slick wet appearance when raining
    sidewalkMat.color.setHex(
      currentIsDark
        ? (currentIsRaining ? 0x141a24 : 0x1f2733)
        : (currentIsRaining ? 0x94a3b8 : 0xcbd5e1)
    );
    sidewalkMat.roughness = currentIsRaining ? 0.32 : 0.82;
    sidewalkMat.metalness = currentIsRaining ? 0.28 : 0.08;

    curbEdgeMat.color.setHex(
      currentIsDark
        ? (currentIsRaining ? 0x1a202c : 0x2d3748)
        : (currentIsRaining ? 0x64748b : 0x94a3b8)
    );

    // Courtyard Plaza Base
    plazaMat.color.setHex(
      currentIsDark
        ? (currentIsRaining ? 0x101724 : 0x1a2230)
        : (currentIsRaining ? 0xcbd5e1 : 0xe2e8f0)
    );
    plazaMat.roughness = currentIsRaining ? 0.30 : 0.78;
    plazaMat.metalness = currentIsRaining ? 0.35 : 0.10;

    // Building Window Lighting: Emissive interior pane map with Bloom at night, sky mirror by day
    glassWindowMat.color.setHex(currentIsDark ? 0xffffff : 0x38bdf8);
    glassWindowMat.roughness = currentIsDark ? 0.32 : 0.08;
    glassWindowMat.metalness = currentIsDark ? 0.2 : 0.85;
    glassWindowMat.clearcoat = currentIsDark ? 0.45 : 1.0;
    glassWindowMat.emissive.setHex(currentIsDark ? 0xfde047 : 0x0369a1);
    glassWindowMat.emissiveMap = currentIsDark ? nightWindowEmissiveMap : null;
    glassWindowMat.emissiveIntensity = currentIsDark ? 2.4 : 0.14;
    glassWindowMat.needsUpdate = true;

    // Volumetric Streetlight Cones & Drifting Light Fog Mist
    const beamsActive = currentIsDark || currentIsRaining;
    lightConeMat.visible = beamsActive;
    lightPoolMat.visible = beamsActive;
    lightFogMat.visible = beamsActive;

    if (currentIsDark) {
      lightConeMat.uniforms.uIntensity.value = currentIsRaining ? 0.42 : 0.30;
      lightPoolMat.uniforms.uIntensity.value = currentIsRaining ? 0.44 : 0.28;
      lightFogMat.uniforms.uIntensity.value = currentIsRaining ? 0.22 : 0.14;
      lightFogMat.uniforms.uColor.value.setHex(0x60a5fa);
    } else if (currentIsRaining) {
      lightConeMat.uniforms.uIntensity.value = 0.12;
      lightPoolMat.uniforms.uIntensity.value = 0.10;
      lightFogMat.uniforms.uIntensity.value = 0.16;
      lightFogMat.uniforms.uColor.value.setHex(0xcbd5e1);
    } else {
      lightConeMat.uniforms.uIntensity.value = 0.0;
      lightPoolMat.uniforms.uIntensity.value = 0.0;
      lightFogMat.uniforms.uIntensity.value = 0.0;
    }

    bazaarInstancedProps.setNightMode(currentIsDark);
    bazaarInstancedProps.setWeatherMode(currentIsRaining);
  };

  // Initial atmosphere setup matching creation mode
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
    elapsed += delta;
    // Pulse rooftop aviation red beacons & drift volumetric light fog
    const pulse = 0.5 + Math.sin(elapsed * 4.0) * 0.5;
    beaconRedMat.opacity = pulse > 0.4 ? 1.0 : 0.2;
    lightConeMat.uniforms.uTime.value = elapsed;
    lightPoolMat.uniforms.uTime.value = elapsed;
    lightFogMat.uniforms.uTime.value = elapsed;
    wetRoadReflMat.uniforms.uTime.value = elapsed;
    bazaarInstancedProps.update(delta);
  };

  const setPlanarReflectionTexture = (tex: THREE.Texture) => {
    wetRoadReflMat.uniforms.tReflection.value = tex;
  };

  const dispose = () => {
    bazaarInstancedProps.dispose();
    for (const m of materials) m.dispose();
    for (const g of geometries) g.dispose();
    group.clear();
  };

  return { group, setNightMode, setWeatherMode, setPlanarReflectionTexture, update, dispose };
}
