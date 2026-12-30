import * as THREE from "three";

/**
 * Volumetric Light Scattering & Atmospheric Light Fog Shaders
 *
 * Provides:
 * - Soft additive volumetric cone beams (dual coaxial inner core + outer mist scatter)
 *   with inverse-distance attenuation and animated drifting fog turbulence
 * - Smooth Gaussian radial ground light pools
 * - Subtle ground-hugging atmospheric light fog ribbon along the bazaar avenue
 */

const BEAM_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const BEAM_FRAGMENT = `
uniform vec3 uColor;
uniform float uIntensity;
uniform float uTime;
uniform float uPower;
varying vec2 vUv;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  // CylinderGeometry: uv.y = 1.0 at lens apex, uv.y = 0.0 at far flared end
  float t = clamp(1.0 - vUv.y, 0.0, 1.0);

  // Smooth entry near emitter & smooth zero-clipping attenuation into fog
  float apexFade = smoothstep(0.0, 0.055, t);
  float distFade = pow(1.0 - t, uPower) * smoothstep(1.0, 0.72, t);

  // Volumetric fog mist turbulence drifting softly through the light cone
  float n1 = vnoise(vec2(vUv.x * 8.0 + uTime * 0.16, t * 4.5 - uTime * 0.24));
  float n2 = vnoise(vec2(vUv.x * 16.0 - uTime * 0.11, t * 9.0 + uTime * 0.18));
  float mist = 0.72 + 0.42 * (n1 * 0.65 + n2 * 0.35);

  // Subtle vertical seam-free circumferential softness
  float beamAlpha = apexFade * distFade * mist * uIntensity;
  vec3 col = mix(uColor, vec3(1.0, 0.99, 0.94), (1.0 - t) * 0.35);

  gl_FragColor = vec4(col * beamAlpha, clamp(beamAlpha, 0.0, 1.0));
}
`;

const POOL_FRAGMENT = `
uniform vec3 uColor;
uniform float uIntensity;
uniform float uTime;
varying vec2 vUv;

void main() {
  vec2 centered = (vUv - 0.5) * 2.0;
  float r = length(centered);
  float radial = exp(-r * r * 3.8) * smoothstep(1.0, 0.45, r);
  float shimmer = 0.94 + 0.06 * sin(uTime * 2.2 + centered.x * 3.0);
  float alpha = radial * uIntensity * shimmer;
  gl_FragColor = vec4(uColor * alpha, clamp(alpha, 0.0, 1.0));
}
`;

const FOG_FRAGMENT = `
uniform vec3 uColor;
uniform float uIntensity;
uniform float uTime;
varying vec2 vUv;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    vec2 i0 = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n = mix(
      mix(hash21(i0), hash21(i0 + vec2(1.0, 0.0)), f.x),
      mix(hash21(i0 + vec2(0.0, 1.0)), hash21(i0 + vec2(1.0, 1.0)), f.x),
      f.y
    );
    v += a * n;
    p *= 2.05;
    a *= 0.5;
  }
  return v;
}

void main() {
  // Edge fade across road corridor width (vUv.x) and spline length (vUv.y)
  float edgeX = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x);
  float edgeY = smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.90, vUv.y);

  float mist = fbm(vec2(vUv.x * 3.2 + uTime * 0.045, vUv.y * 8.0 - uTime * 0.03));
  float wisps = smoothstep(0.28, 0.78, mist);
  float alpha = edgeX * edgeY * wisps * uIntensity;

  gl_FragColor = vec4(uColor, clamp(alpha, 0.0, 0.45));
}
`;

export function createVolumetricBeamMaterial(
  colorHex = 0xfef3c7,
  initialIntensity = 0.0,
  falloffPower = 1.65
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: initialIntensity },
      uTime: { value: 0 },
      uPower: { value: falloffPower },
    },
    vertexShader: BEAM_VERTEX,
    fragmentShader: BEAM_FRAGMENT,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

export function createGroundLightPoolMaterial(
  colorHex = 0xfde68a,
  initialIntensity = 0.0
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: initialIntensity },
      uTime: { value: 0 },
    },
    vertexShader: BEAM_VERTEX,
    fragmentShader: POOL_FRAGMENT,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}

export function createAtmosphericLightFogMaterial(
  colorHex = 0x60a5fa,
  initialIntensity = 0.0
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: initialIntensity },
      uTime: { value: 0 },
    },
    vertexShader: BEAM_VERTEX,
    fragmentShader: FOG_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}
