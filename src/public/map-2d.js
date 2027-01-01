const PALETTES = {
  Shore: ['#0d2633', '#154457'],
  Tropics: ['#0d2621', '#164536'],
  Roots: ['#141f24', '#21393f'],
  Alpine: ['#102438', '#1d4464'],
  Mesa: ['#261b14', '#462e1e'],
  Swamp: ['#181c24', '#282f3e'],
  Volcano: ['#241215', '#441e1a'],
};

const CATEGORY_COLORS = {
  amulet: '#e879f9',
  luggage: '#fbbf24',
  food: '#4ade80',
  enemy: '#f87171',
  landmark: '#38bdf8',
  gear: '#c084fc',
  default: '#94b8c4',
};

const TAU = Math.PI * 2;
const MIN_ZOOM = 0.12;
const MAX_ZOOM = 24;
const FILTERED_BIOMES = new Set(['Alpine', 'Mesa', 'Swamp', 'Volcano']);

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function easeOutCubic(value) {
  return 1 - (1 - value) ** 3;
}

function getPosition(point) {
  const pos = point?.pos || point?.position || point;
  if (!Array.isArray(pos) || pos.length < 3) return null;
  const values = pos.slice(0, 3).map(Number);
  return values.every(Number.isFinite) ? values : null;
}

function colorForPoint(point) {
  const category = String(point?.category || point?.type || '').toLowerCase();
  return point?.color || CATEGORY_COLORS[category] || CATEGORY_COLORS.default;
}

