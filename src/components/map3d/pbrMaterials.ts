import * as THREE from "three";

/**
 * Procedural PBR Texture & Physical Material System
 * Generates deterministic, cached albedo, bump, and roughness maps plus
 * studio/sky equirectangular environment reflections with zero external asset fetches.
 */

interface PbrTextureBundle {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

const textureBundleCache = new Map<string, PbrTextureBundle>();
const envMapCache = new Map<string, THREE.Texture>();
const emissiveMapCache = new Map<string, THREE.CanvasTexture>();

/**
 * Canonical lunar direction shared between the Night HDRI and scene directional moonlight.
 */
export const MOONLIGHT_DIRECTION = new THREE.Vector3(-0.48, 0.90, 0.36).normalize();

/**
 * Synchronizes directional, ambient, and hemisphere scene lights across Day, Weather, and
 * Blue Moonlit Night modes so all 3D layers match the active HDRI environment.
 */
export function applySceneAtmosphereLights(
  lights: {
    sun: THREE.DirectionalLight;
    amb: THREE.AmbientLight;
    hemi?: THREE.HemisphereLight;
  },
  isNight: boolean,
  weatherVisuals?: {
    sunColor: number;
    sunIntensity: number;
    ambientColor: number;
    ambientIntensity: number;
  }
): void {
  const { sun, amb, hemi } = lights;
  if (isNight) {
    // Crisp cool blue-silver moonlight from the HDRI moon direction
    sun.position.copy(MOONLIGHT_DIRECTION).multiplyScalar(120);
    sun.color.setHex(0x60a5fa);
    sun.intensity = 1.15;

    // Deep sapphire shadow fill + cobalt moonlit sky / midnight slate ground bounce
    amb.color.setHex(0x0f2547);
    amb.intensity = 0.78;
    if (hemi) {
      hemi.color.setHex(0x3b82f6);
      hemi.groundColor.setHex(0x091326);
      hemi.intensity = 0.92;
    }
    return;
  }

  sun.position.set(50, 120, 50).normalize().multiplyScalar(120);
  if (weatherVisuals) {
    sun.color.setHex(weatherVisuals.sunColor);
    sun.intensity = weatherVisuals.sunIntensity;
    amb.color.setHex(weatherVisuals.ambientColor);
    amb.intensity = weatherVisuals.ambientIntensity;
    if (hemi) {
      hemi.color.setHex(0xe0f2fe);
      hemi.groundColor.setHex(0x334155);
      hemi.intensity = 0.72;
    }
  } else {
    sun.color.setHex(0xfff7ed);
    sun.intensity = 3.0;
    amb.color.setHex(0xdbeafe);
    amb.intensity = 1.35;
    if (hemi) {
      hemi.color.setHex(0xe0f2fe);
      hemi.groundColor.setHex(0x334155);
      hemi.intensity = 0.75;
    }
  }
}

// Deterministic pseudo-random PRNG (Mulberry32) so textures look organic without re-render shimmer
function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hexToRgb(hex: number): [number, number, number] {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function rgba(r: number, g: number, b: number, a = 1): string {
  return `rgba(${clampByte(r)},${clampByte(g)},${clampByte(b)},${a})`;
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  return [c, c.getContext("2d")!];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isColor: boolean
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function getOrBuildBundle(
  cacheKey: string,
  size: number,
  repeatX: number,
  repeatY: number,
  painter: (
    albedoCtx: CanvasRenderingContext2D,
    bumpCtx: CanvasRenderingContext2D,
    roughCtx: CanvasRenderingContext2D,
    size: number
  ) => void
): PbrTextureBundle {
  const fullKey = `${cacheKey}:${repeatX}:${repeatY}`;
  const existing = textureBundleCache.get(fullKey);
  if (existing) return existing;

  const [albedoC, albedoCtx] = makeCanvas(size);
  const [bumpC, bumpCtx] = makeCanvas(size);
  const [roughC, roughCtx] = makeCanvas(size);

  painter(albedoCtx, bumpCtx, roughCtx, size);

  const bundle: PbrTextureBundle = {
    map: finalizeTexture(albedoC, repeatX, repeatY, true),
    bumpMap: finalizeTexture(bumpC, repeatX, repeatY, false),
    roughnessMap: finalizeTexture(roughC, repeatX, repeatY, false),
  };
  textureBundleCache.set(fullKey, bundle);
  return bundle;
}

// =========================================================================
// PROCEDURAL SKY / STUDIO ENVIRONMENT REFLECTION MAP (IBL)
// =========================================================================

export function getProceduralEnvMap(isNight = false): THREE.Texture {
  const key = isNight ? "night-hdri-v2" : "day";
  const cached = envMapCache.get(key);
  if (cached) return cached;

  if (isNight) {
    // True 16-bit HalfFloat Equirectangular HDRI: Moonlit sky, HDR lunar corona, starfield & blue night bounce
    const w = 512;
    const h = 256;
    const data = new Uint16Array(w * h * 4);
    const toHalf = THREE.DataUtils.toHalfFloat;
    const oneHalf = toHalf(1.0);

    const mx = MOONLIGHT_DIRECTION.x;
    const my = MOONLIGHT_DIRECTION.y;
    const mz = MOONLIGHT_DIRECTION.z;

    const smoothstep = (edge0: number, edge1: number, x: number) => {
      const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
      return t * t * (3 - 2 * t);
    };
    const mix = (a: number, b: number, t: number) => a + (b - a) * t;

    for (let y = 0; y < h; y++) {
      // flipY = false: y=0 is ground nadir (-PI/2), y=h-1 is sky zenith (+PI/2)
      const v = (y + 0.5) / h;
      const elev = (v - 0.5) * Math.PI;
      const cosE = Math.cos(elev);
      const sinE = Math.sin(elev);

      for (let x = 0; x < w; x++) {
        const u = (x + 0.5) / w;
        const az = (u - 0.5) * Math.PI * 2;
        const dx = cosE * Math.cos(az);
        const dy = sinE;
        const dz = cosE * Math.sin(az);

        let rLin = 0;
        let gLin = 0;
        let bLin = 0;

        if (dy >= 0) {
          // Upper hemisphere: deep indigo zenith -> cobalt mid-sky -> moonlit azure horizon mist
          const zenFactor = Math.pow(dy, 0.65);
          const horizonRim = Math.exp(-dy * 5.2);
          const mistWave = 0.85 + 0.15 * Math.sin(az * 3.0 + 1.1) * Math.cos(az * 2.0 - 0.4);

          rLin = mix(0.11, 0.012, zenFactor) + horizonRim * 0.06 * mistWave;
          gLin = mix(0.32, 0.042, zenFactor) + horizonRim * 0.18 * mistWave;
          bLin = mix(0.76, 0.165, zenFactor) + horizonRim * 0.42 * mistWave;

          // HDR Full Moon Disc + Rayleigh/Mie Blue-Silver Corona
          const cosMoon = Math.max(0, dx * mx + dy * my + dz * mz);
          const moonCorona = Math.pow(cosMoon, 10) * 1.45 + Math.pow(cosMoon, 72) * 3.8;
          const moonDisc = smoothstep(0.9958, 0.9978, cosMoon);

          rLin += moonCorona * 0.42 + moonDisc * 12.5;
          gLin += moonCorona * 0.72 + moonDisc * 14.8;
          bLin += moonCorona * 1.12 + moonDisc * 18.0;

          // Deterministic crisp stars in upper sky outside intense moon glare
          if (dy > 0.1 && moonDisc < 0.05) {
            const hx = Math.floor(u * 240);
            const hy = Math.floor(v * 120);
            const hash = Math.sin(hx * 127.1 + hy * 311.7) * 43758.5453;
            const frac = hash - Math.floor(hash);
            if (frac > 0.9945) {
              const starIntensity = (0.7 + ((frac - 0.9945) / 0.0055) * 1.5) * (1 - Math.min(1, cosMoon * 1.1));
              rLin += starIntensity * 0.75;
              gLin += starIntensity * 0.95;
              bLin += starIntensity * 1.35;
            }
          }
        } else {
          // Lower hemisphere: blue moonlit street bounce near horizon transitioning into midnight slate nadir
          const negY = -dy;
          const bounceFactor = smoothstep(0.0, 0.65, negY);
          const streetBand = Math.exp(-negY * 9.0);
          const warmAccent = 0.5 + 0.5 * Math.sin(az * 2.0 + 0.5);

          rLin = mix(0.065, 0.008, bounceFactor) + streetBand * 0.11 * warmAccent;
          gLin = mix(0.165, 0.022, bounceFactor) + streetBand * 0.075 * warmAccent;
          bLin = mix(0.38, 0.058, bounceFactor) + streetBand * 0.03 * warmAccent;
        }

        const idx = (y * w + x) * 4;
        data[idx] = toHalf(rLin);
        data[idx + 1] = toHalf(gLin);
        data[idx + 2] = toHalf(bLin);
        data[idx + 3] = oneHalf;
      }
    }

    const hdrTex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
    hdrTex.mapping = THREE.EquirectangularReflectionMapping;
    hdrTex.colorSpace = THREE.LinearSRGBColorSpace;
    hdrTex.magFilter = THREE.LinearFilter;
    hdrTex.minFilter = THREE.LinearFilter;
    hdrTex.generateMipmaps = false;
    hdrTex.flipY = false;
    hdrTex.needsUpdate = true;
    envMapCache.set(key, hdrTex);
    return hdrTex;
  }

  const w = 256;
  const h = 128;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, "#7dd3fc"); // Clear sunlit sky zenith
  grad.addColorStop(0.36, "#e0f2fe"); // Bright sky dome
  grad.addColorStop(0.49, "#fffbeb"); // Crisp bright horizon reflection band
  grad.addColorStop(0.53, "#cbd5e1"); // Architectural ground bounce
  grad.addColorStop(0.75, "#64748b"); // Neutral concrete bounce
  grad.addColorStop(1.0, "#334155"); // Shadow nadir
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Specular sun softbox highlights for crisp metallic & clearcoat glints
  const drawHighlight = (cx: number, cy: number, radius: number, innerColor: string, outerColor: string) => {
    const rGrad = ctx.createRadialGradient(cx, cy, 1, cx, cy, radius);
    rGrad.addColorStop(0, innerColor);
    rGrad.addColorStop(1, outerColor);
    ctx.fillStyle = rGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
  };

  drawHighlight(172, 32, 26, "rgba(255,255,255,1.0)", "rgba(254,243,199,0)");
  drawHighlight(54, 48, 34, "rgba(255,255,255,0.55)", "rgba(224,242,254,0)");

  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  envMapCache.set(key, tex);
  return tex;
}

// =========================================================================
// PROCEDURAL MICRO-SURFACE MAP PAINTERS
// =========================================================================

function buildBrickBundle(rx = 3, ry = 2): PbrTextureBundle {
  return getOrBuildBundle("brick:neutral", 256, rx, ry, (aCtx, bCtx, rCtx, s) => {
    const rng = createRng(0x91a2);
    // Neutral mortar & brick shading (tinted cleanly by material.color)
    aCtx.fillStyle = "#b8b4ae";
    aCtx.fillRect(0, 0, s, s);
    bCtx.fillStyle = "#262626";
    bCtx.fillRect(0, 0, s, s);
    rCtx.fillStyle = "#f2f2f2";
    rCtx.fillRect(0, 0, s, s);

    const rows = 8;
    const cols = 4;
    const rh = s / rows;
    const cw = s / cols;
    const mortar = 3;

    for (let row = 0; row < rows; row++) {
      const offset = (row % 2) * (cw * 0.5);
      for (let col = -1; col <= cols; col++) {
        const shade = 228 + (rng() - 0.5) * 34;
        const bx = col * cw + offset + mortar * 0.5;
        const by = row * rh + mortar * 0.5;
        const bw = cw - mortar;
        const bh = rh - mortar;

        aCtx.fillStyle = rgba(shade, shade * 0.96, shade * 0.93);
        aCtx.fillRect(bx, by, bw, bh);

        const bumpVal = 175 + (rng() - 0.5) * 40;
        bCtx.fillStyle = rgba(bumpVal, bumpVal, bumpVal);
        bCtx.fillRect(bx, by, bw, bh);

        const roughVal = 165 + rng() * 35;
        rCtx.fillStyle = rgba(roughVal, roughVal, roughVal);
        rCtx.fillRect(bx, by, bw, bh);
      }
    }
  });
}

function buildRoofTileBundle(rx = 4, ry = 3): PbrTextureBundle {
  return getOrBuildBundle("rooftile:neutral", 256, rx, ry, (aCtx, bCtx, rCtx, s) => {
    const rng = createRng(0x44f1);
    const courses = 8;
    const cols = 8;
    const ch = s / courses;
    const cw = s / cols;

    for (let y = 0; y < courses; y++) {
      for (let x = 0; x < cols; x++) {
        const px = x * cw;
        const py = y * ch;
        const grad = aCtx.createLinearGradient(px, py, px, py + ch);
        const jitter = (rng() - 0.5) * 24;
        grad.addColorStop(0, rgba(248 + jitter, 246 + jitter, 244 + jitter));
        grad.addColorStop(0.84, rgba(215 + jitter, 213 + jitter, 210 + jitter));
        grad.addColorStop(1, rgba(115, 115, 115));
        aCtx.fillStyle = grad;
        aCtx.fillRect(px, py, cw - 1.5, ch);

        aCtx.fillStyle = "rgba(0,0,0,0.28)";
        aCtx.fillRect(px + cw - 2, py, 2, ch);

        const bGrad = bCtx.createLinearGradient(px, py, px, py + ch);
        bGrad.addColorStop(0, "#e2e2e2");
        bGrad.addColorStop(0.85, "#888888");
        bGrad.addColorStop(1, "#222222");
        bCtx.fillStyle = bGrad;
        bCtx.fillRect(px, py, cw - 1.5, ch);

        const rv = 155 + rng() * 35;
        rCtx.fillStyle = rgba(rv, rv, rv);
        rCtx.fillRect(px, py, cw, ch);
      }
    }
  });
}

function buildStuccoBundle(rx = 2, ry = 2): PbrTextureBundle {
  return getOrBuildBundle("stucco:neutral", 256, rx, ry, (aCtx, bCtx, rCtx, s) => {
    const rng = createRng(0x1337);
    aCtx.fillStyle = "#f2f2f2";
    aCtx.fillRect(0, 0, s, s);
    bCtx.fillStyle = "#888888";
    bCtx.fillRect(0, 0, s, s);
    rCtx.fillStyle = "#c8c8c8";
    rCtx.fillRect(0, 0, s, s);

    for (let i = 0; i < 3200; i++) {
      const x = rng() * s;
      const y = rng() * s;
      const rad = 1 + rng() * 2.5;
      const delta = (rng() - 0.5) * 20;
      const v = 236 + delta;
      aCtx.fillStyle = rgba(v, v, v, 0.45);
      aCtx.fillRect(x, y, rad, rad);

      const bv = 128 + delta * 2.5;
      bCtx.fillStyle = rgba(bv, bv, bv, 0.5);
      bCtx.fillRect(x, y, rad, rad);

      const rv = 185 + (rng() - 0.5) * 45;
      rCtx.fillStyle = rgba(rv, rv, rv, 0.4);
      rCtx.fillRect(x, y, rad * 1.4, rad * 1.4);
    }
  });
}

function buildWoodBundle(rx = 2, ry = 2): PbrTextureBundle {
  return getOrBuildBundle("wood:neutral", 256, rx, ry, (aCtx, bCtx, rCtx, s) => {
    const rng = createRng(0x77b1);
    aCtx.fillStyle = "#eae6e0";
    aCtx.fillRect(0, 0, s, s);
    bCtx.fillStyle = "#909090";
    bCtx.fillRect(0, 0, s, s);
    rCtx.fillStyle = "#9a9a9a";
    rCtx.fillRect(0, 0, s, s);

    const planks = 4;
    const pw = s / planks;
    for (let p = 0; p < planks; p++) {
      const plankShift = (rng() - 0.5) * 24;
      aCtx.fillStyle = rgba(232 + plankShift, 229 + plankShift, 225 + plankShift);
      aCtx.fillRect(p * pw, 0, pw, s);

      for (let i = 0; i < 95; i++) {
        const gx = p * pw + rng() * pw;
        const gy = rng() * s;
        const gh = 24 + rng() * 60;
        const dark = rng() > 0.5 ? -22 : 16;
        const gv = 232 + plankShift + dark;
        aCtx.fillStyle = rgba(gv, gv, gv, 0.35);
        aCtx.fillRect(gx, gy, 1.4, gh);

        const bv = 138 + dark * 2.2;
        bCtx.fillStyle = rgba(bv, bv, bv, 0.45);
        bCtx.fillRect(gx, gy, 1.4, gh);

        const rv = 130 + rng() * 55;
        rCtx.fillStyle = rgba(rv, rv, rv, 0.45);
        rCtx.fillRect(gx, gy, 2, gh);
      }

      aCtx.fillStyle = "rgba(0,0,0,0.32)";
      aCtx.fillRect(p * pw, 0, 2, s);
      bCtx.fillStyle = "#222222";
      bCtx.fillRect(p * pw, 0, 2, s);
      rCtx.fillStyle = "#e6e6e6";
      rCtx.fillRect(p * pw, 0, 2, s);
    }
  });
}

function buildStonePaverBundle(rx = 3, ry = 3): PbrTextureBundle {
  return getOrBuildBundle("paver:neutral", 256, rx, ry, (aCtx, bCtx, rCtx, s) => {
    const rng = createRng(0x51a0);
    aCtx.fillStyle = "#a8a8a8";
    aCtx.fillRect(0, 0, s, s);
    bCtx.fillStyle = "#303030";
    bCtx.fillRect(0, 0, s, s);
    rCtx.fillStyle = "#ebebeb";
    rCtx.fillRect(0, 0, s, s);

    const grid = 4;
    const cell = s / grid;
    for (let gy = 0; gy < grid; gy++) {
      for (let gx = 0; gx < grid; gx++) {
        const shift = 234 + (rng() - 0.5) * 20;
        const x = gx * cell + 2;
        const y = gy * cell + 2;
        const sz = cell - 4;
        aCtx.fillStyle = rgba(shift, shift, shift);
        aCtx.fillRect(x, y, sz, sz);

        const bv = 175 + (rng() - 0.5) * 28;
        bCtx.fillStyle = rgba(bv, bv, bv);
        bCtx.fillRect(x, y, sz, sz);

        const rv = 165 + (rng() - 0.5) * 35;
        rCtx.fillStyle = rgba(rv, rv, rv);
        rCtx.fillRect(x, y, sz, sz);
      }
    }
    for (let i = 0; i < 1800; i++) {
      const px = rng() * s;
      const py = rng() * s;
      const d = 228 + (rng() - 0.5) * 30;
      aCtx.fillStyle = rgba(d, d, d, 0.3);
      aCtx.fillRect(px, py, 1.5, 1.5);
    }
  });
}

function buildTurfBundle(rx = 4, ry = 4): PbrTextureBundle {
  return getOrBuildBundle("turf:neutral", 256, rx, ry, (aCtx, bCtx, rCtx, s) => {
    const rng = createRng(0x22cc);
    aCtx.fillStyle = "#ebebeb";
    aCtx.fillRect(0, 0, s, s);
    bCtx.fillStyle = "#808080";
    bCtx.fillRect(0, 0, s, s);
    rCtx.fillStyle = "#e0e0e0";
    rCtx.fillRect(0, 0, s, s);

    for (let i = 0; i < 5000; i++) {
      const x = rng() * s;
      const y = rng() * s;
      const delta = (rng() - 0.45) * 36;
      const v = 230 + delta;
      aCtx.fillStyle = rgba(v * 0.92, v, v * 0.9, 0.55);
      aCtx.fillRect(x, y, 1.5, 3.2);

      const bv = 128 + delta * 2.5;
      bCtx.fillStyle = rgba(bv, bv, bv, 0.6);
      bCtx.fillRect(x, y, 1.5, 3.2);
    }
  });
}

function buildAsphaltBundle(rx = 3, ry = 3): PbrTextureBundle {
  return getOrBuildBundle("asphalt:neutral", 256, rx, ry, (aCtx, bCtx, rCtx, s) => {
    const rng = createRng(0x9988);
    aCtx.fillStyle = "#e6e6e6";
    aCtx.fillRect(0, 0, s, s);
    bCtx.fillStyle = "#808080";
    bCtx.fillRect(0, 0, s, s);
    rCtx.fillStyle = "#dcdcdc";
    rCtx.fillRect(0, 0, s, s);

    for (let i = 0; i < 6500; i++) {
      const x = rng() * s;
      const y = rng() * s;
      const grit = 225 + (rng() - 0.5) * 44;
      aCtx.fillStyle = rgba(grit, grit, grit, 0.5);
      aCtx.fillRect(x, y, 1.6, 1.6);

      const bv = 128 + (grit - 225) * 2.4;
      bCtx.fillStyle = rgba(bv, bv, bv, 0.6);
      bCtx.fillRect(x, y, 1.6, 1.6);

      const rv = 195 + (rng() - 0.5) * 55;
      rCtx.fillStyle = rgba(rv, rv, rv, 0.45);
      rCtx.fillRect(x, y, 2, 2);
    }
  });
}

function buildSolarBundle(): PbrTextureBundle {
  return getOrBuildBundle("solar", 256, 2, 2, (aCtx, bCtx, rCtx, s) => {
    aCtx.fillStyle = "#0f2966";
    aCtx.fillRect(0, 0, s, s);
    bCtx.fillStyle = "#909090";
    bCtx.fillRect(0, 0, s, s);
    rCtx.fillStyle = "#262626"; // Smooth glossy silicon glass
    rCtx.fillRect(0, 0, s, s);

    const cells = 4;
    const step = s / cells;
    aCtx.strokeStyle = "#cbd5e1";
    aCtx.lineWidth = 2.5;
    bCtx.strokeStyle = "#ffffff";
    bCtx.lineWidth = 3;
    rCtx.strokeStyle = "#888888";
    rCtx.lineWidth = 3;

    for (let i = 0; i <= cells; i++) {
      const pos = i * step;
      for (const ctx of [aCtx, bCtx, rCtx]) {
        ctx.beginPath();
        ctx.moveTo(pos, 0);
        ctx.lineTo(pos, s);
        ctx.moveTo(0, pos);
        ctx.lineTo(s, pos);
        ctx.stroke();
      }
    }
    // Fine horizontal busbars inside cells
    aCtx.strokeStyle = "rgba(226, 232, 240, 0.35)";
    aCtx.lineWidth = 1;
    for (let y = 16; y < s; y += 32) {
      aCtx.beginPath();
      aCtx.moveTo(0, y);
      aCtx.lineTo(s, y);
      aCtx.stroke();
    }
  });
}

function buildBrushedMetalBundle(): PbrTextureBundle {
  return getOrBuildBundle("metal:neutral", 256, 2, 2, (aCtx, bCtx, rCtx, s) => {
    const rng = createRng(0x45ab);
    aCtx.fillStyle = "#f0f0f0";
    aCtx.fillRect(0, 0, s, s);
    bCtx.fillStyle = "#808080";
    bCtx.fillRect(0, 0, s, s);
    rCtx.fillStyle = "#525252";
    rCtx.fillRect(0, 0, s, s);

    for (let i = 0; i < 900; i++) {
      const y = rng() * s;
      const len = 40 + rng() * 180;
      const x = rng() * s;
      const d = (rng() - 0.5) * 24;
      const v = 236 + d;
      aCtx.fillStyle = rgba(v, v, v, 0.25);
      aCtx.fillRect(x, y, len, 1);

      const bv = 128 + d * 2.5;
      bCtx.fillStyle = rgba(bv, bv, bv, 0.4);
      bCtx.fillRect(x, y, len, 1);

      const rv = 70 + rng() * 55;
      rCtx.fillStyle = rgba(rv, rv, rv, 0.4);
      rCtx.fillRect(x, y, len, 1);
    }
  });
}

function buildCarbonWeaveBundle(): PbrTextureBundle {
  return getOrBuildBundle("carbon", 128, 6, 6, (aCtx, bCtx, rCtx, s) => {
    aCtx.fillStyle = "#111318";
    aCtx.fillRect(0, 0, s, s);
    bCtx.fillStyle = "#707070";
    bCtx.fillRect(0, 0, s, s);
    rCtx.fillStyle = "#484848";
    rCtx.fillRect(0, 0, s, s);

    const cell = 16;
    for (let y = 0; y < s; y += cell) {
      for (let x = 0; x < s; x += cell) {
        const alt = ((x + y) / cell) % 2 === 0;
        aCtx.fillStyle = alt ? "#1f242d" : "#0b0d11";
        aCtx.fillRect(x, y, cell - 1, cell - 1);
        bCtx.fillStyle = alt ? "#c8c8c8" : "#555555";
        bCtx.fillRect(x, y, cell - 1, cell - 1);
        rCtx.fillStyle = alt ? "#404040" : "#787878";
        rCtx.fillRect(x, y, cell - 1, cell - 1);
      }
    }
  });
}

function buildTireTreadBundle(): PbrTextureBundle {
  return getOrBuildBundle("rubber_tread", 128, 2, 6, (aCtx, bCtx, rCtx, s) => {
    aCtx.fillStyle = "#121316";
    aCtx.fillRect(0, 0, s, s);
    bCtx.fillStyle = "#969696";
    bCtx.fillRect(0, 0, s, s);
    rCtx.fillStyle = "#d8d8d8";
    rCtx.fillRect(0, 0, s, s);

    for (let y = 0; y < s; y += 16) {
      aCtx.fillStyle = "#08090b";
      aCtx.fillRect(10, y, s - 20, 5);
      bCtx.fillStyle = "#202020";
      bCtx.fillRect(10, y, s - 20, 5);
      rCtx.fillStyle = "#efefef";
      rCtx.fillRect(10, y, s - 20, 5);
    }
  });
}

function buildWaterRippleBundle(): PbrTextureBundle {
  return getOrBuildBundle("water_ripples", 256, 2, 2, (aCtx, bCtx, rCtx, s) => {
    const rng = createRng(0x600d);
    aCtx.fillStyle = "#0891b2";
    aCtx.fillRect(0, 0, s, s);
    bCtx.fillStyle = "#808080";
    bCtx.fillRect(0, 0, s, s);
    rCtx.fillStyle = "#121212";
    rCtx.fillRect(0, 0, s, s);

    for (let i = 0; i < 65; i++) {
      const cx = rng() * s;
      const cy = rng() * s;
      const rx = 18 + rng() * 44;
      const ry = 8 + rng() * 18;
      bCtx.strokeStyle = "rgba(220,220,220,0.32)";
      bCtx.lineWidth = 2.5;
      bCtx.beginPath();
      bCtx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      bCtx.stroke();
    }
  });
}

// =========================================================================
// PUBLIC PBR MATERIAL FACTORIES
// =========================================================================

function buildMetallicFlakeBundle(): PbrTextureBundle {
  return getOrBuildBundle("car_metallic_flake", 128, 6, 6, (aCtx, bCtx, rCtx, s) => {
    const rng = createRng(0xf1a4e);
    aCtx.fillStyle = "#ffffff";
    aCtx.fillRect(0, 0, s, s);
    bCtx.fillStyle = "#808080";
    bCtx.fillRect(0, 0, s, s);
    rCtx.fillStyle = "#262626";
    rCtx.fillRect(0, 0, s, s);

    for (let i = 0; i < 2400; i++) {
      const x = rng() * s;
      const y = rng() * s;
      const bv = 114 + rng() * 28;
      bCtx.fillStyle = rgba(bv, bv, bv, 0.65);
      bCtx.fillRect(x, y, 1.2, 1.2);

      const rv = 18 + rng() * 24;
      rCtx.fillStyle = rgba(rv, rv, rv, 0.55);
      rCtx.fillRect(x, y, 1.2, 1.2);
    }
  });
}

export function pbrCarPaint(
  colorHex: number,
  opts: { metalness?: number; roughness?: number; clearcoat?: number; clearcoatRoughness?: number } = {}
): THREE.MeshPhysicalMaterial {
  const flake = buildMetallicFlakeBundle();
  return new THREE.MeshPhysicalMaterial({
    color: colorHex,
    bumpMap: flake.bumpMap,
    bumpScale: 0.0025,
    roughnessMap: flake.roughnessMap,
    metalness: opts.metalness ?? 0.62,
    roughness: opts.roughness ?? 0.14,
    clearcoat: opts.clearcoat ?? 1.0,
    clearcoatRoughness: opts.clearcoatRoughness ?? 0.02,
    ior: 1.56,
    reflectivity: 0.98,
    envMapIntensity: 2.0,
  });
}

export function pbrGlossyPaint(
  colorHex: number,
  opts: { metalness?: number; roughness?: number; clearcoatRoughness?: number } = {}
): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: colorHex,
    metalness: opts.metalness ?? 0.18,
    roughness: opts.roughness ?? 0.12,
    clearcoat: 1.0,
    clearcoatRoughness: opts.clearcoatRoughness ?? 0.03,
    ior: 1.52,
    reflectivity: 0.96,
    envMapIntensity: 1.75,
  });
}

