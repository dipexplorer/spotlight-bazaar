import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  BannerStyle,
  CategoryId,
  DrivewayVehicle,
  FacadeTheme,
  GardenStyle,
  LightingStyle,
  WallAccent,
} from "@/types";
import { FACADE_THEME_PRESETS } from "@/lib/constants/plotUpgrades";
import {
  getWindowEmissiveMap,
  pbrAlloyMetal,
  pbrAsphalt,
  pbrBark,
  pbrBrick,
  pbrCarPaint,
  pbrCarbonFiber,
  pbrChrome,
  pbrCrackedAsphalt,
  pbrEmissiveNeonSign,
  pbrEmissiveTaillight,
  pbrFoliage,
  pbrGlass,
  pbrGlossyPaint,
  pbrPaintedOldWall,
  pbrRoofTile,
  pbrRubber,
  pbrSolarPanel,
  pbrStonePaver,
  pbrStucco,
  pbrTurf,
  pbrWater,
  pbrWood,
} from "@/components/map3d/pbrMaterials";
import { markForBloom } from "@/components/map3d/selectiveBloom";
import { createVolumetricBeamMaterial } from "@/components/map3d/volumetricLights";
import {
  createBarrelVaultCanopyGeometry,
  createBeveledProfileGeometry,
  createCurvedCanopyGeometry,
  createRealWheel,
  createWheelArchFlareGeometry,
  mergeStaticMeshesByMaterial,
} from "@/components/map3d/highPolyVehicleMeshes";

const PRESERVED_PLOT_PART_NAMES = new Set([
  "plot_base_plinth",
  "plot_apron",
  "plot_accent_led",
  "default_architectural_wall_accent",
  "default_architectural_planter",
  "default_architectural_vehicle",
]);

/**
 * Contact shadow plane helper to give tangible grounding to 3D objects
 */
export function createGroundShadow(width: number, length: number): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(width, length);
  const mat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(geo, mat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  shadow.userData.excludeFromPlanarReflection = true;
  return shadow;
}

/**
 * Builds authentic paved 3D asphalt avenue with sidewalks, painted curbs,
 * dashed centerline, and zebra crossings connecting the town street.
 */
export function createPavedStreetMesh(length = 280, roadWidth = 10, sidewalkWidth = 3.5): THREE.Group {
  const street = new THREE.Group();
  street.name = "high_street_paved_avenue";

  const asphaltMat = pbrCrackedAsphalt(0x1e293b, 6, 2, { roadMarkings: true }); // Cracked aggregate asphalt
  const sidewalkMat = pbrStonePaver(0x94a3b8, 12, 2, 0.08); // Concrete stone pavers
  const yellowCurbMat = pbrStucco(0xfacc15, 2, 1, 0.65); // Safety yellow curb paint
  const blackCurbMat = pbrStucco(0x0f172a, 2, 1, 0.72); // Black curb paint
  const whitePaintMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55 });
  const turfMat = pbrTurf(0x15803d, 8, 4); // Lush lawn green

  // 0. High Street Manicured Turf Corridor (spans the commercial district only, preserving authentic OSM everywhere else)
  const corridorTurf = new THREE.Mesh(
    new THREE.BoxGeometry(length + 30, 0.04, roadWidth + sidewalkWidth * 2 + 52),
    turfMat
  );
  corridorTurf.position.set(0, 0.02, 0);
  street.add(corridorTurf);

  // 1. Asphalt Road Surface (slight elevation y = 0.08 above terrain)
  const roadGeo = new THREE.BoxGeometry(length, 0.16, roadWidth);
  const road = new THREE.Mesh(roadGeo, asphaltMat);
  road.position.set(0, 0.08, 0);
  street.add(road);

  // 2. Dashed White Center Line
  const dashCount = Math.floor(length / 6);
  for (let i = 0; i < dashCount; i++) {
    const dash = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.02, 0.22), whitePaintMat);
    dash.position.set(-length / 2 + 3.0 + i * 6.0, 0.17, 0);
    street.add(dash);
  }

  // 3. Yellow/Black Checkered Curbs along both edges
  const curbSegments = Math.floor(length / 2);
  for (const side of [-1, 1]) {
    const curbZ = side * (roadWidth / 2 + 0.18);
    for (let i = 0; i < curbSegments; i++) {
      const curbMat = i % 2 === 0 ? yellowCurbMat : blackCurbMat;
      const curb = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.22, 0.36), curbMat);
      curb.position.set(-length / 2 + 1.0 + i * 2.0, 0.12, curbZ);
      street.add(curb);
    }

    // 4. Concrete Sidewalk / Footpath on each side
    const walkZ = side * (roadWidth / 2 + 0.36 + sidewalkWidth / 2);
    const walk = new THREE.Mesh(new THREE.BoxGeometry(length, 0.2, sidewalkWidth), sidewalkMat);
    walk.position.set(0, 0.1, walkZ);
    street.add(walk);
  }

  // 5. Zebra Pedestrian Crossing near the center (X = 0)
  for (let s = -3; s <= 3; s++) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.02, roadWidth - 1.2), whitePaintMat);
    stripe.position.set(s * 1.4, 0.17, 0);
    street.add(stripe);
  }

  // 6. Smooth rounded cul-de-sac transition caps at both ends
  for (const endSign of [-1, 1]) {
    const endCap = new THREE.Mesh(
      new THREE.CylinderGeometry(roadWidth / 2 + sidewalkWidth, roadWidth / 2 + sidewalkWidth, 0.16, 24, 1, false, 0, Math.PI),
      asphaltMat
    );
    endCap.rotation.z = Math.PI / 2;
    endCap.rotation.x = endSign === 1 ? -Math.PI / 2 : Math.PI / 2;
    endCap.position.set(endSign * (length / 2), 0.08, 0);
    street.add(endCap);
  }

  return street;
}

/**
 * Helper to construct bold, glowing 3D architectural letters for "NERQIVA"
 */
function createLetter3D(char: string, mat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const d = 0.18; // Dimensional depth
  const t = 0.09; // Clean architectural stroke thickness
  const h = 0.90; // Letter height
  const w = 0.54; // Letter width

  const addBar = (bx: number, by: number, bw: number, bh: number, rotZ = 0) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, d), mat);
    mesh.position.set(bx, by, 0);
    if (rotZ !== 0) mesh.rotation.z = rotZ;
    g.add(mesh);
  };

  switch (char) {
    case "N": {
      // Clean left & right vertical uprights
      addBar(-w / 2 + t / 2, h / 2, t, h);
      addBar(w / 2 - t / 2, h / 2, t, h);
      // Diagonal from top-left to bottom-right (\ slope, positive rotation in Three.js)
      const spanW = w - t;
      const diagLenN = Math.hypot(spanW, h);
      const angleN = Math.atan2(spanW, h);
      addBar(0, h / 2, t, diagLenN, angleN);
      break;
    }
    case "E": {
      addBar(-w / 2 + t / 2, h / 2, t, h);
      addBar(t / 2, h - t / 2, w - t, t);
      addBar(0, h * 0.5, w * 0.72, t);
      addBar(t / 2, t / 2, w - t, t);
      break;
    }
    case "R": {
      // Left vertical stem
      addBar(-w / 2 + t / 2, h / 2, t, h);
      // Upper loop (top, right, bottom)
      addBar(t / 2, h - t / 2, w - t, t);
      addBar(w / 2 - t / 2, h * 0.72, t, h * 0.44);
      addBar(t / 2, h * 0.5, w - t, t);
      // Diagonal leg from loop junction to bottom right (\ slope, positive rotation)
      const legW = w * 0.48;
      const legH = h * 0.48;
      const diagLenR = Math.hypot(legW, legH);
      const angleR = Math.atan2(legW, legH);
      addBar(w * 0.20, h * 0.24, t, diagLenR, angleR);
      break;
    }
    case "Q": {
      // O-ring bounds
      addBar(-w / 2 + t / 2, h / 2, t, h);
      addBar(w / 2 - t / 2, h / 2, t, h);
      addBar(0, h - t / 2, w, t);
      addBar(0, t / 2, w, t);
      // Clean architectural Q tail breaking through bottom-right (\ slope, positive rotation)
      addBar(w * 0.25, t * 0.3, t * 1.1, h * 0.38, Math.PI / 4);
      break;
    }
    case "I": {
      addBar(0, h / 2, t, h);
      addBar(0, h - t / 2, w * 0.7, t);
      addBar(0, t / 2, w * 0.7, t);
      break;
    }
    case "V": {
      const diagLenV = Math.hypot(w / 2, h);
      const angleV = Math.atan2(w / 2, h);
      addBar(-w / 4, h / 2, t, diagLenV, angleV);
      addBar(w / 4, h / 2, t, diagLenV, -angleV);
      break;
    }
    case "A": {
      const diagLenA = Math.hypot(w / 2, h);
      const angleA = Math.atan2(w / 2, h);
      addBar(-w / 4, h / 2, t, diagLenA, -angleA);
      addBar(w / 4, h / 2, t, diagLenA, angleA);
      addBar(0, h * 0.38, w * 0.55, t);
      break;
    }
  }
  return g;
}

/**
 * Builds automated dynamic access road / commercial driveway connecting
 * Nerqiva Studio directly to the nearest mapped OpenStreetMap road network.
 * Features smooth alignment curvature (-18.65° bend) and width narrowing (5.6m to 3.6m)
 * that perfectly lines up with the OpenStreetMap road lines, feathering height and color
 * directly into the 2D basemap street corridor with ZERO breaking points and ZERO open cuts.
 */
/**
 * Builds automated, seamlessly blended access road connecting Nerqiva Studio directly to OpenStreetMap.
 * Features:
 * - Mathematical monotonic cubic Bezier transition curve aligning heading directly with the OSM street.
 * - Width smoothly narrows from 5.6m (studio gateway) to 3.6m (OSM street casing spacing).
 * - Height feathers down to 0.0001m (flush with terrain plane).
 * - 4-component RGBA vertex color and alpha dissolution: seamlessly dissolves into the underlying vector street.
 * - Continuous dual casing borders matching OpenStreetMap casing lines with zero visible seam or open cut.
 * - Raised granite curbs, light sidewalks, and modern architectural streetlights near the studio grounds.
 */
export function createAccessRoadConnectorMesh(
  totalLength = 89.35,
  startOffset = 14.0,
  roadWidth = 5.6,
  sidewalkWidth = 1.1,
  isDark = false
): THREE.Group {
  const roadGroup = new THREE.Group();
  roadGroup.name = "automated_road_connector";

  // Street lighting is unified and procedurally placed along the OSM road spline in streetNeighborhood.ts
  return roadGroup;
}

/**
 * Builds authentic Ultra-Premium Architectural Flagship Pavilion for NERQIVA Studio.
 * Flagship Business Pavilion of Nerqiva Studio in North Guwahati, Assam.
 * Features:
 * - Cantilevered 2-story glass & composite architecture
 * - Luminous 3D dimensional "NERQIVA" architectural signage
 * - Floor-to-ceiling panoramic showroom with glowing workstation screens
 * - Reflecting water pool with stepping stones
 * - Runway LED ground strip lights
 * - Sculpted electric sports coupe in private carport
 * - Rooftop sky-terrace with teak pergola, lounge, & solar canopy
 */