function lerpRgb(a, b, amount) {
  const t = clamp(amount, 0, 1);
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

export function createPeak2DViewer(canvas, {
  biomeType = 'Shore',
  variant = '',
  tombOpen = null,
  points = [],
  routePoints = [],
  topMapUrl = null,
  fallbackTopMapUrl = null,
  topMapBounds = null,
  labels = {},
  speedMultiplier = 1,
  onReady = null,
} = {}) {
  if (!canvas || typeof canvas.getContext !== 'function') throw new TypeError('A canvas element is required');
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('Canvas 2D unavailable');
  const isCoarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  let currentSpeedMultiplier = clamp(Number(speedMultiplier) || 1, 0.5, 5);
  const panFactor = () => (isCoarse ? 1.35 : 1) * currentSpeedMultiplier;

  const palette = PALETTES[biomeType] || PALETTES.Shore;
  const state = {
    width: 0, height: 0, ratio: 1, zoom: 1, panX: 0, panY: 0,
    dragging: false, pointerId: null, lastX: 0, lastY: 0,
    pinchDistance: 0, pinchCenter: null, disposed: false, raf: 0,
    fly: null, keys: new Set(), lastFrame: 0,
  };
  let allPoints = [];
  let activePoints = [];
  let route = [];
  let lastRouteBoxes = [];
  const ROUTE_MODE_COLORS = { start: "#22c55e", walk: "#22c55e", climb: "#fbbf24", steep: "#f97316", gear: "#ef4444", aid: "#38bdf8", drop: "#a78bfa", summit: "#f97316" };
  let boundsObj = { minX: -100, maxX: 100, minY: 0, maxY: 100, minZ: -100, maxZ: 100 };
  let baseScale = 1;
  let baseCenterX = 0;
  let baseCenterZ = 0;
  let resizeObserver = null;
  let elevCacheCanvas = null;
  let topMapImage = null;
  const hasTopMapBounds = Array.isArray(topMapBounds) && topMapBounds.length === 4 && topMapBounds.every(Number.isFinite);
  if ((topMapUrl || fallbackTopMapUrl) && typeof Image !== 'undefined') {
    const loadTopMap = (url, fallback = null) => {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.decoding = 'async';
      image.onload = () => { topMapImage = image; setBounds(allPoints); scheduleDraw(); };
      image.onerror = () => { if (fallback && fallback !== url) loadTopMap(fallback); };
      image.src = url;
    };
    loadTopMap(topMapUrl || fallbackTopMapUrl, topMapUrl ? fallbackTopMapUrl : null);
  }

  function buildElevationCache() {
    const elevationPoints = allPoints
      .map(getPosition)
      .filter((pos) => pos && !(FILTERED_BIOMES.has(biomeType) && pos[1] < 200));
    if (!elevationPoints.length) {
      elevCacheCanvas = null;
      return;
    }
    const grid = 48;
    const off = document.createElement('canvas');
    off.width = grid;
    off.height = grid;
    const octx = off.getContext('2d');
    const imgData = octx.createImageData(grid, grid);
    const data = imgData.data;
    const spanX = Math.max(1, boundsObj.maxX - boundsObj.minX);
    const spanZ = Math.max(1, boundsObj.maxZ - boundsObj.minZ);
    const spanY = Math.max(1, boundsObj.maxY - boundsObj.minY);
    const radiusSq = Math.max(spanX, spanZ) * 0.22;
    const denom = 2 * radiusSq * radiusSq;
    const cLow = [44, 154, 148];
    const cMid = [224, 162, 62];
    const cHigh = [250, 232, 168];

    for (let gy = 0; gy < grid; gy += 1) {
      const wz = boundsObj.maxZ - ((gy + 0.5) / grid) * spanZ;
      for (let gx = 0; gx < grid; gx += 1) {
        const wx = boundsObj.minX + ((gx + 0.5) / grid) * spanX;
        let weight = 0;
        let elevSum = 0;
        let maxInf = 0;
        for (let i = 0; i < elevationPoints.length; i += 1) {
          const p = elevationPoints[i];
          const dx = p[0] - wx;
          const dz = p[2] - wz;
          const inf = Math.exp(-(dx * dx + dz * dz) / denom);
          if (inf > maxInf) maxInf = inf;
          weight += inf;
          elevSum += p[1] * inf;
        }
        const avgY = weight > 1e-6 ? elevSum / weight : boundsObj.minY;
        const ratio = clamp((avgY - boundsObj.minY) / spanY, 0, 1);
        const rgb = ratio < 0.62
          ? lerpRgb(cLow, cMid, ratio / 0.62)
          : lerpRgb(cMid, cHigh, (ratio - 0.62) / 0.38);
        // Subtle stepped contour highlight rings
        const band = Math.abs(((ratio * 7) % 1) - 0.5);
        const contourBoost = band < 0.055 ? 24 : 0;
        const idx = (gy * grid + gx) * 4;
        data[idx] = Math.min(255, rgb[0] + contourBoost);
        data[idx + 1] = Math.min(255, rgb[1] + contourBoost);
        data[idx + 2] = Math.min(255, rgb[2] + contourBoost);
        data[idx + 3] = Math.round(clamp(maxInf * 0.44 + (contourBoost ? 0.08 : 0), 0, 0.46) * 255);
      }
    }
    octx.putImageData(imgData, 0, 0);
    elevCacheCanvas = off;
  }

  function setBounds(nextPoints) {
    const usable = nextPoints
      .map(getPosition)
      .filter((pos) => pos && !(FILTERED_BIOMES.has(biomeType) && pos[1] < 200));
    const source = usable.length ? usable : [[0, 0, 0]];
    const seed = hasTopMapBounds ? { minX: topMapBounds[0], maxX: topMapBounds[1], minY: Infinity, maxY: -Infinity, minZ: topMapBounds[2], maxZ: topMapBounds[3] } : null;
    const values = source.reduce((acc, pos) => {
      acc.minX = Math.min(acc.minX, pos[0]); acc.maxX = Math.max(acc.maxX, pos[0]);
      acc.minY = Math.min(acc.minY, pos[1]); acc.maxY = Math.max(acc.maxY, pos[1]);
      acc.minZ = Math.min(acc.minZ, pos[2]); acc.maxZ = Math.max(acc.maxZ, pos[2]);
      return acc;
    }, seed || { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity });
    const padX = Math.max(55, (values.maxX - values.minX) * 0.14 || 55);
    const padZ = Math.max(55, (values.maxZ - values.minZ) * 0.14 || 55);
    boundsObj = {
      minX: hasTopMapBounds ? values.minX : values.minX - padX,
      maxX: hasTopMapBounds ? values.maxX : values.maxX + padX,
      minY: values.minY,
      maxY: values.maxY,
      minZ: hasTopMapBounds ? values.minZ : values.minZ - padZ,
      maxZ: hasTopMapBounds ? values.maxZ : values.maxZ + padZ,
    };
    baseCenterX = (boundsObj.minX + boundsObj.maxX) / 2;
    baseCenterZ = (boundsObj.minZ + boundsObj.maxZ) / 2;
    const worldWidth = Math.max(1, boundsObj.maxX - boundsObj.minX);
    const worldHeight = Math.max(1, boundsObj.maxZ - boundsObj.minZ);
    baseScale = Math.min(Math.max(1, state.width - 110) / worldWidth, Math.max(1, state.height - 150) / worldHeight);
    buildElevationCache();
  }

  function worldToScreen(pos) {
    return {
      x: state.width / 2 + (pos[0] - baseCenterX) * baseScale * state.zoom + state.panX,
      y: state.height / 2 - (pos[2] - baseCenterZ) * baseScale * state.zoom + state.panY,
    };
  }

  function screenToWorld(x, y) {
    return [
      baseCenterX + (x - state.width / 2 - state.panX) / (baseScale * state.zoom),
      0,
      baseCenterZ - (y - state.height / 2 - state.panY) / (baseScale * state.zoom),
    ];
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    state.width = Math.max(1, rect.width || canvas.clientWidth || 800);
    state.height = Math.max(1, rect.height || canvas.clientHeight || 450);
    state.ratio = Math.min(2, window.devicePixelRatio || 1);
    const pixelWidth = Math.floor(state.width * state.ratio);
    const pixelHeight = Math.floor(state.height * state.ratio);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    setBounds(allPoints);
    draw();
  }

  function drawBackground() {
    const gradient = context.createRadialGradient(
      state.width * 0.5, state.height * 0.42, 0,
      state.width * 0.5, state.height * 0.5, Math.max(state.width, state.height) * 0.78,
    );
    gradient.addColorStop(0, palette[1]);
    gradient.addColorStop(1, palette[0]);
    context.fillStyle = gradient;
    context.fillRect(0, 0, state.width, state.height);
  }

  function drawTerrainLayer() {
    const frame = hasTopMapBounds
      ? { minX: topMapBounds[0], maxX: topMapBounds[1], minZ: topMapBounds[2], maxZ: topMapBounds[3] }
      : boundsObj;
    const tl = worldToScreen([frame.minX, 0, frame.maxZ]);
    const br = worldToScreen([frame.maxX, 0, frame.minZ]);
    context.save();
    if (topMapImage && hasTopMapBounds) {
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      context.drawImage(topMapImage, tl.x, tl.y, br.x - tl.x, br.y - tl.y);
      context.strokeStyle = 'rgba(226,232,240,.34)';
      context.lineWidth = 1.5;
      context.strokeRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
      const vignette = context.createRadialGradient(state.width / 2, state.height / 2, Math.min(state.width, state.height) * .22, state.width / 2, state.height / 2, Math.max(state.width, state.height) * .78);
      vignette.addColorStop(0, 'rgba(0,0,0,0)');
      vignette.addColorStop(1, 'rgba(3,8,12,.28)');
      context.fillStyle = vignette;
      context.fillRect(0, 0, state.width, state.height);
    } else {
      context.strokeStyle = 'rgba(180,220,230,.28)';
      context.lineWidth = 1;
      const cx = (tl.x + br.x) / 2;
      const cy = (tl.y + br.y) / 2;
      const radius = Math.max(Math.abs(br.x - tl.x), Math.abs(br.y - tl.y)) * .5;
      for (let ring = .2; ring <= 1; ring += .2) { context.beginPath(); context.arc(cx, cy, radius * ring, 0, TAU); context.stroke(); }
      for (let band = 0; band < 9; band += 1) {
        context.beginPath();
        for (let step = 0; step <= 80; step += 1) {
          const angle = (step / 80) * TAU;
          const r = radius * (0.16 + band * .085) * (1 + .08 * Math.sin(angle * 3 + band) + .04 * Math.cos(angle * 7));
          const x = cx + Math.cos(angle) * r; const y = cy + Math.sin(angle) * r * .72;
          if (!step) context.moveTo(x, y); else context.lineTo(x, y);
        }
        context.strokeStyle = band % 3 === 0 ? 'rgba(251,191,36,.34)' : 'rgba(148,184,196,.24)';
        context.stroke();
      }
    }
    context.restore();
  }

  function drawGrid() {
    const left = screenToWorld(0, 0)[0];
    const right = screenToWorld(state.width, 0)[0];
    const top = screenToWorld(0, 0)[2];
    const bottom = screenToWorld(0, state.height)[2];
    const step = 50;
    // Keep the grid fixed while spacing labels far enough apart at low zoom.
    const cellPixels = step * baseScale * state.zoom;
    const labelStepX = step * Math.ceil(52 / cellPixels);
    const labelStepZ = step * Math.ceil(20 / cellPixels);
    context.lineWidth = 1;
    context.font = '10px ui-monospace, SFMono-Regular, Consolas, monospace';
    for (let x = Math.floor(left / step) * step; x <= right + step; x += step) {
      const screen = worldToScreen([x, 0, 0]);
      context.strokeStyle = x === 0 ? 'rgba(251,191,36,.18)' : 'rgba(255,255,255,0.12)';
      context.beginPath();
      context.moveTo(screen.x, 0);
      context.lineTo(screen.x, state.height);
      context.stroke();
      if (x % labelStepX === 0 && screen.x >= 0 && screen.x < state.width - 96) {
        context.fillStyle = 'rgba(190,224,221,.42)';
        context.fillText(`${x}m`, screen.x + 4, state.height - 58);
      }
    }
    for (let z = Math.floor(bottom / step) * step; z <= top + step; z += step) {
      const screen = worldToScreen([0, 0, z]);
      context.strokeStyle = 'rgba(255,255,255,0.12)';
      context.beginPath();
      context.moveTo(0, screen.y);
      context.lineTo(state.width, screen.y);
      context.stroke();
      if (z % labelStepZ === 0 && screen.y > 76 && screen.y < state.height - 122) {
        context.fillStyle = 'rgba(190,224,221,.48)';
        context.fillText(`${z}m`, 8, screen.y - 4);
      }
    }
  }

  function drawScatter() {
    for (const point of allPoints) {
      const pos = getPosition(point);
      if (!pos) continue;
      const screen = worldToScreen(pos);
      if (screen.x < -8 || screen.x > state.width + 8 || screen.y < -8 || screen.y > state.height + 8) continue;
      context.globalAlpha = 1;
      context.strokeStyle = 'rgba(8,14,20,0.88)';
      context.lineWidth = 1.6;
      context.beginPath();
      context.arc(screen.x, screen.y, 3.8, 0, TAU);
      context.stroke();
      context.fillStyle = colorForPoint(point);
      context.beginPath();
      context.arc(screen.x, screen.y, 3.1, 0, TAU);
      context.fill();
    }
    context.globalAlpha = 1;
  }

  function routePosition(stop) {
    return getPosition(stop) || (Array.isArray(stop) ? stop : null);
  }

  function drawRoute() {
    lastRouteBoxes = [];
    const routeStops = Array.isArray(route) ? route : (route.stops || []);
    const path = Array.isArray(route) ? null : route.path;
    const stops = routeStops.map(routePosition).filter(Boolean);
    if (stops.length < 2) return;
    const projected = stops.map(worldToScreen);
    context.save();
    if (Array.isArray(path) && path.length >= 2) {
      const pathPoints = path.map((point) => worldToScreen(Array.isArray(point) ? point : [point.x, point.y, point.z]));
      for (let index = 1; index < pathPoints.length; index++) {
        const previous = pathPoints[index - 1]; const current = pathPoints[index];
        const point = Array.isArray(path[index]) ? { mode: path[index][3] } : path[index];
        context.strokeStyle = '#07131b'; context.lineWidth = 7.4; context.setLineDash([]); context.beginPath(); context.moveTo(previous.x, previous.y); context.lineTo(current.x, current.y); context.stroke();
        context.strokeStyle = ROUTE_MODE_COLORS[point?.mode || 'walk'] || ROUTE_MODE_COLORS.walk; context.lineWidth = 4.2; context.beginPath(); context.moveTo(previous.x, previous.y); context.lineTo(current.x, current.y); context.stroke();
      }
      path.forEach((point, index) => { if (Array.isArray(point) || !point.restLedge || index % 2) return; const ledge = worldToScreen([point.x, point.y, point.z]); context.fillStyle = '#34d399'; context.beginPath(); context.arc(ledge.x, ledge.y, 4, 0, TAU); context.fill(); });
    } else {
      context.strokeStyle = '#fbbf24'; context.lineWidth = 3; context.setLineDash([10, 7]); context.shadowColor = 'rgba(251,191,36,.75)'; context.shadowBlur = 10; context.beginPath(); projected.forEach((pt, idx) => (idx ? context.lineTo(pt.x, pt.y) : context.moveTo(pt.x, pt.y))); context.stroke();
    }
    context.restore();

    const displayPts = projected.map((pt) => ({ x: pt.x, y: pt.y }));
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 0; i < displayPts.length; i++) {
        for (let j = i + 1; j < displayPts.length; j++) {
          const dx = displayPts[j].x - displayPts[i].x;
          const dy = displayPts[j].y - displayPts[i].y;
          const dist = Math.hypot(dx, dy);
          if (dist < 30) {
            const nx = dist > 0.5 ? dx / dist : 0.7;
            const ny = dist > 0.5 ? dy / dist : -0.7;
            const push = (30 - dist) * 0.52;
            if (i > 0) { displayPts[i].x -= nx * push; displayPts[i].y -= ny * push; }
            if (j < displayPts.length - 1) { displayPts[j].x += nx * push; displayPts[j].y += ny * push; }
            else { displayPts[i].x -= nx * push; displayPts[i].y -= ny * push; }
          }
        }
      }
    }
    const placedBoxes = displayPts.map((pt) => ({ x: pt.x - 18, y: pt.y - 18, w: 36, h: 36 }));
    const collides = (box) => placedBoxes.some((b) => !(box.x + box.w <= b.x || box.x >= b.x + b.w || box.y + box.h <= b.y || box.y >= b.y + b.h));

    displayPts.forEach((point, index) => {
      const origin = projected[index];
      if (Math.hypot(point.x - origin.x, point.y - origin.y) > 4) {
        context.strokeStyle = 'rgba(251,191,36,.72)';
        context.lineWidth = 1.6;
        context.beginPath();
        context.moveTo(origin.x, origin.y);
        context.lineTo(point.x, point.y);
        context.stroke();
      }
      context.fillStyle = index === 0 ? '#065f46' : index === displayPts.length - 1 ? '#9a3412' : '#111c24';
      context.strokeStyle = index === 0 ? '#34d399' : index === displayPts.length - 1 ? '#fb923c' : '#fbbf24';
      context.lineWidth = 2.2;
      context.beginPath();
      context.arc(point.x, point.y, 12, 0, TAU);
      context.fill();
      context.stroke();
      context.fillStyle = '#fef3c7';
      context.font = 'bold 11px ui-monospace, SFMono-Regular, Consolas, monospace';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(String(index + 1), point.x, point.y);

      const stopLabel = routeStops[index]?.kind === 'ledge'
        ? `${Math.round(stops[index][1])}m`
        : (routeStops[index]?.localizedLabel || routeStops[index]?.label || routeStops[index]?.title || '');
      if (stopLabel) {
        context.font = '700 11px ui-sans-serif, system-ui, sans-serif';
        const textW = Math.ceil(context.measureText(stopLabel).width);
        const pillW = textW + 12;
        const pillH = 20;
        const candidates = [
          { x: point.x - 20 - pillW, y: point.y - pillH / 2 },
          { x: point.x + 20, y: point.y - pillH / 2 },
          { x: point.x - pillW / 2, y: point.y - 20 - pillH },
          { x: point.x - pillW / 2, y: point.y + 20 },
          { x: point.x - 18 - pillW, y: point.y - 16 - pillH },
          { x: point.x + 18, y: point.y - 16 - pillH },
          { x: point.x - 18 - pillW, y: point.y + 16 },
          { x: point.x + 18, y: point.y + 16 },
        ];
        const chosen = candidates.find((pos) => pos.x > 6 && pos.x + pillW < state.width - 6 && pos.y > 62 && pos.y + pillH < state.height - 6 && !collides({ x: pos.x, y: pos.y, w: pillW, h: pillH }));
        if (chosen) {
          placedBoxes.push({ x: chosen.x - 6, y: chosen.y - 6, w: pillW + 12, h: pillH + 12 });
          context.fillStyle = 'rgba(13,24,31,.88)';
          context.strokeStyle = index === 0 ? '#34d399' : index === displayPts.length - 1 ? '#fb923c' : 'rgba(251,191,36,.75)';
          context.lineWidth = 1.2;
          context.beginPath();
          context.roundRect(chosen.x, chosen.y, pillW, pillH, 999);
          context.fill();
          context.stroke();
          context.fillStyle = '#f8fafc';
          context.textAlign = 'left';
          context.textBaseline = 'middle';
          context.fillText(stopLabel, chosen.x + 6, chosen.y + pillH / 2 + 0.5);
        }
      }
      context.textAlign = 'start';
      context.textBaseline = 'alphabetic';

      if (index >= displayPts.length - 1) return;
      const next = displayPts[index + 1];
      const dx = next.x - point.x;
      const dy = next.y - point.y;
      const angle = Math.atan2(dy, dx);
      const midX = (point.x + next.x) / 2;
      const midY = (point.y + next.y) / 2;
      context.fillStyle = '#fbbf24';
      context.beginPath();
      context.moveTo(midX + Math.cos(angle) * 7, midY + Math.sin(angle) * 7);
      context.lineTo(midX - Math.cos(angle - 0.55) * 7, midY - Math.sin(angle - 0.55) * 7);
      context.lineTo(midX - Math.cos(angle + 0.55) * 7, midY - Math.sin(angle + 0.55) * 7);
      context.closePath();
      context.fill();

      const segPx = Math.hypot(dx, dy);
      if (segPx >= 42) {
        const delta = Math.round((stops[index + 1][1] || 0) - (stops[index][1] || 0));
        const text = `${delta >= 0 ? '+' : ''}${delta}m`;
        const pillW = 48;
        const pillH = 18;
        const gainCandidates = [
          { x: midX - pillW / 2, y: midY - 24 },
          { x: midX - pillW / 2, y: midY + 8 },
          { x: midX + 16, y: midY - pillH / 2 },
          { x: midX - 16 - pillW, y: midY - pillH / 2 },
        ];
        const chosenGain = gainCandidates.find((pos) => pos.x > 6 && pos.x + pillW < state.width - 6 && pos.y > 62 && pos.y + pillH < state.height - 6 && !collides({ x: pos.x, y: pos.y, w: pillW, h: pillH }));
        if (chosenGain) {
          placedBoxes.push({ x: chosenGain.x - 6, y: chosenGain.y - 6, w: pillW + 12, h: pillH + 12 });
          context.fillStyle = 'rgba(11,20,27,.9)';
          context.beginPath();
          context.roundRect(chosenGain.x, chosenGain.y, pillW, pillH, 9);
          context.fill();
          context.fillStyle = '#fde68a';
          context.font = 'bold 10px ui-monospace, SFMono-Regular, Consolas, monospace';
          context.textAlign = 'center';
          context.textBaseline = 'middle';
          context.fillText(text, chosenGain.x + pillW / 2, chosenGain.y + pillH / 2 + 0.5);
          context.textAlign = 'start';
          context.textBaseline = 'alphabetic';
        }
      }
    });
    lastRouteBoxes = placedBoxes;
  }

  function drawHud() {
    // Top-left tactical compass + scale bar (clear of top biome bar!)
    context.fillStyle = 'rgba(9,16,21,.76)';
    context.beginPath();
    context.roundRect(14, 14, 152, 46, 10);
    context.fill();
    context.strokeStyle = 'rgba(251,191,36,.45)';
    context.lineWidth = 1.4;
    context.beginPath();
    context.arc(36, 37, 12, 0, TAU);
    context.stroke();
    context.fillStyle = '#fde68a';
    context.font = 'bold 10px ui-monospace, SFMono-Regular, Consolas, monospace';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText('N', 36, 37);
    context.textAlign = 'start';
    context.textBaseline = 'alphabetic';

    const scaleMeters = state.zoom > 2.6 ? 50 : 100;
    const pixels = clamp(scaleMeters * baseScale * state.zoom, 30, 88);
    context.fillStyle = '#d9f2eb';
    context.font = 'bold 10px ui-monospace, SFMono-Regular, Consolas, monospace';
    context.fillText(`${labels.routeStopSummit || 'SUMMIT'} ↑`, 58, 30);
    context.strokeStyle = '#fbbf24';
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(58, 43);
    context.lineTo(58 + pixels, 43);
    context.stroke();
    context.fillStyle = '#cbd5e1';
    context.fillText(`${scaleMeters}m`, 62 + pixels, 47);

    // Bottom-left elevation ramp clearly above bottom HUD buttons (+78px)
    const barWidth = Math.min(180, Math.max(120, state.width * 0.2));
    const barX = 18;
    const barY = state.height - 96;
    const ramp = context.createLinearGradient(barX, 0, barX + barWidth, 0);
    ramp.addColorStop(0, '#2c9a94');
    ramp.addColorStop(0.58, '#e0a23e');
    ramp.addColorStop(1, '#fae8a8');
    context.fillStyle = 'rgba(8,14,18,.82)';
    context.beginPath();
    context.roundRect(barX - 8, barY - 16, barWidth + 16, 40, 8);
    context.fill();
    context.fillStyle = ramp;
    context.fillRect(barX, barY - 6, barWidth, 7);
    context.fillStyle = '#e2e8f0';
    context.font = '10px ui-monospace, SFMono-Regular, Consolas, monospace';
    context.fillText(`${Math.round(boundsObj.minY)}m`, barX, barY + 15);
    context.textAlign = 'right';
    context.fillText(`${Math.round(boundsObj.maxY)}m`, barX + barWidth, barY + 15);
    context.textAlign = 'start';
  }

  function isRoutePoint(point) {
    const stops = Array.isArray(route) ? route : (Array.isArray(route?.stops) ? route.stops : []);
    return stops.some((stop) => stop?.id === point?.id && Array.isArray(stop?.pos) && Array.isArray(point?.pos)
      && Math.hypot(stop.pos[0] - point.pos[0], stop.pos[1] - point.pos[1], stop.pos[2] - point.pos[2]) < 0.25);
  }
  function syncPins() {
    const occupied = lastRouteBoxes.slice();
    const overlaps = (box) => occupied.some((b) => !(box.x + box.w <= b.x || box.x >= b.x + b.w || box.y + box.h <= b.y || box.y >= b.y + b.h));
    for (const point of activePoints) {
      if (!point?.pin) continue;
      const pos = getPosition(point);
      if (!pos) {
        point.pin.style.visibility = 'hidden';
        continue;
      }
      const screen = worldToScreen(pos);
      const inBounds = screen.x >= -40 && screen.x <= state.width + 40 && screen.y >= -40 && screen.y <= state.height + 40;
      const visible = !(point.pin.hidden || isRoutePoint(point) || !inBounds);
      point.pin.style.visibility = visible ? 'visible' : 'hidden';
      point.pin.style.transform = `translate3d(${screen.x.toFixed(1)}px, ${screen.y.toFixed(1)}px, 0)`;
      if (!visible) continue;
      const badge = point.pin.querySelector?.('.mx-marker-badge');
      const bw = Math.max(52, badge?.offsetWidth || 116);
      const bh = Math.max(28, badge?.offsetHeight || 34);
      const shiftX = Math.ceil(bw * 0.85) + 26;
      const makeBox = (ox, oy) => ({ x: screen.x - bw * 0.5 + ox - 10, y: screen.y - 28 - bh + oy - 10, w: bw + 20, h: bh + 20 });
      const overlapArea = (box) => occupied.reduce((sum, b) => {
        const ix = Math.max(0, Math.min(box.x + box.w, b.x + b.w) - Math.max(box.x, b.x));
        const iy = Math.max(0, Math.min(box.y + box.h, b.y + b.h) - Math.max(box.y, b.y));
        return sum + ix * iy;
      }, 0);
      const offsets = [
        [0, 0],
        [-shiftX, 0],
        [shiftX, 0],
        [0, -(bh + 12)],
        [0, bh + 44],
        [-shiftX, -(bh + 10)],
        [shiftX, -(bh + 10)],
        [-shiftX, bh + 42],
        [shiftX, bh + 42],
        [-Math.round(shiftX * 1.55), 0],
        [Math.round(shiftX * 1.55), 0],
        [-Math.round(shiftX * 1.55), -(bh + 12)],
        [Math.round(shiftX * 1.55), -(bh + 12)],
        [-Math.round(shiftX * 2.1), 0],
        [Math.round(shiftX * 2.1), 0],
        [0, -(bh * 2 + 24)],
        [0, bh * 2 + 54],
      ];
      let chosen = offsets.find(([ox, oy]) => {
        const box = makeBox(ox, oy);
        return box.x >= 8 && box.x + box.w <= state.width - 8 && box.y >= 62 && box.y + box.h <= state.height - 10 && !overlaps(box);
      });
      if (!chosen) {
        chosen = offsets
          .filter(([ox, oy]) => {
            const box = makeBox(ox, oy);
            return box.x >= 4 && box.x + box.w <= state.width - 4 && box.y >= 56 && box.y + box.h <= state.height - 4;
          })
          .sort((a, b) => overlapArea(makeBox(a[0], a[1])) - overlapArea(makeBox(b[0], b[1])))[0] || offsets[0];
      }
      occupied.push(makeBox(chosen[0], chosen[1]));
      point.pin.style.setProperty?.('--mx-bx', `${chosen[0]}px`);
      point.pin.style.setProperty?.('--mx-by', `${chosen[1]}px`);
      point.pin.classList?.toggle?.('is-displaced', chosen[0] !== 0 || chosen[1] !== 0);
    }
  }

  function draw() {
    if (state.disposed || !state.width || !state.height) return;
    context.setTransform(state.ratio, 0, 0, state.ratio, 0, 0);
    drawBackground();
    drawTerrainLayer();
    drawGrid();
    drawScatter();
    drawRoute();
    drawHud();
    syncPins();
  }

  function scheduleDraw() {
    if (!state.raf) state.raf = requestAnimationFrame(() => { state.raf = 0; draw(); });
  }

  function zoomAt(factor, x = state.width / 2, y = state.height / 2) {
    const before = screenToWorld(x, y);
    state.zoom = clamp(state.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    const after = worldToScreen(before);
    state.panX += x - after.x;
    state.panY += y - after.y;
    scheduleDraw();
  }

  function zoomBy(factor) { zoomAt(Number(factor) || 1); }

  function resetView() {
    state.zoom = 1;
    state.panX = 0;
    state.panY = 0;
    state.fly = null;
    scheduleDraw();
  }

  function focusPoint(posArray) {
    const pos = getPosition(posArray);
    if (!pos) return;
    const targetZoom = clamp(Math.max(state.zoom, 1.75), MIN_ZOOM, MAX_ZOOM);
    const endPanX = -(pos[0] - baseCenterX) * baseScale * targetZoom;
    const endPanY = (pos[2] - baseCenterZ) * baseScale * targetZoom;
    state.fly = {
      start: performance.now(),
      duration: 360,
      fromX: state.panX,
      fromY: state.panY,
      fromZoom: state.zoom,
      toX: endPanX,
      toY: endPanY,
      toZoom: targetZoom,
    };
    scheduleAnimation();
  }

  function scheduleAnimation() {
    if (!state.raf) state.raf = requestAnimationFrame(animate);
  }

  function animate(now) {
    state.raf = 0;
    const elapsed = now - state.lastFrame;
    const dt = Math.min(40, elapsed || 16);
    state.lastFrame = now;
    let moving = false;
    if (state.fly) {
      const progress = clamp((now - state.fly.start) / state.fly.duration, 0, 1);
      const eased = easeOutCubic(progress);
      state.panX = state.fly.fromX + (state.fly.toX - state.fly.fromX) * eased;
      state.panY = state.fly.fromY + (state.fly.toY - state.fly.fromY) * eased;
      state.zoom = state.fly.fromZoom + (state.fly.toZoom - state.fly.fromZoom) * eased;
      moving = progress < 1;
      if (!moving) state.fly = null;
    }
    if (state.keys.size && !state.fly) {
      const boost = state.keys.has('shift') ? 2.2 : 1;
      const distance = dt * 0.45 * boost * currentSpeedMultiplier;
      if (state.keys.has('w')) state.panY += distance;
      if (state.keys.has('s')) state.panY -= distance;
      if (state.keys.has('a')) state.panX += distance;
      if (state.keys.has('d')) state.panX -= distance;
      moving = true;
    }
    draw();
    if (moving) scheduleAnimation();
  }

  function keyAllowed(event) {
    const target = event.target;
    if (target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)) return false;
    if (event.ctrlKey || event.metaKey || event.altKey) return false;
    const board = canvas.closest?.('.mx-board');
    const rect = canvas.getBoundingClientRect();
    return Boolean(board && board.contains(document.activeElement))
      || (rect.height > 120 && rect.bottom > 160 && rect.top < window.innerHeight - 100);
  }

  function onKeyDown(event) {
    if (!keyAllowed(event)) return;
    const key = event.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'shift'].includes(key)) {
      state.keys.add(key);
      event.preventDefault();
      scheduleAnimation();
    } else if (event.code === 'Space' || key === 'e') {
      event.preventDefault();
      zoomAt(1.1);
    } else if (key === 'q' || key === 'c') {
      event.preventDefault();
      zoomAt(0.91);
    }
  }

  function onKeyUp(event) {
    state.keys.delete(event.key.toLowerCase());
  }

  function onBlur() {
    state.keys.clear();
    state.dragging = false;
  }

  function onPointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    canvas.focus?.({ preventScroll: true });
    canvas.setPointerCapture?.(event.pointerId);
    state.dragging = true;
    state.pointerId = event.pointerId;
    state.lastX = event.clientX;
    state.lastY = event.clientY;
    state.fly = null;
  }

  function onPointerMove(event) {
    if (!state.dragging || (state.pointerId !== null && event.pointerId !== state.pointerId)) return;
    const factor = panFactor();
    state.panX += (event.clientX - state.lastX) * factor;
    state.panY += (event.clientY - state.lastY) * factor;
    state.lastX = event.clientX;
    state.lastY = event.clientY;
    scheduleDraw();
  }

  function onPointerUp() {
    state.dragging = false;
    state.pointerId = null;
  }

  function onWheel(event) {
    event.preventDefault();
    const rect = canvas.getBoundingClientRect();
    zoomAt(Math.exp(-event.deltaY * 0.0012), event.clientX - rect.left, event.clientY - rect.top);
  }

  function onTouchStart(event) {
    if (event.touches.length !== 2) return;
    const [a, b] = event.touches;
    state.pinchDistance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    state.pinchCenter = { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 };
  }

  function onTouchMove(event) {
    if (event.touches.length !== 2 || !state.pinchDistance) return;
    event.preventDefault();
    const [a, b] = event.touches;
    const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    const center = { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 };
    const rect = canvas.getBoundingClientRect();
    const factor = panFactor();
    state.panX += (center.x - state.pinchCenter.x) * factor;
    state.panY += (center.y - state.pinchCenter.y) * factor;
    zoomAt(distance / state.pinchDistance, center.x - rect.left, center.y - rect.top);
    state.pinchDistance = distance;
    state.pinchCenter = center;
  }

  function onTouchEnd() {
    state.pinchDistance = 0;
    state.pinchCenter = null;
  }

  function setPoints(nextPoints = []) {
    allPoints = Array.isArray(nextPoints) ? nextPoints : [];
    activePoints = allPoints;
    setBounds(allPoints);
    scheduleDraw();
  }

  function setRoutePoints(nextRoute = []) {
    route = Array.isArray(nextRoute) ? nextRoute : (nextRoute || []);
    scheduleDraw();
  }

  function setSpeedMultiplier(mult) {
    currentSpeedMultiplier = clamp(Number(mult) || 1, 0.5, 5);
  }

  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('touchstart', onTouchStart, { passive: true });
  canvas.addEventListener('touchmove', onTouchMove, { passive: false });
  canvas.addEventListener('touchend', onTouchEnd, { passive: true });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);
  } else {
    window.addEventListener('resize', resize);
  }

  setPoints(points);
  setRoutePoints(routePoints);
  resize();
  queueMicrotask(() => onReady?.({ hasWallsToggle: false }));

  function dispose() {
    state.disposed = true;
    if (state.raf) cancelAnimationFrame(state.raf);
    resizeObserver?.disconnect();
    window.removeEventListener('resize', resize);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerUp);
    canvas.removeEventListener('wheel', onWheel);
    canvas.removeEventListener('touchstart', onTouchStart);
    canvas.removeEventListener('touchmove', onTouchMove);
    canvas.removeEventListener('touchend', onTouchEnd);
    elevCacheCanvas = null;
  }

  return {
    dispose,
    resetView,
    zoomBy,
    focusPoint,
    focusRoutePoint: (posArray) => focusPoint(posArray),
    setCameraMode: () => {},
    getCameraMode: () => '2d',
    setWallsVisible: () => {},
    hasWallsToggle: () => false,
    setPoints,
    setRoutePoints,
    setSpeedMultiplier,
    getBounds: () => boundsObj,
    getCameraState: () => ({ mode: '2d', quality: '2d', zoom: state.zoom, panX: state.panX, panY: state.panY }),
    pickTerrainPoint(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      const [wx, , wz] = screenToWorld(clientX - rect.left, clientY - rect.top);
      let wy = (boundsObj.minY + boundsObj.maxY) / 2;
      let nearest = Infinity;
      for (const point of allPoints) {
        const pos = getPosition(point);
        if (!pos) continue;
        const distance = Math.hypot(pos[0] - wx, pos[2] - wz);
        if (distance < nearest && distance <= 60) { nearest = distance; wy = pos[1]; }
      }
      return { pos: [Math.round(wx * 10) / 10, Math.round(wy * 10) / 10, Math.round(wz * 10) / 10], normalY: 1 };
    },
    captureFrameCanvas() { draw(); return canvas; },
    captureRouteExport(stops = []) {
      const savedZoom = state.zoom, savedPanX = state.panX, savedPanY = state.panY;
      try {
        state.zoom = 1; state.panX = 0; state.panY = 0;
        draw();
        const snapshot = document.createElement('canvas');
        snapshot.width = canvas.width;
        snapshot.height = canvas.height;
        const sctx = snapshot.getContext('2d');
        if (sctx) sctx.drawImage(canvas, 0, 0);
        const projectedStops = (Array.isArray(stops) ? stops : []).map((stop) => {
          const pt = worldToScreen(stop.pos);
          return { x: pt.x, y: pt.y, visible: pt.x >= 0 && pt.x <= state.width && pt.y >= 0 && pt.y <= state.height, stop };
        });
        return { mapCanvas: snapshot, projectedStops, viewportWidth: state.width, viewportHeight: state.height };
      } finally {
        state.zoom = savedZoom; state.panX = savedPanX; state.panY = savedPanY;
        draw();
      }
    },
    projectWorldPoints(stops = []) {
      const width = canvas.clientWidth || state.width || 1;
      const height = canvas.clientHeight || state.height || 1;
      return (Array.isArray(stops) ? stops : []).map((stop) => {
        const point = worldToScreen(stop.pos);
        return { x: point.x, y: point.y, visible: point.x >= 0 && point.x <= width && point.y >= 0 && point.y <= height, stop };
      });
    },
    connectCustomRoute(stops = [], linkMode = 'direct') {
      const input = Array.isArray(stops) ? stops : [];
      const path = [];
      let totalGain = 0;
      let surfaceDistance = 0;
      input.forEach((stop, index) => {
        if (index) {
          const previous = input[index - 1];
          totalGain += Math.max(0, stop.pos[1] - previous.pos[1]);
          surfaceDistance += Math.hypot(stop.pos[0] - previous.pos[0], stop.pos[1] - previous.pos[1], stop.pos[2] - previous.pos[2]);
        }
        path.push({ x: stop.pos[0], y: stop.pos[1], z: stop.pos[2], mode: index === 0 ? 'start' : index === input.length - 1 ? 'summit' : 'walk' });
      });
      return { source: 'custom-route', biomeType, linkMode, stops: input, path, totalGain, surfaceDistance };
    },
  };
}