export function pbrChrome(
  colorHex = 0xf8fafc,
  opts: { roughness?: number; envMapIntensity?: number } = {}
): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: colorHex,
    metalness: 1.0,
    roughness: opts.roughness ?? 0.025,
    clearcoat: 1.0,
    clearcoatRoughness: 0.015,
    reflectivity: 1.0,
    envMapIntensity: opts.envMapIntensity ?? 2.35,
  });
}

export function pbrGlass(
  colorHex: number,
  opts: { opacity?: number; roughness?: number; metalness?: number; transparent?: boolean } = {}
): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: colorHex,
    roughness: opts.roughness ?? 0.04,
    metalness: opts.metalness ?? 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    ior: 1.52,
    reflectivity: 0.98,
    envMapIntensity: 1.75,
    transparent: opts.transparent ?? true,
    opacity: opts.opacity ?? 0.78,
  });
}

export function pbrAlloyMetal(colorHex: number, roughness = 0.24): THREE.MeshPhysicalMaterial {
  const b = buildBrushedMetalBundle();
  return new THREE.MeshPhysicalMaterial({
    color: colorHex,
    map: b.map,
    bumpMap: b.bumpMap,
    bumpScale: 0.015,
    roughnessMap: b.roughnessMap,
    roughness,
    metalness: 0.92,
    clearcoat: 0.28,
    clearcoatRoughness: 0.15,
    envMapIntensity: 1.55,
  });
}