export function createNerqivaVillaMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = "nerqiva_3d_villa";

  // Luxury Physical & Procedural PBR Architectural Materials
  const basaltMat = pbrStonePaver(0x182132, 4, 3, 0.14); // Charcoal basalt plinth
  const lawnMat = pbrTurf(0x15803d, 4, 4); // Emerald turf
  const drivewayMat = pbrStonePaver(0x334155, 3, 3, 0.12); // Honed dark slate pavers
  const titaniumWhiteMat = pbrStucco(0xf8fafc, 3, 2, 0.58); // Satin matte architectural composite panels (zero blown glare)
  const teakMat = pbrWood(0xb45309, 2, 2); // Golden architectural teak grain
  const darkFrameMat = pbrAlloyMetal(0x334155, 0.36); // Brushed charcoal architectural metal framing
  const showroomGlassMat = pbrGlass(0x38bdf8, { opacity: 0.88, roughness: 0.08, metalness: 0.22 }); // Cyan architectural showroom glass with interior emissive panes
  showroomGlassMat.emissive = new THREE.Color(0x38bdf8);
  showroomGlassMat.emissiveMap = getWindowEmissiveMap(0x38bdf8);
  showroomGlassMat.emissiveIntensity = 0.72;
  const waterMat = pbrWater(0x06b6d4); // Rippled reflecting water pool
  const amberNeonMat = pbrEmissiveNeonSign(0xf59e0b, { intensity: 3.1 }); // Glowing amber neon for NERQIVA signage & cove lights
  const runwayLedMat = pbrEmissiveNeonSign(0xfbbf24, { intensity: 2.5 }); // Runway ground linear LED strips
  const cyanScreenMat = pbrEmissiveNeonSign(0x38bdf8, { intensity: 2.4 }); // Interior developer monitor screens
  const sportsCarMat = pbrCarPaint(0xf8fafc, { metalness: 0.68, roughness: 0.11, clearcoat: 1.0, clearcoatRoughness: 0.02 }); // Ultra-gloss pearl clearcoat automotive finish
  const chromeBumperMat = pbrChrome(0xf8fafc, { roughness: 0.02, envMapIntensity: 2.4 }); // Mirror chrome bumper & exhaust trim
  const carGlassMat = pbrGlass(0x0f172a, { opacity: 0.92, roughness: 0.04, metalness: 0.22 }); // Dark panoramic automotive glass canopy
  const taillightMat = pbrEmissiveTaillight(0xef4444, { intensity: 3.6, segmented: true }); // Full-width red LED lightbar
  const headlightMat = pbrEmissiveTaillight(0xf8fafc, { intensity: 3.2, segmented: false }); // Front LED headlights
  const solarMat = pbrSolarPanel(); // Sapphire solar photovoltaic wafer array
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: new THREE.Color(0xd97706),
    emissiveIntensity: 1.6,
    transparent: true,
    opacity: 0.65,
  }); // Base landmark beacon ring
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: new THREE.Color(0xf59e0b),
    emissiveIntensity: 2.0,
  });
  const carbonMat = pbrCarbonFiber(); // Twill weave carbon fiber aero trim / chassis
  const serverGreenMat = new THREE.MeshStandardMaterial({
    color: 0x22c55e,
    emissive: new THREE.Color(0x16a34a),
    emissiveIntensity: 2.8,
  }); // Enterprise server green activity LEDs
  const caliperMat = pbrCarPaint(0xdc2626, { metalness: 0.45, roughness: 0.25, clearcoat: 0.9 }); // Brembo-style red brake calipers
  const turbineRimMat = pbrAlloyMetal(0xd4d4d8, 0.16); // Machined turbine alloy rims
  const rubberMat = pbrRubber(); // Treaded vulcanized tire rubber
  const whiteMarkingMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.45,
  }); // Parking bay alignment lines
  const clearShowroomGlassMat = pbrGlass(0x38bdf8, { opacity: 0.32, roughness: 0.04, metalness: 0.2 }); // Crystal-clear architectural showroom glass
  const interiorWallMat = pbrStucco(0x182132, 2, 2, 0.68); // Dark obsidian studio interior backdrop

  // =========================================================================
  // ARCHITECTURAL SITE PLAN (Plot: x ∈ [-13, +13] = 26m, z ∈ [-10, +10] = 20m)
  // Every footprint verified with non-overlapping bounding boxes on all sides:
  //   • Ground Floor Studio:   x ∈ [-9.5, +4.5],  z ∈ [-8.2, +1.8]
  //   • Upper Executive Wing:  x ∈ [-10.0, +5.5], z ∈ [-8.2, +3.4]
  //   • Executive Carport+Car: x ∈ [+6.6, +11.4], z ∈ [-0.4, +6.0] (2.1m clear of building!)
  //   • Reflecting Water Pool: x ∈ [-10.5, -5.9], z ∈ [+3.8, +8.2] (2.0m clear of building!)
  //   • Arrival Forecourt:     x ∈ [-4.2, +4.2],  z ∈ [+1.8, +10.0] + carport turn-in apron
  // =========================================================================

  // 0. Soft Ground Contact Shadow
  group.add(createGroundShadow(30, 24));

  // 1. Charcoal Basalt Plinth Base (26m x 20m, y: 0 -> 0.35)
  const plinthGeo = new THREE.BoxGeometry(26, 0.35, 20);
  const plinth = new THREE.Mesh(plinthGeo, basaltMat);
  plinth.name = "plot_base_plinth";
  plinth.position.set(0, 0.175, 0);
  group.add(plinth);

  // Architectural Perimeter Plinth Accent Lighting Ring
  const beaconGeo = new THREE.BoxGeometry(26.4, 0.08, 20.4);
  const beacon = new THREE.Mesh(beaconGeo, beaconMat);
  beacon.name = "plot_accent_led";
  beacon.position.set(0, 0.04, 0);
  group.add(beacon);

  // 2. Manicured Emerald Lawn Inset (sits cleanly on plinth: y: 0.35 -> 0.40)
  const lawnGeo = new THREE.BoxGeometry(25.3, 0.05, 19.3);
  const lawn = new THREE.Mesh(lawnGeo, lawnMat);
  lawn.position.set(0, 0.375, 0);
  group.add(lawn);

  // 3. Honed Slate Arrival Driveway & Carport Turn-In Apron (y: 0.40 -> 0.44)
  // Main arrival court connecting front gate (z=+10.0) directly to studio entrance (z=+1.8)
  const drive = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.04, 8.2), drivewayMat);
  drive.name = "plot_apron";
  drive.position.set(0, 0.42, 5.9);
  group.add(drive);

  // Paved turn-in apron connecting main arrival court seamlessly to the right-side carport bay
  const carportApron = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.04, 3.2), drivewayMat);
  carportApron.position.set(7.8, 0.42, 7.6);
  group.add(carportApron);

  // Runway linear LED ground strips flanking the main driveway (clear of turn-in apron)
  for (let r = 0; r < 4; r++) {
    const ledL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 1.1), runwayLedMat);
    ledL.position.set(-4.08, 0.455, 3.2 + r * 1.85);
    markForBloom(ledL);
    group.add(ledL);
  }
  for (let r = 0; r < 2; r++) {
    const ledR = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 1.1), runwayLedMat);
    ledR.position.set(4.08, 0.455, 3.2 + r * 1.85);
    markForBloom(ledR);
    group.add(ledR);
  }

  // 4. Architectural Reflecting Water Pool (Front-Left Forecourt: x ∈ [-10.5, -5.9], z ∈ [+3.8, +8.2])
  const poolGroup = new THREE.Group();
  poolGroup.name = "default_architectural_planter";
  poolGroup.position.set(-8.2, 0.40, 6.0);

  const poolBorder = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.24, 4.4), basaltMat);
  poolBorder.position.y = 0.12;
  poolGroup.add(poolBorder);

  const water = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.14, 4.0), waterMat);
  water.position.y = 0.18;
  poolGroup.add(water);

  // Floating honed slate stepping stones across water
  for (let s = -1; s <= 1; s++) {
    const stone = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.12, 0.85), drivewayMat);
    stone.position.set(s * 1.25, 0.22, 0);
    poolGroup.add(stone);
  }
  group.add(poolGroup);

  // 5. Dedicated Executive Carport & Sculpted Electric Cyber Coupe
  // Placed cleanly in Right Courtyard: x ∈ [+6.6, +11.4], z ∈ [-0.4, +6.0] (2.1m clear of ground floor, 1.1m clear of upper wing!)
  const carGroup = new THREE.Group();
  carGroup.name = "default_architectural_vehicle";
  carGroup.position.set(9.0, 0.40, 2.8);

  // 5a. Honed Basalt Parking Pad with Bay Guide Lines & Rear Wheel Stops
  const parkingPad = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.06, 6.4), basaltMat);
  parkingPad.position.set(0, 0.03, 0);
  carGroup.add(parkingPad);

  for (const bx of [-1.85, 1.85]) {
    const bayStripe = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.02, 5.2), whiteMarkingMat);
    bayStripe.position.set(bx, 0.07, 0);
    carGroup.add(bayStripe);
  }

  // Rear wheel stops (car faces +Z toward front gate)
  for (const wx of [-0.95, 0.95]) {
    const wheelStop = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.12, 0.20), darkFrameMat);
    wheelStop.position.set(wx, 0.12, -2.35);
    carGroup.add(wheelStop);
  }

  // 5b. Open Cantilevered Architectural Canopy (pylons on outer-right side so building-side & front are 100% open)
  for (const pz of [-2.2, 2.0]) {
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.30, 3.30, 0.42), darkFrameMat);
    pylon.position.set(2.15, 1.65, pz);
    carGroup.add(pylon);

    // Glowing vertical cyan LED accent on inner pylon face
    const pylonLed = new THREE.Mesh(new THREE.BoxGeometry(0.04, 2.20, 0.05), cyanScreenMat);
    pylonLed.position.set(1.98, 1.65, pz);
    carGroup.add(pylonLed);

    // Structural cantilever beam spanning cleanly across the bay
    const beam = new THREE.Mesh(new THREE.BoxGeometry(4.45, 0.20, 0.26), darkFrameMat);
    beam.position.set(0.08, 3.22, pz);
    carGroup.add(beam);
  }

  // Sleek cambered curved aero roof shell with solar photovoltaic glass inlay
  const carportRoofGeo = createCurvedCanopyGeometry(4.8, 6.4, 0.24, 0.12, 22, 0.0);
  const carportRoof = new THREE.Mesh(carportRoofGeo, darkFrameMat);
  carportRoof.position.set(0, 3.36, 0);
  carGroup.add(carportRoof);

  const carportSolarGeo = createCurvedCanopyGeometry(4.2, 5.8, 0.21, 0.04, 20, 0.0);
  const carportSolar = new THREE.Mesh(carportSolarGeo, solarMat);
  carportSolar.position.set(0, 3.45, 0);
  carGroup.add(carportSolar);

  // Flush warm amber underside LED downlights illuminating the sports coupe
  for (const lz of [-1.6, 0, 1.6]) {
    for (const lx of [-0.85, 0.85]) {
      const downlight = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.24), amberNeonMat);
      downlight.position.set(lx, 3.29, lz);
      carGroup.add(downlight);
    }
  }

  // 5c. Sculpted Modern Electric Cyber / Sports Coupe (sits cleanly on pad top y = 0.06, facing +Z)
  const coupeGroup = new THREE.Group();
  coupeGroup.position.set(0, 0.06, 0.05);

  // Carbon lower underbody & aerodynamic side skirts
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.18, 4.4), carbonMat);
  chassis.position.set(0, 0.26, 0);
  coupeGroup.add(chassis);

  // Rear aerodynamic diffuser fins
  for (const dfx of [-0.55, 0, 0.55]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.15, 0.42), carbonMat);
    fin.position.set(dfx, 0.18, -2.08);
    coupeGroup.add(fin);
  }

  // Front aerodynamic splitter
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.06, 0.46), carbonMat);
  splitter.position.set(0, 0.18, 2.08);
  coupeGroup.add(splitter);

  // Sculpted High-Poly Rounded Teardrop Supercar Hull (continuous spline profile + multi-segment bevels)
  const coupeBodyGeo = createBeveledProfileGeometry(
    [
      [-2.06, 0.24],
      [2.08, 0.24],
      [2.16, 0.42],
      [1.82, 0.56],
      [0.86, 0.68],
      [-0.55, 0.72],
      [-1.78, 0.76],
      [-2.06, 0.56],
    ],
    2.0,
    0.14,
    6,
    26
  );
  const coupeBody = new THREE.Mesh(coupeBodyGeo, sportsCarMat);
  coupeGroup.add(coupeBody);

  // Sculpted rear active ducktail aero wing & side aero intakes
  for (const sx of [-1.01, 1.01]) {
    const intake = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.20, 0.55), carbonMat);
    intake.position.set(sx, 0.52, -0.55);
    coupeGroup.add(intake);
  }

  const ducktail = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.08, 0.24), sportsCarMat);
  ducktail.rotation.x = -0.18;
  ducktail.position.set(0, 0.80, -1.98);
  coupeGroup.add(ducktail);

  // Solid dark cockpit core & Rounded Teardrop Panoramic Glass Fastback Bubble
  const cabinCore = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.38, 1.48), carbonMat);
  cabinCore.position.set(0, 0.90, -0.22);
  coupeGroup.add(cabinCore);

  const canopyDomeGeo = createBeveledProfileGeometry(
    [
      [-1.42, 0.70],
      [0.98, 0.64],
      [0.32, 1.14],
      [-0.64, 1.15],
    ],
    1.64,
    0.12,
    5,
    22
  );
  coupeGroup.add(new THREE.Mesh(canopyDomeGeo, carGlassMat));

  // Sculpted Wheel Arch Flares & Digital Side Mirrors
  const coupeArchGeo = createWheelArchFlareGeometry(0.39, 0.24);
  for (const cx of [-0.98, 0.98]) {
    for (const cz of [-1.32, 1.38]) {
      const arch = new THREE.Mesh(coupeArchGeo, sportsCarMat);
      arch.position.set(cx, 0.34, cz);
      coupeGroup.add(arch);
    }

    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.06, 0.12), darkFrameMat);
    mirror.position.set(cx > 0 ? cx + 0.14 : cx - 0.14, 0.84, 0.55);
    coupeGroup.add(mirror);

    const mirrorLed = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.02, 0.08), amberNeonMat);
    mirrorLed.position.set(cx > 0 ? cx + 0.24 : cx - 0.24, 0.84, 0.55);
    coupeGroup.add(mirrorLed);
  }

  // Razor-Sharp Front Blade LED Headlights & Rear Horizon Crimson Taillight Bar
  const frontBlade = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.06, 0.06), headlightMat);
  frontBlade.position.set(0, 0.46, 2.16);
  markForBloom(frontBlade);
  coupeGroup.add(frontBlade);

  for (const hx of [-0.82, 0.82]) {
    const eyeBrow = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 0.32), headlightMat);
    eyeBrow.position.set(hx, 0.50, 2.00);
    markForBloom(eyeBrow);
    coupeGroup.add(eyeBrow);
  }

  const rearBlade = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.06, 0.06), taillightMat);
  rearBlade.position.set(0, 0.72, -2.10);
  markForBloom(rearBlade);
  coupeGroup.add(rearBlade);

  // Mirror Chrome Front Bumper Splitter, Rear Bumper Bar & Twin Chrome Exhausts
  const coupeFrontBumper = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.09, 0.12), chromeBumperMat);
  coupeFrontBumper.position.set(0, 0.24, 2.18);
  coupeGroup.add(coupeFrontBumper);

  const coupeRearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.1, 0.12), chromeBumperMat);
  coupeRearBumper.position.set(0, 0.25, -2.12);
  coupeGroup.add(coupeRearBumper);

  for (const ex of [-0.62, 0.62]) {
    const tailpipe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.14, 10), chromeBumperMat);
    tailpipe.rotation.x = Math.PI / 2;
    tailpipe.position.set(ex, 0.2, -2.18);
    coupeGroup.add(tailpipe);
  }

  // Real Multi-Spoke Turbine Alloy Wheels with Ventilated Discs, Calipers & Chrome Hubs
  for (const wx of [-1.02, 1.02]) {
    for (const wz of [-1.32, 1.38]) {
      const wheel = createRealWheel(
        {
          rubber: rubberMat,
          rim: turbineRimMat,
          chrome: chromeBumperMat,
          caliper: caliperMat,
        },
        0.34,
        0.24,
        { spokes: 5, showCaliper: true, caliperSide: wx > 0 ? -1 : 1 }
      );
      wheel.position.set(wx, 0.34, wz);
      coupeGroup.add(wheel);
    }
  }

  carGroup.add(coupeGroup);

  // 5d. Modern EV Fast-Charging Pedestal (inner-left corner of bay, clear of car doors & building)
  const chargerPost = new THREE.Mesh(new THREE.BoxGeometry(0.30, 1.35, 0.24), darkFrameMat);
  chargerPost.position.set(-2.05, 0.73, 1.9);
  carGroup.add(chargerPost);

  const chargerScreen = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.30, 0.04), cyanScreenMat);
  chargerScreen.position.set(-2.05, 1.08, 2.03);
  carGroup.add(chargerScreen);

  group.add(carGroup);

  // 6. Main Ground Floor Technical Studio Showroom — REAL HOLLOW INTERIOR!
  // Footprint: x ∈ [-9.5, +4.5] (14.0m wide, center -2.5), z ∈ [-8.2, +1.8] (10.0m deep, center -3.2)
  const gPlinth = new THREE.Mesh(new THREE.BoxGeometry(14.4, 0.30, 10.4), basaltMat);
  gPlinth.position.set(-2.5, 0.55, -3.2);
  group.add(gPlinth);

  // Interior Dark Slate Showroom Floor
  const showroomFloor = new THREE.Mesh(new THREE.BoxGeometry(13.6, 0.08, 9.6), interiorWallMat);
  showroomFloor.position.set(-2.5, 0.74, -3.2);
  group.add(showroomFloor);

  // Structural Perimeter Walls (Hollow room so interior tech setup is genuinely visible through front glass!)
  // Rear Wall (z = -8.0)
  const gfBackWall = new THREE.Mesh(new THREE.BoxGeometry(14.0, 3.95, 0.40), titaniumWhiteMat);
  gfBackWall.position.set(-2.5, 2.675, -8.0);
  group.add(gfBackWall);

  // Rear exterior architectural ribbon window (polished back elevation)
  const gfBackGlass = new THREE.Mesh(new THREE.BoxGeometry(9.0, 1.9, 0.10), showroomGlassMat);
  gfBackGlass.position.set(-2.5, 2.75, -8.22);
  group.add(gfBackGlass);

  // Interior Dark Tech Feature Wall with Cyan LED Strip (visible straight through showroom glass!)
  const interiorBackdrop = new THREE.Mesh(new THREE.BoxGeometry(13.2, 3.7, 0.08), interiorWallMat);
  interiorBackdrop.position.set(-2.5, 2.65, -7.74);
  group.add(interiorBackdrop);

  const interiorLedBar = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.08, 0.06), cyanScreenMat);
  interiorLedBar.position.set(-2.5, 3.45, -7.68);
  group.add(interiorLedBar);

  // Left Wall (x = -9.3) + Left Side Window
  const gfLeftWall = new THREE.Mesh(new THREE.BoxGeometry(0.40, 3.95, 10.0), titaniumWhiteMat);
  gfLeftWall.position.set(-9.3, 2.675, -3.2);
  group.add(gfLeftWall);

  const gfLeftGlass = new THREE.Mesh(new THREE.BoxGeometry(0.10, 2.0, 5.2), showroomGlassMat);
  gfLeftGlass.position.set(-9.52, 2.75, -3.2);
  group.add(gfLeftGlass);

  // Right Wall (x = +4.3) + Architectural Glass Window Facing Carport
  const gfRightWall = new THREE.Mesh(new THREE.BoxGeometry(0.40, 3.95, 10.0), titaniumWhiteMat);
  gfRightWall.position.set(4.3, 2.675, -3.2);
  group.add(gfRightWall);

  const gfRightGlass = new THREE.Mesh(new THREE.BoxGeometry(0.10, 2.2, 5.0), showroomGlassMat);
  gfRightGlass.position.set(4.52, 2.75, -3.2);
  group.add(gfRightGlass);

  // Ground Floor Ceiling Slab
  const gfCeiling = new THREE.Mesh(new THREE.BoxGeometry(14.0, 0.20, 10.0), titaniumWhiteMat);
  gfCeiling.position.set(-2.5, 4.55, -3.2);
  group.add(gfCeiling);

  // Front-Left Solid Wall Accent (x ∈ [-9.5, -6.3], behind golden teak louvers)
  const gfFrontLeftWall = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.95, 0.35), titaniumWhiteMat);
  gfFrontLeftWall.position.set(-7.9, 2.675, 1.62);
  group.add(gfFrontLeftWall);

  // Vertical Architectural Golden Teak Louvers (Left Front Facade)
  const louverGroup = new THREE.Group();
  louverGroup.name = "default_architectural_wall_accent";
  for (let s = 0; s < 7; s++) {
    const louver = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.75, 0.20), teakMat);
    louver.position.set(-9.15 + s * 0.44, 2.68, 1.88);
    louverGroup.add(louver);
  }
  group.add(louverGroup);

  // 6a. High-Tech Enterprise Server Rack (100% Visible Inside Showroom!)
  const serverRack = new THREE.Mesh(new THREE.BoxGeometry(1.3, 2.7, 0.85), carbonMat);
  serverRack.position.set(-5.0, 2.13, -3.2);
  group.add(serverRack);

  const rackGlass = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.5, 0.04), clearShowroomGlassMat);
  rackGlass.position.set(-5.0, 2.13, -2.75);
  group.add(rackGlass);

  for (let u = 0; u < 7; u++) {
    const slotY = 1.05 + u * 0.34;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.20, 0.04), darkFrameMat);
    blade.position.set(-5.0, slotY, -2.78);
    group.add(blade);

    for (let ledI = 0; ledI < 4; ledI++) {
      const ledM = ledI === 0 ? serverGreenMat : ledI === 1 ? cyanScreenMat : ledI === 2 ? serverGreenMat : amberNeonMat;
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.02), ledM);
      led.position.set(-5.36 + ledI * 0.24, slotY, -2.74);
      group.add(led);
    }
  }

  // 6b. Holographic Architecture Display Podium (Right inside front panoramic glass)
  const podium = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 0.85, 16), darkFrameMat);
  podium.position.set(-1.8, 1.20, -0.2);
  group.add(podium);

  const holoBase = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.05, 16), cyanScreenMat);
  holoBase.position.set(-1.8, 1.65, -0.2);
  group.add(holoBase);

  const holoPrism = new THREE.Mesh(new THREE.OctahedronGeometry(0.28), cyanScreenMat);
  holoPrism.position.set(-1.8, 2.02, -0.2);
  group.add(holoPrism);

  // 6c. Interior Ultrawide Developer Workstations (Clearly visible through front glass)
  for (let d = 0; d < 2; d++) {
    const wx = -2.8 + d * 2.4;
    const desk = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.08, 0.85), darkFrameMat);
    desk.position.set(wx, 1.55, -3.2);
    group.add(desk);

    // Desk legs
    for (const lx of [-0.85, 0.85]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.77, 0.75), darkFrameMat);
      leg.position.set(wx + lx, 1.16, -3.2);
      group.add(leg);
    }

    // Ultrawide glowing developer monitor
    const monitor = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.48, 0.05), cyanScreenMat);
    monitor.position.set(wx, 2.05, -3.35);
    group.add(monitor);
  }

  // 6d. Panoramic Floor-to-Ceiling Showroom Glass Front (x ∈ [-6.3, +1.0], z = +1.76)
  const glassW = 7.3;
  const glassH = 3.55;
  const glass = new THREE.Mesh(new THREE.BoxGeometry(glassW, glassH, 0.08), clearShowroomGlassMat);
  glass.position.set(-2.65, 2.60, 1.76);
  group.add(glass);

  // Architectural dark steel frame & vertical mullions
  const frameTop = new THREE.Mesh(new THREE.BoxGeometry(glassW + 0.16, 0.12, 0.22), darkFrameMat);
  frameTop.position.set(-2.65, 4.40, 1.76);
  group.add(frameTop);

  const frameBottom = new THREE.Mesh(new THREE.BoxGeometry(glassW + 0.16, 0.12, 0.22), darkFrameMat);
  frameBottom.position.set(-2.65, 0.80, 1.76);
  group.add(frameBottom);

  for (const mx of [-6.3, -3.87, -1.43, 1.0]) {
    const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.10, glassH + 0.08, 0.18), darkFrameMat);
    mullion.position.set(mx, 2.60, 1.76);
    group.add(mullion);
  }

  // 6e. Cantilevered Black Steel Entrance Portal & Double Glass Doors (x ∈ [+1.0, +4.5], center +2.75)
  const portalL = new THREE.Mesh(new THREE.BoxGeometry(0.38, 3.65, 0.42), darkFrameMat);
  portalL.position.set(1.20, 2.62, 1.84);
  group.add(portalL);

  const portalR = new THREE.Mesh(new THREE.BoxGeometry(0.38, 3.65, 0.42), darkFrameMat);
  portalR.position.set(4.30, 2.62, 1.84);
  group.add(portalR);

  const portalTop = new THREE.Mesh(new THREE.BoxGeometry(3.48, 0.35, 0.42), darkFrameMat);
  portalTop.position.set(2.75, 4.30, 1.84);
  group.add(portalTop);

  const doubleDoors = new THREE.Mesh(new THREE.BoxGeometry(2.72, 3.30, 0.08), clearShowroomGlassMat);
  doubleDoors.position.set(2.75, 2.45, 1.84);
  group.add(doubleDoors);

  // Teak Architectural Door Handles
  for (const hx of [2.52, 2.98]) {
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.25, 0.14), teakMat);
    handle.position.set(hx, 2.25, 1.94);
    group.add(handle);
  }

  // Entrance Canopy Overhang with Recessed Warm Downlights
  const entranceCanopy = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.18, 2.0), darkFrameMat);
  entranceCanopy.position.set(2.75, 4.42, 2.70);
  group.add(entranceCanopy);

  for (const lx of [1.85, 3.65]) {
    const downlight = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 0.24), amberNeonMat);
    downlight.position.set(lx, 4.31, 2.85);
    group.add(downlight);
  }

  // 7. Floating Upper Executive Studio Wing (Cantilevered 1.6m Forward)
  // Footprint: x ∈ [-10.0, +5.5] (15.5m wide, center -2.25), z ∈ [-8.2, +3.4] (11.6m deep, center -2.4)
  const upperFloorW = 15.5;
  const upperFloorD = 11.6;
  const upperCenterX = -2.25;
  const upperCenterZ = -2.4;
  const upperFloor = new THREE.Mesh(new THREE.BoxGeometry(upperFloorW, 3.6, upperFloorD), titaniumWhiteMat);
  upperFloor.position.set(upperCenterX, 6.45, upperCenterZ);
  group.add(upperFloor);

  // Continuous Recessed Warm Amber LED Cove Light cleanly under the cantilever lip
  const coveLed = new THREE.Mesh(new THREE.BoxGeometry(upperFloorW - 0.5, 0.08, 0.12), amberNeonMat);
  coveLed.position.set(upperCenterX, 4.61, 3.28);
  markForBloom(coveLed);
  group.add(coveLed);

  // Upper Floor Architectural Ribbon Windows on ALL FOUR SIDES (ZERO overlap with signage!)
  // Front-Left Ribbon Glass (x ∈ [-9.5, -2.5], 0.73m clear gap before NERQIVA sign!)
  const upperGlassFront = new THREE.Mesh(new THREE.BoxGeometry(7.0, 2.1, 0.10), showroomGlassMat);
  upperGlassFront.position.set(-6.0, 6.45, 3.45);
  markForBloom(upperGlassFront);
  group.add(upperGlassFront);

  const upperGlassFrameF = new THREE.Mesh(new THREE.BoxGeometry(7.16, 2.24, 0.06), darkFrameMat);
  upperGlassFrameF.position.set(-6.0, 6.45, 3.42);
  group.add(upperGlassFrameF);

  // Left Wrap Ribbon Glass (x = -10.05)
  const upperGlassLeft = new THREE.Mesh(new THREE.BoxGeometry(0.10, 2.1, 7.2), showroomGlassMat);
  upperGlassLeft.position.set(-10.05, 6.45, -0.4);
  markForBloom(upperGlassLeft);
  group.add(upperGlassLeft);

  // Right Executive Window (x = +5.55)
  const upperGlassRight = new THREE.Mesh(new THREE.BoxGeometry(0.10, 2.1, 6.2), showroomGlassMat);
  upperGlassRight.position.set(5.55, 6.45, -2.6);
  markForBloom(upperGlassRight);
  group.add(upperGlassRight);

  // Rear Ribbon Window (z = -8.25)
  const upperGlassRear = new THREE.Mesh(new THREE.BoxGeometry(10.6, 2.0, 0.10), showroomGlassMat);
  upperGlassRear.position.set(upperCenterX, 6.45, -8.25);
  markForBloom(upperGlassRear);
  group.add(upperGlassRear);

  // 8. 3D Illuminated Dimensional Architectural Signage: "NERQIVA"
  // Cleanly mounted on the Right Front Fascia (x ∈ [-1.7, +4.9], center +1.6) — ZERO overlap, ZERO Z-fighting!
  const signCenterX = 1.6;
  const signHalo = new THREE.Mesh(new THREE.BoxGeometry(6.74, 1.56, 0.04), amberNeonMat);
  signHalo.position.set(signCenterX, 6.45, 3.43);
  markForBloom(signHalo);
  group.add(signHalo);

  const signFascia = new THREE.Mesh(new THREE.BoxGeometry(6.56, 1.40, 0.10), darkFrameMat);
  signFascia.position.set(signCenterX, 6.45, 3.48);
  group.add(signFascia);

  const signGroup = new THREE.Group();
  // createLetter3D extends from y=0..0.72, so offset by -0.36 to dead-center vertically inside the fascia
  signGroup.position.set(signCenterX, 6.09, 3.57);

  const signLetters = ["N", "E", "R", "Q", "I", "V", "A"];
  const letterSpacing = 0.62;
  const startX = -((signLetters.length - 1) * letterSpacing) / 2;

  signLetters.forEach((char, idx) => {
    const letterMesh = createLetter3D(char, amberNeonMat);
    letterMesh.position.set(startX + idx * letterSpacing, 0, 0);
    signGroup.add(letterMesh);
  });
  markForBloom(signGroup);
  group.add(signGroup);

  // 9. Rooftop Sky-Terrace Lounge & Solar Architecture (strictly inside x ∈ [-9.8, +5.3], z ∈ [-8.0, +3.2])
  const roofSlateMat = pbrStonePaver(0x1e293b, 4, 3, 0.12);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(upperFloorW - 0.5, 0.14, upperFloorD - 0.5), roofSlateMat);
  deck.position.set(upperCenterX, 8.32, upperCenterZ);
  group.add(deck);

  // 4-Sided Glass Balustrades with Illuminated Amber Handrail around entire roof perimeter
  const balustradeMat = pbrGlass(0x38bdf8, { opacity: 0.65, roughness: 0.06 });

  // Front & Rear Balustrades
  for (const bz of [3.15, -7.95]) {
    const bal = new THREE.Mesh(new THREE.BoxGeometry(upperFloorW - 0.7, 0.85, 0.08), balustradeMat);
    bal.position.set(upperCenterX, 8.80, bz);
    group.add(bal);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(upperFloorW - 0.7, 0.06, 0.10), amberNeonMat);
    rail.position.set(upperCenterX, 9.24, bz);
    group.add(rail);
  }
  // Left & Right Balustrades
  for (const bx of [-9.75, 5.25]) {
    const bal = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.85, upperFloorD - 0.7), balustradeMat);
    bal.position.set(bx, 8.80, upperCenterZ);
    group.add(bal);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.06, upperFloorD - 0.7), amberNeonMat);
    rail.position.set(bx, 9.24, upperCenterZ);
    group.add(rail);
  }

  // Dedicated Elevated Warm Teak Wood Lounge Island under Pergola (Left-Front of Roof)
  const teakIsland = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.12, 4.6), teakMat);
  teakIsland.position.set(-6.0, 8.45, -0.3);
  group.add(teakIsland);

  const sofaBase = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.34, 1.1), darkFrameMat);
  sofaBase.position.set(-6.0, 8.68, -0.8);
  group.add(sofaBase);

  const sofaCushion = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.16, 1.0), titaniumWhiteMat);
  sofaCushion.position.set(-6.0, 8.92, -0.8);
  group.add(sofaCushion);

  const coffeeTable = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.24, 0.75), darkFrameMat);
  coffeeTable.position.set(-6.0, 8.63, 0.8);
  group.add(coffeeTable);

  // Modern Rooftop Pergola with 7 Cantilevered Teak Rafters
  const pergolaGroup = new THREE.Group();
  pergolaGroup.position.set(-6.0, 8.39, -0.3);

  for (let r = 0; r < 7; r++) {
    const rafter = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.12, 0.14), teakMat);
    rafter.position.set(0, 2.75, -1.95 + r * 0.65);
    pergolaGroup.add(rafter);
  }
  for (const px of [-2.4, 2.4]) {
    for (const pz of [-1.8, 1.8]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.75, 0.16), darkFrameMat);
      col.position.set(px, 1.375, pz);
      pergolaGroup.add(col);
    }
  }
  group.add(pergolaGroup);

  // Modern Photovoltaic Solar Array (Rear-Right of Roof, well inside balustrades)
  const solarGroup = new THREE.Group();
  solarGroup.position.set(1.6, 8.80, -5.2);

  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 4; col++) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.08, 1.1), solarMat);
      panel.rotation.x = 0.22;
      panel.position.set(-2.2 + col * 1.48, row * 0.30, -0.7 + row * 1.35);
      solarGroup.add(panel);
    }
  }
  group.add(solarGroup);

  // Architectural Rooftop Lightwell Skylight
  const skylight = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.30, 2.2), showroomGlassMat);
  skylight.position.set(-1.3, 8.54, -1.6);
  group.add(skylight);

  // 10. Low Minimalist Compound Wall with Grand 8.6m Open Gateway
  const wallH = 0.85;
  const wallMat = basaltMat;
  // Left wall (x = -13)
  const lWall = new THREE.Mesh(new THREE.BoxGeometry(0.35, wallH, 20), wallMat);
  lWall.position.set(-13, wallH / 2 + 0.35, 0);
  group.add(lWall);

  // Right wall (x = +13)
  const rWall = new THREE.Mesh(new THREE.BoxGeometry(0.35, wallH, 20), wallMat);
  rWall.position.set(13, wallH / 2 + 0.35, 0);
  group.add(rWall);

  // Rear wall (z = -10)
  const bkWall = new THREE.Mesh(new THREE.BoxGeometry(26, wallH, 0.35), wallMat);
  bkWall.position.set(0, wallH / 2 + 0.35, -10);
  group.add(bkWall);

  // Front wall segments flanking the grand 8.6m central gateway
  const fWallL = new THREE.Mesh(new THREE.BoxGeometry(8.7, wallH, 0.35), wallMat);
  fWallL.position.set(-8.65, wallH / 2 + 0.35, 10);
  group.add(fWallL);

  const fWallR = new THREE.Mesh(new THREE.BoxGeometry(8.7, wallH, 0.35), wallMat);
  fWallR.position.set(8.65, wallH / 2 + 0.35, 10);
  group.add(fWallR);

  // Gate Pillars with Glowing Architectural Sconces
  for (const px of [-4.3, 4.3]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.6, 0.9), basaltMat);
    pillar.position.set(px, 0.8 + 0.35, 10);
    group.add(pillar);

    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.35, 0.35), lampMat);
    lamp.position.set(px, 1.78 + 0.35, 10);
    group.add(lamp);
  }

  mergeStaticMeshesByMaterial(group, { preserveNames: PRESERVED_PLOT_PART_NAMES });
  return group;
}

