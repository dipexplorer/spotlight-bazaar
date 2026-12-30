import * as THREE from "three";

/**
 * True Planar Reflection Render Pass & Wet-Asphalt Puddle Reflection Shader
 *
 * Captures a half-resolution mirrored pass around horizontal road plane `y = yPlane`
 * by mirroring `reflectGroup.scale.y = -1` (so Three.js automatically flips `frontFaceCW`
 * via `matrixWorld.determinantAffine() < 0` across all regular & instanced meshes) with a
 * world clipping plane discarding geometry below the road deck.
 */

export interface PlanarReflectionPass {
  capture: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    reflectGroup: THREE.Object3D,
    bufferWidth: number,
    bufferHeight: number,
    yPlane?: number
  ) => void;
  getTexture: () => THREE.Texture;
  dispose: () => void;
}

export function createPlanarReflectionPass(): PlanarReflectionPass {
  let rtWidth = 512;
  let rtHeight = 320;

  const rt = new THREE.WebGLRenderTarget(rtWidth, rtHeight, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
  });

  const clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0.015);
  const clipPlanes = [clipPlane];
  const prevClearColor = new THREE.Color();
  let frameCounter = 0;
  let lastProjSig = "";

  const ensureSize = (w: number, h: number) => {
    const hW = Math.max(128, Math.floor(w * 0.5));
    const hH = Math.max(128, Math.floor(h * 0.5));
    if (hW !== rtWidth || hH !== rtHeight) {
      rtWidth = hW;
      rtHeight = hH;
      rt.setSize(hW, hH);
    }
  };

  const capture = (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    reflectGroup: THREE.Object3D,
    bufferWidth: number,
    bufferHeight: number,
    yPlane = 0.015
  ) => {
    if (bufferWidth <= 0 || bufferHeight <= 0) return;
    ensureSize(bufferWidth, bufferHeight);

    const e = camera.projectionMatrix.elements;
    const projSig = `${e[0].toFixed(3)}|${e[5].toFixed(3)}|${e[10].toFixed(3)}|${e[12].toFixed(3)}|${e[13].toFixed(3)}`;
    const cameraMoved = projSig !== lastProjSig;
    lastProjSig = projSig;

    // Always capture frame 0; when idle update every 3rd frame, when camera moves update every 2nd frame
    const tick = frameCounter++;
    const interval = cameraMoved ? 2 : 3;
    if (tick > 0 && tick % interval !== 0) {
      return;
    }

    const hiddenList: THREE.Object3D[] = [];
    reflectGroup.traverse((obj) => {
      if (obj.userData?.excludeFromPlanarReflection && obj.visible) {
        obj.visible = false;
        hiddenList.push(obj);
      }
    });

    const origScaleY = reflectGroup.scale.y;
    const origPosY = reflectGroup.position.y;

    // Mirror around y = yPlane: y' = 2 * yPlane - y
    reflectGroup.scale.y = -origScaleY;
    reflectGroup.position.y = 2 * yPlane - origPosY;
    reflectGroup.updateMatrixWorld(true);

    // Clip everything that was originally below yPlane (now at y_world > yPlane)
    clipPlane.constant = yPlane + 0.05;

    const prevLocalClip = renderer.localClippingEnabled;
    const prevClipPlanes = renderer.clippingPlanes;
    const prevAutoClear = renderer.autoClear;
    const prevClearAlpha = renderer.getClearAlpha();
    renderer.getClearColor(prevClearColor);
    const prevBg = scene.background;
    const prevOverride = scene.overrideMaterial;

    renderer.localClippingEnabled = true;
    renderer.clippingPlanes = clipPlanes;
    renderer.autoClear = false;
    scene.background = null;
    scene.overrideMaterial = null;

    camera.layers.enableAll();
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);

    // Restore scene & renderer state cleanly
    renderer.setRenderTarget(null);
    renderer.setViewport(0, 0, bufferWidth, bufferHeight);
    renderer.localClippingEnabled = prevLocalClip;
    renderer.clippingPlanes = prevClipPlanes;
    renderer.autoClear = prevAutoClear;
    renderer.setClearColor(prevClearColor, prevClearAlpha);
    scene.background = prevBg;
    scene.overrideMaterial = prevOverride;

    reflectGroup.scale.y = origScaleY;
    reflectGroup.position.y = origPosY;
    reflectGroup.updateMatrixWorld(true);

    for (const obj of hiddenList) {
      obj.visible = true;
    }

    renderer.resetState();
  };

  return {
    capture,
    getTexture: () => rt.texture,
    dispose: () => rt.dispose(),
  };
}