export function pbrRubber(): THREE.MeshStandardMaterial {
  const b = buildTireTreadBundle();
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: b.map,
    bumpMap: b.bumpMap,
    bumpScale: 0.035,
    roughnessMap: b.roughnessMap,
    roughness: 0.92,
    metalness: 0.04,
  });
}

export function pbrCarbonFiber(): THREE.MeshPhysicalMaterial {
  const b = buildCarbonWeaveBundle();
  return new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: b.map,
    bumpMap: b.bumpMap,
    bumpScale: 0.02,
    roughnessMap: b.roughnessMap,
    roughness: 0.34,
    metalness: 0.45,
    clearcoat: 0.85,
    clearcoatRoughness: 0.1,
    envMapIntensity: 1.4,
  });
}

export function pbrBrick(colorHex: number, rx = 3, ry = 2): THREE.MeshStandardMaterial {
  const b = buildBrickBundle(rx, ry);
  return new THREE.MeshStandardMaterial({
    color: colorHex,
    map: b.map,
    bumpMap: b.bumpMap,
    bumpScale: 0.045,
    roughnessMap: b.roughnessMap,
    roughness: 0.85,
    metalness: 0.03,
  });
}

export function pbrRoofTile(colorHex: number, rx = 4, ry = 3): THREE.MeshStandardMaterial {
  const b = buildRoofTileBundle(rx, ry);
  return new THREE.MeshStandardMaterial({
    color: colorHex,
    map: b.map,
    bumpMap: b.bumpMap,
    bumpScale: 0.055,
    roughnessMap: b.roughnessMap,
    roughness: 0.72,
    metalness: 0.05,
  });
}