/**
 * Builds authentic Indian Bungalow House with sloping terracotta hip roof (IndiaAgain style)
 */
export function createIndianBungalowMesh(options: {
  roofColor?: number;
  wallColor?: number;
  hasCar?: boolean;
} = {}): THREE.Group {
  const {
    roofColor = 0xc2410c, // Terracotta burnt orange
    wallColor = 0xfef3c7, // Warm ivory/cream stucco
    hasCar = true,
  } = options;

  const group = new THREE.Group();
  group.name = "indian_bungalow_house";

  const lawnMat = pbrTurf(0x15803d, 4, 4);
  const wallMat = pbrPaintedOldWall(wallColor, 3, 2, { exposedBrickUndercoat: true, roughness: 0.84 });
  const roofMat = pbrRoofTile(roofColor, 5, 4);
  const plinthMat = pbrStonePaver(0x64748b, 4, 3, 0.08);
  const woodMat = pbrWood(0x78350f, 2, 2);
  const glassMat = pbrGlass(0x38bdf8, { opacity: 0.85, roughness: 0.05 });
  const sintexMat = pbrStucco(0x1e293b, 2, 1, 0.75);

  // 0. Contact Shadow
  group.add(createGroundShadow(20, 18));

  // 1. Garden Plot Base (18m x 16m)
  const lawn = new THREE.Mesh(new THREE.BoxGeometry(18, 0.2, 16), lawnMat);
  lawn.position.set(0, 0.1, 0);
  group.add(lawn);

  // 2. Concrete Plinth / Foundation with Front Veranda Steps
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(13, 0.5, 11), plinthMat);
  plinth.position.set(-1, 0.45, 0);
  group.add(plinth);

  const steps = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.25, 1.8), plinthMat);
  steps.position.set(-1, 0.22, 6.0);
  group.add(steps);

  // 3. House Walls
  const houseBody = new THREE.Mesh(new THREE.BoxGeometry(12, 3.4, 9), wallMat);
  houseBody.position.set(-1, 2.4, -0.5);
  group.add(houseBody);

  // 4. Veranda / Front Porch with 2 White Classical Pillars
  for (const px of [-3.2, 1.2]) {
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 3.2, 10), wallMat);
    pillar.position.set(px, 2.3, 4.6);
    group.add(pillar);
  }

  // Veranda canopy roof
  const porchRoof = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.3, 2.6), roofMat);
  porchRoof.position.set(-1, 3.95, 4.4);
  group.add(porchRoof);

  // 5. Traditional Terracotta Hip/Pyramid Roof with overhanging eaves
  const roofGeo = new THREE.ConeGeometry(8.6, 3.2, 4);
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(1.15, 1.0, 0.9);
  roof.position.set(-1, 5.4, -0.5);
  group.add(roof);

  // 6. Rooftop Sintex Water Tank
  const sintex = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 1.3, 12), sintexMat);
  sintex.position.set(2.4, 5.8, -2.4);
  group.add(sintex);

  // 7. Wooden Front Door & Windows
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.4, 0.1), woodMat);
  door.position.set(-1, 1.9, 4.05);
  group.add(door);

  for (const wx of [-4.5, 2.5]) {
    const windowGlass = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.6, 0.1), glassMat);
    windowGlass.position.set(wx, 2.4, 4.05);
    group.add(windowGlass);

    const sill = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.12, 0.2), plinthMat);
    sill.position.set(wx, 1.55, 4.1);
    group.add(sill);
  }

  // 8. Low Compound Wall with Gate Opening
  const wallMatStucco = pbrPaintedOldWall(0xe2e8f0, 4, 1, { exposedBrickUndercoat: true, roughness: 0.86 });
  const wallH = 1.0;
  // Left wall
  const lWall = new THREE.Mesh(new THREE.BoxGeometry(0.3, wallH, 16), wallMatStucco);
  lWall.position.set(-9, wallH / 2 + 0.2, 0);
  group.add(lWall);
  // Right wall
  const rWall = new THREE.Mesh(new THREE.BoxGeometry(0.3, wallH, 16), wallMatStucco);
  rWall.position.set(9, wallH / 2 + 0.2, 0);
  group.add(rWall);
  // Rear wall
  const bkWall = new THREE.Mesh(new THREE.BoxGeometry(18, wallH, 0.3), wallMatStucco);
  bkWall.position.set(0, wallH / 2 + 0.2, -8);
  group.add(bkWall);
  // Front wall segments
  const fWallL = new THREE.Mesh(new THREE.BoxGeometry(7, wallH, 0.3), wallMatStucco);
  fWallL.position.set(-5.5, wallH / 2 + 0.2, 8);
  group.add(fWallL);

  // 9. Optional Parked Clearcoat Metallic Hatchback in Driveway
  if (hasCar) {
    const carMat = pbrCarPaint(0xdc2626, { metalness: 0.62, roughness: 0.12, clearcoat: 1.0, clearcoatRoughness: 0.02 });
    const carGlass = pbrGlass(0x0f172a, { opacity: 0.92, roughness: 0.03, metalness: 0.24 });
    const carTrim = pbrChrome(0xf8fafc, { roughness: 0.025, envMapIntensity: 2.35 });
    const carTire = pbrRubber();

    const carG = new THREE.Group();
    carG.position.set(6.2, 0.2, 1.5);

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.2, 3.96), new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.6 }));
    chassis.position.y = 0.26;
    carG.add(chassis);

    const carBodyGeo = createBeveledProfileGeometry(
      [
        [-1.98, 0.32],
        [1.96, 0.32],
        [2.02, 0.56],
        [1.64, 0.78],
        [0.64, 0.84],
        [-1.24, 0.86],
        [-1.94, 0.78],
      ],
      1.98,
      0.12,
      5,
      24
    );
    carG.add(new THREE.Mesh(carBodyGeo, carMat));

    const carRoofGeo = createCurvedCanopyGeometry(1.66, 1.80, 0.07, 0.06, 16, 0.0);
    const carRoof = new THREE.Mesh(carRoofGeo, carMat);
    carRoof.position.set(0, 1.31, -0.22);
    carG.add(carRoof);

    const carTopGeo = createBeveledProfileGeometry(
      [
        [-1.36, 0.80],
        [0.90, 0.80],
        [0.32, 1.30],
        [-0.92, 1.30],
      ],
      1.70,
      0.09,
      4,
      20
    );
    carG.add(new THREE.Mesh(carTopGeo, carGlass));

    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.18, 0.06), carTrim);
    grille.position.set(0, 0.52, 2.01);
    carG.add(grille);

    const hFrontBumper = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.12, 0.14), carTrim);
    hFrontBumper.position.set(0, 0.36, 2.03);
    carG.add(hFrontBumper);

    const hRearBumper = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.12, 0.14), carTrim);
    hRearBumper.position.set(0, 0.36, -2.03);
    carG.add(hRearBumper);

    const hlMat = pbrEmissiveTaillight(0xfef08a, { intensity: 2.8, segmented: false });
    const tlMat = pbrEmissiveTaillight(0xef4444, { intensity: 3.4, segmented: true });
    for (const sx of [-0.72, 0.72]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 0.05), hlMat);
      hl.position.set(sx, 0.62, 2.01);
      markForBloom(hl);
      carG.add(hl);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 0.05), tlMat);
      tl.position.set(sx, 0.64, -2.01);
      markForBloom(tl);
      carG.add(tl);
    }

    for (const wx of [-0.98, 0.98]) {
      for (const wz of [-1.25, 1.25]) {
        const wheel = createRealWheel(
          { rubber: carTire, rim: carTrim, chrome: carTrim },
          0.3,
          0.2,
          { spokes: 5 }
        );
        wheel.position.set(wx, 0.3, wz);
        carG.add(wheel);
      }
    }

    group.add(carG);
  }

  return group;
}

/**
 * Builds authentic Indian Kirana / General Store with red & white striped canopy
 */
export function createGeneralStoreMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = "general_store_kirana";

  const lawnMat = pbrTurf(0x15803d, 4, 4);
  const plinthMat = pbrStonePaver(0x475569, 4, 2, 0.1);
  const stuccoMat = pbrPaintedOldWall(0xf8fafc, 3, 2, { exposedBrickUndercoat: false, roughness: 0.82 });
  const woodMat = pbrWood(0x92400e, 2, 2);
  const glassMat = pbrGlass(0x38bdf8, { opacity: 0.88, roughness: 0.05 });
  const redMat = pbrStucco(0xdc2626, 2, 1, 0.58);
  const whiteMat = pbrStucco(0xffffff, 2, 1, 0.58);
  const goldSignMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    metalness: 0.45,
    roughness: 0.25,
    emissive: new THREE.Color(0xd97706),
    emissiveIntensity: 0.45,
  });

  // Contact shadow
  group.add(createGroundShadow(19, 17));

  // Plot Base
  const base = new THREE.Mesh(new THREE.BoxGeometry(17, 0.2, 15), lawnMat);
  base.position.set(0, 0.1, 0);
  group.add(base);

  // Concrete Pavement Shopfront
  const pavedPavement = new THREE.Mesh(new THREE.BoxGeometry(15, 0.22, 6), plinthMat);
  pavedPavement.position.set(0, 0.11, 4.5);
  group.add(pavedPavement);

  // Shop Main Building Body (13m wide, 4.2m high, 8m deep)
  const shopBody = new THREE.Mesh(new THREE.BoxGeometry(13, 4.2, 8), stuccoMat);
  shopBody.position.set(0, 2.3, -1.5);
  group.add(shopBody);

  // Shop Roof parapet with accent band
  const parapet = new THREE.Mesh(new THREE.BoxGeometry(13.4, 0.5, 8.4), redMat);
  parapet.position.set(0, 4.5, -1.5);
  group.add(parapet);

  // Large Panoramic Display Glass Front
  const storefrontGlass = new THREE.Mesh(new THREE.BoxGeometry(7.5, 2.8, 0.15), glassMat);
  storefrontGlass.position.set(-1.8, 2.0, 2.55);
  group.add(storefrontGlass);

  // Shop Entrance Door
  const shopDoor = new THREE.Mesh(new THREE.BoxGeometry(2.0, 2.8, 0.15), woodMat);
  shopDoor.position.set(3.8, 2.0, 2.55);
  group.add(shopDoor);

  // Red & White Striped Awning (Canopy) projecting 2.8m over the shop entrance
  const awningGroup = new THREE.Group();
  awningGroup.position.set(0, 3.6, 2.6);
  awningGroup.rotation.x = 0.25; // Sloping downwards

  const numStripes = 12;
  const stripeWidth = 12.0 / numStripes;
  for (let i = 0; i < numStripes; i++) {
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(stripeWidth, 0.08, 2.6),
      i % 2 === 0 ? redMat : whiteMat
    );
    stripe.position.set(-6.0 + (i + 0.5) * stripeWidth, 0, 1.3);
    awningGroup.add(stripe);
  }
  group.add(awningGroup);

  // Store Signboard above awning: "GENERAL STORE"
  const signBoard = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.9, 0.2), goldSignMat);
  signBoard.position.set(0, 4.15, 2.6);
  group.add(signBoard);

  // Wooden Crates of fresh vegetables/produce outside
  const crateColors = [0x16a34a, 0xea580c, 0xfacc15];
  for (let c = 0; c < 3; c++) {
    const crate = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.6, 0.8), woodMat);
    crate.position.set(-4.5 + c * 1.4, 0.5, 4.2);
    group.add(crate);

    // Produce tops
    const produce = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.32, 1),
      pbrFoliage(crateColors[c])
    );
    produce.scale.set(1.5, 0.55, 1.0);
    produce.position.set(-4.5 + c * 1.4, 0.85, 4.2);
    group.add(produce);
  }

  return group;
}

