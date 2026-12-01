import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ChevronDown, ChevronUp, Eye, Layers, RotateCcw } from 'lucide-react';

interface HeroScene3DProps {
  onSelectCategory?: (category: string) => void;
}

const CAMERA_PRESETS = {
  overview: { pos: new THREE.Vector3(5.8, 3.8, 6.4), target: new THREE.Vector3(0, 0.3, 0) },
  hub: { pos: new THREE.Vector3(2.8, 2.2, 3.2), target: new THREE.Vector3(0, 0.5, 0) },
  orbit: { pos: new THREE.Vector3(-5.2, 4.6, 5.2), target: new THREE.Vector3(0, 0.2, 0) },
} as const;

type PresetKey = keyof typeof CAMERA_PRESETS;

export const HeroScene3D: React.FC<HeroScene3DProps> = ({ onSelectCategory }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [preset, setPreset] = useState<PresetKey>('overview');
  const [exploded, setExploded] = useState(false);
  const [dockOpen, setDockOpen] = useState(true);
  const [activeNodeLabel, setActiveNodeLabel] = useState('Community Resource Hub');
  const [webglFailed, setWebglFailed] = useState(false);

  const presetRef = useRef<PresetKey>('overview');
  const explodedRef = useRef(false);
  const onSelectCategoryRef = useRef(onSelectCategory);
  onSelectCategoryRef.current = onSelectCategory;

  const triggerPresetRef = useRef<((p: PresetKey) => void) | null>(null);
  const triggerExplodeRef = useRef<((val: boolean) => void) | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    container.innerHTML = '';
    container.appendChild(canvas);

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 480;
    renderer.setSize(width, height, false);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x090f1e, 0.035);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    scene.environment = pmrem.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.copy(CAMERA_PRESETS.overview.pos);

    const controls = new OrbitControls(camera, canvas);
    controls.enablePan = false;
    controls.minDistance = 3.2;
    controls.maxDistance = 12;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.minPolarAngle = 0.25;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.target.copy(CAMERA_PRESETS.overview.target);

    // 3-point warm/cool studio lighting rig
    const hemi = new THREE.HemisphereLight(0x8be9fd, 0x1e1b4b, 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff5e6, 2.1);
    keyLight.position.set(5.5, 8.5, 4.5);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -5;
      keyLight.shadow.camera.right = 5;
      keyLight.shadow.camera.top = 5;
      keyLight.shadow.camera.bottom = -5;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.4);
    rimLight.position.set(-5, 4, -6);
    scene.add(rimLight);

    // Procedural brushed metal / grid canvas texture for base platform
    const texCanvas = document.createElement('canvas');
    texCanvas.width = 512;
    texCanvas.height = 512;
    const ctx = texCanvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, 512, 512);
      ctx.strokeStyle = 'rgba(124, 58, 237, 0.28)';
      ctx.lineWidth = 1;
      for (let i = 0; i <= 512; i += 32) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i, 512);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, i);
        ctx.lineTo(512, i);
        ctx.stroke();
      }
    }
    const gridTex = new THREE.CanvasTexture(texCanvas);
    gridTex.colorSpace = THREE.SRGBColorSpace;
    gridTex.wrapS = THREE.RepeatWrapping;
    gridTex.wrapT = THREE.RepeatWrapping;
    gridTex.anisotropy = renderer.capabilities.getMaxAnisotropy();

    // Shared PBR materials
    const darkMetalMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.35,
      metalness: 0.85,
    });
    const brushedSilverMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.22,
      metalness: 0.92,
    });
    const violetCrystalMat = new THREE.MeshPhysicalMaterial({
      color: 0x7c3aed,
      roughness: 0.12,
      metalness: 0.1,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      transmission: isSoftwareGl ? 0 : 0.72,
      transparent: isSoftwareGl,
      opacity: isSoftwareGl ? 0.78 : 1,
      ior: 1.55,
      thickness: 1.2,
    });
    const cyanAccentMat = new THREE.MeshStandardMaterial({
      color: 0x06b6d4,
      emissive: 0x0891b2,
      emissiveIntensity: 0.45,
      roughness: 0.25,
      metalness: 0.65,
    });
    const matteSlateMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: gridTex,
      roughness: 0.78,
      metalness: 0.15,
    });

    // Contact shadow disc
    const shadowDisc = new THREE.Mesh(
      new THREE.CircleGeometry(3.2, 48),
      new THREE.MeshBasicMaterial({
        color: 0x020617,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      })
    );
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = -0.82;
    scene.add(shadowDisc);

    // 1. Central Composite Hub (6 distinct parts)
    const hubGroup = new THREE.Group();
    const basePlinth = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.6, 0.22, 6), matteSlateMat);
    basePlinth.position.y = -0.7;
    basePlinth.receiveShadow = true;
    hubGroup.add(basePlinth);

    const upperPlinth = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.2, 0.14, 6), darkMetalMat);
    upperPlinth.position.y = -0.5;
    hubGroup.add(upperPlinth);

    const corePedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.62, 0.42, 24), brushedSilverMat);
    corePedestal.position.y = -0.22;
    hubGroup.add(corePedestal);

    const crystalCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.62, 0), violetCrystalMat);
    crystalCore.position.y = 0.55;
    crystalCore.castShadow = !isSoftwareGl;
    hubGroup.add(crystalCore);

    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.032, 16, 64), cyanAccentMat);
    innerRing.rotation.x = Math.PI / 2 - 0.18;
    innerRing.position.y = 0.55;
    hubGroup.add(innerRing);

    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(1.78, 0.025, 16, 72), brushedSilverMat);
    outerRing.rotation.x = Math.PI / 2 + 0.22;
    outerRing.position.y = 0.55;
    hubGroup.add(outerRing);

    scene.add(hubGroup);

    // 2. Four Composite Floating Resource Modules (each 4-5 distinct PBR parts)
    const interactables: THREE.Object3D[] = [];
    const nodeAnchors: {
      group: THREE.Group;
      basePos: THREE.Vector3;
      explodeOffset: THREE.Vector3;
      phase: number;
      category: string;
      label: string;
    }[] = [];

    // Module A: Mirrorless Camera Assembly
    const camGroup = new THREE.Group();
    const camBody = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.46, 0.34), darkMetalMat);
    const camTopPlate = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.08, 0.32), brushedSilverMat);
    camTopPlate.position.y = 0.25;
    const camLensBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.26, 24), darkMetalMat);
    camLensBarrel.rotation.x = Math.PI / 2;
    camLensBarrel.position.set(0.04, 0, 0.26);
    const camGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.04, 24), cyanAccentMat);
    camGlass.rotation.x = Math.PI / 2;
    camGlass.position.set(0.04, 0, 0.39);
    const camDial = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.07, 16), brushedSilverMat);
    camDial.position.set(-0.22, 0.31, 0);
    camGroup.add(camBody, camTopPlate, camLensBarrel, camGlass, camDial);
    camGroup.userData = { category: 'Cameras', label: 'Cameras & Optics' };

    // Module B: Textbooks & Study Stack
    const bookGroup = new THREE.Group();
    const book1 = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.14, 0.54), new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.65, metalness: 0.1 }));
    const book2 = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.12, 0.5), new THREE.MeshStandardMaterial({ color: 0x6d28d9, roughness: 0.65, metalness: 0.1 }));
    book2.position.set(0.03, 0.14, -0.02);
    book2.rotation.y = 0.16;
    const bookSpine = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.1, 0.48), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.85, metalness: 0.05 }));
    bookSpine.position.set(-0.02, 0.26, 0.02);
    const calcFrame = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.05, 0.48), darkMetalMat);
    calcFrame.position.set(0.1, 0.35, 0.02);
    calcFrame.rotation.y = -0.25;
    bookGroup.add(book1, book2, bookSpine, calcFrame);
    bookGroup.userData = { category: 'Study Materials', label: 'Books & Calculators' };

    // Module C: Precision Tool / Caliper Drone
    const toolGroup = new THREE.Group();
    const drillBody = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.62, 16), new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.45, metalness: 0.25 }));
    drillBody.rotation.z = Math.PI / 2;
    const drillGrip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.44, 0.14), darkMetalMat);
    drillGrip.position.set(-0.08, -0.24, 0);
    drillGrip.rotation.z = -0.18;
    const drillBattery = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.22), darkMetalMat);
    drillBattery.position.set(-0.14, -0.45, 0);
    const chuck = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.18, 16), brushedSilverMat);
    chuck.rotation.z = Math.PI / 2;
    chuck.position.set(0.38, 0, 0);
    const bit = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.24, 12), brushedSilverMat);
    bit.rotation.z = Math.PI / 2;
    bit.position.set(0.56, 0, 0);
    toolGroup.add(drillBody, drillGrip, drillBattery, chuck, bit);
    toolGroup.userData = { category: 'Tools', label: 'Tools & Makerspace' };

    // Module D: Studio Audio Monitor
    const audioGroup = new THREE.Group();
    const cab = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.68, 0.44), darkMetalMat);
    const wooferRing = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.025, 12, 24), brushedSilverMat);
    wooferRing.position.set(0, -0.1, 0.22);
    const wooferCone = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.06, 0.06, 24), new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.7, metalness: 0.2 }));
    wooferCone.rotation.x = Math.PI / 2;
    wooferCone.position.set(0, -0.1, 0.2);
    const tweeter = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.04, 20), cyanAccentMat);
    tweeter.rotation.x = Math.PI / 2;
    tweeter.position.set(0, 0.18, 0.22);
    audioGroup.add(cab, wooferRing, wooferCone, tweeter);
    audioGroup.userData = { category: 'Musical Instruments', label: 'Audio & Instruments' };

    const moduleDefs = [
      { group: camGroup, basePos: new THREE.Vector3(-2.3, 0.9, 1.3), explodeOffset: new THREE.Vector3(-0.9, 0.45, 0.5), phase: 0, category: 'Cameras', label: 'Cameras & Optics' },
      { group: bookGroup, basePos: new THREE.Vector3(2.3, 0.75, 1.2), explodeOffset: new THREE.Vector3(0.9, 0.35, 0.45), phase: 1.5, category: 'Study Materials', label: 'Books & Calculators' },
      { group: toolGroup, basePos: new THREE.Vector3(2.0, 1.15, -1.7), explodeOffset: new THREE.Vector3(0.8, 0.5, -0.6), phase: 3.1, category: 'Tools', label: 'Tools & Makerspace' },
      { group: audioGroup, basePos: new THREE.Vector3(-2.0, 1.05, -1.6), explodeOffset: new THREE.Vector3(-0.8, 0.4, -0.6), phase: 4.7, category: 'Musical Instruments', label: 'Audio & Instruments' },
    ];

    for (const def of moduleDefs) {
      def.group.position.copy(def.basePos);
      scene.add(def.group);
      nodeAnchors.push(def);
      interactables.push(def.group);

      // Connecting arc tube from hub to node
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(0, 0.55, 0),
        new THREE.Vector3(def.basePos.x * 0.5, def.basePos.y + 0.35, def.basePos.z * 0.5),
        def.basePos.clone()
      );
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 20, 0.014, 8, false),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.35 })
      );
      scene.add(tube);
    }

    // Instanced subtle background community particles (40 nodes)
    const particleCount = 40;
    const pGeo = new THREE.OctahedronGeometry(0.045, 0);
    const pMat = new THREE.MeshBasicMaterial({ color: 0xa78bfa, transparent: true, opacity: 0.55 });
    const particles = new THREE.InstancedMesh(pGeo, pMat, particleCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < particleCount; i++) {
      const angle = (i / particleCount) * Math.PI * 2;
      const radius = 3.2 + (i % 4) * 0.65;
      dummy.position.set(
        Math.cos(angle) * radius,
        ((i % 5) - 2) * 0.55 + 0.5,
        Math.sin(angle) * radius
      );
      const s = 0.7 + (i % 3) * 0.25;
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      particles.setMatrixAt(i, dummy.matrix);
    }
    particles.computeBoundingSphere();
    scene.add(particles);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Reusable scratch vectors (zero GC in loop)
    const _targetCamPos = new THREE.Vector3();
    const _targetLook = new THREE.Vector3();
    const _desiredNodePos = new THREE.Vector3();
    let transitioningCamera = false;

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();

    const onPointerClick = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(interactables, true);
      if (hits.length > 0) {
        let obj: THREE.Object3D | null = hits[0].object;
        while (obj && !obj.userData?.category) {
          obj = obj.parent;
        }
        if (obj?.userData?.category) {
          setActiveNodeLabel(obj.userData.label);
          onSelectCategoryRef.current?.(obj.userData.category);
        }
      }
    };
    canvas.addEventListener('click', onPointerClick);

    const onControlStart = () => {
      transitioningCamera = false;
    };
    controls.addEventListener('start', onControlStart);

    triggerPresetRef.current = (nextPreset: PresetKey) => {
      presetRef.current = nextPreset;
      transitioningCamera = true;
      requestRender();
    };

    triggerExplodeRef.current = (nextExplode: boolean) => {
      explodedRef.current = nextExplode;
      requestRender();
    };

    let frameId = 0;
    let disposed = false;
    let renderBusy = false;
    let renderDirty = false;
    const startMs = performance.now();
    let lastMs = startMs;
    const stepTime = () => {
      const now = performance.now();
      const delta = Math.min((now - lastMs) / 1000, 0.1);
      lastMs = now;
      const elapsed = (now - startMs) / 1000;
      return { delta, elapsed };
    };

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function updateScene(delta: number, elapsed: number) {
      const explodeFactor = explodedRef.current ? 1 : 0;
      const dampLambda = 6;

      crystalCore.rotation.y += delta * 0.45;
      crystalCore.position.y = 0.55 + Math.sin(elapsed * 1.4) * 0.06;
      innerRing.rotation.z += delta * 0.35;
      outerRing.rotation.z -= delta * 0.22;

      for (const anchor of nodeAnchors) {
        _desiredNodePos
          .copy(anchor.basePos)
          .addScaledVector(anchor.explodeOffset, explodeFactor);
        _desiredNodePos.y += Math.sin(elapsed * 1.2 + anchor.phase) * 0.08;
        anchor.group.position.x = THREE.MathUtils.damp(
          anchor.group.position.x,
          _desiredNodePos.x,
          dampLambda,
          delta
        );
        anchor.group.position.y = THREE.MathUtils.damp(
          anchor.group.position.y,
          _desiredNodePos.y,
          dampLambda,
          delta
        );
        anchor.group.position.z = THREE.MathUtils.damp(
          anchor.group.position.z,
          _desiredNodePos.z,
          dampLambda,
          delta
        );
        anchor.group.rotation.y = Math.sin(elapsed * 0.5 + anchor.phase) * 0.35;
      }

      if (transitioningCamera) {
        const target = CAMERA_PRESETS[presetRef.current];
        _targetCamPos.copy(target.pos);
        _targetLook.copy(target.target);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetCamPos.x, 5, delta);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetCamPos.y, 5, delta);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetCamPos.z, 5, delta);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetLook.x, 5, delta);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetLook.y, 5, delta);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetLook.z, 5, delta);
        if (camera.position.distanceTo(_targetCamPos) < 0.04) {
          transitioningCamera = false;
        }
      }

      controls.update();
    }

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const { delta, elapsed } = stepTime();
        updateScene(delta, elapsed);
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty || transitioningCamera) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    function tick() {
      if (disposed) return;
      const { delta, elapsed } = stepTime();
      updateScene(delta, elapsed);
      renderer.render(scene, camera);
      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    controls.addEventListener('change', () => {
      if (prefersReducedMotion || isSoftwareGl) requestRender();
    });

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 640;
      const h = container.clientHeight || 480;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      requestRender();
    };
    window.addEventListener('resize', onResize);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);

    if (prefersReducedMotion) {
      requestRender();
    } else if (isSoftwareGl) {
      // On-demand render plus gentle transition responsiveness on SwiftShader so browser tests remain fast
      requestRender();
    } else {
      tick();
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      canvas.removeEventListener('click', onPointerClick);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      gridTex.dispose();
      renderer.dispose();
    };
  }, []);

  const handlePreset = (p: PresetKey) => {
    setPreset(p);
    triggerPresetRef.current?.(p);
  };

  const handleExplode = () => {
    const next = !exploded;
    setExploded(next);
    triggerExplodeRef.current?.(next);
  };

  if (webglFailed) {
    return (
      <div className="relative w-full h-[420px] lg:h-[520px] rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-900 flex items-center justify-center p-8 text-center">
        <div>
          <Layers className="w-10 h-10 text-cyan-400 mx-auto mb-3" />
          <p className="text-sm font-medium text-white">Interactive Resource Constellation</p>
          <p className="text-xs text-slate-400 mt-1">WebGL is unavailable on this browser; marketplace features remain fully active.</p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="relative w-full h-[420px] lg:h-[520px] rounded-2xl border border-slate-200 dark:border-white/10 bg-[#090F1E] overflow-hidden"
      data-testid="hero-3d-viewport"
    >
      {/* Isolated WebGL mount container */}
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Minimal top-left label (solid rgba, no backdrop-filter over WebGL) */}
      <div className="absolute top-3 left-3 z-10 pointer-events-none px-3 py-1.5 rounded-lg bg-[#090F1E]/90 border border-white/10">
        <p className="text-xs font-medium text-slate-200">{activeNodeLabel}</p>
        <p className="text-[11px] text-slate-400">Drag to orbit · Click any 3D object to filter</p>
      </div>

      {/* Collapsible Bottom Dock (solid rgba, zero viewport occlusion) */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center max-w-[94%]">
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="mb-1.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#0F172A]/95 border border-white/15 text-[11px] font-medium text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          aria-expanded={dockOpen}
        >
          {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          {dockOpen ? 'Hide 3D Controls' : 'Show 3D Controls'}
        </button>

        {dockOpen && (
          <div className="flex flex-wrap sm:flex-nowrap items-center justify-center gap-1 px-2 py-1.5 rounded-xl bg-[#0F172A]/95 border border-white/15 shadow-lg">
            <button
              type="button"
              onClick={() => handlePreset('overview')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                preset === 'overview'
                  ? 'bg-violet-600 text-white'
                  : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              <Eye className="w-3.5 h-3.5 inline mr-1" aria-hidden="true" />
              Overview
            </button>
            <button
              type="button"
              onClick={() => handlePreset('hub')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                preset === 'hub'
                  ? 'bg-violet-600 text-white'
                  : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              Core Hub
            </button>
            <button
              type="button"
              onClick={() => handlePreset('orbit')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                preset === 'orbit'
                  ? 'bg-violet-600 text-white'
                  : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              Angle B
            </button>
            <span className="hidden sm:inline-block w-px h-4 bg-white/15 mx-0.5 shrink-0" aria-hidden="true" />
            <button
              type="button"
              onClick={handleExplode}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                exploded
                  ? 'bg-cyan-600 text-white'
                  : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5 inline mr-1" aria-hidden="true" />
              {exploded ? 'Assemble' : 'Expand Nodes'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