export function pbrStucco(colorHex: number, rx = 2, ry = 2, roughness = 0.72): THREE.MeshStandardMaterial {
  const b = buildStuccoBundle(rx, ry);
  return new THREE.MeshStandardMaterial({
    color: colorHex,
    map: b.map,
    bumpMap: b.bumpMap,
    bumpScale: 0.025,
    roughnessMap: b.roughnessMap,
    roughness,
    metalness: 0.04,
  });
}

export function pbrWood(colorHex: number, rx = 2, ry = 2): THREE.MeshStandardMaterial {
  const b = buildWoodBundle(rx, ry);
  return new THREE.MeshStandardMaterial({
    color: colorHex,
    map: b.map,
    bumpMap: b.bumpMap,
    bumpScale: 0.03,
    roughnessMap: b.roughnessMap,
    roughness: 0.65,
    metalness: 0.04,
  });
}

export function pbrStonePaver(colorHex: number, rx = 3, ry = 3, metalness = 0.08): THREE.MeshStandardMaterial {
  const b = buildStonePaverBundle(rx, ry);
  return new THREE.MeshStandardMaterial({
    color: colorHex,
    map: b.map,
    bumpMap: b.bumpMap,
    bumpScale: 0.03,
    roughnessMap: b.roughnessMap,
    roughness: 0.8,
    metalness,
    envMapIntensity: 1.15,
  });
}