/**
 * Builds authentic Roadside Chai & Tea Stall Kiosk with benches and kettle
 */
export function createChaiStallMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = "chai_tea_stall";

  const platMat = pbrStonePaver(0x475569, 3, 3, 0.1);
  const woodMat = pbrWood(0x78350f, 2, 2);
  const counterMat = pbrWood(0xd97706, 2, 1);
  const roofMat = pbrRoofTile(0x059669, 3, 2); // Emerald tin roof
  const kettleMat = pbrChrome(0xf1f5f9, { roughness: 0.035, envMapIntensity: 2.2 });

  group.add(createGroundShadow(8, 7));

  // Small stone-paved platform
  const plat = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.2, 5.5), platMat);
  plat.position.set(0, 0.1, 0);
  group.add(plat);

  // Wooden Stall Kiosk structure
  const stall = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.6, 2.6), woodMat);
  stall.position.set(0, 1.4, -0.8);
  group.add(stall);

  // Front service counter
  const counter = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.0, 0.8), counterMat);
  counter.position.set(0, 0.7, 0.8);
  group.add(counter);

  // Slanted tin awning roof
  const roof = new THREE.Mesh(new THREE.BoxGeometry(5.0, 0.1, 3.8), roofMat);
  roof.rotation.x = 0.2;
  roof.position.set(0, 2.9, 0.4);
  group.add(roof);

  // Stainless steel Chai kettle on counter
  const kettle = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.35, 0.6, 10), kettleMat);
  kettle.position.set(-0.8, 1.45, 0.8);
  group.add(kettle);

  // Wooden customer bench
  const bench = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.45, 0.6), woodMat);
  bench.position.set(0, 0.4, 2.2);
  group.add(bench);

  return group;
}

/**
 * Builds School Under Construction with scaffolding and a working Yellow Crane (IndiaAgain style)
 */
export function createSchoolConstructionMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = "school_construction_with_crane";

  const groundMat = pbrCrackedAsphalt(0x78716c, 4, 4, { roadMarkings: false, roughness: 0.94 });
  const brickMat = pbrBrick(0xb91c1c, 4, 2); // Red clay brick
  const concreteMat = pbrStonePaver(0x94a3b8, 4, 3, 0.08);
  const craneMat = pbrCarPaint(0xeab308, { metalness: 0.45, roughness: 0.3, clearcoat: 0.6 });
  const scaffoldMat = pbrAlloyMetal(0xcbd5e1, 0.28);
  const coneMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45 }); // Safety orange

  group.add(createGroundShadow(26, 22));

  // 1. Excavated Ground Site Base (24m x 20m)
  const base = new THREE.Mesh(new THREE.BoxGeometry(24, 0.2, 20), groundMat);
  base.position.set(0, 0.1, 0);
  group.add(base);

  // 2. Concrete Plinth / Foundations
  const slab = new THREE.Mesh(new THREE.BoxGeometry(16, 0.6, 12), concreteMat);
  slab.position.set(-2, 0.5, -2);
  group.add(slab);

  // 3. Unfinished Brick Walls (Ground Floor & Half of 1st floor)
  const brickGround = new THREE.Mesh(new THREE.BoxGeometry(15, 3.2, 11), brickMat);
  brickGround.position.set(-2, 2.4, -2);
  group.add(brickGround);

  const middleSlab = new THREE.Mesh(new THREE.BoxGeometry(15.4, 0.4, 11.4), concreteMat);
  middleSlab.position.set(-2, 4.2, -2);
  group.add(middleSlab);

  const partialUpper = new THREE.Mesh(new THREE.BoxGeometry(8, 2.0, 11), brickMat);
  partialUpper.position.set(-5.5, 5.4, -2);
  group.add(partialUpper);

  // 4. Scaffolding on the right side
  for (let sx = 0; sx < 3; sx++) {
    for (let sz = 0; sz < 2; sz++) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 7.5, 6), scaffoldMat);
      pole.position.set(3.5 + sx * 1.5, 3.8, -4 + sz * 3.5);
      group.add(pole);
    }
  }

  // 5. Yellow Tower Construction Crane
  const crane = new THREE.Group();
  crane.position.set(8.5, 0, 3.0);

  // Vertical Crane Mast (13m high)
  const mast = new THREE.Mesh(new THREE.BoxGeometry(0.8, 13.0, 0.8), craneMat);
  mast.position.y = 6.5;
  crane.add(mast);

  // Horizontal Boom Arm (14m long)
  const boom = new THREE.Mesh(new THREE.BoxGeometry(14.0, 0.6, 0.6), craneMat);
  boom.position.set(-3.0, 13.0, 0);
  crane.add(boom);

  // Counterweight Block
  const counterweight = new THREE.Mesh(
    new THREE.BoxGeometry(2.0, 1.4, 1.2),
    new THREE.MeshStandardMaterial({ color: 0x334155 })
  );
  counterweight.position.set(3.0, 13.0, 0);
  crane.add(counterweight);

  // Dangling Hook Cable
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 4.5, 4), scaffoldMat);
  cable.position.set(-6.5, 10.5, 0);
  crane.add(cable);

  const hook = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.4), craneMat);
  hook.position.set(-6.5, 8.0, 0);
  crane.add(hook);

  group.add(crane);

  // 6. Stacks of Red Bricks and Safety Cones
  for (let b = 0; b < 4; b++) {
    const brickStack = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.9, 1.4), brickMat);
    brickStack.position.set(-8.5 + b * 2.0, 0.65, 6.0);
    group.add(brickStack);
  }

  // Safety Cones
  for (let c = 0; c < 3; c++) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.8, 8), coneMat);
    cone.position.set(2.0 + c * 1.5, 0.5, 7.5);
    group.add(cone);
  }

  return group;
}

/**
 * Builds Classic Indian 3-Wheeled Auto Rickshaw (Tuk-Tuk) in Green & Yellow
 */
export function createAutoRickshawMesh(): THREE.Group {
  const auto = new THREE.Group();
  auto.name = "indian_auto_rickshaw";

  const yellowMat = pbrCarPaint(0xfacc15, { metalness: 0.35, roughness: 0.22, clearcoat: 0.95 });
  const greenMat = pbrCarPaint(0x15803d, { metalness: 0.4, roughness: 0.22, clearcoat: 0.95 });
  const blackMat = pbrAlloyMetal(0x1e293b, 0.38);
  const wheelMat = pbrRubber();
  const glassMat = pbrGlass(0x38bdf8, { opacity: 0.84, roughness: 0.04 });
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: new THREE.Color(0xfbbf24),
    emissiveIntensity: 2.0,
  });

  // Contact shadow
  auto.add(createGroundShadow(2.4, 3.6));

  // Lower Green Rounded Body + Front Cowl
  const lowerHullGeo = createBeveledProfileGeometry(
    [
      [-1.28, 0.24],
      [0.82, 0.24],
      [1.30, 0.40],
      [1.26, 0.72],
      [0.98, 0.94],
      [0.58, 0.76],
      [-1.24, 0.78],
    ],
    1.56,
    0.12,
    5,
    20
  );
  auto.add(new THREE.Mesh(lowerHullGeo, greenMat));

  // Upper Curved Barrel-Vault Yellow Canopy Roof
  const canopyGeo = createBarrelVaultCanopyGeometry(1.62, 2.38, 0.26, 0.075, 20);
  const roof = new THREE.Mesh(canopyGeo, yellowMat);
  roof.position.set(0, 1.48, 0.04);
  auto.add(roof);

  const chromeRimMat = pbrChrome(0xf8fafc, { roughness: 0.025, envMapIntensity: 2.35 });
  const rimAlloy = pbrAlloyMetal(0xd4d4d8, 0.16);
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.11, 0.14), chromeRimMat);
  frontBumper.position.set(0, 0.28, 1.34);
  auto.add(frontBumper);

  // Front Windshield
  const windscreen = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.66, 0.07), glassMat);
  windscreen.position.set(0, 1.24, 1.06);
  windscreen.rotation.x = -0.22;
  auto.add(windscreen);

  // Slender Black Support Pillars
  for (const px of [-0.7, 0.7]) {
    for (const pz of [-1.0, 0.2, 1.12]) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.8, 8), blackMat);
      pillar.position.set(px, 1.18, pz);
      auto.add(pillar);
    }
  }

  // 3 Real Multi-Spoke Wheels (1 front, 2 rear)
  const fWheel = createRealWheel(
    { rubber: wheelMat, rim: rimAlloy, chrome: chromeRimMat },
    0.28,
    0.2,
    { spokes: 5 }
  );
  fWheel.position.set(0, 0.28, 1.12);
  auto.add(fWheel);

  for (const rx of [-0.75, 0.75]) {
    const rWheel = createRealWheel(
      { rubber: wheelMat, rim: rimAlloy, chrome: chromeRimMat },
      0.28,
      0.2,
      { spokes: 5 }
    );
    rWheel.position.set(rx, 0.28, -0.8);
    auto.add(rWheel);
  }

  // Round Front Headlight
  const headlamp = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.12, 10), lampMat);
  headlamp.rotation.x = Math.PI / 2;
  headlamp.position.set(0, 0.8, 1.35);
  auto.add(headlamp);

  return auto;
}

/**
 * Builds Red City Transit Bus (ASTC Guwahati Red Bus)
 */
export function createBusMesh(): THREE.Group {
  const bus = new THREE.Group();
  bus.name = "guwahati_city_bus";

  const redMat = pbrCarPaint(0xdc2626, { metalness: 0.48, roughness: 0.14, clearcoat: 1.0, clearcoatRoughness: 0.02 });
  const creamMat = pbrCarPaint(0xfef3c7, { metalness: 0.25, roughness: 0.16, clearcoat: 0.95 });
  const glassMat = pbrGlass(0x0f172a, { opacity: 0.88, roughness: 0.03, metalness: 0.24 });
  const wheelMat = pbrRubber();
  const rimMat = pbrAlloyMetal(0xd4d4d8, 0.16);
  const chromeMat = pbrChrome(0xf8fafc, { roughness: 0.025, envMapIntensity: 2.35 });
  const hlMat = pbrEmissiveTaillight(0xfef08a, { intensity: 2.8, segmented: false });
  const tlMat = pbrEmissiveTaillight(0xef4444, { intensity: 3.4, segmented: true });

  bus.add(createGroundShadow(3.2, 9.6));

  // Rounded Beveled Coach Body & Sloped Windshield Nose
  const busBodyGeo = createBeveledProfileGeometry(
    [
      [-4.46, 0.48],
      [4.42, 0.48],
      [4.54, 1.02],
      [4.32, 2.32],
      [-4.36, 2.32],
      [-4.48, 1.85],
    ],
    2.48,
    0.16,
    5,
    24
  );
  bus.add(new THREE.Mesh(busBodyGeo, redMat));

  // Curved Arched Cream Coach Roof
  const roofGeo = createCurvedCanopyGeometry(2.46, 8.8, 0.22, 0.65, 20, 0.02);
  const roof = new THREE.Mesh(roofGeo, creamMat);
  roof.position.set(0, 2.58, -0.02);
  bus.add(roof);

  // Mirror Chrome Front & Rear Bumpers
  const bFrontBumper = new THREE.Mesh(new THREE.BoxGeometry(2.52, 0.16, 0.18), chromeMat);
  bFrontBumper.position.set(0, 0.42, 4.54);
  bus.add(bFrontBumper);

  const bRearBumper = new THREE.Mesh(new THREE.BoxGeometry(2.52, 0.16, 0.18), chromeMat);
  bRearBumper.position.set(0, 0.42, -4.52);
  bus.add(bRearBumper);

  // Front Windshield & Taillights/Headlights
  const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(2.26, 1.15, 0.08), glassMat);
  frontGlass.position.set(0, 2.08, 4.46);
  frontGlass.rotation.x = 0.06;
  bus.add(frontGlass);

  for (const sx of [-0.9, 0.9]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.16, 0.06), hlMat);
    hl.position.set(sx, 0.72, 4.52);
    markForBloom(hl);
    bus.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.20, 0.06), tlMat);
    tl.position.set(sx, 0.86, -4.49);
    markForBloom(tl);
    bus.add(tl);
  }

  // Side Passenger Windows Strip
  for (const side of [-1.26, 1.26]) {
    for (let w = 0; w < 5; w++) {
      const windowMesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.86, 1.3), glassMat);
      windowMesh.position.set(side, 2.15, -2.8 + w * 1.5);
      bus.add(windowMesh);
    }
  }

  // 4 Real Multi-Spoke Bus Wheels
  for (const wx of [-1.2, 1.2]) {
    for (const wz of [-2.6, 2.6]) {
      const wheel = createRealWheel(
        { rubber: wheelMat, rim: rimMat, chrome: chromeMat },
        0.48,
        0.35,
        { spokes: 5 }
      );
      wheel.position.set(wx, 0.48, wz);
      bus.add(wheel);
    }
  }

  // Destination Signboard: "GUWAHATI CITY"
  const sign = new THREE.Mesh(
    new THREE.BoxGeometry(1.6, 0.35, 0.15),
    pbrEmissiveNeonSign(0xfacc15, { intensity: 2.0 })
  );
  sign.position.set(0, 2.82, 4.46);
  markForBloom(sign);
  bus.add(sign);

  return bus;
}

/**
 * Builds 3D Free Commercial Plot with boundary stakes, fence, and cyan survey caps
 */
export function createFreePlotMesh(plotNum = "1"): THREE.Group {
  const group = new THREE.Group();
  group.name = `free_plot_3d_${plotNum}`;

  const lawnMat = pbrTurf(0x15803d, 4, 4);
  const woodMat = pbrWood(0x78350f, 2, 2);
  const cyanCapMat = pbrGlossyPaint(0x0284c7, { roughness: 0.22, metalness: 0.15 });
  const railMat = pbrWood(0xb45309, 3, 1);
  const signMat = pbrGlossyPaint(0x0369a1, { roughness: 0.25, metalness: 0.12 });

  group.add(createGroundShadow(17, 17));

  // 1. Manicured Turf (16m x 16m)
  const lawnGeo = new THREE.BoxGeometry(16, 0.2, 16);
  const lawn = new THREE.Mesh(lawnGeo, lawnMat);
  lawn.position.set(0, 0.1, 0);
  group.add(lawn);

  // 2. 4 Corner Wooden Boundary Stakes with Cyan Caps
  for (const sx of [-7.2, 7.2]) {
    for (const sz of [-7.2, 7.2]) {
      const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 1.3, 10), woodMat);
      stake.position.set(sx, 0.65 + 0.2, sz);
      group.add(stake);

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.28, 10), cyanCapMat);
      cap.position.set(sx, 1.35 + 0.2, sz);
      group.add(cap);
    }
  }

  // 3. Post-and-rail low boundary perimeter fence
  for (const side of [-1, 1]) {
    const railX = new THREE.Mesh(new THREE.BoxGeometry(14.4, 0.08, 0.08), railMat);
    railX.position.set(0, 0.9, side * 7.2);
    group.add(railX);

    const railZ = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 14.4), railMat);
    railZ.position.set(side * 7.2, 0.9, 0);
    group.add(railZ);
  }

  // 4. Center Survey Marker Peg & Signboard
  const centerPeg = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.8, 8), woodMat);
  centerPeg.position.set(0, 0.9 + 0.2, 0);
  group.add(centerPeg);

  const sign = new THREE.Mesh(
    new THREE.BoxGeometry(2.4, 0.9, 0.08),
    signMat
  );
  sign.position.set(0, 1.6 + 0.2, 0);
  group.add(sign);

  return group;
}

const treeProtoCache = new Map<string, Array<{ geo: THREE.BufferGeometry; mat: THREE.Material }>>();
let sharedTreeMats: {
  bark: THREE.Material;
  deepFoliage: THREE.Material;
  midFoliage: THREE.Material;
  lightFoliage: THREE.Material;
  flowerBlossom: THREE.Material;
} | null = null;

function getSharedTreeMats() {
  if (!sharedTreeMats) {
    sharedTreeMats = {
      bark: pbrBark(0x4a3525),
      deepFoliage: pbrFoliage(0x1b4332),
      midFoliage: pbrFoliage(0x2d6a4f),
      lightFoliage: pbrFoliage(0x40916c),
      flowerBlossom: pbrFoliage(0xd9381e),
    };
  }
  return sharedTreeMats;
}

/**
 * Builds authentic Indian street trees: Spreading Gulmohar, Dense Neem, or Architectural Ashoka.
 * Geometries are merged per material & cached by species so every tree costs only 3–4 shared draw calls.
 */
