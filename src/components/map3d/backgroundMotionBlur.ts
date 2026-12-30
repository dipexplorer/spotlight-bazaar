import * as THREE from "three";

/**
 * Selective Background Directional Motion Blur Overlay
 *
 * Streaks ONLY background scene geometry along the inverse screen-space velocity
 * vector when the auto-rickshaw accelerates fast (`speedRatio > 0.04`), while masking
 * out the foreground auto silhouette (`AUTO_FOREGROUND_LAYER = 2`) so the vehicle
 * remains crisp and sharp.
 */

export const AUTO_FOREGROUND_LAYER = 2;

export function markAsAutoForeground(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.layers.enable(AUTO_FOREGROUND_LAYER);
    }
  });
}

export interface BackgroundMotionBlurOverlay {
  render: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    autoGroup: THREE.Object3D,
    bufferWidth: number,
    bufferHeight: number,
    blurDirUv: THREE.Vector2,
    strength: number,
    autoUv?: THREE.Vector2
  ) => void;
  dispose: () => void;
}

const VERT_QUAD = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const FRAG_MOTION_BLUR = `
uniform sampler2D tBackground;
uniform sampler2D tAutoMask;
uniform vec2 uBlurDir;
uniform vec2 uAutoUv;
uniform vec2 uTexelSize;
uniform float uStrength;
varying vec2 vUv;

void main() {
  if (uStrength <= 0.01) discard;

  // Keep directional wake localized around the speeding auto corridor so parked buildings stay crisp
  float distToAuto = length((vUv - uAutoUv) * vec2(1.0, 0.72));
  float zoneFalloff = 1.0 - smoothstep(0.18, 0.56, distToAuto);
  float localStrength = uStrength * zoneFalloff;
  if (localStrength <= 0.01) discard;

  // Preserve foreground auto-rickshaw crispness (dilated 2-texel safety guard)
  float m0 = texture2D(tAutoMask, vUv).r;
  float m1 = texture2D(tAutoMask, clamp(vUv + vec2(uTexelSize.x * 2.0, 0.0), vec2(0.0), vec2(1.0))).r;
  float m2 = texture2D(tAutoMask, clamp(vUv - vec2(uTexelSize.x * 2.0, 0.0), vec2(0.0), vec2(1.0))).r;
  float m3 = texture2D(tAutoMask, clamp(vUv + vec2(0.0, uTexelSize.y * 2.0), vec2(0.0), vec2(1.0))).r;
  float m4 = texture2D(tAutoMask, clamp(vUv - vec2(0.0, uTexelSize.y * 2.0), vec2(0.0), vec2(1.0))).r;
  float fgMask = max(m0, max(max(m1, m2), max(m3, m4)));

  if (fgMask >= 0.92) discard;

  // 15-tap silky continuous directional streak opposite to auto forward travel vector
  vec3 rgbAcc = vec3(0.0);
  float rgbWeight = 0.0;
  float alphaAcc = 0.0;
  float alphaWeight = 0.0;

  for (int i = -2; i <= 12; i++) {
    float t = float(i) / 12.0;
    float w = 1.0 - abs(t) * 0.42;
    vec2 sampleUv = clamp(vUv - uBlurDir * t, vec2(0.002), vec2(0.998));

    float sMask = texture2D(tAutoMask, sampleUv).r;
    float validW = w * (1.0 - sMask * 0.90);
    vec4 s = texture2D(tBackground, sampleUv);

    alphaAcc += s.a * validW;
    alphaWeight += validW;

    float colorW = validW * s.a;
    rgbAcc += s.rgb * colorW;
    rgbWeight += colorW;
  }

  if (rgbWeight <= 0.001 || alphaWeight <= 0.001) discard;
  vec3 blurredRgb = rgbAcc / rgbWeight;
  float blurredAlpha = alphaAcc / alphaWeight;
  float alpha = blurredAlpha * (1.0 - fgMask) * localStrength;
  if (alpha <= 0.01) discard;

  gl_FragColor = vec4(blurredRgb, clamp(alpha, 0.0, 0.56));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createBackgroundMotionBlurOverlay(): BackgroundMotionBlurOverlay {
  let bgW = 512;
  let bgH = 320;
  let maskW = 256;
  let maskH = 160;

  const rtBg = new THREE.WebGLRenderTarget(bgW, bgH, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
  });

  const rtMask = new THREE.WebGLRenderTarget(maskW, maskH, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
  });

  const maskWhiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const depthOnlyMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true });

  const postScene = new THREE.Scene();
  const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadGeo = new THREE.PlaneGeometry(2, 2);

  const blurMat = new THREE.ShaderMaterial({
    uniforms: {
      tBackground: { value: rtBg.texture },
      tAutoMask: { value: rtMask.texture },
      uBlurDir: { value: new THREE.Vector2(0.03, 0.0) },
      uAutoUv: { value: new THREE.Vector2(0.5, 0.5) },
      uTexelSize: { value: new THREE.Vector2(1 / maskW, 1 / maskH) },
      uStrength: { value: 0.0 },
    },
    vertexShader: VERT_QUAD,
    fragmentShader: FRAG_MOTION_BLUR,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });

  const quadMesh = new THREE.Mesh(quadGeo, blurMat);
  quadMesh.frustumCulled = false;
  postScene.add(quadMesh);

  const prevClearColor = new THREE.Color();

  const ensureSizes = (w: number, h: number) => {
    const bw = Math.max(128, Math.floor(w * 0.5));
    const bh = Math.max(128, Math.floor(h * 0.5));
    if (bw !== bgW || bh !== bgH) {
      bgW = bw;
      bgH = bh;
      rtBg.setSize(bw, bh);
    }

    const mw = Math.max(64, Math.floor(w * 0.25));
    const mh = Math.max(64, Math.floor(h * 0.25));
    if (mw !== maskW || mh !== maskH) {
      maskW = mw;
      maskH = mh;
      rtMask.setSize(mw, mh);
      blurMat.uniforms.uTexelSize.value.set(1 / mw, 1 / mh);
    }
  };

  const render = (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    autoGroup: THREE.Object3D,
    bufferWidth: number,
    bufferHeight: number,
    blurDirUv: THREE.Vector2,
    strength: number,
    autoUv?: THREE.Vector2
  ) => {
    if (strength <= 0.02 || bufferWidth <= 0 || bufferHeight <= 0 || !autoGroup.visible) return;

    ensureSizes(bufferWidth, bufferHeight);

    const prevAutoClear = renderer.autoClear;
    const prevClearAlpha = renderer.getClearAlpha();
    renderer.getClearColor(prevClearColor);
    const prevOverride = scene.overrideMaterial;
    const prevBg = scene.background;
    const prevAutoVis = autoGroup.visible;

    renderer.autoClear = false;
    scene.background = null;

    // 1. Capture background scene with foreground auto hidden
    autoGroup.visible = false;
    camera.layers.set(0);
    renderer.setRenderTarget(rtBg);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);

    // 2. Capture exact foreground auto mask (respecting background depth occlusion)
    autoGroup.visible = prevAutoVis;
    renderer.setRenderTarget(rtMask);
    renderer.setClearColor(0x000000, 1);
    renderer.clear(true, true, false);

    scene.overrideMaterial = depthOnlyMat;
    autoGroup.visible = false;
    camera.layers.set(0);
    renderer.render(scene, camera);

    autoGroup.visible = prevAutoVis;
    scene.overrideMaterial = maskWhiteMat;
    camera.layers.set(AUTO_FOREGROUND_LAYER);
    renderer.render(scene, camera);

    camera.layers.enableAll();
    scene.overrideMaterial = prevOverride;

    // 3. Composite directional motion blur ONLY over non-auto background pixels
    blurMat.uniforms.uBlurDir.value.copy(blurDirUv);
    if (autoUv) {
      blurMat.uniforms.uAutoUv.value.copy(autoUv);
    } else {
      blurMat.uniforms.uAutoUv.value.set(0.5, 0.5);
    }
    blurMat.uniforms.uStrength.value = strength;

    renderer.setRenderTarget(null);
    renderer.setViewport(0, 0, bufferWidth, bufferHeight);
    renderer.render(postScene, postCam);

    scene.background = prevBg;
    renderer.setClearColor(prevClearColor, prevClearAlpha);
    renderer.autoClear = prevAutoClear;
    renderer.resetState();
  };

  const dispose = () => {
    rtBg.dispose();
    rtMask.dispose();
    quadGeo.dispose();
    blurMat.dispose();
    maskWhiteMat.dispose();
    depthOnlyMat.dispose();
  };

  return { render, dispose };
}