const WET_ROAD_VERT = `
varying vec2 vUv;
varying vec4 vClipPos;
void main() {
  vUv = uv;
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vClipPos = projectionMatrix * viewMatrix * worldPos;
  gl_Position = vClipPos;
}
`;

const WET_ROAD_FRAG = `
uniform sampler2D tReflection;
uniform float uTime;
uniform float uWetness;
uniform float uRainStrength;
varying vec2 vUv;
varying vec4 vClipPos;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 41.3);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * vnoise(p);
    p *= 2.03;
    a *= 0.5;
  }
  return v;
}

void main() {
  if (uWetness <= 0.01) discard;

  vec2 screenUv = (vClipPos.xy / max(0.0001, vClipPos.w)) * 0.5 + 0.5;

  // Worn smooth tire-track sheen bands + organic monsoon puddle pools across road UVs
  float trackL = exp(-pow((vUv.x - 0.27) * 6.5, 2.0));
  float trackR = exp(-pow((vUv.x - 0.73) * 6.5, 2.0));
  float lanePolish = clamp(trackL + trackR, 0.0, 1.0);

  float puddleNoise = fbm(vec2(vUv.x * 2.8, vUv.y * 0.95));
  float puddles = smoothstep(0.38, 0.65, puddleNoise);

  // Micro tarmac roughness ripples & subtle raindrop wave distortion
  float grain = vnoise(vec2(vUv.x * 46.0, vUv.y * 46.0)) - 0.5;
  float rainWave = sin(vUv.x * 38.0 + uTime * 3.1) * cos(vUv.y * 34.0 - uTime * 2.4);
  float distScale = mix(0.0055, 0.0022, puddles);

  vec2 rippleOffset = vec2(
    grain * distScale + rainWave * 0.0012 * uRainStrength,
    (grain * 2.2 * distScale) + rainWave * 0.0026 * uRainStrength
  );

  // Anisotropic vertical wet-road streak sampling so neon lights shimmer downward
  vec2 uv0 = clamp(screenUv + rippleOffset, vec2(0.002), vec2(0.998));
  vec2 uv1 = clamp(screenUv + rippleOffset + vec2(0.0, 0.008), vec2(0.002), vec2(0.998));
  vec2 uv2 = clamp(screenUv + rippleOffset - vec2(0.0, 0.008), vec2(0.002), vec2(0.998));
  vec2 uv3 = clamp(screenUv + rippleOffset + vec2(0.0, 0.016), vec2(0.002), vec2(0.998));
  vec2 uv4 = clamp(screenUv + rippleOffset - vec2(0.0, 0.016), vec2(0.002), vec2(0.998));

  vec4 s0 = texture2D(tReflection, uv0);
  vec4 s1 = texture2D(tReflection, uv1);
  vec4 s2 = texture2D(tReflection, uv2);
  vec4 s3 = texture2D(tReflection, uv3);
  vec4 s4 = texture2D(tReflection, uv4);
  vec4 refl = s0 * 0.42 + (s1 + s2) * 0.20 + (s3 + s4) * 0.09;

  if (refl.a <= 0.01) discard;

  // Boost emissive neon reflections & damp subtle neutral walls
  float lum = dot(refl.rgb, vec3(0.2126, 0.7152, 0.0722));
  vec3 boosted = refl.rgb * mix(0.75, 1.95, smoothstep(0.18, 0.90, lum));

  // Road edge shoulder fade + combined wet reflectivity mask
  float shoulderMask = smoothstep(0.02, 0.12, vUv.x) * smoothstep(0.98, 0.88, vUv.x);
  float surfaceReflectivity = clamp(0.42 + lanePolish * 0.45 + puddles * 0.55, 0.0, 1.0);
  float alpha = refl.a * surfaceReflectivity * shoulderMask * uWetness;

  gl_FragColor = vec4(boosted, clamp(alpha, 0.0, 0.94));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createWetRoadReflectionMaterial(initialDark = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      tReflection: { value: null },
      uTime: { value: 0 },
      uWetness: { value: initialDark ? 0.56 : 0.08 },
      uRainStrength: { value: 0.0 },
    },
    vertexShader: WET_ROAD_VERT,
    fragmentShader: WET_ROAD_FRAG,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}