export function createTreeMesh(type: "gulmohar" | "neem" | "ashoka" | "pine" | "round" | "flowering" = "neem"): THREE.Group {
  const tree = new THREE.Group();
  tree.name = "roadside_tree";

  // Soft organic contact shadow on the ground
  tree.add(createGroundShadow(3.6, 3.6));

  const protoKey =
    type === "ashoka" || type === "pine"
      ? "ashoka"
      : type === "gulmohar" || type === "flowering"
        ? "gulmohar"
        : "neem";

  let parts = treeProtoCache.get(protoKey);
  if (!parts) {
    const mats = getSharedTreeMats();
    const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const pushGeo = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
      const nonIdx = geo.index ? geo.toNonIndexed() : geo;
      if (nonIdx !== geo) geo.dispose();
      const arr = byMat.get(mat) || [];
      arr.push(nonIdx);
      byMat.set(mat, arr);
    };

    const addLimb = (
      rTop: number,
      rBot: number,
      h: number,
      mat: THREE.Material,
      pos: [number, number, number],
      rot?: [number, number, number],
      segs = 10
    ) => {
      const g = new THREE.CylinderGeometry(rTop, rBot, h, segs);
      if (rot) {
        g.rotateX(rot[0]);
        g.rotateY(rot[1]);
        g.rotateZ(rot[2]);
      }
      g.translate(pos[0], pos[1], pos[2]);
      pushGeo(g, mat);
    };

    const addOrganicFoliage = (
      radius: number,
      mat: THREE.Material,
      pos: [number, number, number],
      scale: [number, number, number],
      seed: number
    ) => {
      const g = new THREE.IcosahedronGeometry(radius, 2);
      const posAttr = g.attributes.position;
      for (let i = 0; i < posAttr.count; i++) {
        const vx = posAttr.getX(i);
        const vy = posAttr.getY(i);
        const vz = posAttr.getZ(i);
        const wobble =
          1 +
          0.14 * Math.sin(vx * 3.1 + vy * 2.7 + seed) +
          0.09 * Math.cos(vz * 4.3 - vy * 3.5 + seed * 1.7);
        posAttr.setXYZ(i, vx * wobble * scale[0], vy * wobble * scale[1], vz * wobble * scale[2]);
      }
      g.computeVertexNormals();
      g.translate(pos[0], pos[1], pos[2]);
      pushGeo(g, mat);
    };

    if (protoKey === "ashoka") {
      // Tall columnar Indian Ashoka with root buttress and spiraling dense botanical foliage tufts
      addLimb(0.28, 0.40, 0.45, mats.bark, [0, 0.22, 0], undefined, 10);
      addLimb(0.11, 0.28, 4.8, mats.bark, [0, 2.5, 0], undefined, 10);
      const tiers = 9;
      for (let t = 0; t < tiers; t++) {
        const frac = t / (tiers - 1);
        const y = 2.1 + frac * 4.2;
        const ringR = 0.46 * (1 - frac * 0.72);
        const lobeR = 0.88 * (1 - frac * 0.56);
        const count = t === tiers - 1 ? 1 : 3;
        for (let k = 0; k < count; k++) {
          const ang = t * 1.35 + (k * Math.PI * 2) / count;
          const m = k % 3 === 0 ? mats.deepFoliage : k % 3 === 1 ? mats.midFoliage : mats.lightFoliage;
          addOrganicFoliage(
            lobeR,
            m,
            [Math.cos(ang) * ringR, y, Math.sin(ang) * ringR],
            [1.08, 0.82, 1.08],
            t * 3.7 + k
          );
        }
      }
    } else if (protoKey === "gulmohar") {
      // Spreading Gulmohar canopy with gnarled fork boughs and crimson-orange blossom clusters
      addLimb(0.32, 0.48, 0.48, mats.bark, [0, 0.24, 0], undefined, 10);
      addLimb(0.24, 0.34, 2.1, mats.bark, [0, 1.18, 0], undefined, 10);
      const boughs = 5;
      for (let i = 0; i < boughs; i++) {
        const angle = (i * Math.PI * 2) / boughs + 0.35;
        addLimb(
          0.09,
          0.17,
          1.95,
          mats.bark,
          [Math.cos(angle) * 0.62, 2.58, Math.sin(angle) * 0.62],
          [Math.sin(angle) * 0.58, 0, -Math.cos(angle) * 0.58],
          8
        );
        const cx = Math.cos(angle) * 1.35;
        const cz = Math.sin(angle) * 1.35;
        addOrganicFoliage(
          1.18,
          i % 2 === 0 ? mats.deepFoliage : mats.midFoliage,
          [cx, 3.35 + (i % 2) * 0.22, cz],
          [1.35, 0.58, 1.35],
          i * 2.3 + 1.1
        );
        addOrganicFoliage(
          0.62,
          mats.flowerBlossom,
          [cx * 0.92, 3.72 + (i % 2) * 0.18, cz * 0.92],
          [1.15, 0.52, 1.15],
          i * 4.1
        );
      }
      addOrganicFoliage(1.38, mats.midFoliage, [0.1, 3.85, -0.08], [1.38, 0.60, 1.32], 9.4);
      addOrganicFoliage(0.95, mats.lightFoliage, [-0.35, 4.2, 0.28], [1.28, 0.54, 1.22], 12.1);
      addOrganicFoliage(0.72, mats.flowerBlossom, [0.25, 4.35, 0.15], [1.2, 0.5, 1.15], 15.7);
    } else {
      // Dense rounded Neem tree with organic crown lobes & crooked secondary limbs
      addLimb(0.30, 0.44, 0.45, mats.bark, [0, 0.22, 0], undefined, 10);
      addLimb(0.22, 0.31, 2.0, mats.bark, [0, 1.12, 0], undefined, 10);
      for (const [ang, tilt] of [[0.5, 0.42], [2.6, 0.46], [4.7, 0.38]] as Array<[number, number]>) {
        addLimb(
          0.09,
          0.15,
          1.45,
          mats.bark,
          [Math.cos(ang) * 0.38, 2.35, Math.sin(ang) * 0.38],
          [Math.sin(ang) * tilt, 0, -Math.cos(ang) * tilt],
          8
        );
      }
      const clusters: Array<{ x: number; y: number; z: number; r: number; sx: number; sy: number; sz: number; mat: THREE.Material }> = [
        { x: 0.0, y: 3.15, z: 0.0, r: 1.42, sx: 1.12, sy: 0.92, sz: 1.08, mat: mats.deepFoliage },
        { x: 0.85, y: 3.28, z: 0.45, r: 1.08, sx: 1.08, sy: 0.90, sz: 1.05, mat: mats.midFoliage },
        { x: -0.78, y: 3.32, z: -0.42, r: 1.05, sx: 1.04, sy: 0.92, sz: 1.08, mat: mats.deepFoliage },
        { x: -0.42, y: 3.45, z: 0.78, r: 0.98, sx: 1.05, sy: 0.88, sz: 1.04, mat: mats.midFoliage },
        { x: 0.48, y: 3.50, z: -0.76, r: 0.96, sx: 1.04, sy: 0.88, sz: 1.06, mat: mats.deepFoliage },
        { x: 0.12, y: 4.18, z: -0.14, r: 1.04, sx: 1.10, sy: 0.85, sz: 1.06, mat: mats.lightFoliage },
        { x: -0.35, y: 4.02, z: 0.32, r: 0.85, sx: 1.06, sy: 0.86, sz: 1.02, mat: mats.midFoliage },
      ];
      clusters.forEach((c, idx) => {
        addOrganicFoliage(c.r, c.mat, [c.x, c.y, c.z], [c.sx, c.sy, c.sz], idx * 3.1 + 0.7);
      });
    }

    parts = [];
    for (const [mat, geos] of byMat.entries()) {
      const merged = mergeGeometries(geos, false);
      merged.userData.sharedCached = true;
      for (const g of geos) g.dispose();
      parts.push({ geo: merged, mat });
    }
    treeProtoCache.set(protoKey, parts);
  }

  for (const part of parts) {
    tree.add(new THREE.Mesh(part.geo, part.mat));
  }

  return tree;
}

let cachedLampProto: {
  poleGeo: THREE.BufferGeometry;
  poleMat: THREE.Material;
  bulbGeo: THREE.BufferGeometry;
  bulbMat: THREE.Material;
} | null = null;

/**
 * Builds a modern street lamp with merged pole geometry and shared cached lantern bulb (2 draw calls total).
 */
export function createStreetLightMesh(): THREE.Group {
  const lamp = new THREE.Group();
  lamp.name = "street_lamp";

  if (!cachedLampProto) {
    const poleMat = pbrAlloyMetal(0x475569, 0.28);
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: new THREE.Color(0xfbbf24),
      emissiveIntensity: 3.0,
      roughness: 0.1,
    });

    const base = new THREE.CylinderGeometry(0.3, 0.4, 0.5, 8);
    base.translate(0, 0.25, 0);
    const pole = new THREE.CylinderGeometry(0.08, 0.12, 6.0, 8);
    pole.translate(0, 3.25, 0);
    const arm = new THREE.BoxGeometry(1.5, 0.1, 0.1);
    arm.translate(0.65, 6.2, 0);
    const casing = new THREE.BoxGeometry(0.7, 0.15, 0.35);
    casing.translate(1.2, 6.25, 0);

    const poleParts = [base.toNonIndexed(), pole.toNonIndexed(), arm.toNonIndexed(), casing.toNonIndexed()];
    base.dispose();
    pole.dispose();
    arm.dispose();
    casing.dispose();
    const poleGeo = mergeGeometries(poleParts, false);
    poleGeo.userData.sharedCached = true;
    for (const p of poleParts) p.dispose();

    const bulbGeo = new THREE.BoxGeometry(0.55, 0.05, 0.25);
    bulbGeo.translate(1.2, 6.15, 0);
    bulbGeo.userData.sharedCached = true;

    cachedLampProto = { poleGeo, poleMat, bulbGeo, bulbMat };
  }

  lamp.add(new THREE.Mesh(cachedLampProto.poleGeo, cachedLampProto.poleMat));
  lamp.add(new THREE.Mesh(cachedLampProto.bulbGeo, cachedLampProto.bulbMat));

  return lamp;
}

/**
 * Builds a realistic articulated 3D street explorer character with natural human proportions,
 * PBR materials, shoulder/hip limb pivots, sculpted sneakers, and subtle idle/walk kinematics.
 */
export function createPlayerCharacter3D(): {
  group: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  updateWalk: (time: number, isWalking: boolean) => void;
} {
  const group = new THREE.Group();
  group.name = "player_character_3d";

  const skinMat = new THREE.MeshPhysicalMaterial({
    color: 0xc68642,
    roughness: 0.62,
    metalness: 0.02,
    sheen: 0.2,
    sheenRoughness: 0.85,
  });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.88, metalness: 0.05 });
  const jacketMat = pbrStucco(0xd97706, 2, 2, 0.72); // Textured warm ochre overshirt/jacket
  const innerTeeMat = pbrStucco(0xf1f5f9, 1, 1, 0.82); // Crew-neck cotton tee
  const denimMat = pbrStucco(0x1e293b, 2, 3, 0.78); // Woven indigo denim trousers
  const packMat = pbrStucco(0x0f172a, 2, 2, 0.68); // Matte ballistic canvas daypack
  const leatherMat = pbrWood(0x78350f, 1, 1); // Tan leather pack trim & watch strap
  const sneakerUpperMat = pbrStucco(0xe2e8f0, 1, 1, 0.55);
  const sneakerSoleMat = pbrRubber();
  const metalMat = pbrAlloyMetal(0x94a3b8, 0.22);

  // Soft contact shadow
  group.add(createGroundShadow(1.05, 1.05));

  // Upper body group (from waist at y = 1.06 up) for natural stride lean & breathing
  const upperBody = new THREE.Group();
  upperBody.position.set(0, 1.06, 0);
  group.add(upperBody);

  // Waist / belt + sculpted upper torso + collar + chest tee peek
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.22, 0.08, 14), leatherMat);
  belt.scale.set(1.18, 1, 0.78);
  belt.position.set(0, 0.02, 0);
  upperBody.add(belt);

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.20, 0.62, 16), jacketMat);
  torso.scale.set(1.22, 1, 0.76);
  torso.position.set(0, 0.34, 0);
  upperBody.add(torso);

  const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.34, 6, 12), jacketMat);
  shoulders.rotation.z = Math.PI / 2;
  shoulders.scale.set(0.95, 1, 0.78);
  shoulders.position.set(0, 0.62, 0);
  upperBody.add(shoulders);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.028, 8, 16), jacketMat);
  collar.rotation.x = Math.PI / 2 + 0.12;
  collar.position.set(0, 0.70, 0.01);
  upperBody.add(collar);

  const teeFront = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.08, 0.22, 10), innerTeeMat);
  teeFront.position.set(0, 0.60, 0.12);
  upperBody.add(teeFront);

  // Rounded studio daypack on back (-Z) with straps
  const packGeo = createBeveledProfileGeometry(
    [
      [-0.14, 0.0],
      [0.14, 0.0],
      [0.16, 0.26],
      [0.11, 0.48],
      [-0.10, 0.48],
      [-0.15, 0.24],
    ],
    0.34,
    0.04,
    3,
    12
  );
  packGeo.rotateY(Math.PI / 2);
  const backpack = new THREE.Mesh(packGeo, packMat);
  backpack.position.set(0, 0.18, -0.22);
  upperBody.add(backpack);

  const packPatch = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.02), leatherMat);
  packPatch.position.set(0, 0.44, -0.39);
  upperBody.add(packPatch);

  // Neck & Anatomical Oval Head
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.74, 0);
  upperBody.add(headGroup);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.095, 0.16, 12), skinMat);
  neck.position.set(0, 0.04, 0);
  headGroup.add(neck);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.195, 16, 14), skinMat);
  head.scale.set(0.92, 1.12, 0.98);
  head.position.set(0, 0.24, 0.01);
  headGroup.add(head);

  // Sculpted layered hair dome + swept front crown + nape
  const hairCrown = new THREE.Mesh(
    new THREE.SphereGeometry(0.205, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat
  );
  hairCrown.scale.set(0.95, 1.08, 1.02);
  hairCrown.rotation.x = -0.22;
  hairCrown.position.set(0, 0.255, -0.01);
  headGroup.add(hairCrown);

  const hairNape = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.135, 0.16, 12), hairMat);
  hairNape.position.set(0, 0.18, -0.06);
  headGroup.add(hairNape);

  // Sleek curved sunglasses lenses + thin metallic bridge
  for (const sx of [-0.065, 0.065]) {
    const lens = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.055, 0.03), hairMat);
    lens.position.set(sx, 0.255, 0.19);
    lens.rotation.y = sx > 0 ? 0.12 : -0.12;
    headGroup.add(lens);
  }
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.016, 0.025), metalMat);
  bridge.position.set(0, 0.268, 0.188);
  headGroup.add(bridge);

  // Articulated Shoulder Arm Pivots
  const buildArm = (side: -1 | 1) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.34, 0.62, 0);
    upperBody.add(pivot);

    const upperArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.22, 4, 10), jacketMat);
    upperArm.position.set(0, -0.15, 0);
    pivot.add(upperArm);

    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.054, 0.20, 4, 10), skinMat);
    forearm.position.set(0, -0.40, 0.02);
    pivot.add(forearm);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.056, 10, 8), skinMat);
    hand.scale.set(0.85, 1.15, 0.95);
    hand.position.set(0, -0.55, 0.03);
    pivot.add(hand);

    if (side === -1) {
      const watch = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.03, 10), metalMat);
      watch.position.set(0, -0.48, 0.025);
      pivot.add(watch);
    }

    return { pivot, mesh: upperArm };
  };

  const leftArmBuilt = buildArm(-1);
  const rightArmBuilt = buildArm(1);

  // Articulated Hip Leg Pivots (shoes attached to leg pivot so ankle never detaches)
  const buildLeg = (side: -1 | 1) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.135, 1.06, 0);
    group.add(pivot);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.098, 0.36, 4, 10), denimMat);
    thigh.position.set(0, -0.25, 0);
    pivot.add(thigh);

    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.082, 0.36, 4, 10), denimMat);
    shin.position.set(0, -0.66, 0);
    pivot.add(shin);

    const shoeUpper = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.14, 4, 10), sneakerUpperMat);
    shoeUpper.rotation.x = Math.PI / 2;
    shoeUpper.scale.set(1.05, 1.0, 0.78);
    shoeUpper.position.set(0, -0.96, 0.06);
    pivot.add(shoeUpper);

    const shoeSole = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.30), sneakerSoleMat);
    shoeSole.position.set(0, -1.01, 0.06);
    pivot.add(shoeSole);

    return { pivot, mesh: thigh };
  };

  const leftLegBuilt = buildLeg(-1);
  const rightLegBuilt = buildLeg(1);

  // Walking cycle animation function with subtle shoulder/hip counter-rotation and idle breathing
  const updateWalk = (time: number, isWalking: boolean) => {
    if (isWalking) {
      const swing = Math.sin(time * 9.5) * 0.48;
      leftLegBuilt.pivot.rotation.x = swing;
      rightLegBuilt.pivot.rotation.x = -swing;
      leftArmBuilt.pivot.rotation.x = -swing * 0.78;
      rightArmBuilt.pivot.rotation.x = swing * 0.78;
      leftArmBuilt.pivot.rotation.z = -0.06;
      rightArmBuilt.pivot.rotation.z = 0.06;
      upperBody.position.y = 1.06 + Math.abs(Math.sin(time * 9.5)) * 0.045;
      upperBody.rotation.y = -swing * 0.14;
      upperBody.rotation.x = 0.05;
    } else {
      leftLegBuilt.pivot.rotation.x = 0;
      rightLegBuilt.pivot.rotation.x = 0;
      leftArmBuilt.pivot.rotation.x = Math.sin(time * 1.8) * 0.025;
      rightArmBuilt.pivot.rotation.x = -Math.sin(time * 1.8) * 0.025;
      leftArmBuilt.pivot.rotation.z = -0.08;
      rightArmBuilt.pivot.rotation.z = 0.08;
      upperBody.position.y = 1.06 + Math.sin(time * 2.2) * 0.012;
      upperBody.rotation.y = 0;
      upperBody.rotation.x = 0;
    }
  };

  return {
    group,
    leftLeg: leftLegBuilt.mesh,
    rightLeg: rightLegBuilt.mesh,
    leftArm: leftArmBuilt.mesh,
    rightArm: rightArmBuilt.mesh,
    updateWalk,
  };
}

/**
 * Shared architectural plot plinth & streetfront apron (22m x 18m)
 * Guarantees every category base plot sits cleanly grounded at y = 0 with zero floating or z-fighting.
 */
function createCategoryBasePlinth(
  group: THREE.Group,
  plinthColor: number,
  apronColor: number,
  accentColor: number
) {
  group.add(createGroundShadow(24.5, 20.5));

  const plinthMat = pbrStonePaver(plinthColor, 5, 4, 0.12);
  const apronMat = pbrStonePaver(apronColor, 4, 2, 0.1);
  const accentMat = pbrEmissiveNeonSign(accentColor, { intensity: 1.8 });

  // Main architectural base slab (y: 0 -> 0.36)
  const base = new THREE.Mesh(new THREE.BoxGeometry(22.0, 0.36, 18.0), plinthMat);
  base.name = "plot_base_plinth";
  base.position.set(0, 0.18, 0);
  group.add(base);

  // Front paved pedestrian apron (+Z entrance forecourt, y: 0.36 -> 0.42)
  const apron = new THREE.Mesh(new THREE.BoxGeometry(20.6, 0.06, 6.2), apronMat);
  apron.name = "plot_apron";
  apron.position.set(0, 0.39, 5.6);
  group.add(apron);

  // Subtle recessed architectural LED trim along front entrance edge
  const edgeStrip = new THREE.Mesh(new THREE.BoxGeometry(10.0, 0.05, 0.16), accentMat);
  edgeStrip.name = "plot_accent_led";
  edgeStrip.position.set(0, 0.43, 8.7);
  markForBloom(edgeStrip);
  group.add(edgeStrip);
}