export function pbrTurf(colorHex: number, rx = 4, ry = 4): THREE.MeshStandardMaterial {
  const b = buildTurfBundle(rx, ry);
  return new THREE.MeshStandardMaterial({
    color: colorHex,
    map: b.map,
    bumpMap: b.bumpMap,
    bumpScale: 0.035,
    roughnessMap: b.roughnessMap,
    roughness: 0.9,
    metalness: 0.02,
  });
}

export function pbrAsphalt(colorHex: number, rx = 3, ry = 3): THREE.MeshStandardMaterial {
  const b = buildAsphaltBundle(rx, ry);
  return new THREE.MeshStandardMaterial({
    color: colorHex,
    map: b.map,
    bumpMap: b.bumpMap,
    bumpScale: 0.04,
    roughnessMap: b.roughnessMap,
    roughness: 0.88,
    metalness: 0.05,
  });
}

export function pbrSolarPanel(): THREE.MeshPhysicalMaterial {
  const b = buildSolarBundle();
  return new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: b.map,
    bumpMap: b.bumpMap,
    bumpScale: 0.015,
    roughnessMap: b.roughnessMap,
    roughness: 0.16,
    metalness: 0.82,
    clearcoat: 0.95,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.65,
  });
}

export function pbrWater(colorHex = 0x06b6d4): THREE.MeshPhysicalMaterial {
  const b = buildWaterRippleBundle();
  return new THREE.MeshPhysicalMaterial({
    color: colorHex,
    bumpMap: b.bumpMap,
    bumpScale: 0.035,
    roughness: 0.05,
    metalness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    ior: 1.333,
    reflectivity: 0.96,
    envMapIntensity: 1.8,
    transparent: true,
    opacity: 0.84,
  });
}

