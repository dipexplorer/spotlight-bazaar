import * as THREE from "three";

/**
 * 3D GPU Rain Streak & Ground Splash Particle System
 * Renders atmospheric rain showers with wind drift and expanding pavement splash rings
 * around commercial plots and streets cleanly at 60 FPS.
 */

export interface RainSystem {
  mesh: THREE.Group;
  update: (delta: number, windSpeed?: number) => void;
  dispose: () => void;
}

export function createRainParticleSystem(particleCount = 1400): RainSystem {
  const group = new THREE.Group();
  group.name = "living_3d_rain_system";
  group.userData.excludeFromPlanarReflection = true;

  // 1. High-speed Slanted Rain Streaks (LineSegments)
  const positions = new Float32Array(particleCount * 6); // 2 vertices per streak
  const dropLength = 2.0;
  const boundsX = 78;
  const boundsZ = 140;
  const height = 42;
  const velocities = new Float32Array(particleCount);

  for (let i = 0; i < particleCount; i++) {
    const x = (Math.random() - 0.5) * boundsX;
    const y = Math.random() * height;
    const z = Math.random() * boundsZ - 14;
    velocities[i] = 32 + Math.random() * 16;

    const idx = i * 6;
    positions[idx] = x;
    positions[idx + 1] = y;
    positions[idx + 2] = z;

    positions[idx + 3] = x;
    positions[idx + 4] = Math.max(0, y - dropLength);
    positions[idx + 5] = z;
  }

  const streakGeo = new THREE.BufferGeometry();
  streakGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));

  const streakMat = new THREE.LineBasicMaterial({
    color: 0x93c5fd,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });

  const streakLines = new THREE.LineSegments(streakGeo, streakMat);
  streakLines.frustumCulled = false;
  group.add(streakLines);

  // 2. Pavement Raindrop Splash Rings (GPU InstancedMesh along street & courtyard)
  const splashCount = 80;
  const splashGeo = new THREE.RingGeometry(0.14, 0.22, 12);
  splashGeo.rotateX(-Math.PI / 2);
  const splashMat = new THREE.MeshBasicMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const splashInst = new THREE.InstancedMesh(splashGeo, splashMat, splashCount);
  splashInst.frustumCulled = false;
  group.add(splashInst);

  const splashAges = new Float32Array(splashCount);
  const splashPos = new Float32Array(splashCount * 2);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < splashCount; i++) {
    splashAges[i] = Math.random();
    splashPos[i * 2] = (Math.random() - 0.5) * 26;
    splashPos[i * 2 + 1] = Math.random() * 96;
  }

  const update = (delta: number, windSpeed = 10.0) => {
    const clampedDelta = Math.min(delta, 0.05);
    const pos = streakGeo.attributes.position.array as Float32Array;
    const windDrift = windSpeed * 0.14 * clampedDelta;

    for (let i = 0; i < particleCount; i++) {
      const idx = i * 6;
      const speed = velocities[i];
      let y = pos[idx + 1] - speed * clampedDelta;
      let x = pos[idx] + windDrift;

      if (y <= 0) {
        y = height;
        x = (Math.random() - 0.5) * boundsX;
        pos[idx + 2] = Math.random() * boundsZ - 14;
      }

      pos[idx] = x;
      pos[idx + 1] = y;

      pos[idx + 3] = x + windDrift * 0.45;
      pos[idx + 4] = Math.max(0, y - dropLength);
      pos[idx + 5] = pos[idx + 2];
    }
    streakGeo.attributes.position.needsUpdate = true;

    // Expand pavement puddle splash rings cleanly
    for (let i = 0; i < splashCount; i++) {
      splashAges[i] += clampedDelta * 2.4;
      if (splashAges[i] >= 1.0) {
        splashAges[i] = 0;
        splashPos[i * 2] = (Math.random() - 0.5) * 22;
        splashPos[i * 2 + 1] = Math.random() * 92;
      }
      const s = 0.25 + splashAges[i] * 1.45;
      dummy.position.set(splashPos[i * 2], 0.035, splashPos[i * 2 + 1]);
      dummy.scale.set(s, 1, s);
      dummy.updateMatrix();
      splashInst.setMatrixAt(i, dummy.matrix);
    }
    splashInst.instanceMatrix.needsUpdate = true;
  };

  const dispose = () => {
    splashInst.dispose();
    streakGeo.dispose();
    streakMat.dispose();
    splashGeo.dispose();
    splashMat.dispose();
    group.clear();
  };

  return { mesh: group, update, dispose };
}