/**
 * Helper to add a crisp planter box with sculpted greenery safely positioned away from walls
 */
function addArchitecturalPlanter(
  group: THREE.Group,
  x: number,
  z: number,
  potColor = 0x1e293b,
  foliageColor = 0x15803d
) {
  const planterGroup = new THREE.Group();
  planterGroup.name = "default_architectural_planter";

  const potMat = pbrStonePaver(potColor, 2, 2, 0.15);
  const soilMat = pbrAsphalt(0x1f1916, 2, 2);
  const leafMat = pbrFoliage(foliageColor);

  // Sleek tapered architectural urn / trough
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.52, 0.82, 16), potMat);
  pot.position.set(x, 0.74, z);
  planterGroup.add(pot);

  // Top soil layer
  const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.06, 16), soilMat);
  soil.position.set(x, 1.14, z);
  planterGroup.add(soil);

  // Sculpted organic topiary shrub cluster
  for (const [ox, oy, oz, r] of [
    [0, 1.52, 0, 0.56],
    [0.24, 1.44, 0.18, 0.38],
    [-0.22, 1.46, -0.18, 0.40],
  ] as Array<[number, number, number, number]>) {
    const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 2), leafMat);
    bush.scale.set(1.05, 0.88, 1.05);
    bush.position.set(x + ox, oy, z + oz);
    planterGroup.add(bush);
  }

  group.add(planterGroup);
}

/**
 * 1. Creative & Weddings — Glass Atelier & Studio
 * Pitched north-light cyclorama skylight, frameless exhibition glazing, gallery frames & champagne gold fascia.
 */
function buildCreativeAtelierPlot(): THREE.Group {
  const g = new THREE.Group();
  g.name = "category_plot_creative_weddings";
  createCategoryBasePlinth(g, 0x0f172a, 0x334155, 0xeab308);

  const obsidianMat = pbrStucco(0x1e293b, 3, 2, 0.45);
  const limestoneMat = pbrStucco(0xf8fafc, 3, 2, 0.42);
  const champagneMat = pbrAlloyMetal(0xeab308, 0.22);
  const warmGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: new THREE.Color(0xf59e0b),
    emissiveIntensity: 1.85,
  });
  const glassMat = pbrGlass(0xe0f2fe, { opacity: 0.72, roughness: 0.04, metalness: 0.25 });

  // Main Atelier Volume (centered at z = -1.8, depth = 10.4 -> front wall at z = +3.4)
  const mainBody = new THREE.Mesh(new THREE.BoxGeometry(16.0, 6.2, 10.4), obsidianMat);
  mainBody.position.set(0, 3.46, -1.8);
  g.add(mainBody);

  // White Architectural Frame Portal around front facade
  const leftPier = new THREE.Mesh(new THREE.BoxGeometry(1.4, 6.5, 1.6), limestoneMat);
  leftPier.position.set(-7.6, 3.61, 3.2);
  g.add(leftPier);

  const rightPier = new THREE.Mesh(new THREE.BoxGeometry(1.4, 6.5, 1.6), limestoneMat);
  rightPier.position.set(7.6, 3.61, 3.2);
  g.add(rightPier);

  const topBeam = new THREE.Mesh(new THREE.BoxGeometry(16.6, 1.1, 2.2), limestoneMat);
  topBeam.position.set(0, 6.65, 3.3);
  g.add(topBeam);

  // Luminous Champagne Gold Atelier Fascia Signboard
  const signBack = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.76, 0.22), obsidianMat);
  signBack.position.set(0, 6.65, 4.42);
  g.add(signBack);

  const signGlow = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.32, 0.12), warmGlowMat);
  signGlow.position.set(0, 6.65, 4.54);
  markForBloom(signGlow);
  g.add(signGlow);

  // Double-Height Exhibition Glass Curtain Wall & Warm Studio Interior Backing
  const interiorBack = new THREE.Mesh(new THREE.BoxGeometry(13.2, 5.2, 0.25), warmGlowMat);
  interiorBack.position.set(0, 3.1, 2.55);
  g.add(interiorBack);

  // Gallery Exhibition Frames visible behind glass
  for (const fx of [-4.2, 0, 4.2]) {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(2.3, 3.0, 0.14), champagneMat);
    frame.position.set(fx, 3.2, 2.78);
    g.add(frame);
    const canvas = new THREE.Mesh(new THREE.BoxGeometry(1.9, 2.5, 0.16), limestoneMat);
    canvas.position.set(fx, 3.2, 2.81);
    g.add(canvas);
  }

  const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(13.6, 5.4, 0.14), glassMat);
  frontGlass.position.set(0, 3.16, 3.45);
  g.add(frontGlass);

  // Slim Champagne Mullions
  for (const mx of [-4.5, 0, 4.5]) {
    const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.14, 5.4, 0.22), champagneMat);
    mullion.position.set(mx, 3.16, 3.48);
    g.add(mullion);
  }

  // Sawtooth North-Light Cyclorama Skylight Roof (Signature Studio Silhouette)
  for (let i = 0; i < 3; i++) {
    const skylightBase = new THREE.Mesh(new THREE.BoxGeometry(14.8, 1.35, 2.6), limestoneMat);
    skylightBase.position.set(0, 7.25, -5.2 + i * 3.1);
    skylightBase.rotation.x = 0.22;
    g.add(skylightBase);

    const skylightGlass = new THREE.Mesh(new THREE.BoxGeometry(14.2, 0.95, 0.16), glassMat);
    skylightGlass.position.set(0, 7.38, -3.9 + i * 3.1);
    g.add(skylightGlass);
  }

  // Front Sandstone Steps & Sculpted Planters
  const step = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.24, 1.8), limestoneMat);
  step.position.set(0, 0.52, 4.4);
  g.add(step);

  addArchitecturalPlanter(g, -6.4, 5.4, 0x1e293b, 0x166534);
  addArchitecturalPlanter(g, 6.4, 5.4, 0x1e293b, 0x166534);

  return g;
}

/**
 * 2. Beauty & Wellness — Botanical Spa Pavilion
 * Travertine cream stone overhang, arched frosted glass bays, zen reflecting water basin & bamboo planters.
 */
function buildBeautySpaPlot(): THREE.Group {
  const g = new THREE.Group();
  g.name = "category_plot_beauty_wellness";
  createCategoryBasePlinth(g, 0x292524, 0xe7e5e4, 0xfb7185);

  const travertineMat = pbrStonePaver(0xf5f0e6, 3, 2, 0.05);
  const warmSandMat = pbrStucco(0xd6c5b3, 3, 2, 0.58);
  const roseGoldMat = pbrAlloyMetal(0xf43f5e, 0.22);
  const sanctuaryGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffe4e6,
    emissive: new THREE.Color(0xfb7185),
    emissiveIntensity: 1.45,
  });
  const frostedGlassMat = pbrGlass(0xfff1f2, { opacity: 0.74, roughness: 0.14 });
  const waterMat = pbrWater(0x38bdf8);
  const teakMat = pbrWood(0x92400e, 2, 2);

  // Ground Pavilion Body
  const pavilion = new THREE.Mesh(new THREE.BoxGeometry(16.4, 4.6, 10.0), travertineMat);
  pavilion.position.set(0, 2.66, -1.8);
  g.add(pavilion);

  // Deep Cantilevered Floating Roof Slab
  const roofSlab = new THREE.Mesh(new THREE.BoxGeometry(19.0, 0.65, 13.0), travertineMat);
  roofSlab.position.set(0, 5.28, -0.8);
  g.add(roofSlab);

  const roseTrim = new THREE.Mesh(new THREE.BoxGeometry(19.1, 0.14, 13.1), roseGoldMat);
  roseTrim.position.set(0, 5.02, -0.8);
  g.add(roseTrim);

  // Rooftop Zen Timber Pergola
  for (let i = -3; i <= 3; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, 7.6), teakMat);
    slat.position.set(i * 1.9, 6.25, -1.8);
    g.add(slat);
  }
  for (const px of [-6.0, 6.0]) {
    for (const pz of [-5.2, 1.6]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.0, 0.32), teakMat);
      post.position.set(px, 5.85, pz);
      g.add(post);
    }
  }

  // Three Illuminated Frosted-Glass Spa Bays with Warm Arch Header
  for (const bx of [-4.6, 0, 4.6]) {
    const glow = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.6, 0.2), sanctuaryGlowMat);
    glow.position.set(bx, 2.35, 3.12);
    g.add(glow);

    const glass = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3.8, 0.14), frostedGlassMat);
    glass.position.set(bx, 2.35, 3.28);
    g.add(glass);

    const archTop = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 0.35, 20, 1, false, 0, Math.PI), warmSandMat);
    archTop.rotation.z = Math.PI / 2;
    archTop.rotation.y = Math.PI / 2;
    archTop.position.set(bx, 4.05, 3.26);
    g.add(archTop);
  }

  // Glowing Rose-Gold Fascia Sign
  const sign = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.42, 0.18), sanctuaryGlowMat);
  sign.position.set(0, 5.28, 5.75);
  g.add(sign);

  // Tranquil Front Reflecting Water Basin + Stepping Stone Walkway
  const basinFrame = new THREE.Mesh(new THREE.BoxGeometry(14.2, 0.32, 3.0), warmSandMat);
  basinFrame.position.set(0, 0.56, 5.7);
  g.add(basinFrame);

  const pool = new THREE.Mesh(new THREE.BoxGeometry(13.4, 0.26, 2.3), waterMat);
  pool.position.set(0, 0.62, 5.7);
  g.add(pool);

  for (const sz of [4.8, 5.7, 6.6]) {
    const stone = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.34, 0.68), travertineMat);
    stone.position.set(0, 0.61, sz);
    g.add(stone);
  }

  addArchitecturalPlanter(g, -8.2, 5.2, 0xd6c5b3, 0x22c55e);
  addArchitecturalPlanter(g, 8.2, 5.2, 0xd6c5b3, 0x22c55e);

  return g;
}

/**
 * 3. Food & Cafes — Artisanal Café & Roastery
 * Terracotta brick facade, striped canopy awning, timber bistro deck with umbrella tables & copper roaster vent.
 */
function buildFoodCafePlot(): THREE.Group {
  const g = new THREE.Group();
  g.name = "category_plot_food_hospitality";
  createCategoryBasePlinth(g, 0x1c1917, 0x78350f, 0xf59e0b);

  const brickMat = pbrBrick(0x9a3412, 4, 2);
  const creamMat = pbrStucco(0xfef3c7, 2, 2, 0.5);
  const espressoMat = pbrWood(0x292524, 2, 2);
  const copperMat = pbrAlloyMetal(0xd97706, 0.22);
  const warmEdisonMat = new THREE.MeshStandardMaterial({
    color: 0xfde68a,
    emissive: new THREE.Color(0xf59e0b),
    emissiveIntensity: 2.1,
  });
  const glassMat = pbrGlass(0xfef9c3, { opacity: 0.62, roughness: 0.05 });

  // Main Brick Roastery Volume
  const body = new THREE.Mesh(new THREE.BoxGeometry(15.6, 5.2, 9.2), brickMat);
  body.position.set(0, 2.96, -2.6);
  g.add(body);

  // Dark Espresso Roof Parapet + Copper Roaster Chimney Stack
  const parapet = new THREE.Mesh(new THREE.BoxGeometry(16.2, 0.75, 9.8), espressoMat);
  parapet.position.set(0, 5.88, -2.6);
  g.add(parapet);

  const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.72, 2.6, 16), copperMat);
  chimney.position.set(5.4, 7.2, -4.4);
  g.add(chimney);

  const chimneyCap = new THREE.Mesh(new THREE.ConeGeometry(0.92, 0.55, 16), espressoMat);
  chimneyCap.position.set(5.4, 8.65, -4.4);
  g.add(chimneyCap);

  // Glowing Café Storefront Window & Espresso Counter
  const interior = new THREE.Mesh(new THREE.BoxGeometry(12.8, 3.4, 0.2), warmEdisonMat);
  interior.position.set(0, 2.25, 1.88);
  g.add(interior);

  const windowGlass = new THREE.Mesh(new THREE.BoxGeometry(13.2, 3.6, 0.14), glassMat);
  windowGlass.position.set(0, 2.25, 2.08);
  g.add(windowGlass);

  // Striped Café Awning Canopy (9 alternating terracotta & cream ribs)
  for (let i = -4; i <= 4; i++) {
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(1.48, 0.16, 2.6),
      i % 2 === 0 ? brickMat : creamMat
    );
    stripe.position.set(i * 1.48, 4.35, 3.15);
    stripe.rotation.x = 0.28;
    g.add(stripe);
  }

  // Warm Glowing Roastery Fascia Board
  const signBoard = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.72, 0.22), espressoMat);
  signBoard.position.set(0, 5.85, 2.38);
  g.add(signBoard);

  const signTextBar = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.26, 0.1), warmEdisonMat);
  signTextBar.position.set(0, 5.85, 2.52);
  markForBloom(signTextBar);
  g.add(signTextBar);

  // Outdoor Timber Bistro Patio with 3 Umbrella Tables & Bistro Chairs
  for (const tx of [-5.2, 0, 5.2]) {
    const tablePost = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 1.0, 10), espressoMat);
    tablePost.position.set(tx, 0.92, 5.8);
    g.add(tablePost);

    const tableTop = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.82, 0.1, 16), creamMat);
    tableTop.position.set(tx, 1.42, 5.8);
    g.add(tableTop);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.3, 8), copperMat);
    pole.position.set(tx, 2.35, 5.8);
    g.add(pole);

    const umbrella = new THREE.Mesh(new THREE.ConeGeometry(1.55, 0.62, 14), tx === 0 ? brickMat : creamMat);
    umbrella.position.set(tx, 3.55, 5.8);
    g.add(umbrella);

    for (const cx of [-1.05, 1.05]) {
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.08, 0.46), espressoMat);
      seat.position.set(tx + cx, 0.92, 5.8);
      g.add(seat);

      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.5, 8), copperMat);
      leg.position.set(tx + cx, 0.66, 5.8);
      g.add(leg);

      const back = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.48, 0.44), espressoMat);
      back.position.set(tx + cx + (cx > 0 ? 0.20 : -0.20), 1.18, 5.8);
      g.add(back);
    }
  }

  addArchitecturalPlanter(g, -8.4, 4.6, 0x292524, 0x15803d);
  addArchitecturalPlanter(g, 8.4, 4.6, 0x292524, 0x15803d);

  return g;
}

/**
 * 4. Tech & Freelancers — Modern Tech & Dev Studio
 * Flagship luxury technical villa: cantilevered executive wing, glowing server room,
 * executive carport with cyber coupe, reflecting pool, and rooftop sky-terrace.
 */
function buildTechStudioPlot(): THREE.Group {
  const g = createNerqivaVillaMesh();
  g.name = "category_plot_tech_freelance";
  return g;
}

/**
 * 5. Home & Local Services — Service & Trade Hub
 * Architectural concrete workshop, glazed customer reception, high-clearance ribbed service bay & parked utility van.
 */
function buildHomeServicesPlot(): THREE.Group {
  const g = new THREE.Group();
  g.name = "category_plot_home_services";
  createCategoryBasePlinth(g, 0x1e293b, 0x475569, 0xf59e0b);

  const concreteMat = pbrPaintedOldWall(0xe2e8f0, 3, 2, { exposedBrickUndercoat: true, roughness: 0.8 });
  const steelMat = pbrAlloyMetal(0x475569, 0.34);
  const amberMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: new THREE.Color(0xd97706),
    emissiveIntensity: 1.4,
  });
  const warmGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: new THREE.Color(0xf59e0b),
    emissiveIntensity: 1.6,
  });
  const glassMat = pbrGlass(0xbae6fd, { opacity: 0.7, roughness: 0.05 });

  // Main Service Center Volume
  const mainHub = new THREE.Mesh(new THREE.BoxGeometry(16.8, 5.2, 9.6), concreteMat);
  mainHub.position.set(0, 2.96, -2.4);
  g.add(mainHub);

  // High-Visibility Amber Fascia Band wrapping roofline
  const fascia = new THREE.Mesh(new THREE.BoxGeometry(17.4, 0.95, 10.2), steelMat);
  fascia.position.set(0, 5.85, -2.4);
  g.add(fascia);

  const amberStrip = new THREE.Mesh(new THREE.BoxGeometry(17.5, 0.28, 0.22), amberMat);
  amberStrip.position.set(0, 5.85, 2.72);
  g.add(amberStrip);

  // Left Side: Glazed Customer Reception Desk
  const receptionGlow = new THREE.Mesh(new THREE.BoxGeometry(6.2, 3.2, 0.2), warmGlowMat);
  receptionGlow.position.set(-4.2, 2.1, 2.28);
  g.add(receptionGlow);

  const receptionGlass = new THREE.Mesh(new THREE.BoxGeometry(6.6, 3.4, 0.14), glassMat);
  receptionGlass.position.set(-4.2, 2.1, 2.46);
  g.add(receptionGlass);

  const canopy = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.24, 2.0), steelMat);
  canopy.position.set(-4.2, 4.0, 3.3);
  g.add(canopy);

  // Right Side: Ribbed Service Bay Shutter Door
  const bayDoor = new THREE.Mesh(new THREE.BoxGeometry(6.4, 3.8, 0.22), steelMat);
  bayDoor.position.set(4.1, 2.26, 2.44);
  g.add(bayDoor);

  for (let r = 0; r < 5; r++) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.1, 0.28), concreteMat);
    rib.position.set(4.1, 0.9 + r * 0.68, 2.48);
    g.add(rib);
  }

  // Compact Pearl-White Clearcoat Service Utility Van parked cleanly in front of service bay
  const vanPaint = pbrCarPaint(0xf8fafc, { metalness: 0.55, roughness: 0.13, clearcoat: 1.0, clearcoatRoughness: 0.02 });
  const vanGlass = pbrGlass(0x0f172a, { opacity: 0.9, roughness: 0.03, metalness: 0.22 });
  const vanChrome = pbrChrome(0xf8fafc, { roughness: 0.025, envMapIntensity: 2.3 });
  const vanBodyGeo = createBeveledProfileGeometry(
    [
      [-1.98, 0.62],
      [1.92, 0.62],
      [2.04, 1.15],
      [1.68, 1.56],
      [1.24, 2.04],
      [-1.88, 2.06],
      [-2.02, 1.72],
    ],
    2.1,
    0.14,
    5,
    22
  );
  const vanBody = new THREE.Mesh(vanBodyGeo, vanPaint);
  vanBody.position.set(4.1, 0, 5.7);
  g.add(vanBody);

  const vanFrontBumper = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.16, 0.16), vanChrome);
  vanFrontBumper.position.set(4.1, 0.72, 7.73);
  g.add(vanFrontBumper);

  const vanRearBumper = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.16, 0.16), vanChrome);
  vanRearBumper.position.set(4.1, 0.72, 3.67);
  g.add(vanRearBumper);

  const vanStripe = new THREE.Mesh(new THREE.BoxGeometry(2.16, 0.26, 3.6), amberMat);
  vanStripe.position.set(4.1, 1.25, 5.7);
  g.add(vanStripe);

  const vanWindshield = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.65, 0.14), vanGlass);
  vanWindshield.position.set(4.1, 1.62, 7.68);
  g.add(vanWindshield);

  const wheelMat = pbrRubber();
  const rimMat = pbrAlloyMetal(0xd4d4d8, 0.2);
  for (const wx of [3.05, 5.15]) {
    for (const wz of [4.4, 6.9]) {
      const wheel = createRealWheel(
        { rubber: wheelMat, rim: rimMat, chrome: vanChrome },
        0.38,
        0.26,
        { spokes: 5 }
      );
      wheel.position.set(wx, 0.74, wz);
      g.add(wheel);
    }
  }

  addArchitecturalPlanter(g, -8.2, 5.2, 0x334155, 0x15803d);

  return g;
}

