import * as THREE from "three";

/**
 * GPU-Instanced Tyre Smoke & Wet-Road Tire Spray Particle System
 *
 * Uses a single pooled `THREE.InstancedMesh` (64 soft volumetric puffs) with an
 * `InstancedBufferAttribute` (`aOpacity`) so particles automatically track MapLibre's
 * 1:1 Mercator world scale at any zoom/pitch with zero per-frame allocations.
 */

export interface TyreSmokeSystem {
  mesh: THREE.InstancedMesh;
  emit: (worldPos: THREE.Vector3, velocity: THREE.Vector3, count?: number, spread?: number) => void;
  setWeatherMode: (isRaining: boolean, isDark: boolean) => void;
  update: (delta: number) => void;
  dispose: () => void;
}

interface SmokeParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  rotSpeed: number;
  rot: number;
}

const SMOKE_VERT = `
attribute float aAlpha;
varying float vAlpha;
varying vec2 vUv;
void main() {
  vAlpha = aAlpha;
  vUv = uv;
  vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPos;
}
`;

const SMOKE_FRAG = `
uniform vec3 uColor;
uniform float uBaseOpacity;
varying float vAlpha;
varying vec2 vUv;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 37.2);
  return fract(p.x * p.y);
}

void main() {
  if (vAlpha <= 0.005) discard;
  float n = 0.78 + 0.22 * hash21(floor(vUv * 18.0));
  float alpha = vAlpha * uBaseOpacity * n;
  gl_FragColor = vec4(uColor, clamp(alpha, 0.0, 0.65));
}
`;

export function createTyreSmokeSystem(maxParticles = 64): TyreSmokeSystem {
  const geo = new THREE.IcosahedronGeometry(0.45, 1);
  const alphas = new Float32Array(maxParticles);
  const alphaAttr = new THREE.InstancedBufferAttribute(alphas, 1);
  alphaAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("aAlpha", alphaAttr);

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0xcbd5e1) },
      uBaseOpacity: { value: 0.42 },
    },
    vertexShader: SMOKE_VERT,
    fragmentShader: SMOKE_FRAG,
    transparent: true,
    depthWrite: false,
  });

  const mesh = new THREE.InstancedMesh(geo, mat, maxParticles);
  mesh.frustumCulled = false;
  mesh.userData.excludeFromPlanarReflection = true;
  mesh.name = "gpu_tyre_smoke_system";

  const pool: SmokeParticle[] = [];
  for (let i = 0; i < maxParticles; i++) {
    pool.push({
      active: false,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      age: 0,
      maxAge: 1.0,
      startScale: 0.22,
      endScale: 0.95,
      rotSpeed: 0,
      rot: 0,
    });
  }

  let cursor = 0;
  const dummy = new THREE.Object3D();

  const emit = (
    worldPos: THREE.Vector3,
    velocity: THREE.Vector3,
    count = 1,
    spread = 0.18
  ) => {
    for (let c = 0; c < count; c++) {
      const p = pool[cursor];
      cursor = (cursor + 1) % maxParticles;

      p.active = true;
      p.age = 0;
      p.maxAge = 0.75 + Math.random() * 0.55;
      p.startScale = 0.20 + Math.random() * 0.10;
      p.endScale = 0.85 + Math.random() * 0.45;
      p.rot = Math.random() * Math.PI * 2;
      p.rotSpeed = (Math.random() - 0.5) * 2.4;

      p.pos.set(
        worldPos.x + (Math.random() - 0.5) * spread,
        Math.max(0.08, worldPos.y + Math.random() * 0.08),
        worldPos.z + (Math.random() - 0.5) * spread
      );

      p.vel.set(
        velocity.x + (Math.random() - 0.5) * 0.55,
        0.35 + Math.random() * 0.45,
        velocity.z + (Math.random() - 0.5) * 0.55
      );
    }
  };

  const setWeatherMode = (isRaining: boolean, isDark: boolean) => {
    if (isRaining) {
      // Wet monsoon tire spray mist
      mat.uniforms.uColor.value.setHex(isDark ? 0x93c5fd : 0xe2e8f0);
      mat.uniforms.uBaseOpacity.value = isDark ? 0.46 : 0.38;
    } else {
      // Soft tyre smoke / exhaust haze
      mat.uniforms.uColor.value.setHex(isDark ? 0x94a3b8 : 0xd6d3d1);
      mat.uniforms.uBaseOpacity.value = isDark ? 0.38 : 0.32;
    }
  };

  const update = (delta: number) => {
    const dt = Math.min(delta, 0.05);

    for (let i = 0; i < maxParticles; i++) {
      const p = pool[i];
      if (!p.active) {
        alphas[i] = 0;
        dummy.scale.set(0.0001, 0.0001, 0.0001);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        continue;
      }

      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        alphas[i] = 0;
        dummy.scale.set(0.0001, 0.0001, 0.0001);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        continue;
      }

      const t = p.age / p.maxAge;
      // Exponential air drag as puff expands upward
      const drag = Math.max(0.2, 1.0 - t * 0.65);
      p.pos.addScaledVector(p.vel, dt * drag);
      p.rot += p.rotSpeed * dt;

      const s = p.startScale + (p.endScale - p.startScale) * Math.pow(t, 0.72);
      // Fast bloom-in at tire contact, smooth dissipation
      alphas[i] = Math.sin(Math.min(1, t * 4.5) * (Math.PI * 0.5)) * Math.pow(1.0 - t, 1.45);

      dummy.position.copy(p.pos);
      dummy.rotation.set(p.rot * 0.5, p.rot, p.rot * 0.3);
      dummy.scale.set(s, s * 0.78, s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }

    mesh.instanceMatrix.needsUpdate = true;
    alphaAttr.needsUpdate = true;
  };

  // Initialize hidden matrices cleanly
  update(0);

  const dispose = () => {
    mesh.dispose();
    geo.dispose();
    mat.dispose();
  };

  return { mesh, emit, setWeatherMode, update, dispose };
}