export function pbrBark(colorHex = 0x5c4033): THREE.MeshStandardMaterial {
  const b = buildWoodBundle(2, 4);
  return new THREE.MeshStandardMaterial({
    color: colorHex,
    map: b.map,
    bumpMap: b.bumpMap,
    bumpScale: 0.06,
    roughnessMap: b.roughnessMap,
    roughness: 0.94,
    metalness: 0.02,
  });
}

export function pbrFoliage(colorHex: number): THREE.MeshStandardMaterial {
  const b = buildTurfBundle(2, 2);
  return new THREE.MeshStandardMaterial({
    color: colorHex,
    map: b.map,
    bumpMap: b.bumpMap,
    bumpScale: 0.04,
    roughnessMap: b.roughnessMap,
    roughness: 0.86,
    metalness: 0.02,
  });
}

// =========================================================================
// CRACKED ASPHALT & PAINTED OLD WALLS (WEATHERED URBAN PBR)
// =========================================================================

function buildCrackedAsphaltBundle(
  colorHex: number,
  rx = 1,
  ry = 6,
  roadMarkings = false
): PbrTextureBundle {
  const [r, g, b] = hexToRgb(colorHex);
  return getOrBuildBundle(
    `cracked_asphalt:${colorHex}:${roadMarkings ? 1 : 0}`,
    512,
    rx,
    ry,
    (aCtx, bCtx, rCtx, s) => {
      const rng = createRng(colorHex ^ 0xc4ac);
      aCtx.fillStyle = rgba(r, g, b);
      aCtx.fillRect(0, 0, s, s);
      bCtx.fillStyle = "#888888";
      bCtx.fillRect(0, 0, s, s);
      rCtx.fillStyle = "#d8d8d8";
      rCtx.fillRect(0, 0, s, s);

      // Subtle darker wheel-wear tracks (smoother roughness along lanes)
      for (const tx of [s * 0.27, s * 0.73]) {
        const wGrad = aCtx.createLinearGradient(tx - 46, 0, tx + 46, 0);
        wGrad.addColorStop(0, "rgba(0,0,0,0)");
        wGrad.addColorStop(0.5, "rgba(0,0,0,0.16)");
        wGrad.addColorStop(1, "rgba(0,0,0,0)");
        aCtx.fillStyle = wGrad;
        aCtx.fillRect(tx - 46, 0, 92, s);

        const rGrad = rCtx.createLinearGradient(tx - 46, 0, tx + 46, 0);
        rGrad.addColorStop(0, "rgba(0,0,0,0)");
        rGrad.addColorStop(0.5, "rgba(45,45,45,0.45)");
        rGrad.addColorStop(1, "rgba(0,0,0,0)");
        rCtx.fillStyle = rGrad;
        rCtx.fillRect(tx - 46, 0, 92, s);
      }

      // Multi-scale coarse aggregate tarmac speckle for realistic rough road grain
      for (let i = 0; i < 18000; i++) {
        const x = rng() * s;
        const y = rng() * s;
        const coarse = i % 5 === 0;
        const sz = coarse ? (1.8 + rng() * 2.4) : (0.9 + rng() * 1.4);
        const grit = (rng() - 0.44) * (coarse ? 48 : 34);
        aCtx.fillStyle = rgba(r + grit, g + grit, b + grit, coarse ? 0.68 : 0.52);
        aCtx.fillRect(x, y, sz, sz);

        const bv = 128 + grit * (coarse ? 3.2 : 2.6);
        bCtx.fillStyle = rgba(bv, bv, bv, coarse ? 0.8 : 0.62);
        bCtx.fillRect(x, y, sz, sz);

        const rv = 205 + (rng() - 0.45) * 48;
        rCtx.fillStyle = rgba(rv, rv, rv, 0.52);
        rCtx.fillRect(x, y, sz * 1.25, sz * 1.25);
      }

      // Glossy bitumen tar repair patches
      for (let p = 0; p < 3; p++) {
        const px = s * (0.18 + rng() * 0.64);
        const py = rng() * s;
        const pw = 24 + rng() * 44;
        const ph = 18 + rng() * 34;
        aCtx.fillStyle = rgba(r * 0.55, g * 0.55, b * 0.55, 0.52);
        aCtx.beginPath();
        aCtx.ellipse(px, py, pw, ph, rng() * Math.PI, 0, Math.PI * 2);
        aCtx.fill();

        rCtx.fillStyle = "rgba(65,65,65,0.72)";
        rCtx.beginPath();
        rCtx.ellipse(px, py, pw, ph, 0, 0, Math.PI * 2);
        rCtx.fill();
      }

      // Branching alligator & longitudinal tarmac cracks
      const drawCrack = (startX: number, startY: number, angle: number, steps: number, width: number, depth = 0) => {
        if (depth > 2) return;
        let x = startX;
        let y = startY;
        let a = angle;
        const pts: [number, number][] = [[x, y]];
        for (let step = 0; step < steps; step++) {
          a += (rng() - 0.5) * 0.85;
          const len = 7 + rng() * 11;
          x += Math.cos(a) * len;
          y += Math.sin(a) * len;
          pts.push([x, y]);
          if (depth < 2 && step > 2 && rng() < 0.24) {
            drawCrack(x, y, a + (rng() > 0.5 ? 0.8 : -0.8), Math.max(4, Math.floor(steps * 0.55)), width * 0.72, depth + 1);
          }
        }
        // Subtle worn light shoulder around crack lip
        aCtx.strokeStyle = rgba(r + 36, g + 36, b + 36, 0.35);
        aCtx.lineWidth = width + 1.8;
        aCtx.beginPath();
        pts.forEach(([px, py], i) => (i === 0 ? aCtx.moveTo(px, py) : aCtx.lineTo(px, py)));
        aCtx.stroke();

        // Deep crack fissure (albedo + bump + max matte roughness)
        aCtx.strokeStyle = "rgba(6,8,12,0.88)";
        aCtx.lineWidth = width;
        aCtx.stroke();

        bCtx.strokeStyle = "#0e0e0e";
        bCtx.lineWidth = width + 1.0;
        bCtx.beginPath();
        pts.forEach(([px, py], i) => (i === 0 ? bCtx.moveTo(px, py) : bCtx.lineTo(px, py)));
        bCtx.stroke();

        rCtx.strokeStyle = "#f4f4f4";
        rCtx.lineWidth = width + 1.2;
        rCtx.beginPath();
        pts.forEach(([px, py], i) => (i === 0 ? rCtx.moveTo(px, py) : rCtx.lineTo(px, py)));
        rCtx.stroke();
      };

      for (let c = 0; c < 11; c++) {
        drawCrack(rng() * s, rng() * s, rng() * Math.PI * 2, 10 + Math.floor(rng() * 10), 2.1);
      }

      if (roadMarkings) {
        // Worn Indian dashed amber center stripe + subtle scuffed white shoulder stripes
        aCtx.strokeStyle = "rgba(245, 158, 11, 0.78)";
        aCtx.lineWidth = 10;
        aCtx.setLineDash([42, 34]);
        aCtx.beginPath();
        aCtx.moveTo(s * 0.5, 0);
        aCtx.lineTo(s * 0.5, s);
        aCtx.stroke();

        aCtx.strokeStyle = "rgba(241, 245, 249, 0.42)";
        aCtx.lineWidth = 6;
        aCtx.setLineDash([]);
        aCtx.beginPath();
        aCtx.moveTo(18, 0);
        aCtx.lineTo(18, s);
        aCtx.moveTo(s - 18, 0);
        aCtx.lineTo(s - 18, s);
        aCtx.stroke();

        // Scuff wear spots breaking the painted lines
        for (let i = 0; i < 65; i++) {
          aCtx.fillStyle = rgba(r, g, b, 0.55);
          aCtx.fillRect(s * 0.5 - 8 + rng() * 16, rng() * s, 4 + rng() * 7, 3 + rng() * 6);
        }
      }
    }
  );
}

