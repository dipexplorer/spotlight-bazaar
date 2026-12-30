import * as THREE from "three";
import { BusinessStorefront } from "@/types";

/**
 * Creates high-resolution procedural road texture with road markings
 */
export function createRoadTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;

  // Dark asphalt base
  ctx.fillStyle = "#14171f";
  ctx.fillRect(0, 0, 512, 512);

  // Subtle asphalt grain
  for (let i = 0; i < 4000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const alpha = Math.random() * 0.08;
    ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
    ctx.fillRect(x, y, 1.5, 1.5);
  }

  // Worn tire tracks & darker tar seal patches
  for (const tx of [145, 367]) {
    const trackGrad = ctx.createLinearGradient(tx - 44, 0, tx + 44, 0);
    trackGrad.addColorStop(0, "rgba(0,0,0,0)");
    trackGrad.addColorStop(0.5, "rgba(6,8,12,0.28)");
    trackGrad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = trackGrad;
    ctx.fillRect(tx - 44, 0, 88, 512);
  }

  ctx.fillStyle = "rgba(8, 10, 14, 0.42)";
  ctx.fillRect(72, 110, 96, 68);
  ctx.fillRect(320, 310, 112, 74);

  // Branching alligator & longitudinal asphalt cracks
  const drawCrack = (sx: number, sy: number, ex: number, ey: number, segs: number, width: number) => {
    const pts: Array<[number, number]> = [[sx, sy]];
    for (let i = 1; i < segs; i++) {
      const t = i / segs;
      pts.push([
        sx + (ex - sx) * t + (Math.random() - 0.5) * 18,
        sy + (ey - sy) * t + (Math.random() - 0.5) * 14,
      ]);
    }
    pts.push([ex, ey]);

    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(4, 6, 10, 0.85)";
    ctx.lineWidth = width;
    ctx.beginPath();
    pts.forEach(([px, py], idx) => (idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.stroke();

    ctx.strokeStyle = "rgba(180, 190, 205, 0.16)";
    ctx.lineWidth = Math.max(0.8, width * 0.4);
    ctx.beginPath();
    pts.forEach(([px, py], idx) => (idx === 0 ? ctx.moveTo(px + 1, py + 1) : ctx.lineTo(px + 1, py + 1)));
    ctx.stroke();
  };

  drawCrack(88, 0, 118, 512, 14, 2.2);
  drawCrack(392, 0, 366, 512, 14, 2.0);
  drawCrack(110, 195, 224, 250, 7, 1.6);
  drawCrack(380, 345, 286, 408, 7, 1.5);
  drawCrack(48, 410, 165, 455, 6, 1.4);

  // Dashed center road lane line
  ctx.strokeStyle = "rgba(245, 158, 11, 0.75)"; // Warm Indian yellow road marking
  ctx.lineWidth = 10;
  ctx.setLineDash([36, 28]);
  ctx.beginPath();
  ctx.moveTo(256, 0);
  ctx.lineTo(256, 512);
  ctx.stroke();

  // White side curb lines
  ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
  ctx.lineWidth = 6;
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(24, 0);
  ctx.lineTo(24, 512);
  ctx.moveTo(488, 0);
  ctx.lineTo(488, 512);
  ctx.stroke();

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1, 4);
  return texture;
}

/**
 * Creates pedestrian sidewalk stone paver texture
 */
export function createSidewalkTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;

  // Base stone tone
  ctx.fillStyle = "#1a2130";
  ctx.fillRect(0, 0, 256, 256);

  // Paver tile grid
  ctx.strokeStyle = "#111722";
  ctx.lineWidth = 3;

  const tileSize = 64;
  for (let x = 0; x <= 256; x += tileSize) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }
  for (let y = 0; y <= 256; y += tileSize) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 8);
  return texture;
}

/**
 * Creates alternating black and white striped curb texture (Indian highway/city curbs)
 */
export function createStripedCurbTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;

  // Alternating black and white blocks (50% black, 50% white)
  ctx.fillStyle = "#1e293b"; // Dark slate / asphalt black
  ctx.fillRect(0, 0, 64, 128);
  ctx.fillStyle = "#f8fafc"; // Clean white concrete
  ctx.fillRect(64, 0, 64, 128);

  // Subtle concrete bevel shadow
  ctx.fillStyle = "rgba(0, 0, 0, 0.08)";
  ctx.fillRect(0, 0, 128, 6);
  ctx.fillRect(0, 122, 128, 6);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

/**
 * Generates an illuminated 3D neon shop signboard texture
 */
export function createNeonSignTexture(
  business: BusinessStorefront,
  isFeatured: boolean = false
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;

  ctx.clearRect(0, 0, 512, 128);

  // Signboard backing
  ctx.fillStyle = "#0c1017";
  ctx.beginPath();
  ctx.roundRect(10, 10, 492, 108, 16);
  ctx.fill();

  // Double-tube glowing neon border for crisp emissive bloom
  ctx.lineWidth = 6;
  ctx.strokeStyle = isFeatured ? "#fb7185" : "#38bdf8";
  ctx.shadowColor = isFeatured ? "#e11d48" : "#0284c7";
  ctx.shadowBlur = 18;
  ctx.stroke();

  ctx.lineWidth = 2;
  ctx.strokeStyle = "#ffffff";
  ctx.shadowBlur = 0;
  ctx.stroke();

  // Business Name
  ctx.font = "bold 34px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const displayName =
    business.name.length > 20 ? business.name.slice(0, 19) + "…" : business.name;
  ctx.fillText(displayName, 256, 48);

  // Starting Price / Rate Bar
  ctx.font = "600 20px 'JetBrains Mono', monospace";
  ctx.fillStyle = "#fbbf24"; // Warm Amber
  const priceText = business.starting_price || "Direct WhatsApp";
  ctx.fillText(priceText, 256, 88);

  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

/**
 * Creates window display texture using the business's portfolio photo
 */
export function createWindowDisplayTexture(imageUrl?: string): THREE.Texture {
  if (!imageUrl) {
    // Elegant illuminated dark showcase fallback
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext("2d")!;

    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, "#1e293b");
    grad.addColorStop(1, "#090d16");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    ctx.strokeStyle = "rgba(56, 189, 248, 0.3)";
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, 240, 240);

    return new THREE.CanvasTexture(canvas);
  }

  const loader = new THREE.TextureLoader();
  const texture = loader.load(imageUrl);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

