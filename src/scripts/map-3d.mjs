import {
  ACESFilmicToneMapping,
  AmbientLight,
  Box3,
  BufferGeometry,
  CatmullRomCurve3,
  CanvasTexture,
  Color,
  ConeGeometry,
  DepthTexture,
  DirectionalLight,
  Euler,
  FogExp2,
  Group,
  HemisphereLight,
  LoadingManager,
  MathUtils,
  Matrix4,
  Mesh,
  Line,
  LineBasicMaterial,
  MeshBasicMaterial,
  NearestFilter,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Raycaster,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  TubeGeometry,
  UnsignedShortType,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { PeakMaterialLibrary } from './map-3d-shaders.mjs';
import { LodChainController } from './map-3d-lod.mjs';
import { buildSurfaceGrid, findSurfacePath, prefetchGeometryBuffer, solveBiomeClimbRoute } from '../public/map-source.js';

const ROUTE_MODE_COLORS = { start: 0x22c55e, walk: 0x22c55e, climb: 0xfbbf24, steep: 0xf97316, gear: 0xef4444, aid: 0x38bdf8, drop: 0xa78bfa, summit: 0xf97316 };

// Per-biome sky gradients and fog matching PEAK's atmosphere
const BIOME_ATMOSPHERE = {
  Shore: { skyStops: ['#6ec9e8', '#a3e2f3', '#d7f4fa'], fog: 0xb7e9f5, fogDensity: 0.00013, ocean: true },
  Tropics: { skyStops: ['#66c2e2', '#9cddef', '#d2f0f7'], fog: 0xb4e7f2, fogDensity: 0.00014, ocean: true },
  Roots: { skyStops: ['#5ca7be', '#8bc5d6', '#c1e0e8'], fog: 0xa4d4e0, fogDensity: 0.00016, ocean: true },
  Alpine: { skyStops: ['#7ebce0', '#b7dff2', '#e4f3fa'], fog: 0xd4ebf7, fogDensity: 0.00018, ocean: false },
  Mesa: { skyStops: ['#70c5e6', '#aadff0', '#efe4ce'], fog: 0xe6dcc4, fogDensity: 0.00014, ocean: false },
  Swamp: { skyStops: ['#475f66', '#728d91', '#9eb4b4'], fog: 0x849ea0, fogDensity: 0.00019, ocean: false },
  Volcano: { skyStops: ['#3d232b', '#8d4834', '#e3a576'], fog: 0xd48e62, fogDensity: 0.00014, ocean: false },
  Nadir: { skyStops: null, sky: 0x000000, fog: null, fogDensity: 0, ocean: false },
};

function createSkyGradientTexture(stops) {
  const c = document.createElement('canvas');
  c.width = 2;
  c.height = 256;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, stops[0]);
  grad.addColorStop(0.55, stops[1]);
  grad.addColorStop(1.0, stops[2]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 2, 256);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

const FREE_CAM_PRESETS = {
  Shore: { pos: [-12.66, 22.0, -432.02], target: [-9.62, 26.0, -332.38] },
  Tropics: { pos: [-16.72, 304.0, 82.43], target: [-6.45, 294.04, 181.82] },
  Roots: { pos: [1.24, 336.0, 42.03], target: [6.53, 334.29, 141.82] },
  Alpine: { pos: [-2.75, 566.0, 595.24], target: [-1.96, 570.28, 694.88] },
  Mesa: { pos: [-9.0, 574.0, 576.67], target: [-11.19, 579.13, 676.16] },
  Swamp: { pos: [2.65, 860.0, 1262.74], target: [2.19, 852.86, 1362.73] },
  Volcano: { pos: [1.82, 882.0, 1255.62], target: [0.42, 849.37, 1351.46] },
  Nadir: { pos: [-0.55, 763.17, 103.07], target: [-2.69, 738.29, 199.9] },
};

// Centered front-facing island framing with gentle elevation so the summit sits cleanly below the HUD pill
const ORBIT_VIEW_DIR = new Vector3(-0.08, 0.25, -0.96).normalize();

function releaseScene(scene) {
  scene.traverse((node) => {
    node.geometry?.dispose?.();
    if (Array.isArray(node.material)) node.material.forEach((m) => m?.dispose?.());
    else node.material?.dispose?.();
    if (node.isInstancedMesh) node.dispose?.();
  });
}

function fetchGlbWithProgress(url, signal, onProgress, expectedBytes = 0, fallbackUrl = null) {
  return prefetchGeometryBuffer(url, { signal, onProgress, expectedBytes, fallbackUrl });
}

export function detectRecommendedQuality() {
  const gpuFallback = 'unknown';
  if (typeof document === 'undefined') return { recommended: '2d', reason: 'no-webgl', gpu: 'none' };
  const probe = document.createElement('canvas');
  const gl = probe.getContext('webgl2', { failIfMajorPerformanceCaveat: false })
    || probe.getContext('webgl', { failIfMajorPerformanceCaveat: false });
  if (!gl) return { recommended: '2d', reason: 'no-webgl', gpu: 'none' };
  let gpu = gpuFallback;
  const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
  if (debugInfo) gpu = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || gpuFallback;
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  const renderer = String(gpu).toLowerCase();
  if (/swiftshader|llvmpipe|software|microsoft basic render|mesa offscreen/i.test(renderer)) {
    return { recommended: '2d', reason: 'software-gpu', gpu };
  }
  const lowGpu = /intel.*hd graphics\s*(2000|2500|3000|4000|4200|4400|4600|5000|510|515|520|530|5500|6000)|intel.*uhd graphics\s*(600|605|610|620)|mali-4|mali-t|adreno.*(3\d\d|4\d\d)|powervr/i.test(renderer);
  const lowDevice = (navigator.deviceMemory && navigator.deviceMemory <= 4)
    || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4)
    || navigator.connection?.saveData
    || window.innerWidth < 768;
  if (lowGpu || lowDevice) return { recommended: 'lite', reason: 'low-end-or-mobile', gpu };
  return { recommended: 'hd', reason: 'desktop-gpu', gpu };
}

async function parseGlb(bytes, signal) {
  const header = new DataView(bytes);
  if (bytes.byteLength < 20 || header.getUint32(0, true) !== 0x46546c67
      || header.getUint32(8, true) !== bytes.byteLength || bytes.byteLength > 36_000_000) {
    throw new Error('Invalid GLB container');
  }
  const manager = new LoadingManager();
  await MeshoptDecoder.ready;
  signal?.throwIfAborted();
  const decoder = Object.create(MeshoptDecoder);
  decoder.decodeGltfBufferAsync = undefined;
  const loader = new GLTFLoader(manager).setMeshoptDecoder(decoder);
  const gltf = await loader.parseAsync(bytes, '');
  if (signal?.aborted) {
    releaseScene(gltf.scene);
    signal.throwIfAborted();
  }
  return gltf.scene;
}

function computeCraterCenter(scene, bounds) {
  if (Array.isArray(scene.userData?.craterCenter) && scene.userData.craterCenter.length === 3) {
    return new Vector3(...scene.userData.craterCenter);
  }
  const wallBox = new Box3();
  scene.traverse((node) => {
    if (node.userData?.volcanoWalls === true || /kiln|volcano_segment/i.test(node.name || '')) {
      wallBox.expandByObject(node);
    }
  });
  if (!wallBox.isEmpty()) return wallBox.getCenter(new Vector3());
  return bounds.getCenter(new Vector3());
}