function buildPaintedOldWallBundle(
  colorHex: number,
  rx = 2,
  ry = 2,
  exposedBrickUndercoat = false
): PbrTextureBundle {
  const [r, g, b] = hexToRgb(colorHex);
  return getOrBuildBundle(
    `old_wall:${colorHex}:${exposedBrickUndercoat ? 1 : 0}`,
    256,
    rx,
    ry,
    (aCtx, bCtx, rCtx, s) => {
      const rng = createRng(colorHex ^ 0x89d1);
      aCtx.fillStyle = rgba(r, g, b);
      aCtx.fillRect(0, 0, s, s);
      bCtx.fillStyle = "#b4b4b4"; // Elevated painted coat
      bCtx.fillRect(0, 0, s, s);
      rCtx.fillStyle = "#989898"; // Satin weathered exterior paint
      rCtx.fillRect(0, 0, s, s);

      // Aged limewash tonal blotches
      for (let i = 0; i < 36; i++) {
        const bx = rng() * s;
        const by = rng() * s;
        const br = 18 + rng() * 42;
        const shift = (rng() - 0.5) * 24;
        const grad = aCtx.createRadialGradient(bx, by, 2, bx, by, br);
        grad.addColorStop(0, rgba(r + shift, g + shift, b + shift * 0.9, 0.28));
        grad.addColorStop(1, "rgba(0,0,0,0)");
        aCtx.fillStyle = grad;
        aCtx.beginPath();
        aCtx.arc(bx, by, br, 0, Math.PI * 2);
        aCtx.fill();
      }

      // Fine plaster stipple
      for (let i = 0; i < 2400; i++) {
        const x = rng() * s;
        const y = rng() * s;
        const d = (rng() - 0.5) * 16;
        aCtx.fillStyle = rgba(r + d, g + d, b + d, 0.35);
        aCtx.fillRect(x, y, 1.8, 1.8);
        const bv = 180 + d * 1.5;
        bCtx.fillStyle = rgba(bv, bv, bv, 0.4);
        bCtx.fillRect(x, y, 1.8, 1.8);
      }

      // Vertical monsoon rainwater drip stains from top eaves + rising damp at base
      for (let i = 0; i < 18; i++) {
        const sx = rng() * s;
        const len = 40 + rng() * 115;
        const sw = 4 + rng() * 11;
        const streak = aCtx.createLinearGradient(sx, 0, sx, len);
        streak.addColorStop(0, rgba(r * 0.65, g * 0.66, b * 0.60, 0.42));
        streak.addColorStop(1, "rgba(0,0,0,0)");
        aCtx.fillStyle = streak;
        aCtx.fillRect(sx, 0, sw, len);

        rCtx.fillStyle = "rgba(215,215,215,0.35)";
        rCtx.fillRect(sx, 0, sw, len * 0.85);
      }
      const dampGrad = aCtx.createLinearGradient(0, s * 0.72, 0, s);
      dampGrad.addColorStop(0, "rgba(0,0,0,0)");
      dampGrad.addColorStop(1, rgba(r * 0.68, g * 0.68, b * 0.62, 0.38));
      aCtx.fillStyle = dampGrad;
      aCtx.fillRect(0, s * 0.72, s, s * 0.28);

      // Peeling / flaking paint patches revealing recessed grey plaster or brick underneath
      for (let p = 0; p < 7; p++) {
        const cx = 20 + rng() * (s - 40);
        const cy = 20 + rng() * (s - 40);
        const pts: [number, number][] = [];
        const verts = 7 + Math.floor(rng() * 5);
        for (let v = 0; v < verts; v++) {
          const ang = (v / verts) * Math.PI * 2;
          const rad = 10 + rng() * 18;
          pts.push([cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad * 0.8]);
        }

        // Raised curling paint lip shadow around patch edge
        aCtx.strokeStyle = rgba(r * 0.55, g * 0.55, b * 0.52, 0.55);
        aCtx.lineWidth = 2.5;
        aCtx.beginPath();
        pts.forEach(([px, py], i) => (i === 0 ? aCtx.moveTo(px, py) : aCtx.lineTo(px, py)));
        aCtx.closePath();
        aCtx.stroke();

        // Exposed rough undercoat inside peeled patch
        aCtx.fillStyle = exposedBrickUndercoat
          ? rgba(r * 0.55 + 62, g * 0.45 + 24, b * 0.4 + 18, 0.88)
          : rgba(r * 0.66 + 44, g * 0.66 + 44, b * 0.66 + 44, 0.86);
        aCtx.fill();

        // Recessed undercoat in bumpMap (with bright raised paint lip border)
        bCtx.strokeStyle = "#e8e8e8";
        bCtx.lineWidth = 2.2;
        bCtx.beginPath();
        pts.forEach(([px, py], i) => (i === 0 ? bCtx.moveTo(px, py) : bCtx.lineTo(px, py)));
        bCtx.closePath();
        bCtx.stroke();
        bCtx.fillStyle = "#484848";
        bCtx.fill();

        // Exposed plaster is ultra-matte in roughnessMap
        rCtx.fillStyle = "#ededed";
        rCtx.beginPath();
        pts.forEach(([px, py], i) => (i === 0 ? rCtx.moveTo(px, py) : rCtx.lineTo(px, py)));
        rCtx.closePath();
        rCtx.fill();
      }

      // Fine hairline plaster settlement cracks
      for (let c = 0; c < 4; c++) {
        let cx = rng() * s;
        let cy = rng() * s;
        let ang = Math.PI * 0.35 + rng() * 0.7;
        const path: [number, number][] = [[cx, cy]];
        for (let k = 0; k < 8; k++) {
          ang += (rng() - 0.5) * 0.7;
          cx += Math.cos(ang) * (8 + rng() * 10);
          cy += Math.sin(ang) * (8 + rng() * 10);
          path.push([cx, cy]);
        }
        aCtx.strokeStyle = rgba(r * 0.45, g * 0.45, b * 0.45, 0.48);
        aCtx.lineWidth = 1.1;
        aCtx.beginPath();
        path.forEach(([px, py], i) => (i === 0 ? aCtx.moveTo(px, py) : aCtx.lineTo(px, py)));
        aCtx.stroke();

        bCtx.strokeStyle = "#181818";
        bCtx.lineWidth = 1.5;
        bCtx.beginPath();
        path.forEach(([px, py], i) => (i === 0 ? bCtx.moveTo(px, py) : bCtx.lineTo(px, py)));
        bCtx.stroke();
      }
    }
  );
}