/**
 * 6. Coaching & Education — Contemporary Academy Hall
 * Warm academic brick, wide classroom ribbon windows, pillared entrance porch & rooftop crest parapet.
 */
function buildAcademyPlot(): THREE.Group {
  const g = new THREE.Group();
  g.name = "category_plot_coaching_education";
  createCategoryBasePlinth(g, 0x1e293b, 0xcbd5e1, 0x3b82f6);

  const brickMat = pbrBrick(0x7c2d12, 4, 3);
  const trimMat = pbrStucco(0xf8fafc, 3, 1, 0.45);
  const slateMat = pbrStonePaver(0x1e293b, 3, 2, 0.12);
  const studyGlowMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    emissive: new THREE.Color(0x60a5fa),
    emissiveIntensity: 1.65,
  });
  const glassMat = pbrGlass(0xbfdbfe, { opacity: 0.72, roughness: 0.05 });

  // 2-Story Academic Hall Block
  const hall = new THREE.Mesh(new THREE.BoxGeometry(16.6, 6.8, 9.8), brickMat);
  hall.position.set(0, 3.76, -2.0);
  g.add(hall);

  // Crisp White Horizontal Cornices (Mid + Roofline)
  const midBand = new THREE.Mesh(new THREE.BoxGeometry(17.1, 0.36, 10.2), trimMat);
  midBand.position.set(0, 3.76, -2.0);
  g.add(midBand);

  const roofCornice = new THREE.Mesh(new THREE.BoxGeometry(17.4, 0.55, 10.4), trimMat);
  roofCornice.position.set(0, 7.25, -2.0);
  g.add(roofCornice);

  // Illuminated Classroom Ribbon Windows (Ground & Upper Floors)
  for (const wy of [2.15, 5.45]) {
    const glow = new THREE.Mesh(new THREE.BoxGeometry(14.4, 1.75, 0.2), studyGlowMat);
    glow.position.set(0, wy, 2.8);
    g.add(glow);

    const glass = new THREE.Mesh(new THREE.BoxGeometry(14.6, 1.85, 0.14), glassMat);
    glass.position.set(0, wy, 2.94);
    g.add(glass);
  }

  // Welcoming Pillared Academic Entrance Porch
  const porchRoof = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.45, 2.8), trimMat);
  porchRoof.position.set(0, 3.92, 4.1);
  g.add(porchRoof);

  for (const px of [-2.8, 2.8]) {
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 3.3, 14), trimMat);
    pillar.position.set(px, 2.02, 5.1);
    g.add(pillar);
  }

  // Architectural Rooftop Crest / Clock Parapet
  const crest = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.35, 0.7), slateMat);
  crest.position.set(0, 8.15, 2.7);
  g.add(crest);

  const clockDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.16, 20), studyGlowMat);
  clockDisc.rotation.x = Math.PI / 2;
  clockDisc.position.set(0, 8.15, 3.08);
  g.add(clockDisc);

  // Courtyard Reading Benches & Shade Planters
  for (const bx of [-5.8, 5.8]) {
    const bench = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.45, 0.72), trimMat);
    bench.position.set(bx, 0.65, 5.8);
    g.add(bench);
  }

  addArchitecturalPlanter(g, -8.4, 4.6, 0x1e293b, 0x166534);
  addArchitecturalPlanter(g, 8.4, 4.6, 0x1e293b, 0x166534);

  return g;
}

/**
 * 7. Artisans & Boutiques — Flagship Boutique & Craft House
 * Sandstone ochre facade, teak timber louvers, deep spotlighted display windows & rooftop terrace.
 */
function buildArtisanBoutiquePlot(): THREE.Group {
  const g = new THREE.Group();
  g.name = "category_plot_artisan_retail";
  createCategoryBasePlinth(g, 0x292524, 0xd6d3d1, 0xd97706);

  const sandstoneMat = pbrStucco(0xfde68a, 3, 2, 0.65);
  const teakMat = pbrWood(0x78350f, 2, 2);
  const brassMat = pbrAlloyMetal(0xd97706, 0.2);
  const boutiqueGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffedd5,
    emissive: new THREE.Color(0xf59e0b),
    emissiveIntensity: 1.9,
  });
  const glassMat = pbrGlass(0xfef3c7, { opacity: 0.62, roughness: 0.04 });

  // Main Sandstone Flagship Shell
  const shell = new THREE.Mesh(new THREE.BoxGeometry(16.0, 6.2, 10.0), sandstoneMat);
  shell.position.set(0, 3.46, -1.8);
  g.add(shell);

  // Upper Teak Timber Louver Screen (Editorial Craft Signature)
  for (let i = -7; i <= 7; i++) {
    const louver = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.4, 0.52), teakMat);
    louver.position.set(i * 0.96, 5.15, 3.35);
    g.add(louver);
  }

  // Two Deep Ground-Floor Showcase Display Windows flanking Central Alcove Entrance
  for (const wx of [-4.6, 4.6]) {
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(4.6, 3.2, 0.2), boutiqueGlowMat);
    backWall.position.set(wx, 2.05, 2.5);
    g.add(backWall);

    // Illuminated Craft Pedestal + Sculptural Vase inside display window
    const pedestal = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.1, 1.2), sandstoneMat);
    pedestal.position.set(wx, 0.95, 2.85);
    g.add(pedestal);

    const vase = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.42, 0.95, 14), brassMat);
    vase.position.set(wx, 1.95, 2.85);
    g.add(vase);

    const windowGlass = new THREE.Mesh(new THREE.BoxGeometry(4.8, 3.3, 0.14), glassMat);
    windowGlass.position.set(wx, 2.05, 3.28);
    g.add(windowGlass);
  }

  // Central Teak Portal Doorway
  const portal = new THREE.Mesh(new THREE.BoxGeometry(2.8, 3.3, 0.3), teakMat);
  portal.position.set(0, 2.05, 3.18);
  g.add(portal);

  // Brass Boutique Signboard
  const sign = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.55, 0.22), brassMat);
  sign.position.set(0, 6.72, 3.32);
  g.add(sign);

  // Rooftop Terrace Parapet Railings
  const terraceRail = new THREE.Mesh(new THREE.BoxGeometry(15.6, 0.7, 0.24), teakMat);
  terraceRail.position.set(0, 6.9, 3.0);
  g.add(terraceRail);

  addArchitecturalPlanter(g, -7.2, 5.2, 0x78350f, 0x15803d);
  addArchitecturalPlanter(g, 7.2, 5.2, 0x78350f, 0x15803d);

  return g;
}

/**
 * 8. Other Businesses — Urban Commercial Flagship
 * Dark basalt plinth, crisp white upper volume, wrap-around glass storefront & glowing amber brand fascia.
 */
function buildCommercialFlagshipPlot(): THREE.Group {
  const g = new THREE.Group();
  g.name = "category_plot_other_business";
  createCategoryBasePlinth(g, 0x18181b, 0x3f3f46, 0xf59e0b);

  const basaltMat = pbrStonePaver(0x18181b, 4, 2, 0.14);
  const whiteStuccoMat = pbrStucco(0xf4f4f5, 3, 2, 0.45);
  const amberGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: new THREE.Color(0xf59e0b),
    emissiveIntensity: 2.0,
  });
  const glassMat = pbrGlass(0xe0f2fe, { opacity: 0.7, roughness: 0.04, metalness: 0.24 });

  // Ground Commercial Retail Base
  const lower = new THREE.Mesh(new THREE.BoxGeometry(15.2, 3.6, 9.4), basaltMat);
  lower.position.set(0, 2.16, -2.0);
  g.add(lower);

  // Crisp White Upper Architectural Volume
  const upper = new THREE.Mesh(new THREE.BoxGeometry(16.2, 2.9, 10.2), whiteStuccoMat);
  upper.position.set(0, 5.4, -1.8);
  g.add(upper);

  // Wrap-Around Glowing Storefront
  const glow = new THREE.Mesh(new THREE.BoxGeometry(12.8, 2.8, 0.2), amberGlowMat);
  glow.position.set(0, 1.95, 2.55);
  g.add(glow);

  const glass = new THREE.Mesh(new THREE.BoxGeometry(13.2, 3.0, 0.14), glassMat);
  glass.position.set(0, 1.95, 2.78);
  g.add(glass);

  // Cantilevered Entrance Canopy
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(14.0, 0.28, 2.2), basaltMat);
  canopy.position.set(0, 3.85, 3.6);
  g.add(canopy);

  // Illuminated Brand Fascia Bar on Upper Volume
  const fascia = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.5, 0.2), amberGlowMat);
  fascia.position.set(0, 5.55, 3.38);
  g.add(fascia);

  addArchitecturalPlanter(g, -7.2, 5.2, 0x18181b, 0x16a34a);
  addArchitecturalPlanter(g, 7.2, 5.2, 0x18181b, 0x16a34a);

  return g;
}

export interface CategoryPlotVisualOptions {
  accentColor?: string;
  facadeTheme?: FacadeTheme;
  plotLevel?: 1 | 2 | 3;
  gardenStyle?: GardenStyle;
  drivewayVehicle?: DrivewayVehicle;
  lightingStyle?: LightingStyle;
  bannerStyle?: BannerStyle;
  wallAccent?: WallAccent;
  signText?: string;
}

/**
 * Procedural Courtyard & Landscaping Customization
 */
function addCustomGardenLandscaping(group: THREE.Group, garden: GardenStyle = "none") {
  if (!garden || garden === "none") return;

  const gardenGroup = new THREE.Group();
  gardenGroup.name = "custom_garden_layer";

  if (garden === "minimal") {
    const turfMat = pbrTurf(0x15803d, 3, 3);
    const curbMat = pbrStonePaver(0x475569, 2, 2, 0.1);

    for (const gx of [-6.8, 6.8]) {
      const lawn = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.08, 4.8), turfMat);
      lawn.position.set(gx, 0.40, 5.2);
      gardenGroup.add(lawn);

      const curb = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.12, 5.0), curbMat);
      curb.position.set(gx, 0.38, 5.2);
      gardenGroup.add(curb);
    }
  } else if (garden === "zen") {
    const gravelMat = pbrCrackedAsphalt(0x334155, 3, 3, { roadMarkings: false, roughness: 0.92 });
    const slateMat = pbrStonePaver(0x1e293b, 2, 2, 0.14);
    const bambooMat = pbrWood(0x166534, 1, 3);

    // Gravel bed
    const bed = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.06, 4.6), gravelMat);
    bed.position.set(-6.6, 0.39, 5.2);
    gardenGroup.add(bed);

    // Slate stepping stones
    for (let s = -1; s <= 1; s++) {
      const stone = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.6, 0.08, 8), slateMat);
      stone.position.set(-6.6, 0.44, 5.2 + s * 1.3);
      gardenGroup.add(stone);
    }

    // Cluster of vertical bamboo stalks
    for (const [bx, bz, bh] of [[-8.2, 3.8, 3.2], [-8.6, 4.2, 3.6], [-8.0, 4.4, 2.8]]) {
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, bh, 8), bambooMat);
      stalk.position.set(bx, 0.40 + bh / 2, bz);
      gardenGroup.add(stalk);
    }
  } else if (garden === "palms") {
    const canisterMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.6 });
    for (const px of [-7.6, 7.6]) {
      const palm = createTreeMesh("round");
      palm.position.set(px, 0.38, 5.2);
      palm.scale.set(0.95, 1.25, 0.95);
      gardenGroup.add(palm);

      // Warm ground uplight canister
      const canister = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.16, 12), canisterMat);
      canister.position.set(px, 0.44, 6.2);
      gardenGroup.add(canister);
    }
  } else if (garden === "planters") {
    const planterMat = new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.7 });
    for (const px of [-4.8, 4.8]) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.65, 3.4), planterMat);
      box.position.set(px, 0.65, 5.4);
      gardenGroup.add(box);

      const flowers = createTreeMesh("flowering");
      flowers.position.set(px, 0.95, 5.4);
      flowers.scale.set(0.45, 0.55, 0.45);
      gardenGroup.add(flowers);
    }
  }

  group.add(gardenGroup);
}

/**
 * Procedural Driveway & Vehicle Amenity Customization
 */
function addCustomDrivewayVehicle(group: THREE.Group, vehicle: DrivewayVehicle = "none", accentNum = 0xf59e0b) {
  if (!vehicle || vehicle === "none") return;

  const vehicleGroup = new THREE.Group();
  vehicleGroup.name = "custom_vehicle_layer";

  const tireMat = pbrRubber();
  const rimMat = pbrAlloyMetal(0xd4d4d8, 0.16);
  const chromeMat = pbrChrome(0xf8fafc, { roughness: 0.025, envMapIntensity: 2.35 });
  const darkGlassMat = pbrGlass(0x090d16, { opacity: 0.92, roughness: 0.03, metalness: 0.25 });
  const accentPaintMat = pbrGlossyPaint(accentNum, { metalness: 0.45, roughness: 0.12, clearcoatRoughness: 0.02 });
  const lightGlowMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 2.5 });

  if (vehicle === "scooter") {
    // Modern Delivery Scooter parked on right driveway apron
    const sc = new THREE.Group();
    sc.position.set(7.4, 0.40, 5.6);
    sc.rotation.y = -0.22;

    // Rounded sculpted scooter body fairing & real spoked wheels
    const bodyGeo = createBeveledProfileGeometry(
      [
        [-0.78, 0.22],
        [0.72, 0.22],
        [0.80, 0.56],
        [0.54, 0.72],
        [0.34, 0.42],
        [-0.68, 0.48],
      ],
      0.52,
      0.08,
      4,
      16
    );
    sc.add(new THREE.Mesh(bodyGeo, accentPaintMat));

    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.14, 0.80), tireMat);
    seat.position.set(0, 0.62, -0.15);
    sc.add(seat);

    // 2 Real Multi-Spoke Wheels
    for (const wz of [-0.60, 0.60]) {
      const wheel = createRealWheel(
        { rubber: tireMat, rim: rimMat, chrome: chromeMat },
        0.24,
        0.14,
        { spokes: 5 }
      );
      wheel.position.set(0, 0.24, wz);
      sc.add(wheel);
    }

    // Chrome Handlebars & Bloom Headlight
    const bars = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.08, 0.08), chromeMat);
    bars.position.set(0, 0.88, 0.55);
    sc.add(bars);

    const headlight = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.06), lightGlowMat);
    headlight.position.set(0, 0.72, 0.82);
    markForBloom(headlight);
    sc.add(headlight);

    // Rear cargo box
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.42, 0.48), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }));
    box.position.set(0, 0.88, -0.62);
    sc.add(box);

    vehicleGroup.add(sc);
  } else if (vehicle === "sedan") {
    // Executive Luxury Metallic Sedan parked in bay
    const sedan = new THREE.Group();
    sedan.position.set(8.2, 0.40, 3.8);

    const sedanPaint = pbrCarPaint(0x1e293b, { metalness: 0.78, roughness: 0.12, clearcoat: 1.0, clearcoatRoughness: 0.02 });
    const sedanBodyGeo = createBeveledProfileGeometry(
      [
        [-2.18, 0.24],
        [2.16, 0.24],
        [2.22, 0.44],
        [1.92, 0.62],
        [0.88, 0.68],
        [-1.02, 0.70],
        [-2.06, 0.66],
        [-2.20, 0.48],
      ],
      2.0,
      0.12,
      5,
      24
    );
    sedan.add(new THREE.Mesh(sedanBodyGeo, sedanPaint));

    const roofGeo = createCurvedCanopyGeometry(1.66, 1.76, 0.06, 0.055, 16, 0.0);
    const roof = new THREE.Mesh(roofGeo, sedanPaint);
    roof.position.set(0, 1.13, -0.2);
    sedan.add(roof);

    const cabinGeo = createBeveledProfileGeometry(
      [
        [-1.36, 0.64],
        [1.04, 0.64],
        [0.36, 1.12],
        [-0.86, 1.12],
      ],
      1.70,
      0.10,
      4,
      20
    );
    sedan.add(new THREE.Mesh(cabinGeo, darkGlassMat));

    // Sculpted Chrome Front & Rear Bumpers + Beltline Trim
    const sFrontBumper = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.14, 0.16), chromeMat);
    sFrontBumper.position.set(0, 0.24, 2.22);
    sedan.add(sFrontBumper);

    const sRearBumper = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.14, 0.16), chromeMat);
    sRearBumper.position.set(0, 0.24, -2.22);
    sedan.add(sRearBumper);

    // 4 Real Multi-Spoke Wheels with pneumatic rubber tires
    for (const wx of [-1.02, 1.02]) {
      for (const wz of [-1.3, 1.3]) {
        const wheel = createRealWheel(
          { rubber: tireMat, rim: rimMat, chrome: chromeMat },
          0.32,
          0.2,
          { spokes: 5 }
        );
        wheel.position.set(wx, 0.32, wz);
        sedan.add(wheel);
      }
    }

    // Headlights
    for (const hx of [-0.65, 0.65]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.06), lightGlowMat);
      hl.position.set(hx, 0.42, 2.22);
      sedan.add(hl);
    }

    vehicleGroup.add(sedan);
  } else if (vehicle === "cyber") {
    // Sculpted Electric Fastback Cyber Coupe EV
    const cyber = new THREE.Group();
    cyber.position.set(8.2, 0.40, 3.8);

    const cyberPaint = pbrCarPaint(0x18181b, { metalness: 0.84, roughness: 0.11, clearcoat: 1.0, clearcoatRoughness: 0.02 });
    const cyberBodyGeo = createBeveledProfileGeometry(
      [
        [-2.22, 0.22],
        [2.20, 0.22],
        [2.26, 0.42],
        [2.05, 0.62],
        [0.95, 0.72],
        [-1.35, 0.78],
        [-2.18, 0.70],
        [-2.24, 0.44],
      ],
      2.06,
      0.12,
      5,
      24
    );
    cyber.add(new THREE.Mesh(cyberBodyGeo, cyberPaint));

    const cCabinGeo = createBeveledProfileGeometry(
      [
        [-1.42, 0.68],
        [1.06, 0.66],
        [0.26, 1.12],
        [-0.96, 1.10],
      ],
      1.66,
      0.10,
      4,
      20
    );
    cyber.add(new THREE.Mesh(cCabinGeo, darkGlassMat));

    const cFrontBumper = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.1, 0.14), chromeMat);
    cFrontBumper.position.set(0, 0.22, 2.27);
    cyber.add(cFrontBumper);

    const cRearBumper = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.1, 0.14), chromeMat);
    cRearBumper.position.set(0, 0.22, -2.26);
    cyber.add(cRearBumper);

    // Full-width Front Cyan DRL & Rear Segmented Red LED Lightbar
    const frontLightbar = new THREE.Mesh(
      new THREE.BoxGeometry(1.88, 0.07, 0.06),
      pbrEmissiveTaillight(0x38bdf8, { intensity: 2.8, segmented: false })
    );
    frontLightbar.position.set(0, 0.46, 2.26);
    markForBloom(frontLightbar);
    cyber.add(frontLightbar);

    const rearLightbar = new THREE.Mesh(
      new THREE.BoxGeometry(1.86, 0.08, 0.06),
      pbrEmissiveTaillight(0xef4444, { intensity: 3.4, segmented: true })
    );
    rearLightbar.position.set(0, 0.64, -2.24);
    markForBloom(rearLightbar);
    cyber.add(rearLightbar);

    for (const wx of [-1.04, 1.04]) {
      for (const wz of [-1.35, 1.35]) {
        const wheel = createRealWheel(
          { rubber: tireMat, rim: rimMat, chrome: chromeMat },
          0.34,
          0.22,
          { spokes: 5 }
        );
        wheel.position.set(wx, 0.34, wz);
        cyber.add(wheel);
      }
    }

    vehicleGroup.add(cyber);
  } else if (vehicle === "bikestand") {
    // Stainless Steel Customer Bike Stand with 2 parked commuter bicycles
    const rack = new THREE.Group();
    rack.position.set(7.2, 0.40, 5.8);

    const barMat = chromeMat;
    for (let r = -1; r <= 1; r++) {
      const hoop = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.95, 8), barMat);
      hoop.position.set(r * 0.75, 0.48, 0);
      rack.add(hoop);
    }
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.06, 0.06), barMat);
    topBar.position.set(0, 0.92, 0);
    rack.add(topBar);

    // 2 Parked Bicycles
    for (const bx of [-0.45, 0.45]) {
      const bike = new THREE.Group();
      bike.position.set(bx, 0, 0.12);

      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.45, 1.2), accentPaintMat);
      frame.position.set(0, 0.45, 0);
      bike.add(frame);

      for (const bz of [-0.55, 0.55]) {
        const bw = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.02, 8, 16), tireMat);
        bw.rotation.y = Math.PI / 2;
        bw.position.set(0, 0.28, bz);
        bike.add(bw);
      }
      rack.add(bike);
    }

    vehicleGroup.add(rack);
  }

  group.add(vehicleGroup);
}

