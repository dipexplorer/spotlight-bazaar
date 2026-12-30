"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import {
  MOONLIGHT_DIRECTION,
  applySceneAtmosphereLights,
  getProceduralEnvMap,
  pbrStonePaver,
} from "@/components/map3d/pbrMaterials";
import {
  Compass,
  Eye,
  Layers,
  Maximize2,
  Moon,
  RotateCcw,
  Sun,
  Video,
} from "lucide-react";
import {
  BannerStyle,
  CategoryId,
  DrivewayVehicle,
  FacadeTheme,
  GardenStyle,
  LightingStyle,
  WallAccent,
} from "@/types";
import { createCategoryPlotMesh } from "@/components/map/osm3dBuildings";

interface PlotLive3DViewerProps {
  categoryId: CategoryId;
  plotLevel: 1 | 2 | 3;
  facadeTheme: FacadeTheme;
  accentColor: string;
  signText?: string;
  gardenStyle?: GardenStyle;
  drivewayVehicle?: DrivewayVehicle;
  lightingStyle?: LightingStyle;
  bannerStyle?: BannerStyle;
  wallAccent?: WallAccent;
  businessName: string;
  className?: string;
}

export function PlotLive3DViewer({
  categoryId,
  plotLevel,
  facadeTheme,
  accentColor,
  signText,
  gardenStyle = "none",
  drivewayVehicle = "none",
  lightingStyle = "neon",
  bannerStyle = "none",
  wallAccent = "standard",
  businessName,
  className = "",
}: PlotLive3DViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Three.js instances ref
  const threeRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    keyLight: THREE.DirectionalLight;
    fillLight: THREE.DirectionalLight;
    ambientLight: THREE.AmbientLight;
    hemiLight: THREE.HemisphereLight;
    nightBackdrop: THREE.Group;
    composer: EffectComposer;
    bloomPass: UnrealBloomPass;
    dayEnvTexture: THREE.Texture;
    buildingGroup: THREE.Group | null;
    animId: number | null;
  } | null>(null);

  const [isNightMode, setIsNightMode] = useState(false);
  const [isAutoRotate, setIsAutoRotate] = useState(true);
  const [activePreset, setActivePreset] = useState<"hero" | "front" | "top">("hero");
  const [webGlReady, setWebGlReady] = useState(false);

  // Initialize Three.js scene once
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const width = container.clientWidth || 400;
    const height = container.clientHeight || 360;

    // 1. Scene
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(isNightMode ? 0x05070e : 0x0d1117);

    // 2. Camera (focused on 22m x 18m building)
    const camera = new THREE.PerspectiveCamera(38, width / height, 0.5, 300);
    camera.position.set(22, 15, 26);

    // 3. WebGL Renderer with ACES Filmic Tone Mapping & Studio PMREM IBL
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, width < 768 ? 1.5 : 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const dayEnvTexture = pmremGenerator.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();
    pmremGenerator.dispose();
    scene.environment = isNightMode ? getProceduralEnvMap(true) : dayEnvTexture;

    // 4. OrbitControls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.maxPolarAngle = Math.PI / 2 - 0.04; // Don't go below ground
    controls.minDistance = 12;
    controls.maxDistance = 55;
    controls.target.set(0, 4.5, 0);
    controls.autoRotate = true;
    controls.autoRotateSpeed = 1.0;

    // 5. Studio Lighting + Hemisphere Bounce
    const ambientLight = new THREE.AmbientLight(0xdbeafe, 1.1);
    scene.add(ambientLight);

    const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x334155, 0.72);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 2.8);
    keyLight.position.set(30, 45, 25);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.near = 10;
    keyLight.shadow.camera.far = 120;
    keyLight.shadow.camera.left = -25;
    keyLight.shadow.camera.right = 25;
    keyLight.shadow.camera.top = 25;
    keyLight.shadow.camera.bottom = -25;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x38bdf8, 1.05);
    fillLight.position.set(-25, 20, -20);
    scene.add(fillLight);

    // 6. Ground Apron & Textured Architectural Plot Curb
    const groundGeo = new THREE.BoxGeometry(32, 0.8, 28);
    const groundMat = pbrStonePaver(0x1e2530, 6, 5, 0.14);
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.position.y = -0.4;
    groundMesh.receiveShadow = true;
    scene.add(groundMesh);

    // Entrance curb line
    const curbGeo = new THREE.BoxGeometry(32, 0.15, 0.4);
    const curbMat = pbrStonePaver(0x52525b, 8, 1, 0.1);
    const curbMesh = new THREE.Mesh(curbGeo, curbMat);
    curbMesh.position.set(0, 0.08, 13.8);
    scene.add(curbMesh);

    // 7. Moonlit Night Sky Backdrop (Full Moon + Blue Lunar Corona + Starfield)
    const nightBackdrop = new THREE.Group();
    nightBackdrop.visible = isNightMode;
    const moonDiscGeo = new THREE.SphereGeometry(2.6, 20, 20);
    const moonDiscMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });
    const moonDisc = new THREE.Mesh(moonDiscGeo, moonDiscMat);
    const moonWorldPos = MOONLIGHT_DIRECTION.clone().multiplyScalar(82);
    moonDisc.position.copy(moonWorldPos);
    nightBackdrop.add(moonDisc);

    const moonHaloGeo = new THREE.SphereGeometry(4.4, 18, 18);
    const moonHaloMat = new THREE.MeshBasicMaterial({
      color: 0x3b82f6,
      transparent: true,
      opacity: 0.28,
      side: THREE.BackSide,
    });
    const moonHalo = new THREE.Mesh(moonHaloGeo, moonHaloMat);
    moonHalo.position.copy(moonWorldPos);
    nightBackdrop.add(moonHalo);

    const starCount = 260;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const th = (i * 2.399963) % (Math.PI * 2);
      const phi = 0.2 + ((i * 37) % 100) * 0.011;
      const rad = 95;
      starPositions[i * 3] = rad * Math.sin(phi) * Math.cos(th);
      starPositions[i * 3 + 1] = Math.max(8, rad * Math.cos(phi));
      starPositions[i * 3 + 2] = rad * Math.sin(phi) * Math.sin(th);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
    const starMat = new THREE.PointsMaterial({ color: 0xbfdbfe, size: 0.55, transparent: true, opacity: 0.85 });
    nightBackdrop.add(new THREE.Points(starGeo, starMat));
    scene.add(nightBackdrop);

    // 8. Selective HDR Bloom Post-Processing (UnrealBloomPass + OutputPass)
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      isNightMode ? 0.65 : 0.22,
      0.42,
      0.85
    );
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());

    // Animation Loop
    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      controls.update();
      composer.render();
    };
    animate();

    threeRef.current = {
      scene,
      camera,
      renderer,
      controls,
      keyLight,
      fillLight,
      ambientLight,
      hemiLight,
      nightBackdrop,
      composer,
      bloomPass,
      dayEnvTexture,
      buildingGroup: null,
      animId,
    };

    setWebGlReady(true);

    // Resize observer
    const ro = new ResizeObserver(() => {
      if (!container || !threeRef.current) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      threeRef.current.camera.aspect = w / h;
      threeRef.current.camera.updateProjectionMatrix();
      threeRef.current.renderer.setSize(w, h);
      threeRef.current.composer.setSize(w, h);
    });
    ro.observe(container);

    return () => {
      ro.disconnect();
      cancelAnimationFrame(animId);
      controls.dispose();
      dayEnvTexture.dispose();
      composer.dispose();
      renderer.dispose();
      groundGeo.dispose();
      groundMat.dispose();
      curbGeo.dispose();
      curbMat.dispose();
      moonDiscGeo.dispose();
      moonDiscMat.dispose();
      moonHaloGeo.dispose();
      moonHaloMat.dispose();
      starGeo.dispose();
      starMat.dispose();
      threeRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update 3D Building Geometry whenever Category, Level, Theme, or Accent changes
  useEffect(() => {
    const inst = threeRef.current;
    if (!inst) return;

    // Remove previous building group
    if (inst.buildingGroup) {
      inst.scene.remove(inst.buildingGroup);
      inst.buildingGroup.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) {
            m.material.forEach((mat) => mat.dispose());
          } else {
            m.material?.dispose();
          }
        }
      });
      inst.buildingGroup = null;
    }

    // Build fresh procedural 3D category building with level upgrades and custom styles
    const newGroup = createCategoryPlotMesh(categoryId, {
      plotLevel,
      facadeTheme,
      accentColor,
      gardenStyle,
      drivewayVehicle,
      lightingStyle,
      bannerStyle,
      wallAccent,
    });

    newGroup.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });

    inst.scene.add(newGroup);
    inst.buildingGroup = newGroup;
  }, [
    categoryId,
    plotLevel,
    facadeTheme,
    accentColor,
    gardenStyle,
    drivewayVehicle,
    lightingStyle,
    bannerStyle,
    wallAccent,
  ]);

  // Day / Night lighting toggle effect
  useEffect(() => {
    const inst = threeRef.current;
    if (!inst) return;

    if (isNightMode) {
      inst.scene.background = new THREE.Color(0x040d21);
      inst.scene.environment = getProceduralEnvMap(true);
      inst.nightBackdrop.visible = true;
      inst.bloomPass.strength = 0.65;
      inst.bloomPass.threshold = 0.78;
      applySceneAtmosphereLights({
        sun: inst.keyLight,
        amb: inst.ambientLight,
        hemi: inst.hemiLight,
      }, true);
      inst.fillLight.color.setHex(0x2563eb);
      inst.fillLight.intensity = 0.72;
    } else {
      inst.scene.background = new THREE.Color(0x0d1117);
      inst.scene.environment = inst.dayEnvTexture;
      inst.nightBackdrop.visible = false;
      inst.bloomPass.strength = 0.22;
      inst.bloomPass.threshold = 0.88;
      applySceneAtmosphereLights({
        sun: inst.keyLight,
        amb: inst.ambientLight,
        hemi: inst.hemiLight,
      }, false);
      inst.keyLight.position.set(30, 45, 25);
      inst.keyLight.intensity = 2.8;
      inst.ambientLight.intensity = 1.1;
      inst.hemiLight.intensity = 0.72;
      inst.fillLight.color.setHex(0x38bdf8);
      inst.fillLight.intensity = 1.05;
    }
  }, [isNightMode]);

  // Auto-turntable spin toggle
  useEffect(() => {
    if (threeRef.current) {
      threeRef.current.controls.autoRotate = isAutoRotate;
    }
  }, [isAutoRotate]);

  // Camera POV Preset handler
  const handleSelectPreset = (preset: "hero" | "front" | "top") => {
    const inst = threeRef.current;
    if (!inst) return;
    setActivePreset(preset);

    if (preset === "hero") {
      inst.camera.position.set(22, 15, 26);
      inst.controls.target.set(0, 4.5, 0);
    } else if (preset === "front") {
      inst.camera.position.set(0, 7, 32);
      inst.controls.target.set(0, 4.5, 0);
    } else if (preset === "top") {
      inst.camera.position.set(24, 28, 24);
      inst.controls.target.set(0, 3, 0);
    }
    inst.controls.update();
  };

  const handleReset = () => {
    handleSelectPreset("hero");
    setIsAutoRotate(true);
  };

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-[360px] sm:h-[440px] rounded-2xl overflow-hidden border border-neutral-800 bg-[#0d1117] shadow-2xl select-none ${className}`}
    >
      <canvas
        ref={canvasRef}
        className="w-full h-full cursor-grab active:cursor-grabbing block"
        aria-label="Interactive 3D building plot preview"
      />

      {/* Top Left: Camera Angle Presets */}
      <div className="absolute top-3 left-3 z-10 flex items-center rounded-xl overflow-hidden border border-neutral-800/90 bg-[#09090b]/90 backdrop-blur-md p-0.5 shadow-lg">
        <button
          type="button"
          onClick={() => handleSelectPreset("hero")}
          title="3/4 Street View"
          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
            activePreset === "hero"
              ? "bg-amber-500 text-amber-950 shadow-sm"
              : "text-neutral-400 hover:text-white"
          }`}
        >
          Street
        </button>
        <button
          type="button"
          onClick={() => handleSelectPreset("front")}
          title="Front Elevation"
          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
            activePreset === "front"
              ? "bg-amber-500 text-amber-950 shadow-sm"
              : "text-neutral-400 hover:text-white"
          }`}
        >
          Front
        </button>
        <button
          type="button"
          onClick={() => handleSelectPreset("top")}
          title="Top Isometric"
          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
            activePreset === "top"
              ? "bg-amber-500 text-amber-950 shadow-sm"
              : "text-neutral-400 hover:text-white"
          }`}
        >
          Top 45°
        </button>
      </div>

      {/* Top Right: Studio & Turntable Controls */}
      <div className="absolute top-3 right-3 z-10 flex items-center gap-1.5">
        {/* Day / Night Studio Lighting */}
        <button
          type="button"
          onClick={() => setIsNightMode((prev) => !prev)}
          title={isNightMode ? "Switch to Daytime Sun" : "Switch to Midnight Neon"}
          className={`p-2 rounded-xl border backdrop-blur-md transition-all shadow-md ${
            isNightMode
              ? "bg-sky-500/15 border-sky-500/40 text-sky-400"
              : "bg-[#09090b]/90 border-neutral-800 text-neutral-300 hover:text-white"
          }`}
        >
          {isNightMode ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
        </button>

        {/* 360° Auto-Turntable */}
        <button
          type="button"
          onClick={() => setIsAutoRotate((prev) => !prev)}
          title={isAutoRotate ? "Pause 360° Rotation" : "Auto-Rotate 360°"}
          className={`p-2 rounded-xl border backdrop-blur-md transition-all shadow-md ${
            isAutoRotate
              ? "bg-amber-500/15 border-amber-500/40 text-amber-400"
              : "bg-[#09090b]/90 border-neutral-800 text-neutral-400 hover:text-white"
          }`}
        >
          <Compass className={`w-3.5 h-3.5 ${isAutoRotate ? "animate-spin" : ""}`} />
        </button>

        {/* Reset Camera */}
        <button
          type="button"
          onClick={handleReset}
          title="Reset Camera Angle"
          className="p-2 rounded-xl bg-[#09090b]/90 border border-neutral-800 text-neutral-400 hover:text-white backdrop-blur-md transition-colors shadow-md"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Bottom Center: Interactive 3D Gesture Hint */}
      <div className="absolute bottom-3 inset-x-0 z-10 pointer-events-none flex items-center justify-center">
        <span className="px-3 py-1 rounded-full bg-[#09090b]/85 border border-neutral-800/90 backdrop-blur-md text-[10px] font-medium text-neutral-300 flex items-center gap-1.5 shadow-lg">
          <Eye className="w-3 h-3 text-amber-400" />
          <span>Drag to orbit 360° · Scroll to zoom</span>
        </span>
      </div>

      {/* Bottom Left: Live Level & Construction Badge */}
      <div className="absolute bottom-3 left-3 z-10 pointer-events-none hidden sm:flex items-center gap-2">
        <span className="px-2.5 py-1 rounded-lg bg-[#09090b]/90 border border-neutral-800/90 backdrop-blur-md text-[11px] font-medium text-neutral-200">
          <strong className="text-amber-400">Level {plotLevel}</strong> Architecture
        </span>
      </div>
    </div>
  );
}