export async function createPeakViewer(canvas, {
  geometryUrl,
  geometryBufferPromise = null,
  fallbackGeometryUrl = null,
  hdGeometryUrl = null,
  hdFallbackUrl = null,
  hdBytes = 0,
  onMaterialsReady = null,
  expectedBytes = 0,
  materialsJson,
  assetBase = '/api/map/',
  biomeType = 'Shore',
  points = [],
  routePoints = [],
  quality = 'hd',
  speedMultiplier = 1,
  onContextLost = null,
  signal,
  onStageProgress = null,
  onMaterialsProgress = null,
  onGeometryReady = null,
  onModeChange = null,
  onReady = null,
}) {
  const selectedQuality = quality === 'lite' ? 'lite' : 'hd';
  const isMobile = typeof window !== 'undefined' && (window.innerWidth < 768 || window.matchMedia?.('(pointer: coarse)').matches);
  let currentSpeedMultiplier = MathUtils.clamp(Number(speedMultiplier) || 1, 0.5, 5);
  const rendererOptions = selectedQuality === 'lite'
    ? { alpha: false, antialias: false, powerPreference: 'default' }
    : { alpha: false, antialias: true, powerPreference: 'high-performance' };
  const context = canvas.getContext('webgl2', rendererOptions)
    || canvas.getContext('webgl', rendererOptions);
  if (!context) throw new Error('WebGL unavailable');

  const renderer = new WebGLRenderer({
    canvas,
    context,
    antialias: selectedQuality === 'hd',
    alpha: false,
    powerPreference: selectedQuality === 'lite' ? 'default' : 'high-performance',
  });
  renderer.setPixelRatio(selectedQuality === 'lite' ? 1 : Math.min(1.5, window.devicePixelRatio || 1));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;

  const scene = new Scene();
  const atmo = BIOME_ATMOSPHERE[biomeType] || BIOME_ATMOSPHERE.Shore;
  const baseFogDensity = atmo.fogDensity;
  const skyTex = atmo.skyStops ? createSkyGradientTexture(atmo.skyStops) : null;
  scene.background = skyTex || new Color(atmo.sky ?? 0x000000);
  if (atmo.fog !== null) {
    scene.fog = new FogExp2(atmo.fog, atmo.fogDensity);
  }

  const ambientLight = new AmbientLight(
    new Color(0.99, 0.98, 0.96),
    biomeType === 'Volcano' ? 1.28 : biomeType === 'Alpine' ? 0.72 : 0.56,
  );
  const hemiLight = new HemisphereLight(
    biomeType === 'Volcano' ? 0xfff0dc : 0xe2f6ff,
    biomeType === 'Volcano' ? 0xb47354 : biomeType === 'Alpine' ? 0x9ec0d4 : 0x6b6254,
    biomeType === 'Volcano' ? 1.08 : biomeType === 'Alpine' ? 0.58 : 0.44,
  );
  const sunLight = new DirectionalLight(new Color(1.0, 0.952, 0.805), 3.6);
  sunLight.position.set(45, 240, -140);
  scene.add(ambientLight, hemiLight, sunLight);
  if (biomeType === 'Volcano') {
    const kilnFill = new DirectionalLight(new Color(1.0, 0.92, 0.82), 1.75);
    kilnFill.position.set(-140, 1650, 1500);
    const kilnBackFill = new DirectionalLight(new Color(1.0, 0.9, 0.8), 1.35);
    kilnBackFill.position.set(180, 1480, 2600);
    scene.add(kilnFill, kilnBackFill);
  }

  const camera = new PerspectiveCamera(50, Math.max(1, canvas.clientWidth) / Math.max(1, canvas.clientHeight), 0.4, 80000);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = false;
  controls.rotateSpeed = (isMobile ? 1.45 : 1) * currentSpeedMultiplier;
  controls.panSpeed = (isMobile ? 1.75 : 1) * currentSpeedMultiplier;
  controls.zoomSpeed = (isMobile ? 1.45 : 1) * currentSpeedMultiplier;
  controls.maxDistance = Infinity;
  controls.minDistance = 8;
  controls.minPolarAngle = 0;
  controls.maxPolarAngle = Math.PI;
  controls.zoomToCursor = true;
  controls.screenSpacePanning = true;

  let disposed = false;
  let rafId = 0;
  const upgradeController = new AbortController();
  let lodController = null;
  let depthTarget = null;
  let oceanMesh = null;
  let wallMeshes = [];
  let depthHiddenMeshes = [];
  let ghostHaloMeshes = [];
  let ghostGuideMats = [];
  let wallsVisible = biomeType !== 'Volcano';
  let cameraMode = 'orbit';
  let activePoints = points;
  let routePointsForProjection = [];
  let lastRouteInput = routePoints;
  let cachedSurfaceGrid = null;
  const customSegmentCache = new Map();
  let flyAnim = null;
  let depthDirty = true;
  let sceneDirty = true;
  let lastCamSignature = '';
  let lastRenderTime = 0;

  const materialLib = new PeakMaterialLibrary(materialsJson, assetBase, { quality: selectedQuality });

  const MOVE_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyC', 'Space', 'ShiftLeft', 'ShiftRight']);
  const moveKeys = new Set();
  let lastMoveKeyAt = 0;
  const virtualMove = { forward: 0, right: 0, up: 0, boost: false };

  function setVirtualMove(next = {}) {
    if (Object.prototype.hasOwnProperty.call(next, 'forward')) virtualMove.forward = MathUtils.clamp(Number(next.forward) || 0, -1, 1);
    if (Object.prototype.hasOwnProperty.call(next, 'right')) virtualMove.right = MathUtils.clamp(Number(next.right) || 0, -1, 1);
    if (Object.prototype.hasOwnProperty.call(next, 'up')) virtualMove.up = MathUtils.clamp(Number(next.up) || 0, -1, 1);
    if (Object.prototype.hasOwnProperty.call(next, 'boost')) virtualMove.boost = Boolean(next.boost);
    sceneDirty = true;
  }
  const freeEuler = new Euler(0, 0, 0, 'YXZ');
  const freeForward = new Vector3();
  const freeRight = new Vector3();
  const moveForward = new Vector3();
  const moveRight = new Vector3();
  const moveDelta = new Vector3();
  let freeDragging = false;
  let freePointerId = null;
  let freeLastX = 0;
  let freeLastY = 0;
  const routeGroup = new Group();
  routeGroup.renderOrder = 10;
  scene.add(routeGroup);

  function resizeRenderer() {
    const width = Math.max(1, canvas.parentElement?.clientWidth || canvas.clientWidth || 1);
    const height = Math.max(1, canvas.parentElement?.clientHeight || canvas.clientHeight || 1);
    const pr = renderer.getPixelRatio();
    const targetW = Math.floor(width * pr);
    const targetH = Math.floor(height * pr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      if (depthTarget) depthTarget.setSize(Math.max(1, Math.floor(targetW * 0.5)), Math.max(1, Math.floor(targetH * 0.5)));
      depthDirty = true;
      sceneDirty = true;
    }
    return { width, height, targetW, targetH };
  }

  function createDepthTarget(w, h) {
    const dt = new WebGLRenderTarget(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)), {
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      depthBuffer: true,
      stencilBuffer: false,
    });
    dt.depthTexture = new DepthTexture(dt.width, dt.height, UnsignedShortType);
    return dt;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    upgradeController.abort();
    cancelAnimationFrame(rafId);
    resizeObserver.disconnect();
    unbindEvents();
    controls.dispose();
    lodController?.dispose();
    materialLib.dispose();
    depthTarget?.dispose();
    routeGroup.traverse((node) => {
      node.geometry?.dispose?.();
      node.material?.dispose?.();
    });
    routeGroup.clear();
    skyTex?.dispose();
    releaseScene(scene);
    renderer.dispose();
    cachedSurfaceGrid = null;
    customSegmentCache.clear();
  }

  let resizeObserver = new ResizeObserver(() => resizeRenderer());
  const eventCleanups = [];

  function addListener(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    eventCleanups.push(() => target.removeEventListener(type, fn, opts));
  }

  function unbindEvents() {
    moveKeys.clear();
    for (const fn of eventCleanups) fn();
    eventCleanups.length = 0;
  }

  signal?.addEventListener('abort', dispose, { once: true });

  addListener(canvas, 'webglcontextlost', (e) => {
    e.preventDefault();
    onContextLost?.();
  });

  // 1. Download & parse GLB
  let modelScene;
  let upgrading = selectedQuality === 'hd' && Boolean(hdGeometryUrl && hdGeometryUrl !== geometryUrl);
  try {
    let bytes;
    try {
      bytes = geometryBufferPromise
        ? await geometryBufferPromise
        : await fetchGlbWithProgress(geometryUrl, signal, onStageProgress, expectedBytes, fallbackGeometryUrl);
    } catch (err) {
      if (signal?.aborted || !hdGeometryUrl || hdGeometryUrl === geometryUrl) throw err;
      upgrading = false;
      bytes = await fetchGlbWithProgress(hdGeometryUrl, signal, onStageProgress, hdBytes, hdFallbackUrl);
    }
    if (disposed || signal?.aborted) {
      dispose();
      signal?.throwIfAborted();
      return null;
    }
    modelScene = await parseGlb(bytes, signal);
  } catch (err) {
    dispose();
    throw err;
  }
  if (disposed || signal?.aborted) {
    releaseScene(modelScene);
    dispose();
    signal?.throwIfAborted();
    return null;
  }

  function prepareTerrain(modelScene) {
    // Fallback LOD handling if any non-lodChain LOD group exists
    modelScene.traverse((node) => {
      if (!node.userData?.lodChain && (node.name?.startsWith('LOD ') || node.name?.startsWith('LOD_')) && node.children.length > 1) {
        node.children.forEach((child, idx) => { child.visible = idx === 0; });
      }
    });

    // Hide stray low-elevation origin props on high-altitude biomes so they never corrupt framing or float in fog
    const HIGH_BIOME_MIN_Y = { Alpine: 200, Mesa: 200, Swamp: 250, Volcano: 250 };
    const minValidY = HIGH_BIOME_MIN_Y[biomeType] ?? -Infinity;
    if (minValidY > 0) {
      const tmpMat = new Matrix4();
      const zeroMat = new Matrix4().makeScale(0, 0, 0);
      modelScene.traverse((node) => {
        if (node.isInstancedMesh) {
          let validCount = 0;
          let anchorX = 0, anchorY = minValidY, anchorZ = 0;
          for (let i = 0; i < node.count; i++) {
            node.getMatrixAt(i, tmpMat);
            if (tmpMat.elements[13] >= minValidY) {
              if (validCount === 0) {
                anchorX = tmpMat.elements[12];
                anchorY = tmpMat.elements[13];
                anchorZ = tmpMat.elements[14];
              }
              validCount++;
            }
          }
          if (validCount === 0) {
            node.visible = false;
          } else if (validCount < node.count) {
            zeroMat.setPosition(anchorX, anchorY, anchorZ);
            for (let i = 0; i < node.count; i++) {
              node.getMatrixAt(i, tmpMat);
              if (tmpMat.elements[13] < minValidY) node.setMatrixAt(i, zeroMat);
            }
            node.instanceMatrix.needsUpdate = true;
            node.computeBoundingBox();
          }
        }
      });
    }

    const bounds = new Box3();
    const tmpBox = new Box3();
    const terrainMeshes = [];
    modelScene.updateMatrixWorld(true);
    modelScene.traverseVisible((node) => {
      if (!(node instanceof Mesh)) return;
      if (biomeType === 'Swamp' && node.name === 'Heightmap Mesh') return;
      if (node.isInstancedMesh) {
        if (!node.boundingBox) node.computeBoundingBox();
        if (node.boundingBox && !node.boundingBox.isEmpty()) {
          tmpBox.copy(node.boundingBox).applyMatrix4(node.matrixWorld);
          bounds.union(tmpBox);
        } else {
          tmpBox.setFromObject(node);
          if (!tmpBox.isEmpty()) bounds.union(tmpBox);
        }
        if (!node.userData?.isOcean) terrainMeshes.push({ mesh: node, box: tmpBox.clone() });
        return;
      }
      if (node.geometry) {
        if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
        if (node.geometry.boundingBox && !node.geometry.boundingBox.isEmpty()) {
          tmpBox.copy(node.geometry.boundingBox).applyMatrix4(node.matrixWorld);
          bounds.union(tmpBox);
          if (!node.userData?.isOcean) {
            terrainMeshes.push({ mesh: node, box: tmpBox.clone() });
          }
        }
      }
    });
    if (bounds.isEmpty()) bounds.setFromObject(modelScene);
    return { bounds, terrainMeshes };
  }

  scene.add(modelScene);
  let { bounds, terrainMeshes } = prepareTerrain(modelScene);
  const center = bounds.getCenter(new Vector3());
  const size = bounds.getSize(new Vector3());
  const craterCenter = biomeType === 'Volcano' ? computeCraterCenter(modelScene, bounds) : null;
  if (biomeType === 'Volcano' && craterCenter) {
    // Stage warm axis point lights directly inside the hollow Kiln chimney so concave climbing ledges are brightly readable
    for (const [yPos, color, intensity] of [[910, 0xffc899, 2.8], [1020, 0xffe6cc, 3.0], [1130, 0xfff0dc, 2.6]]) {
      const coreLight = new PointLight(color, intensity, 280, 0.4);
      coreLight.position.set(craterCenter.x, yPos, craterCenter.z);
      scene.add(coreLight);
    }
  }
  if (biomeType === 'Volcano' && !wallsVisible) {
    modelScene.traverse((node) => {
      if (node.userData?.volcanoWalls === true || /volcanowall|kilnwall|craterwall/i.test(node.name || '')) {
        node.visible = false;
      }
    });
  }

  // 2. Initialize LOD chains
  lodController = new LodChainController(modelScene);

  // 3. Apply Unity ShaderGraph materials & optional ocean plane
  async function applyTerrain(root) {
    const res = await materialLib.applyToScene(root, {
      biomeType, craterCenter,
      wallsVisibleFn: () => wallsVisible,
      onProgress: onMaterialsProgress,
      onBatchApplied: () => { depthDirty = true; sceneDirty = true; },
    });
    if (disposed || root !== modelScene) return;
    wallMeshes = res.wallMeshes || [];
    depthHiddenMeshes = res.depthHiddenMeshes || [];
    materialLib.setWallsVisible(wallsVisible, wallMeshes);
    depthDirty = sceneDirty = true;
  }

  const applyOcean = () => atmo.ocean
    ? materialLib.getMaterial('water', 'M_WaterTest').then((waterMat) => {
        if (disposed || !waterMat) return;
        const geo = new PlaneGeometry(20000, 20000);
        oceanMesh = new Mesh(geo, waterMat);
        oceanMesh.rotation.x = -Math.PI / 2;
        oceanMesh.position.set(center.x, 0, center.z);
        oceanMesh.renderOrder = 2;
        oceanMesh.userData.isOcean = true;
        scene.add(oceanMesh);
        depthDirty = true;
        sceneDirty = true;
      }).catch(() => {})
    : Promise.resolve();

  // Compute robust Orbit camera framing so the biome fills ~58-65% of canvas height cleanly below the top HUD pill
  const aspect = Math.max(0.7, (canvas.parentElement?.clientWidth || canvas.clientWidth || 1000) / Math.max(1, canvas.parentElement?.clientHeight || canvas.clientHeight || 620));
  const halfTan = Math.tan(MathUtils.degToRad(camera.fov) / 2);
  const viewDir = biomeType === 'Volcano'
    ? new Vector3(-0.34, 0.14, -0.93).normalize()
    : biomeType === 'Alpine'
      ? new Vector3(-0.22, 0.34, -0.91).normalize()
      : biomeType === 'Swamp'
        ? new Vector3(-0.16, 0.30, -0.94).normalize()
        : ORBIT_VIEW_DIR;
  const distScale = biomeType === 'Volcano'
    ? 0.92
    : biomeType === 'Alpine'
      ? 1.08
      : biomeType === 'Swamp'
        ? 1.02
        : biomeType === 'Roots'
          ? 0.98
          : 0.90;
  const fitHeightDist = (size.y * 0.56) / halfTan + size.z * (biomeType === 'Volcano' ? 0.28 : 0.34);
  const fitWidthDist = (size.x * 0.48) / (halfTan * aspect) + size.z * 0.28;
  const initDist = biomeType === 'Volcano' && craterCenter
    ? MathUtils.clamp((350 * 0.64) / halfTan + 55, 460, 560)
    : MathUtils.clamp(
      Math.max(fitHeightDist, fitWidthDist) * distScale,
      320,
      1480,
    );
  const defaultOrbitTarget = biomeType === 'Volcano' && craterCenter
    ? new Vector3(
      craterCenter.x,
      MathUtils.clamp(craterCenter.y + 126, bounds.min.y + size.y * 0.50, bounds.max.y - 185),
      craterCenter.z,
    )
    : center.clone();
  if (!(biomeType === 'Volcano' && craterCenter)) {
    const targetYRatio = biomeType === 'Alpine' ? 0.48 : biomeType === 'Swamp' ? 0.50 : 0.51;
    defaultOrbitTarget.y = bounds.min.y + size.y * targetYRatio;
  }
  const defaultOrbitPos = defaultOrbitTarget.clone().addScaledVector(viewDir, initDist);
  const lavaCenterXZ = [center.x, center.z - size.z * 0.08];
  const lavaMaxRadius = Math.max(145, Math.min(205, size.x * 0.38));

  function setOrbitPreset() {
    flyAnim = null;
    camera.position.copy(defaultOrbitPos);
    controls.target.copy(defaultOrbitTarget);
    controls.update();
  }

  function setFreeCamPreset() {
    flyAnim = null;
    camera.position.copy(defaultOrbitPos);
    camera.lookAt(defaultOrbitTarget);
    freeEuler.setFromQuaternion(camera.quaternion, 'YXZ');
  }

  function setCameraMode(nextMode) {
    if (nextMode !== 'orbit' && nextMode !== 'free') return;
    if (cameraMode === nextMode) return;
    cameraMode = nextMode;
    flyAnim = null;
    if (cameraMode === 'free') {
      controls.enabled = false;
      freeEuler.setFromQuaternion(camera.quaternion, 'YXZ');
    } else {
      if (document.pointerLockElement === canvas) document.exitPointerLock?.();
      freeDragging = false;
      moveKeys.clear();
      const forward = new Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      controls.target.copy(camera.position).addScaledVector(forward, 120);
      controls.enabled = true;
      controls.update();
    }
    sceneDirty = true;
    onModeChange?.(cameraMode);
  }

  function focusPoint(posArray, distance = 95) {
    if (!Array.isArray(posArray) || posArray.length !== 3) return;
    const goalTarget = new Vector3(...posArray);
    const currentDir = camera.position.clone().sub(controls.target);
    if (currentDir.lengthSq() < 1) currentDir.copy(ORBIT_VIEW_DIR);
    currentDir.normalize();
    currentDir.y = Math.max(currentDir.y, 0.34);
    currentDir.normalize();
    const goalPos = goalTarget.clone().addScaledVector(currentDir, distance);
    sceneDirty = true;
    flyAnim = {
      startTime: performance.now(),
      duration: 620,
      fromPos: camera.position.clone(),
      toPos: goalPos,
      fromTarget: cameraMode === 'orbit'
        ? controls.target.clone()
        : camera.position.clone().add(new Vector3(0, 0, -80).applyQuaternion(camera.quaternion)),
      toTarget: goalTarget,
    };
  }

  function focusRoutePoint(posArray, lookAheadArray = null, distance = 68) {
    if (!Array.isArray(posArray) || posArray.length !== 3) return;
    const target = new Vector3(...posArray);
    const lookTarget = lookAheadArray?.length === 3 ? new Vector3(...lookAheadArray) : target.clone();
    let direction = lookTarget.clone().sub(target);
    if (direction.lengthSq() < 4) direction.copy(camera.position).sub(target);
    if (direction.lengthSq() < 1) direction.copy(ORBIT_VIEW_DIR);
    if (Math.abs(direction.y) > direction.length() * 0.88) direction.set(ORBIT_VIEW_DIR.x, 0, ORBIT_VIEW_DIR.z);
    direction.y = Math.min(direction.y, 0.24);
    direction.normalize();
    const goalPos = target.clone().addScaledVector(direction, -distance).add(new Vector3(0, 18, 0));
    const midpoint = lookTarget.clone().lerp(target, 0.35).add(new Vector3(0, 4, 0));
    sceneDirty = true;
    flyAnim = { startTime: performance.now(), duration: 720, fromPos: camera.position.clone(), toPos: goalPos, fromTarget: cameraMode === "orbit" ? controls.target.clone() : camera.position.clone().add(new Vector3(0, 0, -80).applyQuaternion(camera.quaternion)), toTarget: midpoint };
  }

  function zoomBy(factor) {
    flyAnim = null;
    moveKeys.clear();
    if (cameraMode === 'free') {
      camera.getWorldDirection(freeForward);
      camera.position.addScaledVector(freeForward, (factor > 1 ? 90 : -90) * currentSpeedMultiplier);
      sceneDirty = true;
      return;
    }
    const offset = camera.position.clone().sub(controls.target);
    const nextLen = Math.max(8, offset.length() / factor);
    offset.setLength(nextLen);
    camera.position.copy(controls.target).add(offset);
    controls.update();
    sceneDirty = true;
  }

  function setSpeedMultiplier(mult) {
    currentSpeedMultiplier = MathUtils.clamp(Number(mult) || 1, 0.5, 5);
    controls.rotateSpeed = (isMobile ? 1.45 : 1) * currentSpeedMultiplier;
    controls.panSpeed = (isMobile ? 1.75 : 1) * currentSpeedMultiplier;
    controls.zoomSpeed = (isMobile ? 1.45 : 1) * currentSpeedMultiplier;
  }

  function resetView() {
    if (cameraMode === 'free') setFreeCamPreset();
    else setOrbitPreset();
    sceneDirty = true;
  }

  function syncGhostRouteVisibility() {
    const solidVolcano = biomeType === 'Volcano' && wallsVisible;
    for (const mesh of ghostHaloMeshes) mesh.visible = !solidVolcano;
    for (const mat of ghostGuideMats) {
      mat.opacity = solidVolcano ? 0.22 : (biomeType === 'Volcano' ? 0.34 : 0.28);
      mat.needsUpdate = true;
    }
  }

  function setWallsVisible(visible) {
    wallsVisible = Boolean(visible);
    materialLib.setWallsVisible(wallsVisible, wallMeshes);
    syncGhostRouteVisibility();
    depthDirty = true;
    sceneDirty = true;
  }

  function setPoints(nextPoints) {
    activePoints = Array.isArray(nextPoints) ? nextPoints : [];
    sceneDirty = true;
  }

  function setRoutePoints(routeInput) {
    const routeData = Array.isArray(routeInput) ? { stops: routeInput } : (routeInput || {});
    lastRouteInput = routeInput;
    routePointsForProjection = Array.isArray(routeData.stops) ? routeData.stops : [];
    routeGroup.traverse((node) => { node.geometry?.dispose?.(); node.material?.dispose?.(); });
    routeGroup.clear();
    ghostHaloMeshes = [];
    ghostGuideMats = [];
    if ((!routePointsForProjection.length && !Array.isArray(routeData.path)) || !terrainMeshes.length) { sceneDirty = true; return; }
    const raycaster = new Raycaster();
    const sampleSurface = (point) => {
      const objects = terrainMeshes
        .filter(({ mesh, box }) => mesh.visible !== false
          && !(mesh.isInstancedMesh && mesh.count > 64)
          && (!box || (point.x >= box.min.x - 1 && point.x <= box.max.x + 1 && point.z >= box.min.z - 1 && point.z <= box.max.z + 1)))
        .map(({ mesh }) => mesh);
      if (!objects.length) return null;
      const topOrigin = new Vector3(point.x, bounds.max.y + 32, point.z);
      raycaster.set(topOrigin, new Vector3(0, -1, 0));
      const topHit = raycaster.intersectObjects(objects, false)[0];
      if (!topHit?.point || !Number.isFinite(topHit.point.y)) return null;
      if (topHit.point.y > point.y + 18) {
        raycaster.set(new Vector3(point.x, point.y + 12, point.z), new Vector3(0, -1, 0));
        const localHit = raycaster.intersectObjects(objects, false)[0];
        if (localHit?.point && Number.isFinite(localHit.point.y)) return localHit.point.y;
      }
      return topHit.point.y;
    };
    const stopPoints = routePointsForProjection.map((stop) => {
      const pos = Array.isArray(stop?.pos) ? stop.pos : [0, 0, 0];
      return new Vector3(Number(pos[0]) || 0, Number(pos[1]) || 0, Number(pos[2]) || 0);
    });
    const rawPoints = [];
    const rawModes = [];
    const restLedgePoints = [];
    const path = Array.isArray(routeData.path) && routeData.path.length >= 2 ? routeData.path : null;
    if (path) {
      path.forEach((item, index) => {
        const values = Array.isArray(item) ? item : [item?.x, item?.y, item?.z];
        const point = new Vector3(Number(values[0]) || 0, Number(values[1]) || 0, Number(values[2]) || 0);
        point.y += 1.1;
        rawPoints.push(point);
        rawModes.push(String(Array.isArray(item) ? item[3] : item?.mode || (index ? 'walk' : 'start')));
      });
      routePointsForProjection.forEach((stop) => {
        if (stop?.kind === 'ledge' && Array.isArray(stop.pos)) restLedgePoints.push(new Vector3(...stop.pos).setY(Number(stop.pos[1]) + 1.1));
      });
    } else if (stopPoints.length >= 2) {
      if (!cachedSurfaceGrid) cachedSurfaceGrid = buildSurfaceGrid(terrainMeshes, bounds, { hazards: activePoints });
      const grid = cachedSurfaceGrid;
      const legDeadline = performance.now() + 260;
      for (let index = 0; index < stopPoints.length - 1; index++) {
        const cells = performance.now() < legDeadline ? findSurfacePath(grid, stopPoints[index], stopPoints[index + 1], { maxExpanded: 25000, deadline: legDeadline }) : [];
        const segment = cells.length >= 2 ? cells : [stopPoints[index], stopPoints[index + 1]];
        segment.forEach((cell, cellIndex) => {
          if (index && cellIndex === 0) return;
          rawPoints.push(new Vector3(cell.x, cell.y + 1.4, cell.z));
          const dy = cellIndex ? cell.y - segment[cellIndex - 1].y : 0;
          rawModes.push(dy > 18 ? 'steep' : dy > 4 ? 'climb' : 'walk');
        });
      }
      routePointsForProjection.forEach((stop) => {
        if (stop?.kind === 'ledge' && Array.isArray(stop.pos)) restLedgePoints.push(new Vector3(...stop.pos).setY(Number(stop.pos[1]) + 1.4));
      });
    }
    const dedupedPoints = [];
    const dedupedModes = [];
    rawPoints.forEach((point, index) => {
      if (!dedupedPoints.length || point.distanceToSquared(dedupedPoints[dedupedPoints.length - 1]) >= 0.25) {
        dedupedPoints.push(point);
        dedupedModes.push(rawModes[index] || 'walk');
      }
    });
    const addAnchor = (point, color) => {
      const ring = new Mesh(new SphereGeometry(2.1, 16, 8), new MeshBasicMaterial({ color, transparent: true, opacity: 0.72, depthTest: true, fog: false }));
      ring.scale.y = 0.22; ring.position.copy(point); ring.renderOrder = 14;
      const stem = new Mesh(new ConeGeometry(0.32, 6.2, 8), new MeshBasicMaterial({ color, transparent: true, opacity: 0.78, depthTest: true, fog: false }));
      stem.position.copy(point).add(new Vector3(0, 3.2, 0)); stem.renderOrder = 14;
      const glow = new Mesh(new SphereGeometry(1.0, 12, 8), new MeshBasicMaterial({ color: 0xfffbeb, transparent: true, opacity: 0.92, depthTest: false, depthWrite: false, fog: false }));
      glow.position.copy(point).add(new Vector3(0, 6.4, 0)); glow.renderOrder = 15;
      ghostHaloMeshes.push(glow);
      routeGroup.add(ring, stem, glow);
    };
    if (dedupedPoints.length >= 2) {
      const runs = []; let start = 0;
      for (let index = 1; index <= dedupedPoints.length; index++) {
        if (index === dedupedPoints.length || dedupedModes[index] !== dedupedModes[start]) {
          const points = dedupedPoints.slice(Math.max(0, start - (start ? 1 : 0)), index);
          if (points.length >= 2) runs.push({ points, mode: dedupedModes[start] || "walk" });
          start = index;
        }
      }
      const ribbonScale = MathUtils.clamp(size.length() / 920, 0.92, 1.32) * (biomeType === 'Volcano' ? 1.15 : 1);
      const fullCurve = new CatmullRomCurve3(dedupedPoints, false, "centripetal", 0.08);
      const fullSegs = Math.min(360, Math.max(48, dedupedPoints.length * 2));
      const fullHalo = new Mesh(
        new TubeGeometry(fullCurve, fullSegs, 1.75 * ribbonScale, 8, false),
        new MeshBasicMaterial({ color: 0x020617, transparent: true, opacity: biomeType === 'Volcano' ? 0.28 : 0.22, depthTest: false, depthWrite: false, fog: false }),
      );
      const solidHalo = new Mesh(
        new TubeGeometry(fullCurve, fullSegs, 1.82 * ribbonScale, 8, false),
        new MeshBasicMaterial({ color: 0x020617, transparent: true, opacity: 0.86, depthTest: true, depthWrite: false, fog: false }),
      );
      fullHalo.renderOrder = 18;
      solidHalo.renderOrder = 19;
      ghostHaloMeshes.push(fullHalo);
      routeGroup.add(fullHalo, solidHalo);
      const guideMats = new Map();
      const ropeMats = new Map();
      const getGuideMat = (color) => {
        if (!guideMats.has(color)) {
          const mat = new MeshBasicMaterial({ color, transparent: true, opacity: biomeType === 'Volcano' ? 0.34 : 0.28, depthTest: false, depthWrite: false, fog: false });
          guideMats.set(color, mat);
          ghostGuideMats.push(mat);
        }
        return guideMats.get(color);
      };
      const getRopeMat = (color) => {
        if (!ropeMats.has(color)) ropeMats.set(color, new MeshBasicMaterial({ color, depthTest: true, depthWrite: true, fog: false }));
        return ropeMats.get(color);
      };
      for (const run of runs) {
        const curve = new CatmullRomCurve3(run.points, false, "centripetal", 0.08);
        const tubularSegments = Math.min(48, Math.max(4, run.points.length * 3));
        const color = ROUTE_MODE_COLORS[run.mode] || ROUTE_MODE_COLORS.walk;
        const modeScale = run.mode === "gear" ? 1.25 : 1;
        const guide = new Mesh(new TubeGeometry(curve, tubularSegments, 1.18 * ribbonScale * modeScale, 8, false), getGuideMat(color));
        const rope = new Mesh(new TubeGeometry(curve, tubularSegments, 1.45 * ribbonScale * modeScale, 8, false), getRopeMat(color));
        guide.renderOrder = 20; rope.renderOrder = 21;
        routeGroup.add(guide, rope);
        if (run.mode === "gear") {
          const midPt = curve.getPointAt(0.5);
          const gearStem = new Mesh(new ConeGeometry(0.5 * ribbonScale, 9 * ribbonScale, 8), new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.96, depthTest: false, depthWrite: false, fog: false }));
          const gearHalo = new Mesh(new SphereGeometry(3.4 * ribbonScale, 14, 10), new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.96, depthTest: false, depthWrite: false, fog: false }));
          const gearCore = new Mesh(new SphereGeometry(2.3 * ribbonScale, 12, 10), new MeshBasicMaterial({ color: 0xff1e1e, transparent: true, opacity: 1, depthTest: false, depthWrite: false, fog: false }));
          gearStem.position.copy(midPt).add(new Vector3(0, 4.5 * ribbonScale, 0));
          gearHalo.position.copy(midPt).add(new Vector3(0, 9.6 * ribbonScale, 0));
          gearCore.position.copy(midPt).add(new Vector3(0, 9.6 * ribbonScale, 0));
          gearStem.renderOrder = 24; gearHalo.renderOrder = 25; gearCore.renderOrder = 26;
          routeGroup.add(gearStem, gearHalo, gearCore);
        }
      }
      const totalLen = fullCurve.getLength();
      const arrowCount = Math.min(8, Math.floor(totalLen / 115));
      for (let index = 1; index <= arrowCount; index++) {
        const t = index / (arrowCount + 1);
        const modeIdx = Math.min(dedupedModes.length - 1, Math.round(t * (dedupedModes.length - 1)));
        const arrowColor = ROUTE_MODE_COLORS[dedupedModes[modeIdx]] || ROUTE_MODE_COLORS.walk;
        const cone = new Mesh(new ConeGeometry(1.55 * ribbonScale, 3.6 * ribbonScale, 8), getGuideMat(arrowColor));
        cone.position.copy(fullCurve.getPointAt(t)).add(new Vector3(0, 0.7, 0));
        const tangent = fullCurve.getTangentAt(t);
        if (tangent.lengthSq() > 1e-6) cone.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), tangent.normalize());
        cone.renderOrder = 22;
        ghostHaloMeshes.push(cone);
        routeGroup.add(cone);
      }
      for (const ledge of restLedgePoints) {
        const pad = new Mesh(new SphereGeometry(2.2 * ribbonScale, 14, 8), new MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.92, depthTest: false, depthWrite: false, fog: false }));
        pad.scale.y = 0.22; pad.position.copy(ledge); pad.renderOrder = 23;
        ghostHaloMeshes.push(pad);
        routeGroup.add(pad);
      }
    }
    stopPoints.forEach((point, index) => {
      const surfaceY = path ? point.y : sampleSurface(point);
      const stop = routePointsForProjection[index];
      const color = stop?.kind === 'start' || index === 0 ? 0x10b981 : stop?.kind === 'summit' || index === stopPoints.length - 1 ? 0xf97316 : stop?.kind === 'ledge' ? 0x34d399 : stop?.kind === 'gear' ? 0xef4444 : stop?.kind === 'item' ? 0xfbbf24 : 0xfbbf24;
      addAnchor(point.clone().setY(surfaceY === null ? point.y + 1.4 : surfaceY + (path ? 1.1 : 1.4)), color);
    });
    syncGhostRouteVisibility();
    sceneDirty = true;
  }
  // Bind FreeCam & Orbit keyboard/pointer controls
  addListener(canvas, 'pointerdown', (e) => {
    flyAnim = null;
    moveKeys.clear();
    canvas.focus?.({ preventScroll: true });
    if (e.target !== canvas || cameraMode !== 'free' || e.button !== 0 || freePointerId !== null) return;
    freePointerId = e.pointerId;
    freeDragging = true;
    freeLastX = e.clientX;
    freeLastY = e.clientY;
    canvas.setPointerCapture?.(e.pointerId);
  });

  addListener(canvas, 'pointermove', (e) => {
    if (cameraMode !== 'free') return;
    if (document.pointerLockElement === canvas) {
      const lookFactor = 0.0024 * currentSpeedMultiplier;
      freeEuler.y -= e.movementX * lookFactor;
      freeEuler.x = MathUtils.clamp(freeEuler.x - e.movementY * lookFactor, -Math.PI * 0.48, Math.PI * 0.48);
      camera.quaternion.setFromEuler(freeEuler);
      sceneDirty = true;
      return;
    }
    if (!freeDragging || e.pointerId !== freePointerId) return;
    const dx = e.clientX - freeLastX;
    const dy = e.clientY - freeLastY;
    freeLastX = e.clientX;
    freeLastY = e.clientY;
    const lookFactor = 0.0042 * (isMobile ? 1.45 : 1) * currentSpeedMultiplier;
    freeEuler.y -= dx * lookFactor;
    freeEuler.x = MathUtils.clamp(freeEuler.x - dy * lookFactor, -Math.PI * 0.48, Math.PI * 0.48);
    camera.quaternion.setFromEuler(freeEuler);
    sceneDirty = true;
  });

  const endFreeDrag = (e) => {
    if (e && e.pointerId !== freePointerId) return;
    freeDragging = false;
    freePointerId = null;
  };
  addListener(canvas, 'pointerup', endFreeDrag);
  addListener(canvas, 'pointercancel', endFreeDrag);

  addListener(canvas, 'dblclick', () => {
    if (cameraMode === 'free' && canvas.requestPointerLock) {
      canvas.requestPointerLock();
    }
  });

  addListener(window, 'keydown', (e) => {
    if (e.target && (/^(INPUT|TEXTAREA|SELECT)$/i.test(e.target.tagName) || e.target.isContentEditable)) return;
    if (e.metaKey || e.altKey || e.ctrlKey) {
      moveKeys.clear();
      return;
    }
    if (e.isComposing) return;
    if (e.code === 'Escape' && document.pointerLockElement === canvas) {
      document.exitPointerLock?.();
      moveKeys.clear();
      return;
    }
    const board = canvas.closest?.('.mx-board');
    const rect = canvas.getBoundingClientRect();
    const mapActive = cameraMode === 'free'
      || Boolean(board && board.contains(document.activeElement))
      || (rect.height > 120 && rect.bottom > 160 && rect.top < window.innerHeight - 100);
    if (mapActive && MOVE_CODES.has(e.code)) {
      e.preventDefault();
      flyAnim = null;
      moveKeys.add(e.code);
      lastMoveKeyAt = performance.now();
    }
  });

  addListener(window, 'keyup', (e) => {
    moveKeys.delete(e.code);
    if (!e.shiftKey) {
      moveKeys.delete('ShiftLeft');
      moveKeys.delete('ShiftRight');
    }
    if (e.code === 'ControlLeft' || e.code === 'ControlRight' || e.code === 'AltLeft' || e.code === 'AltRight' || e.code === 'MetaLeft' || e.code === 'MetaRight') {
      moveKeys.clear();
    }
  });

  const stopAllMotion = () => {
    flyAnim = null;
    moveKeys.clear();
    freeDragging = false;
    freePointerId = null;
    setVirtualMove({ forward: 0, right: 0, up: 0, boost: false });
  };
  addListener(window, 'blur', stopAllMotion);
  addListener(window, 'focus', () => { moveKeys.clear(); });
  addListener(document, 'visibilitychange', () => { if (document.hidden) stopAllMotion(); });
  addListener(canvas, 'contextmenu', () => { moveKeys.clear(); flyAnim = null; });

  addListener(canvas, 'wheel', (e) => {
    flyAnim = null;
    moveKeys.clear();
    if (e.ctrlKey) e.preventDefault();
    if (cameraMode !== 'free') return;
    e.preventDefault();
    camera.getWorldDirection(freeForward);
    camera.position.addScaledVector(freeForward, (e.deltaY < 0 ? 90 : -90) * currentSpeedMultiplier);
    sceneDirty = true;
  }, { passive: false });

  addListener(controls, 'change', () => {
    sceneDirty = true;
  });
  addListener(controls, 'start', () => { flyAnim = null; moveKeys.clear(); sceneDirty = true; });

  const { targetW, targetH } = resizeRenderer();
  depthTarget = selectedQuality === 'lite' ? null : createDepthTarget(targetW, targetH);
  resizeObserver.observe(canvas.parentElement || canvas);
  setOrbitPreset();
  setRoutePoints(routePoints);

  const projVec = new Vector3();
  const startClock = performance.now();
  let lastFrameTime = startClock;
  const lodBias = selectedQuality === 'lite' ? (isMobile ? 0.48 : 0.72) : isMobile ? 1.15 : 2.1;

  function projectMarkers(width, height) {
    const placedBoxes = [];
    const overlaps = (box) => placedBoxes.some((other) => !(box.x + box.w <= other.x || box.x >= other.x + other.w || box.y + box.h <= other.y || box.y >= other.y + other.h));
    const inViewport = (box) => box.x >= 8 && box.x + box.w <= width - 8 && box.y >= 62 && box.y + box.h <= height - 10;

    let ledgeSide = 1;
    for (const stop of routePointsForProjection) {
      const pin = stop?.pin;
      if (!pin || !Array.isArray(stop?.pos)) continue;
      projVec.set(stop.pos[0], stop.pos[1], stop.pos[2]).project(camera);
      const inFront = projVec.z >= -1 && projVec.z <= 1;
      const inBounds = projVec.x >= -1.15 && projVec.x <= 1.15 && projVec.y >= -1.15 && projVec.y <= 1.15;
      if (!inFront || !inBounds) { pin.style.visibility = 'hidden'; continue; }
      let x = (projVec.x * 0.5 + 0.5) * width;
      let y = Math.max(82, (-projVec.y * 0.5 + 0.5) * height);
      const w = Math.max(58, pin.offsetWidth || 84);
      const h = Math.max(24, pin.offsetHeight || 28);
      const isLedge = pin.classList?.contains?.('is-ledge');
      const sideShift = Math.round(w * 0.5 + 22);
      const offsets = isLedge
        ? [[ledgeSide * sideShift, 0], [-ledgeSide * sideShift, 0], [ledgeSide * (sideShift + 24), -(h + 4)], [-ledgeSide * (sideShift + 24), -(h + 4)], [0, 0], [0, h + 6]]
        : [[0, 0], [w + 10, 0], [-(w + 10), 0], [0, h + 6], [0, -(h + 6)], [w + 10, h + 6], [-(w + 10), h + 6]];
      if (isLedge) ledgeSide *= -1;
      const makeBox = (cx, cy) => ({ x: cx - w * 0.5 - 3, y: cy - h * 1.18 - 3, w: w + 6, h: h + 6 });
      const chosen = offsets.find(([ox, oy]) => {
        const box = makeBox(x + ox, Math.max(82, y + oy));
        return inViewport(box) && !overlaps(box);
      });
      if (chosen) {
        x += chosen[0];
        y = Math.max(82, y + chosen[1]);
      }
      placedBoxes.push(makeBox(x, y));
      pin.style.visibility = 'visible';
      pin.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    }

    for (const pt of activePoints) {
      const pin = pt?.pin;
      if (!pin || pin.hidden || !Array.isArray(pt?.pos)) continue;
      projVec.set(pt.pos[0], pt.pos[1], pt.pos[2]).project(camera);
      const inFront = projVec.z >= -1 && projVec.z <= 1;
      const inBounds = projVec.x >= -1.15 && projVec.x <= 1.15 && projVec.y >= -1.15 && projVec.y <= 1.15;
      if (!inFront || !inBounds) { pin.style.visibility = 'hidden'; continue; }
      const x = (projVec.x * 0.5 + 0.5) * width;
      const y = (-projVec.y * 0.5 + 0.5) * height;
      pin.style.visibility = 'visible';
      pin.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      const badge = pin.querySelector?.('.mx-marker-badge');
      const bw = Math.max(36, badge?.offsetWidth || 96);
      const bh = Math.max(24, badge?.offsetHeight || 30);
      const makeBadgeBox = (ox, oy) => ({ x: x - bw * 0.5 + ox - 3, y: y - 28 - bh + oy - 3, w: bw + 6, h: bh + 6 });
      const shiftX = Math.ceil(bw * 0.62) + 14;
      const badgeOffsets = [
        [0, 0],
        [-shiftX, 0],
        [shiftX, 0],
        [0, -(bh + 8)],
        [0, bh + 38],
        [-shiftX, -(bh + 6)],
        [shiftX, -(bh + 6)],
        [-shiftX, bh + 36],
        [shiftX, bh + 36],
        [-shiftX * 1.45, 0],
        [shiftX * 1.45, 0],
      ];
      const best = badgeOffsets.find(([ox, oy]) => {
        const box = makeBadgeBox(ox, oy);
        return inViewport(box) && !overlaps(box);
      }) || badgeOffsets[0];
      placedBoxes.push(makeBadgeBox(best[0], best[1]));
      pin.style.setProperty?.('--mx-bx', `${best[0]}px`);
      pin.style.setProperty?.('--mx-by', `${best[1]}px`);
      pin.classList?.toggle?.('is-displaced', best[0] !== 0 || best[1] !== 0);
    }
  }

  function tick(now) {
    if (disposed) return;
    rafId = requestAnimationFrame(tick);
    const dt = Math.min(0.06, Math.max(0.001, (now - lastFrameTime) / 1000));
    lastFrameTime = now;
    const elapsed = (now - startClock) / 1000;

    const { width, height, targetW: rw, targetH: rh } = resizeRenderer();

    if (flyAnim) {
      const t = Math.min(1, (now - flyAnim.startTime) / flyAnim.duration);
      const ease = 1 - Math.pow(1 - t, 3);
      camera.position.lerpVectors(flyAnim.fromPos, flyAnim.toPos, ease);
      if (cameraMode === 'orbit') {
        controls.target.lerpVectors(flyAnim.fromTarget, flyAnim.toTarget, ease);
      } else {
        const lookAt = new Vector3().lerpVectors(flyAnim.fromTarget, flyAnim.toTarget, ease);
        camera.lookAt(lookAt);
        freeEuler.setFromQuaternion(camera.quaternion, 'YXZ');
      }
      if (t >= 1) flyAnim = null;
    }

    if (moveKeys.size > 0 && (!document.hasFocus() || (now - lastMoveKeyAt) > 2500)) {
      moveKeys.clear();
    }

    const hasVirtualMove = Math.abs(virtualMove.forward) > 0.02 || Math.abs(virtualMove.right) > 0.02 || Math.abs(virtualMove.up) > 0.02;
    if (moveKeys.size || hasVirtualMove) {
      const boost = moveKeys.has('ShiftLeft') || moveKeys.has('ShiftRight') || virtualMove.boost;
      const speed = (boost ? 320 : 120) * dt * currentSpeedMultiplier;
      const forwardAmount = MathUtils.clamp((moveKeys.has('KeyW') ? 1 : 0) - (moveKeys.has('KeyS') ? 1 : 0) + virtualMove.forward, -1, 1);
      const rightAmount = MathUtils.clamp((moveKeys.has('KeyD') ? 1 : 0) - (moveKeys.has('KeyA') ? 1 : 0) + virtualMove.right, -1, 1);
      const upAmount = MathUtils.clamp((moveKeys.has('Space') || moveKeys.has('KeyE') ? 1 : 0) - (moveKeys.has('KeyC') || moveKeys.has('KeyQ') ? 1 : 0) + virtualMove.up, -1, 1);
      moveDelta.set(0, 0, 0);
      camera.getWorldDirection(moveForward);
      if (cameraMode === 'orbit') {
        moveForward.y = 0;
        if (moveForward.lengthSq() < 1e-4) moveForward.set(0, 0, 1);
        moveForward.normalize();
        moveRight.crossVectors(moveForward, camera.up).normalize();
        moveDelta.addScaledVector(moveForward, forwardAmount * speed);
        moveDelta.addScaledVector(moveRight, rightAmount * speed);
        moveDelta.y += upAmount * speed;
        camera.position.add(moveDelta);
        controls.target.add(moveDelta);
        controls.update();
      } else {
        freeRight.crossVectors(moveForward, camera.up).normalize();
        moveDelta.addScaledVector(moveForward, forwardAmount * speed);
        moveDelta.addScaledVector(freeRight, rightAmount * speed);
        moveDelta.y += upAmount * speed;
        camera.position.add(moveDelta);
      }
    } else if (cameraMode === 'orbit') {
      controls.update();
    }

    camera.updateMatrixWorld();
    const camElems = camera.matrixWorld.elements;
    const camSig = `${camElems[0].toFixed(4)},${camElems[5].toFixed(4)},${camElems[10].toFixed(4)},${camElems[12].toFixed(2)},${camElems[13].toFixed(2)},${camElems[14].toFixed(2)},${width}x${height}`;
    const camMoved = camSig !== lastCamSignature;
    if (camMoved) {
      lastCamSignature = camSig;
      depthDirty = true;
      sceneDirty = true;
    }

    if (scene.fog) {
      const distance = camera.position.distanceTo(center);
      const fogFactor = distance > 1400 ? MathUtils.clamp(1400 / distance, 0.12, 1) : 1;
      scene.fog.density = MathUtils.lerp(scene.fog.density, baseFogDensity * fogFactor, 0.08);
    }

    const hasAnimated = materialLib.animatedUniforms.length > 0;
    const idleIntervalMs = selectedQuality === 'lite' ? Infinity : (hasAnimated ? 120 : 1000);
    if (!sceneDirty && !camMoved && !flyAnim && !moveKeys.size && !hasVirtualMove && (now - lastRenderTime) < idleIntervalMs) {
      return;
    }
    lastRenderTime = now;
    sceneDirty = false;

    lodController?.update(camera, lodBias);

    // Depth pre-pass only when camera/scene actually changed (avoids burning GPU/CPU every frame).
    if (depthDirty && depthTarget && (oceanMesh || depthHiddenMeshes.length > 0)) {
      materialLib.updateFrame(elapsed, { depthTexture: null, camera, width: rw, height: rh });
      const prevOceanVis = oceanMesh ? oceanMesh.visible : false;
      if (oceanMesh) oceanMesh.visible = false;
      const prevHiddenStates = depthHiddenMeshes.map((m) => m.visible);
      for (const m of depthHiddenMeshes) m.visible = false;

      renderer.setRenderTarget(depthTarget);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);

      if (oceanMesh) oceanMesh.visible = prevOceanVis;
      for (let i = 0; i < depthHiddenMeshes.length; i++) depthHiddenMeshes[i].visible = prevHiddenStates[i];
      depthDirty = false;
    }

    const depthTex = depthTarget && (oceanMesh || depthHiddenMeshes.length > 0) ? depthTarget.depthTexture : null;
    materialLib.updateFrame(elapsed, {
      depthTexture: depthTex,
      camera,
      width: rw,
      height: rh,
      lavaCenterXZ,
      lavaMaxRadius,
    });

    renderer.render(scene, camera);
    projectMarkers(width, height);
  }

  async function streamDetails() {
    const active = Promise.allSettled([applyTerrain(modelScene), applyOcean()]);
    const upgradeSignal = upgradeController.signal;
    try {
      if (upgrading) {
        const bytes = await fetchGlbWithProgress(hdGeometryUrl, upgradeSignal, null, hdBytes, hdFallbackUrl);
        await active;
        upgradeSignal.throwIfAborted();
        const hd = await parseGlb(bytes, upgradeSignal);
        if (disposed) { releaseScene(hd); return; }
        const next = prepareTerrain(hd);
        if (biomeType === 'Volcano' && !wallsVisible) {
          hd.traverse((node) => {
            if (node.userData?.volcanoWalls === true || /volcanowall|kilnwall|craterwall/i.test(node.name || '')) {
              node.visible = false;
            }
          });
        }
        const nextLod = new LodChainController(hd);
        lodController.dispose();
        scene.remove(modelScene);
        releaseScene(modelScene);
        modelScene = hd;
        scene.add(hd);
        lodController = nextLod;
        bounds = next.bounds;
        terrainMeshes = next.terrainMeshes;
        wallMeshes = [];
        depthHiddenMeshes = [];
        cachedSurfaceGrid = null;
        customSegmentCache.clear();
        depthDirty = sceneDirty = true;
        setRoutePoints(lastRouteInput);
        await applyTerrain(hd);
      }
    } catch (err) {
      if (!disposed) console.warn('[peak-map] HD upgrade failed:', err);
    }
    await active;
    if (!disposed) {
      const state = { hasWallsToggle: wallMeshes.length > 0, wallsVisible };
      onMaterialsReady?.(state);
      onReady?.(state);
    }
  }
  const { width: firstFrameWidth, height: firstFrameHeight } = resizeRenderer();
  renderer.render(scene, camera);
  projectMarkers(firstFrameWidth, firstFrameHeight);
  onGeometryReady?.({ hasWallsToggle: biomeType === 'Volcano' || wallMeshes.length > 0, wallsVisible, upgrading });
  queueMicrotask(() => { if (!disposed) void streamDetails(); });
  rafId = requestAnimationFrame(tick);

  return {
    dispose,
    resetView,
    zoomBy,
    setSpeedMultiplier,
    focusPoint,

    focusRoutePoint,    setCameraMode,
    getCameraMode: () => cameraMode,
    getCameraState: () => ({
      mode: cameraMode,
      quality: selectedQuality,
      pos: [camera.position.x, camera.position.y, camera.position.z],
      target: [controls.target.x, controls.target.y, controls.target.z],
    }),
    setWallsVisible,
    hasWallsToggle: () => wallMeshes.length > 0,
    setPoints,
    setRoutePoints,
    solveClimbRoute: (items, preset = "safe") => {
      if (!cachedSurfaceGrid) cachedSurfaceGrid = buildSurfaceGrid(terrainMeshes, bounds, { hazards: items, staticBudget: 90000, instancedBudget: 24000, cellSize: 5, maxBuildMs: 220 });
      return solveBiomeClimbRoute(cachedSurfaceGrid, items, { preset, biomeType, hazards: items, maxExpanded: 30000, maxTimeMs: 320 });
    },
    setVirtualMove,
    getBounds: () => bounds,
    pickTerrainPoint(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      const ndc = { x: ((clientX - rect.left) / rect.width) * 2 - 1, y: -((clientY - rect.top) / rect.height) * 2 + 1 };
      const picker = new Raycaster();
      picker.setFromCamera(ndc, camera);
      const meshes = terrainMeshes.map((entry) => entry.mesh).filter((mesh) => mesh.visible !== false && !mesh.userData?.isOcean);
      const hits = picker.intersectObjects(meshes, true);
      const toCamX = craterCenter ? camera.position.x - craterCenter.x : 0;
      const toCamZ = craterCenter ? camera.position.z - craterCenter.z : 0;
      const camDistXZ = Math.hypot(toCamX, toCamZ);
      const hit = hits.find((item) => {
        if (biomeType !== 'Volcano' || wallsVisible || !craterCenter || camDistXZ <= 42) return true;
        const p = item.point;
        if (p.y >= 1166) return true;
        const rx = p.x - craterCenter.x;
        const rz = p.z - craterCenter.z;
        const rXZ = Math.hypot(rx, rz);
        if (rXZ > 92 && (p.y > 846 || p.z > craterCenter.z - 80)) return false;
        if (p.y > 860) {
          if (rXZ > 84) return false;
          const forward = (rx * toCamX + rz * toCamZ) / camDistXZ;
          if (forward > 2) return false;
        }
        return true;
      });
      if (!hit) return null;
      return { pos: [Math.round(hit.point.x * 10) / 10, Math.round(hit.point.y * 10) / 10, Math.round(hit.point.z * 10) / 10], normalY: hit.face?.normal?.y ?? 1 };
    },
    captureFrameCanvas() {
      renderer.render(scene, camera);
      return canvas;
    },
    captureRouteExport(stops = []) {
      const list = Array.isArray(stops) ? stops : [];
      const savedPos = camera.position.clone();
      const savedQuat = camera.quaternion.clone();
      const savedTarget = controls.target.clone();
      const savedEnabled = controls.enabled;
      const width = canvas.clientWidth || canvas.getBoundingClientRect().width || 1;
      const height = canvas.clientHeight || canvas.getBoundingClientRect().height || 1;
      try {
        // Frame the full mountain / full route cleanly so exported PNG never cuts off stops
        const routeBox = new Box3();
        for (const stop of list) {
          if (Array.isArray(stop?.pos) && stop.pos.length === 3) {
            routeBox.expandByPoint(new Vector3(stop.pos[0], stop.pos[1], stop.pos[2]));
          }
        }
        const fitTarget = defaultOrbitTarget.clone();
        let fitPos = defaultOrbitPos.clone();
        if (!routeBox.isEmpty()) {
          const rSize = routeBox.getSize(new Vector3());
          const rCenter = routeBox.getCenter(new Vector3());
          const curAspect = Math.max(0.7, width / Math.max(1, height));
          if (biomeType === 'Volcano' && craterCenter && routeBox.min.z < craterCenter.z - 220) {
            const sideDir = new Vector3(-0.84, 0.24, -0.49).normalize();
            fitTarget.copy(rCenter);
            const camRight = new Vector3().crossVectors(new Vector3(0, 1, 0), sideDir).normalize();
            const camUp = new Vector3().crossVectors(sideDir, camRight).normalize();
            let needDist = 480;
            for (const stop of list) {
              if (!Array.isArray(stop?.pos) || stop.pos.length !== 3) continue;
              const rel = new Vector3(stop.pos[0], stop.pos[1], stop.pos[2]).sub(fitTarget);
              const rx = Math.abs(rel.dot(camRight)) + 45;
              const ry = Math.abs(rel.dot(camUp)) + 40;
              const rz = rel.dot(sideDir);
              needDist = Math.max(needDist, rz + ry / (halfTan * 0.70), rz + rx / (halfTan * curAspect * 0.76));
            }
            fitPos = fitTarget.clone().addScaledVector(sideDir, MathUtils.clamp(needDist, 520, 1450));
          } else if (rSize.y < size.y * 0.62 && rSize.length() > 20) {
            fitTarget.copy(rCenter);
            const hDist = (Math.max(90, rSize.y) * 0.82) / halfTan + rSize.z * 0.55;
            const wDist = (Math.max(110, rSize.x) * 0.72) / (halfTan * curAspect) + rSize.z * 0.45;
            const d = MathUtils.clamp(Math.max(hDist, wDist), 180, initDist * 1.05);
            fitPos = fitTarget.clone().addScaledVector(viewDir, d);
          } else {
            // Pull back slightly (~10%) so top header & bottom legend leave clean breathing room around summit & beach
            fitPos = defaultOrbitTarget.clone().addScaledVector(viewDir, initDist * 1.12);
          }
        }
        controls.enabled = false;
        camera.position.copy(fitPos);
        camera.lookAt(fitTarget);
        camera.updateMatrixWorld(true);
        lodController?.update(camera, Math.max(lodBias, 2.1));
        const { targetW: rw, targetH: rh } = resizeRenderer();
        materialLib.updateFrame((performance.now() - startClock) / 1000, {
          depthTexture: null, camera, width: rw, height: rh, lavaCenterXZ, lavaMaxRadius,
        });
        renderer.render(scene, camera);
        const snapshot = document.createElement('canvas');
        snapshot.width = canvas.width || Math.round(width);
        snapshot.height = canvas.height || Math.round(height);
        const sctx = snapshot.getContext('2d');
        if (sctx) sctx.drawImage(canvas, 0, 0);
        const projectedStops = list.map((stop) => {
          const vector = new Vector3(stop.pos[0], stop.pos[1], stop.pos[2]).project(camera);
          return { x: (vector.x + 1) * width / 2, y: (1 - vector.y) * height / 2, visible: vector.z >= -1 && vector.z <= 1, stop };
        });
        return { mapCanvas: snapshot, projectedStops, viewportWidth: width, viewportHeight: height };
      } finally {
        camera.position.copy(savedPos);
        camera.quaternion.copy(savedQuat);
        controls.target.copy(savedTarget);
        controls.enabled = savedEnabled;
        camera.updateMatrixWorld(true);
        lodController?.update(camera, lodBias);
        depthDirty = sceneDirty = true;
        renderer.render(scene, camera);
      }
    },
    projectWorldPoints(stops = []) {
      const width = canvas.clientWidth || canvas.getBoundingClientRect().width || 1;
      const height = canvas.clientHeight || canvas.getBoundingClientRect().height || 1;
      return (Array.isArray(stops) ? stops : []).map((stop) => {
        const vector = new Vector3(stop.pos[0], stop.pos[1], stop.pos[2]).project(camera);
        return { x: (vector.x + 1) * width / 2, y: (1 - vector.y) * height / 2, visible: vector.z >= -1 && vector.z <= 1, stop };
      });
    },
    connectCustomRoute(stops = [], linkMode = 'surface') {
      const input = Array.isArray(stops) ? stops : [];
      if (input.length < 2) return { source: 'custom-route', linkMode, stops: input, path: [] };
      const directBridge = (from, to) => {
        const horizontal = Math.hypot(to.pos[0] - from.pos[0], to.pos[2] - from.pos[2]);
        const slope = Math.abs(to.pos[1] - from.pos[1]) / Math.max(1, horizontal);
        const mode = to.pos[1] < from.pos[1] - 2 ? 'drop' : slope > 1.2 ? 'steep' : slope > 0.45 ? 'climb' : 'walk';
        const count = Math.max(2, Math.ceil(Math.hypot(to.pos[0] - from.pos[0], to.pos[1] - from.pos[1], to.pos[2] - from.pos[2]) / 12));
        return Array.from({ length: count }, (_, index) => {
          const t = index / (count - 1);
          return { x: from.pos[0] + (to.pos[0] - from.pos[0]) * t, y: from.pos[1] + (to.pos[1] - from.pos[1]) * t, z: from.pos[2] + (to.pos[2] - from.pos[2]) * t, mode };
        });
      };
      const keyFor = (mode, from, to) => [mode, ...from.pos, '>', ...to.pos].map((value) => typeof value === 'number' ? Math.round(value * 2) / 2 : value).join(',');
      if (linkMode === 'surface' && !cachedSurfaceGrid) cachedSurfaceGrid = buildSurfaceGrid(terrainMeshes, bounds, { hazards: activePoints, staticBudget: 90000, instancedBudget: 24000, cellSize: 5, maxBuildMs: 220 });
      const path = [];
      for (let index = 0; index < input.length - 1; index++) {
        const from = input[index], to = input[index + 1];
        const key = keyFor(linkMode, from, to);
        let segment = customSegmentCache.get(key);
        if (!segment) {
          segment = linkMode === 'surface' ? findSurfacePath(cachedSurfaceGrid, from.pos, to.pos, { maxExpanded: 30000, maxTimeMs: 260 }) : [];
          if (!segment.length) segment = directBridge(from, to);
          customSegmentCache.set(key, segment);
        }
        if (path.length) path.push(...segment.slice(1)); else path.push(...segment);
      }
      let totalGain = 0, surfaceDistance = 0, walk = 0, climb = 0, steep = 0, gearSegments = 0;
      for (let index = 1; index < path.length; index++) {
        const previous = path[index - 1], current = path[index];
        const dy = current.y - previous.y;
        totalGain += Math.max(0, dy);
        surfaceDistance += Math.hypot(current.x - previous.x, dy, current.z - previous.z);
        const mode = current.mode || 'walk';
        if (mode === 'walk') walk += 1; else if (mode === 'climb') climb += 1; else if (mode === 'steep') steep += 1; else if (mode === 'gear') gearSegments += 1;
      }
      const steps = Math.max(1, path.length - 1);
      return { source: 'custom-route', biomeType, linkMode, stops: input, path, totalGain, surfaceDistance, walkPct: Math.round(walk / steps * 100), climbPct: Math.round(climb / steps * 100), steepPct: Math.round(steep / steps * 100), gearSegments };
    },
  };
}

export { buildSurfaceGrid, findSurfacePath };
