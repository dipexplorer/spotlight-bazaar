import * as THREE from "three";

/**
 * Selective Quarter-Resolution GPU Bloom Overlay for MapLibre + Three.js Custom Layers
 *
 * Isolates meshes tagged with `BLOOM_LAYER` using a depth-prepassed quarter-res render target
 * (so opaque walls properly occlude rear signs/lights), applies a luminance-thresholded
 * separable 9-tap Gaussian blur, and composites additively without disturbing MapLibre's basemap.
 */

export const BLOOM_LAYER = 1;

export function markForBloom(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.layers.enable(BLOOM_LAYER);
    }
  });
}

export interface SelectiveBloomOverlay {
  render: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    bufferWidth: number,
    bufferHeight: number,
    strength: number,
    threshold?: number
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

const FRAG_BLUR = `
uniform sampler2D tDiffuse;
uniform vec2 uDirection;
uniform vec2 uTexelSize;
uniform float uThreshold;
varying vec2 vUv;

vec3 sampleThresholded(vec2 uv) {
  vec4 c = texture2D(tDiffuse, uv);
  float lum = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  float soft = clamp((lum - uThreshold) / max(0.001, 1.0 - uThreshold), 0.0, 1.0);
  // Preserve HDR peaks with soft knee while clamping extreme single-pixel glare
  vec3 filtered = uThreshold <= 0.0 ? c.rgb : c.rgb * max(soft, step(uThreshold, lum));
  return min(filtered, vec3(1.8));
}

void main() {
  vec2 stepUv = uDirection * uTexelSize;
  vec3 acc = vec3(0.0);
  acc += sampleThresholded(vUv - 4.0 * stepUv) * 0.051;
  acc += sampleThresholded(vUv - 3.0 * stepUv) * 0.0918;
  acc += sampleThresholded(vUv - 2.0 * stepUv) * 0.12245;
  acc += sampleThresholded(vUv - 1.0 * stepUv) * 0.1531;
  acc += sampleThresholded(vUv)                  * 0.1633;
  acc += sampleThresholded(vUv + 1.0 * stepUv) * 0.1531;
  acc += sampleThresholded(vUv + 2.0 * stepUv) * 0.12245;
  acc += sampleThresholded(vUv + 3.0 * stepUv) * 0.0918;
  acc += sampleThresholded(vUv + 4.0 * stepUv) * 0.051;
  gl_FragColor = vec4(acc, 1.0);
}
`;

const FRAG_COMPOSITE = `
uniform sampler2D tBloom;
uniform float uStrength;
varying vec2 vUv;
void main() {
  vec3 bloom = texture2D(tBloom, vUv).rgb * uStrength;
  gl_FragColor = vec4(bloom, 1.0);
}
`;

export function createSelectiveBloomOverlay(): SelectiveBloomOverlay {
  let rtWidth = 256;
  let rtHeight = 160;

  const rtOptsA: THREE.RenderTargetOptions = {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
  };
  const rtOptsB: THREE.RenderTargetOptions = {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
  };

  const rtA = new THREE.WebGLRenderTarget(rtWidth, rtHeight, rtOptsA);
  const rtB = new THREE.WebGLRenderTarget(rtWidth, rtHeight, rtOptsB);

  const depthOnlyMat = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: true,
  });

  const postScene = new THREE.Scene();
  const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadGeo = new THREE.PlaneGeometry(2, 2);

  const blurMat = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      uDirection: { value: new THREE.Vector2(1, 0) },
      uTexelSize: { value: new THREE.Vector2(1 / rtWidth, 1 / rtHeight) },
      uThreshold: { value: 0.75 },
    },
    vertexShader: VERT_QUAD,
    fragmentShader: FRAG_BLUR,
    depthTest: false,
    depthWrite: false,
  });

  const compositeMat = new THREE.ShaderMaterial({
    uniforms: {
      tBloom: { value: null },
      uStrength: { value: 0.85 },
    },
    vertexShader: VERT_QUAD,
    fragmentShader: FRAG_COMPOSITE,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: false,
    depthWrite: false,
  });

  const quadMesh = new THREE.Mesh(quadGeo, blurMat);
  quadMesh.frustumCulled = false;
  postScene.add(quadMesh);

  const ensureSize = (w: number, h: number) => {
    const qW = Math.max(64, Math.floor(w * 0.25));
    const qH = Math.max(64, Math.floor(h * 0.25));
    if (qW !== rtWidth || qH !== rtHeight) {
      rtWidth = qW;
      rtHeight = qH;
      rtA.setSize(qW, qH);
      rtB.setSize(qW, qH);
    }
    blurMat.uniforms.uTexelSize.value.set(1 / rtWidth, 1 / rtHeight);
  };

  const prevClearColor = new THREE.Color();

  const render = (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    bufferWidth: number,
    bufferHeight: number,
    strength: number,
    threshold = 0.75
  ) => {
    if (strength <= 0.01 || bufferWidth <= 0 || bufferHeight <= 0) return;

    ensureSize(bufferWidth, bufferHeight);

    const prevAutoClear = renderer.autoClear;
    const prevClearAlpha = renderer.getClearAlpha();
    renderer.getClearColor(prevClearColor);
    const prevOverride = scene.overrideMaterial;
    const prevBg = scene.background;

    renderer.autoClear = false;
    scene.background = null;

    // 1. Quarter-res depth pre-pass for Layer 0 so buildings occlude rear lights cleanly
    renderer.setRenderTarget(rtA);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, false);

    scene.overrideMaterial = depthOnlyMat;
    camera.layers.set(0);
    renderer.render(scene, camera);

    // 2. Render only BLOOM_LAYER (neon signs, night windows, taillights, string lights)
    scene.overrideMaterial = null;
    camera.layers.set(BLOOM_LAYER);
    renderer.render(scene, camera);

    camera.layers.enableAll();

    // 3. Separable thresholded Gaussian blur passes (rtA -> rtB -> rtA)
    quadMesh.material = blurMat;

    blurMat.uniforms.tDiffuse.value = rtA.texture;
    blurMat.uniforms.uDirection.value.set(1.2, 0);
    blurMat.uniforms.uThreshold.value = threshold;
    renderer.setRenderTarget(rtB);
    renderer.clear(true, false, false);
    renderer.render(postScene, postCam);

    blurMat.uniforms.tDiffuse.value = rtB.texture;
    blurMat.uniforms.uDirection.value.set(0, 1.2);
    blurMat.uniforms.uThreshold.value = 0.0;
    renderer.setRenderTarget(rtA);
    renderer.clear(true, false, false);
    renderer.render(postScene, postCam);

    // Second wider glow pass for silky wide halo
    blurMat.uniforms.tDiffuse.value = rtA.texture;
    blurMat.uniforms.uDirection.value.set(2.2, 0);
    renderer.setRenderTarget(rtB);
    renderer.clear(true, false, false);
    renderer.render(postScene, postCam);

    blurMat.uniforms.tDiffuse.value = rtB.texture;
    blurMat.uniforms.uDirection.value.set(0, 2.2);
    renderer.setRenderTarget(rtA);
    renderer.clear(true, false, false);
    renderer.render(postScene, postCam);

    // 4. Composite bloom additively back onto MapLibre's drawing buffer
    quadMesh.material = compositeMat;
    compositeMat.uniforms.tBloom.value = rtA.texture;
    compositeMat.uniforms.uStrength.value = strength;

    renderer.setRenderTarget(null);
    renderer.setViewport(0, 0, bufferWidth, bufferHeight);
    renderer.render(postScene, postCam);

    // Restore state cleanly
    scene.overrideMaterial = prevOverride;
    scene.background = prevBg;
    renderer.setClearColor(prevClearColor, prevClearAlpha);
    renderer.autoClear = prevAutoClear;
    renderer.resetState();
  };

  const dispose = () => {
    rtA.dispose();
    rtB.dispose();
    quadGeo.dispose();
    blurMat.dispose();
    compositeMat.dispose();
    depthOnlyMat.dispose();
  };

  return { render, dispose };
}