export function pbrCrackedAsphalt(
  colorHex: number,
  rx = 1,
  ry = 6,
  opts: { roadMarkings?: boolean; roughness?: number; metalness?: number } = {}
): THREE.MeshStandardMaterial {
  const b = buildCrackedAsphaltBundle(colorHex, rx, ry, Boolean(opts.roadMarkings));
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: b.map,
    bumpMap: b.bumpMap,
    bumpScale: 0.095,
    roughnessMap: b.roughnessMap,
    roughness: opts.roughness ?? 0.94,
    metalness: opts.metalness ?? 0.05,
    envMapIntensity: 1.18,
  });
}

export function pbrPaintedOldWall(
  colorHex: number,
  rx = 2,
  ry = 2,
  opts: { exposedBrickUndercoat?: boolean; roughness?: number } = {}
): THREE.MeshStandardMaterial {
  const b = buildPaintedOldWallBundle(colorHex, rx, ry, Boolean(opts.exposedBrickUndercoat));
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: b.map,
    bumpMap: b.bumpMap,
    bumpScale: 0.055,
    roughnessMap: b.roughnessMap,
    roughness: opts.roughness ?? 0.82,
    metalness: 0.03,
  });
}


// =========================================================================
// PROCEDURAL EMISSIVE MAPS FOR BLOOM (NEON SIGNS, WINDOWS, TAIL LIGHTS)
// =========================================================================

export function getNeonEmissiveMap(colorHex: number): THREE.CanvasTexture {
  const key = `neon_emissive:${colorHex}`;
  const cached = emissiveMapCache.get(key);
  if (cached) return cached;

  const [r, g, b] = hexToRgb(colorHex);
  const w = 256;
  const h = 128;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = rgba(r * 0.35, g * 0.35, b * 0.35);
  ctx.fillRect(0, 0, w, h);

  // Illuminated tube border with bright white-hot inner core
  ctx.strokeStyle = rgba(r, g, b, 0.95);
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
  ctx.lineWidth = 3;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  // Horizontal diffuser scan stripes so neon backing looks multi-tube instead of flat
  for (let y = 26; y < h - 20; y += 16) {
    ctx.fillStyle = rgba(Math.min(255, r + 60), Math.min(255, g + 60), Math.min(255, b + 60), 0.72);
    ctx.fillRect(22, y, w - 44, 6);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  emissiveMapCache.set(key, tex);
  return tex;
}

export function getWindowEmissiveMap(colorHex = 0xfde047): THREE.CanvasTexture {
  const key = `win_emissive:${colorHex}`;
  const cached = emissiveMapCache.get(key);
  if (cached) return cached;

  const [r, g, b] = hexToRgb(colorHex);
  const s = 256;
  const [canvas, ctx] = makeCanvas(s);
  const rng = createRng(colorHex ^ 0x7711);

  // Dark mullion frame backing
  ctx.fillStyle = "#04070d";
  ctx.fillRect(0, 0, s, s);

  const cols = 4;
  const rows = 4;
  const pad = 10;
  const cellW = (s - pad * (cols + 1)) / cols;
  const cellH = (s - pad * (rows + 1)) / rows;

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = pad + col * (cellW + pad);
      const y = pad + row * (cellH + pad);

      // Deterministic lit vs dim apartment room occupancy (~75% lit warm rooms)
      const isLit = rng() > 0.22;
      const roomGrad = ctx.createLinearGradient(x, y, x, y + cellH);
      if (isLit) {
        const bright = 0.72 + rng() * 0.28;
        roomGrad.addColorStop(0, rgba(Math.min(255, r + 55), Math.min(255, g + 55), Math.min(255, b + 40), bright));
        roomGrad.addColorStop(0.65, rgba(r, g, b, bright * 0.85));
        roomGrad.addColorStop(1, rgba(r * 0.5, g * 0.45, b * 0.35, bright * 0.7));
      } else {
        roomGrad.addColorStop(0, "rgba(18, 38, 72, 0.45)");
        roomGrad.addColorStop(1, "rgba(8, 16, 32, 0.35)");
      }
      ctx.fillStyle = roomGrad;
      ctx.fillRect(x, y, cellW, cellH);

      // Horizontal venetian blind / ceiling louver accents inside lit panes
      if (isLit) {
        ctx.fillStyle = "rgba(12, 16, 26, 0.28)";
        for (let by = y + 8; by < y + cellH * 0.55; by += 7) {
          ctx.fillRect(x, by, cellW, 2);
        }
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  emissiveMapCache.set(key, tex);
  return tex;
}

export function getTaillightEmissiveMap(colorHex: number, segmented = true): THREE.CanvasTexture {
  const key = `tail_emissive:${colorHex}:${segmented ? 1 : 0}`;
  const cached = emissiveMapCache.get(key);
  if (cached) return cached;

  const [r, g, b] = hexToRgb(colorHex);
  const w = 256;
  const h = 64;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#08080c";
  ctx.fillRect(0, 0, w, h);

  if (segmented) {
    // Modern segmented LED matrix blade bars + hot inner core
    const count = 8;
    const gap = 8;
    const segW = (w - gap * (count + 1)) / count;
    for (let i = 0; i < count; i++) {
      const sx = gap + i * (segW + gap);
      ctx.fillStyle = rgba(r, g, b, 0.96);
      ctx.fillRect(sx, 10, segW, h - 20);
      ctx.fillStyle = "rgba(255, 225, 225, 0.85)";
      ctx.fillRect(sx + 3, 22, segW - 6, h - 44);
    }
  } else {
    // Sculpted projector headlight optics
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, 4, w * 0.5, h * 0.5, w * 0.48);
    grad.addColorStop(0, "rgba(255, 255, 255, 1.0)");
    grad.addColorStop(0.55, rgba(r, g, b, 0.95));
    grad.addColorStop(1, rgba(r * 0.25, g * 0.25, b * 0.25, 0.4));
    ctx.fillStyle = grad;
    ctx.fillRect(4, 4, w - 8, h - 8);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  emissiveMapCache.set(key, tex);
  return tex;
}

export function pbrEmissiveNeonSign(
  colorHex: number,
  opts: { intensity?: number; roughness?: number } = {}
): THREE.MeshStandardMaterial {
  const eMap = getNeonEmissiveMap(colorHex);
  return new THREE.MeshStandardMaterial({
    color: colorHex,
    map: eMap,
    emissive: new THREE.Color(colorHex),
    emissiveMap: eMap,
    emissiveIntensity: opts.intensity ?? 3.2,
    roughness: opts.roughness ?? 0.22,
    metalness: 0.1,
  });
}

export function pbrEmissiveTaillight(
  colorHex: number,
  opts: { intensity?: number; segmented?: boolean } = {}
): THREE.MeshStandardMaterial {
  const eMap = getTaillightEmissiveMap(colorHex, opts.segmented ?? true);
  return new THREE.MeshStandardMaterial({
    color: colorHex,
    map: eMap,
    emissive: new THREE.Color(colorHex),
    emissiveMap: eMap,
    emissiveIntensity: opts.intensity ?? 3.4,
    roughness: 0.12,
    metalness: 0.2,
  });
}