/**
 * Procedural Exterior Lighting Atmosphere Customization
 */
function addCustomExteriorLighting(group: THREE.Group, lighting: LightingStyle = "neon", accentNum = 0xf59e0b) {
  const lightGroup = new THREE.Group();
  lightGroup.name = "custom_lighting_layer";

  if (lighting === "neon") {
    // Cyber Glow Runway LED Strips along arrival avenue
    const neonMat = pbrEmissiveNeonSign(accentNum, { intensity: 3.2 });
    for (const lx of [-4.4, 4.4]) {
      const runway = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 7.8), neonMat);
      runway.position.set(lx, 0.42, 5.2);
      markForBloom(runway);
      lightGroup.add(runway);
    }
  } else if (lighting === "warm_festoon") {
    // Hanging Edison Filament Festoon String
    const poleMat = pbrWood(0x451a03, 1, 2);
    const bulbMat = pbrEmissiveNeonSign(0xf59e0b, { intensity: 2.6 });

    for (const px of [-6.4, 6.4]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 3.8, 10), poleMat);
      pole.position.set(px, 1.9, 7.6);
      lightGroup.add(pole);
    }

    // 6 Warm Glowing Bulbs strung across the entry court
    for (let i = 0; i < 6; i++) {
      const t = i / 5;
      const bx = -5.4 + t * 10.8;
      const sag = Math.sin(t * Math.PI) * 0.45;
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), bulbMat);
      bulb.position.set(bx, 3.6 - sag, 7.6);
      markForBloom(bulb);
      lightGroup.add(bulb);
    }
  } else if (lighting === "uplights") {
    // 4 Architectural Ground Uplights with soft additive volumetric wall-wash cones
    const fixtureMat = pbrAlloyMetal(0x0f172a, 0.38);
    const beamMat = createVolumetricBeamMaterial(accentNum, 0.34, 1.8);

    for (const ux of [-6.2, -2.4, 2.4, 6.2]) {
      const canister = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.14, 12), fixtureMat);
      canister.position.set(ux, 0.42, 2.2);
      lightGroup.add(canister);

      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.14, 4.4, 14, 1, true), beamMat);
      beam.position.set(ux, 2.6, 1.85);
      beam.rotation.x = -0.08;
      lightGroup.add(beam);
    }
  } else if (lighting === "pathlights") {
    // Modern Pathway Cylindrical Bollard Lights
    const bodyMat = pbrAlloyMetal(0x18181b, 0.42);
    const glowCap = pbrEmissiveNeonSign(accentNum, { intensity: 2.8 });

    for (const bx of [-3.8, 3.8]) {
      for (const bz of [3.6, 5.6, 7.6]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.95, 10), bodyMat);
        post.position.set(bx, 0.86, bz);
        lightGroup.add(post);

        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.16, 10), glowCap);
        cap.position.set(bx, 1.38, bz);
        markForBloom(cap);
        lightGroup.add(cap);
      }
    }
  }

  group.add(lightGroup);
}

/**
 * Procedural Sidewalk Banner & Advertising Customization
 */
function addCustomStreetBanner(group: THREE.Group, banner: BannerStyle = "none", accentNum = 0xf59e0b) {
  if (!banner || banner === "none") return;

  const bannerGroup = new THREE.Group();
  bannerGroup.name = "custom_banner_layer";

  const fabricMat = pbrStucco(accentNum, 1, 1, 0.72);
  fabricMat.side = THREE.DoubleSide;
  const metalMat = pbrAlloyMetal(0x334155, 0.28);

  if (banner === "pennant") {
    // 5.2m Tall Stainless Steel Flagpole with Fluttering Brand Pennant
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 5.2, 10), metalMat);
    pole.position.set(-8.8, 2.6, 8.2);
    bannerGroup.add(pole);

    const flag = new THREE.Mesh(new THREE.BoxGeometry(0.04, 2.2, 1.4), fabricMat);
    flag.position.set(-8.8, 4.0, 7.4);
    bannerGroup.add(flag);
  } else if (banner === "totem") {
    // Sidewalk Advertising A-Frame Board
    const totemFrame = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.4, 0.18), metalMat);
    totemFrame.position.set(-5.6, 1.25, 8.4);
    bannerGroup.add(totemFrame);

    const poster = new THREE.Mesh(
      new THREE.BoxGeometry(1.35, 2.05, 0.22),
      pbrEmissiveNeonSign(accentNum, { intensity: 0.75 })
    );
    poster.position.set(-5.6, 1.25, 8.4);
    bannerGroup.add(poster);
  } else if (banner === "arch") {
    // Grand Glowing Arrival Portal Gateway
    const archMat = pbrAlloyMetal(0x0f172a, 0.36);
    const archLed = pbrEmissiveNeonSign(accentNum, { intensity: 2.8 });

    for (const ax of [-3.8, 3.8]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.42, 4.2, 0.42), archMat);
      col.position.set(ax, 2.1, 7.8);
      bannerGroup.add(col);

      const colLed = new THREE.Mesh(new THREE.BoxGeometry(0.08, 3.8, 0.08), archLed);
      colLed.position.set(ax > 0 ? ax - 0.22 : ax + 0.22, 2.1, 7.8);
      markForBloom(colLed);
      bannerGroup.add(colLed);
    }

    const lintel = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.52, 0.48), archMat);
    lintel.position.set(0, 4.3, 7.8);
    bannerGroup.add(lintel);

    const lintelLed = new THREE.Mesh(new THREE.BoxGeometry(8.0, 0.12, 0.52), archLed);
    lintelLed.position.set(0, 4.3, 7.8);
    bannerGroup.add(lintelLed);
  }

  group.add(bannerGroup);
}

/**
 * Procedural Wall Material & Architectural Siding Accent Customization
 */
function addCustomWallAccent(group: THREE.Group, wall: WallAccent = "standard", accentNum = 0xf59e0b) {
  if (!wall || wall === "standard") return;

  const wallGroup = new THREE.Group();
  wallGroup.name = "custom_wall_accent_layer";

  if (wall === "wood_louvres") {
    // Teak Wood Vertical Sun-Shading Louvres
    const woodMat = pbrWood(0x78350f, 1, 3);
    for (let i = 0; i < 8; i++) {
      const wx = -4.2 + i * 1.2;
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.14, 4.2, 0.24), woodMat);
      slat.position.set(wx, 3.2, 0.85);
      wallGroup.add(slat);
    }
  } else if (wall === "glass_curtain") {
    // Reflective Cyan Glass Curtain Wall Panels
    const glassMat = pbrGlass(0x0284c7, { opacity: 0.82, roughness: 0.05, metalness: 0.35 });
    const mullionMat = pbrAlloyMetal(0x1e293b, 0.3);

    const glassWall = new THREE.Mesh(new THREE.BoxGeometry(10.2, 4.4, 0.08), glassMat);
    glassWall.position.set(0, 3.4, 0.95);
    wallGroup.add(glassWall);

    for (let i = -2; i <= 2; i++) {
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.12, 4.5, 0.14), mullionMat);
      mullion.position.set(i * 2.4, 3.4, 0.95);
      wallGroup.add(mullion);
    }
  } else if (wall === "metal_ribs") {
    // Industrial Brushed Aluminum Ribs with Brand Emissive Accent Inlays
    const ribMat = pbrAlloyMetal(0x94a3b8, 0.24);
    const accentMat = new THREE.MeshStandardMaterial({
      color: accentNum,
      emissive: new THREE.Color(accentNum),
      emissiveIntensity: 2.2,
    });

    for (let i = 0; i < 6; i++) {
      const rx = -3.8 + i * 1.5;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 4.6, 0.45), ribMat);
      fin.position.set(rx, 3.4, 0.8);
      wallGroup.add(fin);

      const ribGlow = new THREE.Mesh(new THREE.BoxGeometry(0.04, 4.2, 0.08), accentMat);
      ribGlow.position.set(rx, 3.4, 1.04);
      wallGroup.add(ribGlow);
    }
  }

  group.add(wallGroup);
}

/**
 * Level 2 Upgrade (Active Storefront):
 * Glowing perimeter runway LED strips, 4 illuminated architectural garden bollards & dual courtyard trees.
 */
function addLevel2ArchitecturalUpgrade(group: THREE.Group, accentColorNum: number) {
  const ledMat = new THREE.MeshStandardMaterial({
    color: accentColorNum,
    emissive: new THREE.Color(accentColorNum),
    emissiveIntensity: 2.2,
  });
  const bollardBodyMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.5,
    metalness: 0.5,
  });

  // Illuminated left & right plinth runway strips
  for (const sx of [-10.75, 10.75]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 16.4), ledMat);
    strip.position.set(sx, 0.41, 0);
    group.add(strip);
  }

  // 4 Architectural Bollard Lights along front courtyard perimeter
  const bollardCoords: [number, number][] = [
    [-9.8, 8.1],
    [9.8, 8.1],
    [-9.8, 3.2],
    [9.8, 3.2],
  ];
  for (const [bx, bz] of bollardCoords) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 1.15, 10), bollardBodyMat);
    post.position.set(bx, 0.94, bz);
    group.add(post);

    const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.28, 10), ledMat);
    bulb.position.set(bx, 1.62, bz);
    group.add(bulb);
  }

  // 2 Sculpted Ornamental Courtyard Trees cleanly anchored at rear plinth corners (ZERO wall clipping)
  for (const tx of [-9.4, 9.4]) {
    const tree = createTreeMesh("round");
    tree.position.set(tx, 0.36, -7.3);
    tree.scale.set(0.85, 0.85, 0.85);
    group.add(tree);
  }
}

/**
 * Level 3 Upgrade (Landmark Flagship):
 * Elevated Sky-Terrace Crown Pergola, glowing rooftop marquee halo, solar skylight canopy & vertical beacon fins.
 */
function addLevel3LandmarkCrown(group: THREE.Group, accentColorNum: number) {
  const crownFrameMat = pbrAlloyMetal(0x1e293b, 0.32);
  const glowMat = new THREE.MeshStandardMaterial({
    color: accentColorNum,
    emissive: new THREE.Color(accentColorNum),
    emissiveIntensity: 2.6,
  });
  const solarMat = pbrSolarPanel();

  // Compute safe roof height dynamically from existing building geometry so crown sits cleanly above any category
  const box = new THREE.Box3().setFromObject(group);
  const roofTopY = Math.max(6.2, Math.min(8.6, box.max.y));
  const crownBaseY = roofTopY + 0.15;
  const crownTopY = crownBaseY + 2.15;

  // 4 Sleek Steel Sky-Terrace Columns
  for (const cx of [-5.8, 5.8]) {
    for (const cz of [-4.6, 1.0]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.2, 0.32), crownFrameMat);
      col.position.set(cx, crownBaseY + 1.1, cz);
      group.add(col);
    }
  }

  // Cantilevered Sky-Terrace Canopy Rim
  const canopyRim = new THREE.Mesh(new THREE.BoxGeometry(13.2, 0.42, 6.8), crownFrameMat);
  canopyRim.position.set(0, crownTopY, -1.8);
  group.add(canopyRim);

  // Glowing Brand Accent Marquee Halo wrapping the Sky-Terrace Crown
  const frontHalo = new THREE.Mesh(new THREE.BoxGeometry(13.36, 0.16, 0.16), glowMat);
  frontHalo.position.set(0, crownTopY, 1.62);
  group.add(frontHalo);

  const backHalo = new THREE.Mesh(new THREE.BoxGeometry(13.36, 0.16, 0.16), glowMat);
  backHalo.position.set(0, crownTopY, -5.22);
  group.add(backHalo);

  // Angled Rooftop Solar Skylight Panels atop Sky-Terrace
  for (const sx of [-3.6, 0, 3.6]) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.1, 4.4), solarMat);
    panel.position.set(sx, crownTopY + 0.38, -1.8);
    panel.rotation.x = 0.14;
    group.add(panel);
  }

  // Twin Glowing Front Corner Vertical Beacon Fins
  for (const fx of [-8.3, 8.3]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 4.4, 0.24), glowMat);
    fin.position.set(fx, 2.6, 3.35);
    group.add(fin);
  }
}

/**
 * Factory returning a distinct, premium architectural base 3D plot for every registered business category,
 * dynamically enhanced with owner facade theme, brand accent glow, and Level 2 / Level 3 upgrades.
 */
export function createCategoryPlotMesh(
  categoryId: CategoryId,
  options?: CategoryPlotVisualOptions
): THREE.Group {
  let group: THREE.Group;
  switch (categoryId) {
    case "creative-weddings":
      group = buildCreativeAtelierPlot();
      break;
    case "beauty-wellness":
      group = buildBeautySpaPlot();
      break;
    case "food-hospitality":
      group = buildFoodCafePlot();
      break;
    case "tech-freelance":
      group = buildTechStudioPlot();
      break;
    case "home-services":
      group = buildHomeServicesPlot();
      break;
    case "coaching-education":
      group = buildAcademyPlot();
      break;
    case "artisan-retail":
      group = buildArtisanBoutiquePlot();
      break;
    case "other-business":
    default:
      group = buildCommercialFlagshipPlot();
      break;
  }

  // Apply Owner Facade Theme Finish (if non-default selected)
  if (options?.facadeTheme && options.facadeTheme !== "default") {
    const preset = FACADE_THEME_PRESETS.find((t) => t.id === options.facadeTheme);
    if (preset) {
      const plinth = group.getObjectByName("plot_base_plinth") as THREE.Mesh | undefined;
      if (plinth) {
        plinth.material = pbrStonePaver(preset.plinthHex, 5, 4, 0.12);
      }
      const apron = group.getObjectByName("plot_apron") as THREE.Mesh | undefined;
      if (apron) {
        apron.material = pbrStonePaver(preset.trimHex, 4, 2, 0.1);
      }
    }
  }

  // Apply Owner Brand Accent Glow Color
  const accentHexNum = options?.accentColor
    ? parseInt(options.accentColor.replace("#", ""), 16)
    : 0xf59e0b;
  const safeAccentNum = Number.isFinite(accentHexNum) ? accentHexNum : 0xf59e0b;

  if (options?.accentColor) {
    const led = group.getObjectByName("plot_accent_led") as THREE.Mesh | undefined;
    if (led && led.material instanceof THREE.MeshStandardMaterial) {
      const mat = led.material.clone();
      mat.color.setHex(safeAccentNum);
      mat.emissive.setHex(safeAccentNum);
      mat.emissiveIntensity = 2.0;
      led.material = mat;
    }
  }

  // Apply Earned Level 2 & Level 3 3D Architectural Upgrades
  const level = options?.plotLevel || 1;
  if (level >= 2) {
    addLevel2ArchitecturalUpgrade(group, safeAccentNum);
  }
  if (level >= 3) {
    addLevel3LandmarkCrown(group, safeAccentNum);
  }

  // Apply Owner Custom Wall Accent, Landscaping, Driveway Vehicle, Lighting & Street Banner
  if (options?.wallAccent) {
    if (options.wallAccent !== "standard") {
      const toRemove: THREE.Object3D[] = [];
      group.traverse((obj) => {
        if (obj.name === "default_architectural_wall_accent") toRemove.push(obj);
      });
      for (const r of toRemove) {
        if (r.parent) r.parent.remove(r);
      }
    }
    addCustomWallAccent(group, options.wallAccent, safeAccentNum);
  }
  if (options?.gardenStyle) {
    if (options.gardenStyle !== "none") {
      const toRemove: THREE.Object3D[] = [];
      group.traverse((obj) => {
        if (obj.name === "default_architectural_planter") toRemove.push(obj);
      });
      for (const r of toRemove) {
        if (r.parent) r.parent.remove(r);
      }
    }
    addCustomGardenLandscaping(group, options.gardenStyle);
  }
  if (options?.drivewayVehicle) {
    if (options.drivewayVehicle !== "none") {
      const toRemove: THREE.Object3D[] = [];
      group.traverse((obj) => {
        if (obj.name === "default_architectural_vehicle") toRemove.push(obj);
      });
      for (const r of toRemove) {
        if (r.parent) r.parent.remove(r);
      }
    }
    addCustomDrivewayVehicle(group, options.drivewayVehicle, safeAccentNum);
  }
  if (options?.lightingStyle) {
    addCustomExteriorLighting(group, options.lightingStyle, safeAccentNum);
  }
  if (options?.bannerStyle) {
    addCustomStreetBanner(group, options.bannerStyle, safeAccentNum);
  }

  mergeStaticMeshesByMaterial(group, { preserveNames: PRESERVED_PLOT_PART_NAMES });
  return group;
}
