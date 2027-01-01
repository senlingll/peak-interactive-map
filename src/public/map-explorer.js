import {
  BIOME_STAGE_LABELS,
  CATEGORY_COLORS,
  CATEGORY_ORDER,
  DEFAULT_HIGHLIGHTED_ITEMS,
  routeStopMatchesEntry,
  buildSmartRoute,
  computeBiomeIntel,
  formatVariantName,
  getBiomeFromManifest,
  getResetWindow,
  loadBiomeBundle,
  loadLevelManifest,
  cachedGeometry,
  detectRecommendedTier,
  loadLevelsIndex,
  loadMaterialsBundle,
  prefetchGeometryBuffer,
  loadVerifiedRoutes, loadPrecomputedClimbRoutes, getVerifiedRoutesForBiome, exportRouteAsVerifiedDraft, importRouteFromJson,
} from './map-source.js?v=20261230-custom-v8';
import { createPeak2DViewer } from './map-2d.js?v=20261230-custom-v8';
import { localizeMapItemLabel } from './map-item-labels.js?v=20261230-custom-v8';
import { MAX_CUSTOM_STOPS, buildCustomRouteShareUrl, clearCustomRouteDraft, composeRoutePosterCanvas, exportRoutePng, loadCustomRouteDraft, normalizeCustomStop, readCustomRouteFromSearch, saveCustomRouteDraft, sanitizeText } from './map-custom-route.js?v=20261230-custom-v8';

const MAP_3D_MODULE_URL = '/map-3d.js?v=20261230-custom-v8';
const MAP_RENDER_MODE_KEY = 'peak-map-render-mode-v3';
const MAP_SPEED_KEY = 'peak-map-speed-v1';

function detectDefaultTier() {
  const params = new URLSearchParams(location.search);
  const requested = params.get('tier') || params.get('mode');
  if (['2d', 'lite', 'hd'].includes(requested)) return requested;
  try {
    const stored = localStorage.getItem(MAP_RENDER_MODE_KEY);
    if (['2d', 'lite', 'hd'].includes(stored)) return stored;
  } catch { /* ignore storage errors */ }
  const env = {
    userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints, innerWidth,
    coarsePointer: window.matchMedia?.('(pointer: coarse)').matches,
    hardwareConcurrency: navigator.hardwareConcurrency, deviceMemory: navigator.deviceMemory,
    connection: navigator.connection,
  };
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
  if (!gl) return '2d';
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) || '' : '';
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return detectRecommendedTier({ ...env, renderer });
}


const FALLBACK_GLYPHS = {
  amulet: 'M12 2 5 8l7 14 7-14-7-6Z',
  luggage: 'M4 8h16v11H4V8Zm5-3h6v3H9V5Z',
  food: 'M12 3c4 0 7 4 7 9s-3 9-7 9-7-4-7-9 3-9 7-9Z',
  enemy: 'M12 3 2 20h20L12 3Zm0 6v5m0 3h.01',
  landmark: 'M4 21h16M6 21V9a6 6 0 0 1 12 0v12',
  gear: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.7-3.7a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9l-3.7 3.7Z',
  'tomb-entrance': 'M3 21h18M6 18V9a6 6 0 1 1 12 0v9H6Zm4-9h4m-2-2v6',
  belltower: 'M5 11a7 7 0 0 1 14 0l2 6H3l2-6Zm5 9a2 2 0 0 0 4 0M12 4V2',
  mirage: 'M3 16c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 11c2-2 4-2 6 0s4 2 6 0 4-2 6 0',
  start: 'M5 21V4m0 0h11l-2.5 4L16 12H5',
  ledge: 'M4 17h16M7 13l3 3 7-7',
  summit: 'M3 20 10 7l4 6 3-4 4 11H3Z',
  midpoint: 'M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm0 4v6m-3-3h6',
};

const EYE_SVG = '<svg class="mx-icon" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Zm10-3a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z"/></svg>';

const CATEGORY_LABEL_KEYS = {
  amulet: 'catAmulet',
  luggage: 'catLuggage',
  food: 'catFood',
  enemy: 'catEnemy',
  landmark: 'catLandmark',
  gear: 'catGear',
};

function makeFallbackIcon(id, category) {
  const path = FALLBACK_GLYPHS[id] || FALLBACK_GLYPHS[category] || FALLBACK_GLYPHS.gear;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', path);
  svg.append(p);
  return svg;
}

function makeItemIcon(item, size = 20) {
  if (item.iconUrl) {
    const img = document.createElement('img');
    img.src = item.iconUrl;
    img.alt = '';
    img.width = size;
    img.height = size;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.onerror = () => {
      img.replaceWith(makeFallbackIcon(item.id || item.kind, item.category));
    };
    return img;
  }
  return makeFallbackIcon(item.id || item.kind, item.category);
}

function startExplorer(root) {
  const get = (sel) => root.querySelector(sel);
  const action = (name) => get(`[data-mx="${name}"]`);
  const section = root.closest('[data-daily-map]') || document;
  const labels = JSON.parse(root.dataset.labels || '{}');
  const initialScene = JSON.parse(root.dataset.scene || '{}');
  const pageLocale = (document.documentElement.dataset.locale || root.dataset.locale || initialScene.locale || 'en').toLowerCase();
  let pendingCustomRoute = readCustomRouteFromSearch(location.search);

  const board = get('.mx-board');
  let canvas = get('.mx-model');
  const pointsLayer = get('.mx-points');
  const biomeBar = get('.mx-biome-bar');
  const categoriesHost = get('[data-mx-categories]');
  const searchInput = get('.mx-search input');
  const sidebarTitle = get('[data-mx-sidebar-title]');
  const emptyEl = get('.mx-empty');
  const loadingBox = get('[data-mx-loading]');
  const loadingText = loadingBox.querySelector('.mx-loading-text');
  const loadingFill = get('[data-mx-progress]');
  const retryBtn = action('retry');
  const materialsPill = get('[data-mx-materials-pill]');
  const pillLabel = materialsPill.querySelector('span:last-child');
  const materialText = pillLabel.textContent;
  const upgradeText = ({ zh: '正在升级高清…', es: 'Mejorando a HD…', ja: 'HD に切り替え中…', ko: 'HD로 전환 중…', de: 'HD wird geladen…', fr: 'Passage en HD…', pt: 'Carregando HD…', it: 'Passaggio a HD…' })[pageLocale] || 'Upgrading HD…';
  const legendEl = get('[data-mx-legend]');
  const wallsBtn = action('toggleWalls');
  const tombBadge = get('[data-mx-tomb]');
  const selectionBar = get('.mx-selection');
  const selectionInfoBtn = action('selectionInfo');
  const detailSheet = get('[data-mx-detail]');
  const catalogLists = [...root.querySelectorAll('[data-mx-items]')];
  const showFoundInput = action('showFound');
  const touchFlight = get('[data-mx-touch-flight]');
  const joyBase = get('[data-mx-joy]');
  const joyKnob = get('[data-mx-joy-knob]');
  const touchUpBtn = get('[data-mx-touch-up]');
  const touchDownBtn = get('[data-mx-touch-down]');
  const touchBoostBtn = get('[data-mx-touch-boost]');
  const speedBtn = action('speedCycle');

  const statusPill = section.querySelector('[data-map-status]');
  const levelChip = section.querySelector('[data-mx-level-chip]');
  const dateTimeEl = section.querySelector('[data-map-date]');
  const routeReadable = section.querySelector('[data-map-route]');
  const shareTextEl = section.querySelector('[data-map-share-text]');
  const dayLabelBtn = section.querySelector('[data-mx="todayDay"]');
  const prevDayBtn = section.querySelector('[data-mx="prevDay"]');
  const nextDayBtn = section.querySelector('[data-mx="nextDay"]');
  const dayPopover = section.querySelector('[data-mx-day-popover]');
  const daySchedule = section.querySelector('[data-mx-day-schedule]');
  const jumpDateInput = section.querySelector('[data-mx="jumpDate"]');
  const jumpLevelInput = section.querySelector('[data-mx="jumpLevel"]');
  const jumpLevelGoBtn = section.querySelector('[data-mx="jumpLevelGo"]');
  const backToTodayBtn = section.querySelector('[data-mx="backToToday"]');
  const intelStats = get('[data-mx-intel-stats]');
  const hazardBadge = get('[data-mx-hazard-badge]');
  const routePanel = get('[data-mx-route-panel]');
  const routeList = get('[data-mx-route-list]');
  const routeCount = get('[data-mx-route-count]');
  const routePresetsWrap = get('.mx-route-presets');
  const objectiveList = section.querySelector('.daily-map-objective ul');

  let dayOffset = 0;
  const urlParams = new URLSearchParams(window.location.search);
  const queryLevel = urlParams.get('level');
  const queryDate = urlParams.get('date');
  const parsedLevel = queryLevel !== null && /^\d+$/.test(queryLevel) ? Number(queryLevel) : null;
  let overrideLevel = parsedLevel !== null && parsedLevel >= 0 && parsedLevel < 208 ? parsedLevel : null;
  if (queryDate && /^\d{4}-\d{2}-\d{2}$/.test(queryDate)) {
    const parsedTarget = Date.parse(`${queryDate}T17:00:00Z`);
    if (!Number.isNaN(parsedTarget) && (overrideLevel === null || getResetWindow(parsedTarget, 0).levelIndex === overrideLevel)) {
      dayOffset = Math.round((parsedTarget - getResetWindow(Date.now(), 0).startMs) / 86400000);
    }
  }
  let pendingQueryBiome = (urlParams.get('biome') || '').trim().toLowerCase();
  const rawQueryPreset = (urlParams.get('preset') || '').trim().toLowerCase();
  let pendingQueryPreset = ['safe', 'landmarks', 'loot', 'amulet', 'belltowers'].includes(rawQueryPreset) ? rawQueryPreset : '';

  let currentWindow = getResetWindow(Date.now(), dayOffset);
  let activeLevel = pendingCustomRoute?.level >= 0 && pendingCustomRoute.level < 208 ? pendingCustomRoute.level : (overrideLevel ?? currentWindow.levelIndex);
  let activeManifest = null;
  let stageIdx = 0;
  let activeBiomeType = pendingCustomRoute?.biome || initialScene.biomes?.[0] || 'Shore';
  let panelMode = 'markers';
  let viewer = null;
  let renderTier = detectDefaultTier();
  let routeStops = [];
  let activeRouteData = null;
  let customTitle = pendingCustomRoute?.route?.title || '';
  let customLinkMode = pendingCustomRoute?.route?.linkMode || 'surface';
  let isEditingRoute = false;
  let activeStopKind = 'ledge';
  let undoSnapshots = [];
  let pointerDown = null;
  let pendingViewerPreset = '';
  const verifiedBar = get('[data-mx-verified-bar]');
  const resetRouteState = () => { activeRouteData = null; customTitle = ''; isEditingRoute = false; setEditorVisibility(); };
  const syncEditorControls = () => {
    root.querySelectorAll('[data-mx-stop-kind]').forEach((item) => item.setAttribute('aria-pressed', String(item.dataset.mxStopKind === activeStopKind)));
    root.querySelectorAll('[data-link-mode]').forEach((item) => item.setAttribute('aria-pressed', String(item.dataset.linkMode === customLinkMode)));
  };
  const setEditorVisibility = () => {
    get('.mx-viewport')?.classList.toggle('is-editing', isEditingRoute);
    routePanel?.classList.toggle('is-editing', isEditingRoute);
    const banner = get('[data-mx-edit-banner]');
    if (banner) { banner.hidden = !isEditingRoute; banner.textContent = labels.routeEditBanner || 'Click the map to add stops'; }
    const controls = get('[data-mx-editor-controls]');
    if (controls) controls.hidden = !isEditingRoute;
    const editBtn = action('editRoute');
    if (editBtn) {
      editBtn.setAttribute('aria-pressed', String(isEditingRoute));
      editBtn.textContent = isEditingRoute ? (labels.routeEditDone || 'Done') : (labels.routeEditBtn || 'Edit Route');
    }
    syncEditorControls();
  };
  const saveDraft = () => saveCustomRouteDraft(localStorage, activeLevel, activeBiomeType, { title: customTitle, linkMode: customLinkMode, stops: routeStops });
  const connectCustomRoute = () => {
    activeRouteData = viewer?.connectCustomRoute?.(routeStops, customLinkMode) || { source: 'custom-route', biomeType: activeBiomeType, linkMode: customLinkMode, stops: routeStops, path: [] };
    activeRouteData = { ...activeRouteData, source: 'custom-route', sharedFromUrl: false, title: customTitle, linkMode: customLinkMode };
    viewer?.setRoutePoints(activeRouteData);
  };
  const pushUndo = () => { undoSnapshots.push(routeStops.map((stop) => ({ ...stop, pos: [...stop.pos] }))); if (undoSnapshots.length > 30) undoSnapshots.shift(); };
  const enterEditMode = (stops = null) => {
    if (stops) routeStops = stops.map((stop, index) => normalizeCustomStop(stop, index)).filter(Boolean);
    else if (routeStops.length) routeStops = routeStops.map((stop, index) => normalizeCustomStop(stop, index)).filter(Boolean);
    else { const draft = loadCustomRouteDraft(localStorage, activeLevel, activeBiomeType); if (draft) { customTitle = draft.title; customLinkMode = draft.linkMode; routeStops = draft.stops; } }
    undoSnapshots = [];
    isEditingRoute = true;
    connectCustomRoute();
    setEditorVisibility();
    renderRoutePanel();
  };
  const exitEditMode = () => { isEditingRoute = false; setEditorVisibility(); renderRoutePanel(); };
  const addCustomPoint = (pos, kind = activeStopKind, note = '') => {
    if (!pos || routeStops.length >= MAX_CUSTOM_STOPS) return false;
    pushUndo();
    const effectiveKind = kind === 'start' && routeStops.length > 0 ? 'ledge' : kind;
    const kindKey = 'routeKind' + effectiveKind[0].toUpperCase() + effectiveKind.slice(1);
    const created = normalizeCustomStop({ pos, kind: effectiveKind, note, label: labels[kindKey] || effectiveKind }, routeStops.length);
    if (!created) return false;
    routeStops.push(created);
    if (effectiveKind === 'start') {
      activeStopKind = 'ledge';
      syncEditorControls();
    }
    connectCustomRoute();
    saveDraft();
    renderRoutePanel();
    return true;
  };
  const bindEditorCanvas = () => {
    if (!canvas) return;
    canvas.addEventListener('pointerdown', (event) => { pointerDown = { clientX: event.clientX, clientY: event.clientY, timeStamp: event.timeStamp, button: event.button }; });
    canvas.addEventListener('pointerup', (event) => {
      const down = pointerDown; pointerDown = null;
      if (!isEditingRoute || !down || down.button !== 0 || event.button !== 0) return;
      if (Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) >= 5 || event.timeStamp - down.timeStamp >= 380) return;
      addCustomPoint(viewer?.pickTerrainPoint?.(event.clientX, event.clientY)?.pos);
    });
  };
  const applyPendingCustomRoute = () => {
    if (!pendingCustomRoute?.route?.stops?.length || !viewer) return;
    const pending = pendingCustomRoute;
    pendingCustomRoute = null;
    customTitle = pending.route.title || '';
    customLinkMode = pending.route.linkMode || 'surface';
    routeStops = pending.route.stops.map((stop, index) => normalizeCustomStop(stop, index)).filter(Boolean);
    activeRouteData = { ...viewer.connectCustomRoute?.(routeStops, customLinkMode), source: 'custom-route', sharedFromUrl: true, title: customTitle, linkMode: customLinkMode };
    syncEditorControls();
    renderRoutePanel();
    switchTab('route');
  };
  const formatRouteStopLabel = (stop, index) => {
    if (stop.note) return stop.note;
    const ledgeNum = routeStops.slice(0, index + 1).filter((candidate) => candidate.kind === 'ledge' || (candidate.kind === 'start' && candidate !== routeStops[0])).length;
    if (stop.kind === 'start' && index === 0) return labels.routeStopStart || 'Base Entry';
    if (stop.kind === 'summit') return labels.routeStopSummit || 'Summit';
    if (stop.kind === 'ledge' || stop.kind === 'start') return (labels.routeStopLedge || 'Rest Ledge #{n}').replace('{n}', String(Math.max(1, ledgeNum)));
    if (stop.kind === 'gear') return labels.routeKindGear || 'Gear';
    if (stop.kind === 'hazard') return labels.routeKindHazard || 'Hazard';
    return localizeMapItemLabel(stop.id, pageLocale, stop.label);
  };
  const formatRouteLegMode = (legMode) => ({
    walk: labels.routeModeWalk,
    climb: labels.routeModeClimb,
    steep: labels.routeModeSteep,
    gear: labels.routeModeGear,
    aid: labels.routeModeAid,
  })[legMode];
  const verifiedRoutesPromise = loadVerifiedRoutes();
  let activeIntel = null;
  let loadController = null;
  let materialsPromise = renderTier !== '2d' ? loadMaterialsBundle() : null;
  let map3dModulePromise = renderTier !== '2d' ? import(MAP_3D_MODULE_URL) : null;
  materialsPromise?.catch(() => {});
  map3dModulePromise?.catch(() => {});
  const levelsIndexPromise = loadLevelsIndex();
  let wallsVisible = true;
  let selectedEntry = null;
  let slowLoadTimer = null;
  let routeLoadToken = 0;

  let highlightedIds = new Set(DEFAULT_HIGHLIGHTED_ITEMS);
  const routeParam = urlParams.get('route');
  const routeIds = routeParam ? routeParam.split(',').map((value) => decodeURIComponent(value)).filter(Boolean) : [];
  let initialRoutePending = routeIds.length > 0;

  function syncRouteSuppression() {
    for (const entry of activeEntries) {
      const suppressed = routeStops.some((stop) => routeStopMatchesEntry(stop, entry));
      entry.pin?.classList.toggle('is-route-suppressed', suppressed);
    }
  }
  let speedMultiplier = 1;
  try {
    const savedSpeed = Number(localStorage.getItem(MAP_SPEED_KEY));
    if (Number.isFinite(savedSpeed) && savedSpeed >= 1 && savedSpeed <= 3) speedMultiplier = savedSpeed;
  } catch { /* ignore storage errors */ }
  const speedTitle = () => (labels.speedTitle || 'Touch speed: {n}\u00d7').replace('{n}', String(speedMultiplier));
  function syncSpeedButton() {
    if (!speedBtn) return;
    speedBtn.dataset.speed = String(speedMultiplier);
    speedBtn.querySelector('span').textContent = `${speedMultiplier}\u00d7`;
    speedBtn.setAttribute('aria-label', speedTitle());
    speedBtn.title = speedTitle();
  }
  root._mxController = { getViewer: () => viewer, getTier: () => renderTier, getRoute: () => routeStops, getRouteData: () => activeRouteData, getSpeedMultiplier: () => speedMultiplier, isEditing: () => isEditingRoute, addCustomPoint, getShareUrl: () => buildCustomRouteShareUrl(location.href, { level: activeLevel, biomeType: activeBiomeType, route: { title: customTitle, linkMode: customLinkMode, stops: routeStops } }) };
  syncSpeedButton();
  let activeEntries = [];
  const flyIndexById = new Map();
  let detailDataPromise = null;
  let detailOpen = false;
  let detailTrigger = null;
  let detailRequestToken = 0;
  const detailText = (key, fallback) => labels[key] || fallback;
  function detailButton(label, actionName, className) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'mx-detail-action ' + (className || ''); button.dataset.detailAction = actionName; button.textContent = label; return button;
  }
  function appendDetailSection(parent, title, value, asParagraph = false) {
    if (!value || (Array.isArray(value) && !value.length)) return;
    const section = document.createElement('section');
    section.className = 'mx-detail-section';
    const heading = document.createElement('h4');
    heading.textContent = title;
    section.append(heading);
    if (asParagraph && !Array.isArray(value)) {
      const para = document.createElement('p');
      para.className = 'mx-detail-summary';
      para.textContent = String(value);
      section.append(para);
    } else {
      const list = document.createElement('ul');
      list.className = 'mx-detail-list';
      for (const entry of (Array.isArray(value) ? value : [value])) {
        const item = document.createElement('li');
        item.textContent = typeof entry === 'object' ? (entry.summary || entry.value || '') : String(entry);
        list.append(item);
      }
      section.append(list);
    }
    parent.append(section);
  }
  function closeDetail(options = {}) {
    if (!detailSheet) return;
    detailOpen = false;
    detailSheet.hidden = true;
    detailSheet.replaceChildren();
    root.querySelectorAll('.mx-info-btn[aria-expanded="true"]').forEach((button) => {
      button.setAttribute('aria-expanded', 'false');
      button.classList.remove('is-active');
    });
    if (options.restoreFocus !== false) detailTrigger?.focus?.();
    detailTrigger = null;
  }
  async function loadDetailData() {
    if (detailDataPromise) return detailDataPromise;
    const supportedLocale = ['en', 'zh', 'es', 'ja', 'ko', 'de'].includes(pageLocale) ? pageLocale : 'en';
    const load = async (locale) => {
      const response = await fetch(`/map-data/item-details/${locale}.json?v=20261230-detail-v2`, { credentials: 'same-origin' });
      if (!response.ok) throw new Error('detail data ' + response.status);
      return response.json();
    };
    detailDataPromise = load(supportedLocale).catch(async () => {
      if (supportedLocale === 'en') throw new Error('detail data unavailable');
      return load('en');
    }).catch((error) => {
      detailDataPromise = null;
      throw error;
    });
    return detailDataPromise;
  }
  function fallbackDetail(detailId, trigger) {
    const entry = activeEntries.find((candidate) => candidate.id === detailId);
    const label = entry?.label || trigger?.dataset.mxCatalogItem || detailId;
    const cat = entry?.category || 'gear';
    return {
      id: detailId,
      mapId: entry?.id || detailId,
      name: label,
      canonicalName: label,
      category: cat,
      categoryLabel: labels[CATEGORY_LABEL_KEYS[cat]] || detailText('catGear', 'Gear & tools'),
      stats: [],
      summary: detailText('detailFallback', 'This item is present on the current map.'),
      effects: [detailText('detailFallbackEffects', 'Use the map marker and current biome information as the source of truth.')],
      tips: [detailText('detailFallbackTips', 'Keep the item accessible and confirm live patch behavior in-game.')],
      sourceNote: detailText('detailSourceNote', 'Confirm live patch changes in-game.'),
    };
  }
  function renderDetail(detail, trigger) {
    if (!detailSheet) return;
    detailSheet.replaceChildren();
    const header = document.createElement('div');
    header.className = 'mx-detail-header';
    const back = detailButton('← ' + detailText('detailBack', 'Back'), 'back', 'mx-detail-back');
    const close = detailButton('×', 'close', 'mx-detail-close');
    close.setAttribute('aria-label', detailText('close', 'Close'));
    const iconBox = document.createElement('span');
    iconBox.className = 'mx-detail-icon';
    iconBox.append(makeItemIcon({ id: detail.id, category: detail.category, iconUrl: detail.iconUrl }, 36));
    const titleWrap = document.createElement('div');
    titleWrap.className = 'mx-detail-title';
    const title = document.createElement('h3');
    title.textContent = detail.name || detail.canonicalName;
    titleWrap.append(title);
    if (pageLocale !== 'en' && detail.canonicalName && detail.canonicalName !== detail.name) {
      const canonical = document.createElement('small');
      canonical.textContent = detail.canonicalName;
      titleWrap.append(canonical);
    }
    header.append(back, iconBox, titleWrap, close);

    const meta = document.createElement('div');
    meta.className = 'mx-detail-meta';
    const category = document.createElement('span');
    category.className = 'mx-detail-pill';
    category.style.setProperty('--m-color', CATEGORY_COLORS[detail.category] || '#226957');
    category.textContent = detail.categoryLabel || detail.category;
    meta.append(category);
    const mapId = detail.mapId || detail.id;
    const instances = activeEntries.filter((entry) => entry.id === mapId);
    if (instances.length) {
      const spawn = document.createElement('span');
      spawn.className = 'mx-detail-pill mx-detail-spawn-pill';
      spawn.textContent = detailText('detailSpawns', '{n} map spawns').replace('{n}', String(instances.length));
      meta.append(spawn);
    }

    const actions = document.createElement('div');
    actions.className = 'mx-detail-actions';
    if (instances.length) {
      actions.append(
        detailButton(detailText('detailLocate', 'Locate'), 'locate'),
        detailButton(detailText('addToRoute', 'Add to route'), 'route'),
      );
      const toggle = detailButton(
        highlightedIds.has(mapId) ? detailText('detailHide', 'Hide on map') : detailText('detailShow', 'Show on map'),
        'toggle',
      );
      toggle.setAttribute('aria-pressed', String(highlightedIds.has(mapId)));
      actions.append(toggle);
    }

    const body = document.createElement('div');
    body.className = 'mx-detail-body';
    appendDetailSection(body, detailText('detailOverview', 'Overview'), detail.summary, true);
    appendDetailSection(body, detailText('detailEffects', 'Effects & mechanics'), detail.effects);
    appendDetailSection(body, detailText('detailCooking', 'Cooking behavior'), detail.cooking);
    appendDetailSection(body, detailText('detailTips', 'Practical tips'), detail.tips);

    const stats = Array.isArray(detail.stats) ? detail.stats : Object.entries(detail.stats || {}).map(([key, value]) => ({ key, label: key, value }));
    if (stats.length) {
      const section = document.createElement('section');
      section.className = 'mx-detail-section mx-detail-stats';
      const heading = document.createElement('h4');
      heading.textContent = detailText('detailStats', 'Stats');
      const grid = document.createElement('div');
      grid.className = 'mx-detail-stat-grid';
      stats.forEach((stat) => {
        const chip = document.createElement('span');
        const sep = pageLocale === 'zh' || pageLocale === 'ja' ? '：' : ': ';
        chip.textContent = `${stat.label}${sep}${Array.isArray(stat.value) ? stat.value.join(', ') : stat.value}`;
        grid.append(chip);
      });
      section.append(heading, grid);
      body.prepend(section);
    }

    const note = document.createElement('p');
    note.className = 'mx-detail-source';
    note.textContent = detail.sourceNote || detailText('detailSourceNote', 'Confirm live patch changes in-game.');
    detailSheet.append(header, meta);
    if (instances.length) detailSheet.append(actions);
    detailSheet.append(body, note);
    detailSheet.dataset.detailId = detail.id;
    detailSheet.hidden = false;
    detailOpen = true;
    detailTrigger = trigger || null;
    back.focus();
  }
  async function openDetail(detailId, trigger) {
    if (!detailSheet || !detailId) return;
    const requestToken = ++detailRequestToken;
    root.querySelectorAll('.mx-info-btn[aria-expanded="true"]').forEach((button) => {
      button.setAttribute('aria-expanded', 'false');
      button.classList.remove('is-active');
    });
    detailOpen = true;
    detailTrigger = trigger || null;
    detailSheet.hidden = false;
    detailSheet.replaceChildren();
    const loading = document.createElement('p');
    loading.className = 'mx-detail-loading';
    loading.textContent = detailText('detailLoading', 'Loading item details…');
    detailSheet.append(loading);
    try {
      const data = await loadDetailData();
      if (requestToken !== detailRequestToken || !detailOpen) return;
      const canonicalId = data.items?.[detailId] ? detailId : data.aliases?.[detailId];
      renderDetail(data.items?.[canonicalId] || fallbackDetail(detailId, trigger), trigger);
      if (trigger?.classList.contains('mx-info-btn')) {
        trigger.setAttribute('aria-expanded', 'true');
        trigger.classList.add('is-active');
      }
    } catch {
      if (requestToken === detailRequestToken && detailOpen) renderDetail(fallbackDetail(detailId, trigger), trigger);
    }
  }
  detailSheet?.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-detail-action]');
    if (!button) return;
    const actionName = button.dataset.detailAction;
    if (actionName === 'back' || actionName === 'close') { closeDetail(); return; }
    const data = await loadDetailData().catch(() => ({ items: {}, aliases: {} }));
    const requestedId = detailSheet.dataset.detailId;
    const canonicalId = data.items?.[requestedId] ? requestedId : data.aliases?.[requestedId] || requestedId;
    const detail = data.items?.[canonicalId] || fallbackDetail(canonicalId);
    const mapId = detail.mapId || detail.id;
    const instances = activeEntries.filter((entry) => entry.id === mapId);
    if (actionName === 'locate' && instances.length) {
      const index = ((flyIndexById.get(mapId) ?? -1) + 1) % instances.length;
      flyIndexById.set(mapId, index);
      highlightedIds.add(mapId);
      syncVisibility();
      selectEntry(instances[index], true);
      const toggleBtn = detailSheet.querySelector('[data-detail-action="toggle"]');
      if (toggleBtn) {
        toggleBtn.textContent = detailText('detailHide', 'Hide on map');
        toggleBtn.setAttribute('aria-pressed', 'true');
      }
    } else if (actionName === 'route' && instances.length) {
      addRouteStop(instances[(flyIndexById.get(mapId) ?? 0) % instances.length]);
    } else if (actionName === 'toggle' && instances.length) {
      const visible = highlightedIds.has(mapId);
      if (visible) highlightedIds.delete(mapId);
      else highlightedIds.add(mapId);
      syncVisibility();
      button.textContent = visible ? detailText('detailShow', 'Show on map') : detailText('detailHide', 'Hide on map');
      button.setAttribute('aria-pressed', String(!visible));
    }
  });
  root.addEventListener('click', (event) => {
    const link = event.target.closest('[data-mx-catalog-item][data-mx-detail-id]');
    if (link && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      openDetail(link.dataset.mxDetailId, link);
    }
  });
  selectionInfoBtn?.addEventListener('click', () => {
    if (!selectedEntry) return;
    board.classList.remove('is-sidebar-collapsed');
    action('toggleSidebar')?.setAttribute('aria-pressed', 'false');
    openDetail(selectedEntry.id, selectionInfoBtn);
  });

  const storageKey = 'peak-map-3d-found-v2';
  let foundKeys = new Set();
  function loadFoundForLevel(lvl) {
    foundKeys = new Set();
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
      if (saved && saved.level === lvl && Array.isArray(saved.keys)) {
        foundKeys = new Set(saved.keys);
      }
    } catch { /* ignore storage errors */ }
  }
  function saveFound() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ level: activeLevel, keys: [...foundKeys] }));
    } catch { /* ignore */ }
  }

  function formatDateDisplay(isoDate) {
    const dt = new Date(`${isoDate}T12:00:00Z`);
    if (Number.isNaN(dt.valueOf())) return isoDate;
    try {
      return new Intl.DateTimeFormat(document.documentElement.lang || 'en', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }).format(dt);
    } catch {
      return isoDate;
    }
  }

  function updateHeaderState() {
    currentWindow = getResetWindow(Date.now(), dayOffset);
    activeLevel = overrideLevel ?? currentWindow.levelIndex;
    loadFoundForLevel(activeLevel);

    if (statusPill) {
      statusPill.dataset.state = dayOffset === 0 ? 'current' : dayOffset > 0 ? 'upcoming' : 'past';
      statusPill.textContent = dayOffset === 0
        ? (labels.currentMap || 'Current map')
        : dayOffset > 0
          ? (labels.comingUp || 'Coming up')
          : (labels.pastMap || 'Archive map');
    }
    if (levelChip) {
      levelChip.textContent = `${labels.levelLabel || 'Level'} #${activeLevel}`;
    }
    if (dateTimeEl) {
      dateTimeEl.dateTime = currentWindow.dateKey;
      dateTimeEl.textContent = formatDateDisplay(currentWindow.dateKey);
    }
    if (dayLabelBtn) {
      if (dayOffset === 0) dayLabelBtn.textContent = labels.today || 'Today';
      else if (dayOffset === 1) dayLabelBtn.textContent = labels.tomorrow || 'Tomorrow';
      else if (dayOffset === -1) dayLabelBtn.textContent = labels.yesterday || 'Yesterday';
      else dayLabelBtn.textContent = `${dayOffset > 0 ? '+' : ''}${dayOffset}d`;
    }
    if (jumpDateInput) jumpDateInput.value = currentWindow.dateKey;
    if (jumpLevelInput) jumpLevelInput.value = String(activeLevel);
  }

  function biomeDisplayName(biomeType) {
    return labels[`biome${biomeType}`] || BIOME_STAGE_LABELS[biomeType]?.en || biomeType;
  }

  function findBiomeIndexByQuery(biomes, query) {
    if (!query || !Array.isArray(biomes)) return -1;
    const alias = query === 'gloom' || query === 'citadel'
      ? 'swamp'
      : query === 'caldera' || query === 'kiln' || query === 'the kiln'
        ? 'volcano'
        : query;
    return biomes.findIndex((item) => String(item.biomeType || '').toLowerCase() === alias);
  }

  function jumpToStage(targetIdx) {
    if (!activeManifest || targetIdx < 0 || targetIdx >= activeManifest.biomes.length) return;
    if (targetIdx !== stageIdx || !viewer) {
      stageIdx = targetIdx;
      routeStops = [];
      resetRouteState();
      initialRoutePending = false;
      pendingQueryPreset = '';
      loadActiveBiome();
    }
    root.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function updateDailyObjective(manifest) {
    if (!objectiveList || !manifest || !Array.isArray(manifest.biomes)) return;
    const biomes = manifest.biomes;
    const mesaIdx = biomes.findIndex((b) => b.biomeType === 'Mesa');
    const alpineIdx = biomes.findIndex((b) => b.biomeType === 'Alpine');
    const stage4 = biomes[3];
    const frag = document.createDocumentFragment();

    const makeJumpBtn = (biomeType, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mx-obj-jump';
      btn.textContent = (labels.objInspectBiome || 'Inspect {biome} →')
        .replace('{biome}', biomeDisplayName(biomeType));
      btn.onclick = () => jumpToStage(idx);
      return btn;
    };

    if (mesaIdx >= 0) {
      const li1 = document.createElement('li');
      const strong1 = document.createElement('strong');
      strong1.textContent = (labels.objVerified || 'Verified for Level #{n}')
        .replace('{n}', String(activeLevel));
      li1.append(
        strong1,
        document.createTextNode(' ' + (labels.objMesaActive || 'Mesa is active on this route — inspect Tomb Entrance and Capybara Oasis.') + ' '),
        makeJumpBtn('Mesa', mesaIdx),
      );
      frag.append(li1);

      const tombOpen = biomes[mesaIdx].tombOpen;
      if (tombOpen === true || tombOpen === false) {
        const li2 = document.createElement('li');
        const badge = document.createElement('strong');
        badge.className = 'mx-obj-badge';
        badge.dataset.state = tombOpen ? 'open' : 'blocked';
        badge.textContent = tombOpen
          ? (labels.tombOpen || 'Tomb open')
          : (labels.tombBlocked || 'Tomb blocked');
        const detail = tombOpen
          ? (labels.objTombOpenDetail || 'Tomb is OPEN on this seed! Enter the temple for the Golden Bing Bong (Ancient Idol) — true exit is directly below the entrance ramp (weight 50; Kiln or Citadel lava both unlock 24 Karat).')
          : (labels.objTombBlockedDetail || 'Tomb is BLOCKED on this seed — skip searching the canyon entrance.');
        li2.append(badge, document.createTextNode(' ' + detail));
        frag.append(li2);
      }
    } else {
      const li1 = document.createElement('li');
      const strong1 = document.createElement('strong');
      strong1.textContent = labels.objNoMesaLabel || 'No Mesa on this seed';
      li1.append(
        strong1,
        document.createTextNode(' ' + (labels.objNoMesaDetail || 'Stage 3 is Alpine (no Tomb today) — check Alpine for the Capybara Hot Spring.')),
      );
      if (alpineIdx >= 0) {
        li1.append(document.createTextNode(' '), makeJumpBtn('Alpine', alpineIdx));
      }
      frag.append(li1);
    }

    if (stage4?.biomeType === 'Swamp') {
      const li4 = document.createElement('li');
      const strong4 = document.createElement('strong');
      strong4.textContent = biomeDisplayName('Swamp');
      li4.append(
        strong4,
        document.createTextNode(' ' + (labels.objSwampDetail || 'Bring a light source for Gloom fog, track 5 Belltowers, and collect 4 Amulets for Nadir.') + ' '),
        makeJumpBtn('Swamp', 3),
      );
      frag.append(li4);
    } else if (stage4?.biomeType === 'Volcano') {
      const li4 = document.createElement('li');
      const strong4 = document.createElement('strong');
      strong4.textContent = biomeDisplayName('Volcano');
      li4.append(
        strong4,
        document.createTextNode(' ' + (labels.objVolcanoDetail || 'Stockpile chain/rope launchers for The Kiln; lava also unlocks the 24 Karat badge.') + ' '),
        makeJumpBtn('Volcano', 3),
      );
      frag.append(li4);
    }

    objectiveList.replaceChildren(frag);
  }

  let belltowersBtn = root.querySelector('[data-mx-preset="belltowers"]');
  if (!belltowersBtn && routePresetsWrap) {
    belltowersBtn = document.createElement('button');
    belltowersBtn.type = 'button';
    belltowersBtn.dataset.mxPreset = 'belltowers';
    belltowersBtn.textContent = labels.presetBelltowers || '5 Belltowers';
    belltowersBtn.hidden = true;
    routePresetsWrap.append(belltowersBtn);
  }

  function renderBiomeTabs(biomes) {
    const frag = document.createDocumentFragment();
    biomes.forEach((b, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mx-biome-tab';
      btn.dataset.mxStage = String(idx);
      btn.dataset.biome = b.biomeType;
      btn.setAttribute('aria-pressed', String(idx === stageIdx));

      const num = document.createElement('span');
      num.className = 'mx-biome-num';
      num.textContent = `0${idx + 1}`;

      const copyWrap = document.createElement('span');
      copyWrap.className = 'mx-biome-copy';
      const titleEl = document.createElement('strong');
      titleEl.textContent = biomeDisplayName(b.biomeType);
      copyWrap.append(titleEl);

      const cleanVariant = formatVariantName(b.variant, pageLocale);
      if (cleanVariant) {
        const sub = document.createElement('small');
        sub.textContent = cleanVariant;
        copyWrap.append(sub);
      }

      btn.append(num, copyWrap);
      btn.onclick = () => {
        if (idx === stageIdx && viewer) return;
        stageIdx = idx;
        routeStops = [];
        resetRouteState();
        initialRoutePending = false;
        pendingQueryPreset = '';
        loadActiveBiome();
      };
      frag.append(btn);
    });
    biomeBar.replaceChildren(frag);

    const routeStr = biomes.map((b) => {
      const base = biomeDisplayName(b.biomeType);
      const v = formatVariantName(b.variant, pageLocale);
      return v ? `${base} (${v})` : base;
    }).join(' → ');
    if (routeReadable) routeReadable.textContent = routeStr;
    if (shareTextEl) shareTextEl.value = `PEAK Level #${activeLevel}: ${routeStr}`;
  }

  function setLoading(visible, text = '', percent = null, showRetry = false) {
    loadingBox.hidden = !visible;
    if (text) loadingText.textContent = text;
    if (percent !== null) {
      loadingFill.style.width = `${Math.max(4, Math.min(100, percent))}%`;
    }
    retryBtn.hidden = !showRetry;
    loadingBox.classList.toggle('is-error', showRetry);
  }

  function selectEntry(entry, flyTo = false) {
    selectedEntry?.pin?.classList.remove('is-selected');
    selectedEntry = entry;
    selectionBar.hidden = !entry;
    if (selectionInfoBtn) {
      selectionInfoBtn.hidden = !entry;
      if (entry) {
        const text = `${detailText('detailInfo', 'Item details')}: ${entry.title}`;
        selectionInfoBtn.title = text;
        selectionInfoBtn.setAttribute('aria-label', text);
      }
    }
    if (!entry) return;
    entry.pin.classList.add('is-selected');
    selectionBar.querySelector('strong').textContent = entry.title;
    const isFound = foundKeys.has(entry.key);
    const markBtn = action('mark');
    markBtn.setAttribute('aria-pressed', String(isFound));
    markBtn.querySelector('span').textContent = isFound ? labels.undo : labels.mark;
    if (flyTo && viewer) viewer.focusPoint(entry.pos);
  }

  function stepSelected(dir) {
    const visible = activeEntries.filter((e) => !e.pin.hidden);
    if (!visible.length) return;
    const idx = visible.indexOf(selectedEntry);
    const next = visible[(idx + dir + visible.length) % visible.length];
    if (next) selectEntry(next, true);
  }

  function buildMarkersAndSidebar(items) {
    const countById = new Map();
    const groupsById = new Map();
    for (const item of items) {
      countById.set(item.id, (countById.get(item.id) || 0) + 1);
      if (!groupsById.has(item.id)) {
        groupsById.set(item.id, { ...item, label: localizeMapItemLabel(item.id, pageLocale, item.label), englishLabel: item.label, instances: [] });
      }
    }

    const indexById = new Map();
    const pinFrag = document.createDocumentFragment();
    activeEntries = items.map((item) => {
      const idx = (indexById.get(item.id) || 0) + 1;
      indexById.set(item.id, idx);
      const totalOfId = countById.get(item.id) || 1;
      const key = `${activeLevel}/${activeBiomeType}/${item.id}/${idx}`;
      const localizedLabel = localizeMapItemLabel(item.id, pageLocale, item.label);
      const title = totalOfId > 1 ? `${localizedLabel} #${idx}` : localizedLabel;

      const pin = document.createElement('button');
      pin.type = 'button';
      pin.className = 'mx-marker';
      if (totalOfId > 1 && !DEFAULT_HIGHLIGHTED_ITEMS.has(item.id)) pin.classList.add('is-compact');
      pin.style.setProperty('--m-color', item.color);
      pin.setAttribute('aria-label', title);
      pin.title = title;

      const dot = document.createElement('span');
      dot.className = 'mx-marker-dot';
      const stem = document.createElement('span');
      stem.className = 'mx-marker-stem';
      const badge = document.createElement('span');
      badge.className = 'mx-marker-badge';

      const iconBox = document.createElement('span');
      iconBox.className = 'mx-marker-icon';
      iconBox.append(makeItemIcon(item, 18));
      badge.append(iconBox);

      const textSpan = document.createElement('span');
      textSpan.className = 'mx-marker-label';
      textSpan.textContent = DEFAULT_HIGHLIGHTED_ITEMS.has(item.id) && totalOfId > 1 ? title : localizedLabel;
      badge.append(textSpan);

      pin.append(dot, stem, badge);

      const entry = {
        ...item,
        index: idx,
        key,
        title,
        pin,
        search: `${item.id} ${localizedLabel} ${item.label} ${item.category}`.toLowerCase(),
      };
      pin.onclick = (ev) => {
        ev.stopPropagation();
        selectEntry(entry === selectedEntry ? null : entry, false);
      };
      groupsById.get(item.id).instances.push(entry);
      pinFrag.append(pin);
      return entry;
    });

    pointsLayer.replaceChildren(pinFrag);
    syncRouteSuppression();
    viewer?.setPoints(activeEntries);

    // Build 6-category collapsible sidebar
    const catFrag = document.createDocumentFragment();
    for (const cat of CATEGORY_ORDER) {
      const catGroups = [...groupsById.values()]
        .filter((g) => g.category === cat)
        .sort((a, b) => a.label.localeCompare(b.label));
      if (!catGroups.length) continue;

      const totalInstances = catGroups.reduce((s, g) => s + g.instances.length, 0);
      const details = document.createElement('details');
      details.className = 'mx-cat';
      details.dataset.cat = cat;
      details.open = true;

      const summary = document.createElement('summary');
      const dot = document.createElement('span');
      dot.className = 'mx-cat-dot';
      dot.style.background = CATEGORY_COLORS[cat];
      const nameSpan = document.createElement('span');
      nameSpan.className = 'mx-cat-name';
      nameSpan.textContent = labels[CATEGORY_LABEL_KEYS[cat]] || cat;
      const countBadge = document.createElement('span');
      countBadge.className = 'mx-cat-count';
      countBadge.textContent = String(totalInstances);
      summary.append(dot, nameSpan, countBadge);

      const rowsWrap = document.createElement('div');
      rowsWrap.className = 'mx-cat-rows';

      for (const group of catGroups) {
        const row = document.createElement('div');
        row.className = 'mx-item-row';
        row.dataset.itemId = group.id;
        row.dataset.search = `${group.id} ${group.label} ${group.englishLabel || group.label} ${cat}`.toLowerCase();

        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'mx-item-toggle';
        toggleBtn.setAttribute('aria-pressed', String(highlightedIds.has(group.id)));

        const ic = document.createElement('span');
        ic.className = 'mx-item-ic';
        ic.style.setProperty('--m-color', group.color);
        ic.append(makeItemIcon(group, 22));

        const lbl = document.createElement('span');
        lbl.className = 'mx-item-name';
        lbl.textContent = group.label;

        const qty = document.createElement('span');
        qty.className = 'mx-item-qty';
        qty.textContent = String(group.instances.length);

        toggleBtn.append(ic, lbl, qty);
        toggleBtn.onclick = () => {
          if (highlightedIds.has(group.id)) highlightedIds.delete(group.id);
          else highlightedIds.add(group.id);
          syncVisibility();
        };

        const flyBtn = document.createElement('button');
        flyBtn.type = 'button';
        flyBtn.className = 'mx-fly-btn';
        flyBtn.title = labels.flyTo || 'Move camera to item';
        flyBtn.setAttribute('aria-label', `${labels.flyTo || 'Move camera to'} ${group.label}`);
        flyBtn.innerHTML = EYE_SVG;
        flyBtn.onclick = () => {
          highlightedIds.add(group.id);
          const prevIdx = flyIndexById.get(group.id) ?? -1;
          const nextIdx = (prevIdx + 1) % group.instances.length;
          flyIndexById.set(group.id, nextIdx);
          syncVisibility();
          selectEntry(group.instances[nextIdx], true);
        };

        const infoBtn = document.createElement('button');
        infoBtn.type = 'button';
        infoBtn.className = 'mx-info-btn';
        infoBtn.innerHTML = '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="M12 11v6m0-10v.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"/></svg>';
        infoBtn.title = `${detailText('detailInfo', 'Item details')}: ${group.label}`;
        infoBtn.setAttribute('aria-label', `${detailText('detailInfo', 'Item details')}: ${group.label}`);
        infoBtn.setAttribute('aria-expanded', 'false');
        infoBtn.onclick = (event) => { event.stopPropagation(); openDetail(group.id, infoBtn); };

        const routeBtn = document.createElement('button');
        routeBtn.type = 'button';
        routeBtn.className = 'mx-route-add-btn';
        routeBtn.textContent = '+';
        routeBtn.title = labels.addToRoute || 'Add to route';
        routeBtn.setAttribute('aria-label', `${labels.addToRoute || 'Add to route'} ${group.label}`);
        routeBtn.onclick = () => addRouteStop(group.instances[((flyIndexById.get(group.id) ?? -1) + 1) % group.instances.length]);
        row.append(toggleBtn, flyBtn, infoBtn, routeBtn);
        rowsWrap.append(row);
      }

      details.append(summary, rowsWrap);
      catFrag.append(details);
    }

    categoriesHost.replaceChildren(catFrag);
    syncVisibility();
  }

  function renderRoutePanel() {
    syncRouteSuppression();
    const titleInput = get('[data-mx-custom-title]');
    if (titleInput && document.activeElement !== titleInput) titleInput.value = customTitle;
    pointsLayer.querySelectorAll('.mx-route-marker').forEach((pin) => pin.remove());
    routeStops.forEach((stop, index) => {
      const pin = document.createElement('button');
      pin.type = 'button';
      pin.className = stop.kind === 'ledge' ? 'mx-route-marker is-ledge' : 'mx-route-marker';
      pin.dataset.routeIndex = String(index);
      pin.dataset.routeColor = index === 0 ? 'start' : index === routeStops.length - 1 ? 'finish' : (stop.kind === 'ledge' ? 'ledge' : 'mid');
      pin.innerHTML = '<span class="mx-route-marker-number"></span><span class="mx-route-marker-label"></span>';
      const localizedStopName = formatRouteStopLabel(stop, index);
      stop.localizedLabel = localizedStopName;
      pin.querySelector('.mx-route-marker-number').textContent = String(index + 1);
      pin.querySelector('.mx-route-marker-label').textContent = stop.note ? stop.note : (stop.kind === 'ledge' ? `${Math.round(stop.pos[1])}m` : localizedStopName);
      pin.setAttribute('aria-label', `${index + 1}. ${localizedStopName}`);
      pin.onclick = (event) => {
        event.stopPropagation();
        viewer?.focusPoint(stop.pos);
        pointsLayer.querySelectorAll('.mx-route-marker').forEach((candidate) => candidate.classList.remove('is-selected'));
        pin.classList.add('is-selected');
      };
      stop.pin = pin;
      pointsLayer.append(pin);
    });
    if (routeCount) routeCount.textContent = String(routeStops.length);
    if (!routeList) return;
    let gain = 0;
    let distance = 0;
    routeStops.forEach((stop, index) => {
      const previous = routeStops[index - 1];
      if (previous) {
        gain += Math.max(0, Math.round(stop.pos[1] - previous.pos[1]));
        distance += Math.hypot(stop.pos[0] - previous.pos[0], stop.pos[1] - previous.pos[1], stop.pos[2] - previous.pos[2]);
      }
    });
    get('[data-mx-route-stops]')?.replaceChildren(document.createTextNode(String(routeStops.length)));
    gain = Number.isFinite(activeRouteData?.totalGain) ? activeRouteData.totalGain : gain;
    distance = Number.isFinite(activeRouteData?.surfaceDistance) ? activeRouteData.surfaceDistance : distance;
    get('[data-mx-route-gain]')?.replaceChildren(document.createTextNode('+' + Math.round(gain) + 'm'));
    get('[data-mx-route-dist]')?.replaceChildren(document.createTextNode(Math.round(distance) + 'm'));
    const meta = get('[data-mx-route-meta]');
    if (meta) {
      meta.hidden = !routeStops.length;
      const source = get('[data-mx-route-source]');
      if (source) { source.textContent = ({ 'physics-3d': labels.routeSourcePhysics || '3D Terrain Physics', 'verified-run': labels.routeSourceVerified || 'Verified Player Run', 'imported-track': labels.routeSourceImported || 'Imported Track', 'waypoint-only': labels.routeSourceWaypoints || 'Waypoint Preview', custom: labels.routeSourceCustom || 'Custom Pins', 'custom-route': activeRouteData?.sharedFromUrl ? (labels.routeSourceShared || 'Shared Custom Route') : (labels.routeSourceCustom || 'Custom Pins') })[activeRouteData?.source || 'custom'] || labels.routeSourceCustom || 'Custom Pins'; source.dataset.source = activeRouteData?.source || 'custom'; }
      const titleEl = get('[data-mx-route-title]');
      if (titleEl) {
        const displayTitle = activeRouteData?.title || '';
        titleEl.hidden = !displayTitle;
        titleEl.textContent = displayTitle;
      }
      const sharedActions = get('[data-mx-shared-actions]');
      if (sharedActions) sharedActions.hidden = !activeRouteData?.sharedFromUrl;
      const summary = get('[data-mx-route-summary]');
      if (summary) {
        const sourceKind = activeRouteData?.source || 'custom';
        const isCustom = sourceKind === 'custom-route';
        const hasStats = sourceKind === 'physics-3d' || sourceKind === 'verified-run';
        const corridor = activeRouteData?.corridorSide === 'left' ? labels.routeCorridorLeft : activeRouteData?.corridorSide === 'right' ? labels.routeCorridorRight : labels.routeCorridorCenter;
        const parts = hasStats
          ? [
              corridor,
              (labels.routeLedgesCount || '{n} rest ledges').replace('{n}', String(activeRouteData?.restLedgeCount || 0)),
              (labels.routeWalkShare || '{n}% walk').replace('{n}', String(activeRouteData?.walkPct || 0)),
              activeRouteData?.gearSegments > 0 ? (labels.routeGearWarn || '{n} gear pitch').replace('{n}', String(activeRouteData.gearSegments)) : (labels.routeNoGear || 'No gear needed'),
            ]
          : isCustom
            ? [
                activeRouteData?.linkMode === 'direct' ? (labels.routeLinkDirect || 'Direct') : (labels.routeLinkSurface || 'Surface'),
                `${routeStops.length} ${labels.routeStops || 'Stops'}`,
                `+${Math.round(gain)}m`,
                ...(Number.isFinite(activeRouteData?.walkPct) ? [(labels.routeWalkShare || '{n}% walk').replace('{n}', String(activeRouteData.walkPct))] : []),
              ]
            : [(labels.routeStopsSummary || '{n} stops').replace('{n}', String(routeStops.length)), `+${Math.round(gain)}m`];
        summary.replaceChildren();
        if (routeStops.length) {
          summary.className = 'mx-route-summary-chips';
          for (const part of parts.filter(Boolean)) {
            const chip = document.createElement('span');
            chip.className = 'mx-route-chip';
            chip.textContent = part;
            summary.append(chip);
          }
        }
      }
      const sourceLink = get('[data-mx-route-source-link]');
      if (sourceLink) { sourceLink.hidden = !activeRouteData?.sourceUrl; if (activeRouteData?.sourceUrl) { sourceLink.href = activeRouteData.sourceUrl; sourceLink.textContent = labels.routeSourceProof || 'Watch proof →'; } }
    }
    routeList.replaceChildren();
    if (!routeStops.length) {
      const empty = document.createElement('p');
      empty.className = 'mx-route-empty';
      empty.textContent = labels.routeEmpty || 'Pin waypoints to plan a climb.';
      routeList.append(empty);
    }
    routeStops.forEach((stop, index) => {
      const row = document.createElement('div');
      row.className = 'mx-route-stop';
      row.innerHTML = '<b class="mx-route-step">' + (index + 1) + '</b><span class="mx-route-stop-icon"></span><span class="mx-route-stop-copy"><strong></strong><small></small></span><button type="button" data-route-action="fly"></button><button type="button" data-route-action="up">↑</button><button type="button" data-route-action="down">↓</button><button type="button" data-route-action="remove">×</button>';
      row.querySelector('.mx-route-stop-icon').append(makeItemIcon(stop, 18));
      const localizedStopLabel = formatRouteStopLabel(stop, index); row.querySelector('strong').textContent = localizedStopLabel; const localizedLegMode = formatRouteLegMode(stop.legMode); if (localizedLegMode) { const pill = document.createElement('span'); pill.className = 'mx-route-difficulty'; pill.dataset.mode = stop.legMode; pill.textContent = localizedLegMode; row.querySelector('.mx-route-stop-copy').append(pill); }
      const previous = routeStops[index - 1];
      const delta = previous ? Math.round(stop.pos[1] - previous.pos[1]) : 0;
      const deltaStr = `${delta >= 0 ? '+' : ''}${delta}m`;
      if (isEditingRoute) {
        const noteInput = document.createElement('input');
        noteInput.type = 'text';
        noteInput.className = 'mx-stop-note-input';
        noteInput.maxLength = 16;
        noteInput.placeholder = labels.routeNotePlaceholder || 'Add a note';
        noteInput.value = stop.note || '';
        noteInput.setAttribute('aria-label', `${localizedStopLabel} ${labels.routeNotePlaceholder || 'note'}`);
        noteInput.addEventListener('input', () => { stop.note = sanitizeText(noteInput.value, 16); saveDraft(); });
        noteInput.addEventListener('change', () => { stop.note = sanitizeText(noteInput.value, 16); saveDraft(); renderRoutePanel(); });
        row.querySelector('.mx-route-stop-copy').append(noteInput);
      }
      row.querySelector('small').textContent = `${Math.round(stop.pos[1])}m · ${deltaStr}`;
      const flyStopBtn = row.querySelector('[data-route-action="fly"]');
      flyStopBtn.innerHTML = EYE_SVG;
      flyStopBtn.title = labels.flyTo || 'Move camera to item';
      flyStopBtn.setAttribute('aria-label', `${labels.flyTo || 'Move camera to'} ${localizedStopLabel}`);
      flyStopBtn.onclick = () => viewer?.focusPoint(stop.pos);
      const upBtn = row.querySelector('[data-route-action="up"]');
      upBtn.setAttribute('aria-label', 'Move stop up');
      upBtn.disabled = index === 0;
      upBtn.onclick = () => moveRouteStop(index, -1);
      const downBtn = row.querySelector('[data-route-action="down"]');
      downBtn.setAttribute('aria-label', 'Move stop down');
      downBtn.disabled = index === routeStops.length - 1;
      downBtn.onclick = () => moveRouteStop(index, 1);
      const removeBtn = row.querySelector('[data-route-action="remove"]');
      removeBtn.title = labels.removeFromRoute || 'Remove stop';
      removeBtn.setAttribute('aria-label', `${labels.removeFromRoute || 'Remove stop'} ${localizedStopLabel}`);
      removeBtn.onclick = () => { pushUndo(); routeStops.splice(index, 1); connectCustomRoute(); saveDraft(); renderRoutePanel(); };
      routeList.append(row);
    });
    viewer?.setRoutePoints(activeRouteData || routeStops);
    if (verifiedBar) { verifiedRoutesPromise.then((dataset) => { const list = getVerifiedRoutesForBiome(dataset, activeLevel, activeBiomeType); verifiedBar.hidden = !list.length; verifiedBar.replaceChildren(); if (!list.length) return; const physics = document.createElement('button'); physics.type = 'button'; physics.className = 'mx-route-verified-chip'; physics.textContent = labels.routeSourcePhysics || '3D Terrain Physics'; physics.onclick = () => applyRoutePreset('safe'); verifiedBar.append(physics); list.forEach((route) => { const button = document.createElement('button'); button.type = 'button'; button.className = 'mx-route-verified-chip'; button.textContent = `${route.title} · ${route.author}`; button.onclick = () => { activeRouteData = { ...route, source: 'verified-run' }; routeStops = route.stops; renderRoutePanel(); }; verifiedBar.append(button); }); }).catch(() => { verifiedBar.hidden = true; }); }
  }
  function moveRouteStop(index, delta) {
    const target = index + delta;
    if (target < 0 || target >= routeStops.length) return;
    if (isEditingRoute || activeRouteData?.source === 'custom-route') {
      pushUndo();
      [routeStops[index], routeStops[target]] = [routeStops[target], routeStops[index]];
      connectCustomRoute();
      saveDraft();
      renderRoutePanel();
      return;
    }
    [routeStops[index], routeStops[target]] = [routeStops[target], routeStops[index]];
    resetRouteState();
    renderRoutePanel();
  }
  function addRouteStop(entry) {
    if (!entry || routeStops.some((stop) => stop.key === entry.key)) return;
    routeStops.push({ key: entry.key, id: entry.id, label: entry.title || entry.label, pos: entry.pos, category: entry.category, color: entry.color, iconUrl: entry.iconUrl || '' });
    resetRouteState();
    renderRoutePanel();
    routeCount?.classList.add('is-pulse');
    setTimeout(() => routeCount?.classList.remove('is-pulse'), 400);
  }
  function updateIntel(bundle) {
    activeIntel = computeBiomeIntel(bundle.items, bundle);
    if (hazardBadge) {
      hazardBadge.dataset.hazard = activeIntel.hazardLevel;
      const key = 'hazard' + activeIntel.hazardLevel[0].toUpperCase() + activeIntel.hazardLevel.slice(1);
      hazardBadge.textContent = labels[key] || activeIntel.hazardLevel;
    }
    if (intelStats) {
      intelStats.textContent = [
        `${activeIntel.amulets} ${labels.catAmulet || 'Amulets'}`,
        `${activeIntel.ancientLuggage} ${labels.intelAncient || 'Ancient'}`,
        `${activeIntel.bigLuggage} ${labels.intelBig || 'Big'}`,
        `${activeIntel.minY}m → ${activeIntel.maxY}m`,
      ].join(' · ');
    }
  }
  function updateTierButtons() {
    const names = { '2d': 'tier2d', lite: 'tierLite', hd: 'tierHd' };
    for (const tier of Object.keys(names)) action(names[tier])?.setAttribute('aria-pressed', String(tier === renderTier));
    get('.mx-viewport')?.classList.toggle('is-2d', renderTier === '2d');
    get('.mx-seg')?.toggleAttribute('hidden', renderTier === '2d');
    syncTouchFlightVisibility();
  }
  async function setRenderTier(tier) {
    if (!['2d', 'lite', 'hd'].includes(tier)) return;
    renderTier = tier;
    try { localStorage.setItem(MAP_RENDER_MODE_KEY, tier); } catch { /* ignore storage errors */ }
    updateTierButtons();
    await loadActiveBiome();
  }

  function syncVisibility() {
    const query = searchInput.value.trim().toLowerCase();
    const showFound = showFoundInput.checked;

    // Sync wiki catalog list
    const activeCatalog = catalogLists.find((el) => el.dataset.mxBiome === activeBiomeType) || catalogLists[0];
    let catalogMatches = 0;
    catalogLists.forEach((el) => { el.hidden = el !== activeCatalog; });
    if (activeCatalog) {
      for (const link of activeCatalog.children) {
        const hit = !query || (link.dataset.search || link.textContent).toLowerCase().includes(query);
        link.hidden = panelMode === 'items' && !hit;
        if (!link.hidden) catalogMatches += 1;
      }
    }

    // Sync sidebar category rows
    let visibleRows = 0;
    for (const catEl of categoriesHost.querySelectorAll('.mx-cat')) {
      let catVisible = 0;
      for (const row of catEl.querySelectorAll('.mx-item-row')) {
        const id = row.dataset.itemId;
        const active = highlightedIds.has(id);
        const match = !query || row.dataset.search.includes(query);
        row.hidden = !match;
        row.classList.toggle('is-active', active);
        const btn = row.querySelector('.mx-item-toggle');
        if (btn) btn.setAttribute('aria-pressed', String(active));
        if (match) {
          catVisible += 1;
          visibleRows += 1;
        }
      }
      catEl.hidden = catVisible === 0;
    }

    syncRouteSuppression();

    // Sync 3D pins
    let foundCount = 0;
    let shownPins = 0;
    for (const entry of activeEntries) {
      const isFound = foundKeys.has(entry.key);
      if (isFound) foundCount += 1;
      const isHighlighted = highlightedIds.has(entry.id);
      const matchQuery = !query || entry.search.includes(query);
      const hidden = !isHighlighted || !matchQuery || (isFound && !showFound);
      entry.pin.hidden = hidden;
      entry.pin.classList.toggle('is-found', isFound);
      if (!hidden) shownPins += 1;
    }

    if (selectedEntry && selectedEntry.pin.hidden) selectEntry(null);
    action('previous').disabled = action('next').disabled = shownPins < 2;

    const progCount = get('.mx-progress b');
    const progBar = get('.mx-progress progress');
    if (progCount) progCount.textContent = `${foundCount} / ${activeEntries.length}`;
    if (progBar) {
      progBar.max = Math.max(1, activeEntries.length);
      progBar.value = foundCount;
    }

    if (emptyEl) {
      emptyEl.hidden = panelMode === 'items' ? catalogMatches > 0 : visibleRows > 0;
    }
  }

  function switchTab(mode) {
    closeDetail({ restoreFocus: false });
    panelMode = mode;
    const isMarkers = mode === 'markers';
    const isRoute = mode === 'route';
    const isItems = mode === 'items';
    action('markers')?.setAttribute('aria-pressed', String(isMarkers));
    action('markers')?.setAttribute('aria-selected', String(isMarkers));
    action('routeTab')?.setAttribute('aria-pressed', String(isRoute));
    action('routeTab')?.setAttribute('aria-selected', String(isRoute));
    action('items')?.setAttribute('aria-pressed', String(isItems));
    action('items')?.setAttribute('aria-selected', String(isItems));
    get('.mx-layers').hidden = !isMarkers;
    if (routePanel) routePanel.hidden = !isRoute;
    get('.mx-catalog').hidden = !isItems;
    const searchWrap = get('.mx-search');
    if (searchWrap) searchWrap.hidden = isRoute;
    searchInput.placeholder = isItems ? (searchInput.dataset.itemsLabel || labels.search) : labels.search;
    syncVisibility();
  }

  let currentCameraMode = 'orbit';
  let joyPointerId = null;
  const touchMoveState = { forward: 0, right: 0, up: 0, boost: false };

  function shouldShowTouchFlight() {
    return Boolean(
      window.matchMedia?.('(pointer: coarse)').matches
      || window.innerWidth <= 960
      || (navigator.maxTouchPoints || 0) > 0,
    );
  }

  function applyVirtualMove() {
    viewer?.setVirtualMove?.(touchMoveState);
  }

  function resetVirtualMove() {
    joyPointerId = null;
    touchMoveState.forward = 0;
    touchMoveState.right = 0;
    touchMoveState.up = 0;
    touchMoveState.boost = false;
    if (joyKnob) joyKnob.style.transform = 'translate(-50%, -50%)';
    touchUpBtn?.setAttribute('aria-pressed', 'false');
    touchDownBtn?.setAttribute('aria-pressed', 'false');
    touchBoostBtn?.setAttribute('aria-pressed', 'false');
    applyVirtualMove();
  }

  function syncTouchFlightVisibility(mode = currentCameraMode) {
    if (!touchFlight) return;
    const show = mode === 'free' && renderTier !== '2d' && shouldShowTouchFlight();
    touchFlight.hidden = !show;
    if (!show) resetVirtualMove();
  }

  function updateModeButtons(mode) {
    currentCameraMode = mode;
    const orbitBtn = action('modeOrbit');
    const freeBtn = action('modeFree');
    orbitBtn.setAttribute('aria-pressed', String(mode === 'orbit'));
    freeBtn.setAttribute('aria-pressed', String(mode === 'free'));
    orbitBtn.classList.toggle('is-active', mode === 'orbit');
    freeBtn.classList.toggle('is-active', mode === 'free');
    legendEl.textContent = mode === 'free'
      ? (shouldShowTouchFlight() ? (labels.touchFreeLegend || labels.freeLegend) : labels.freeLegend)
      : labels.orbitLegend;
    syncTouchFlightVisibility(mode);
  }

  async function loadActiveBiome() {
    closeDetail({ restoreFocus: false });
    const loadToken = ++routeLoadToken;
    loadController?.abort();
    clearTimeout(slowLoadTimer);
    const controller = new AbortController();
    loadController = controller;
    const { signal } = controller;
    viewer?.dispose();
    viewer = null;
    updateModeButtons('orbit');
    selectEntry(null);
    wallsBtn.hidden = true;
    tombBadge.hidden = true;
    materialsPill.hidden = true;
    setLoading(renderTier !== '2d', labels.loadingGeometry || 'Loading map…', 8, false);
    try {
      if (!activeManifest || activeManifest.level !== activeLevel) {
        const manifest = await loadLevelManifest(activeLevel, signal);
        if (signal.aborted) return;
        activeManifest = manifest;
        const queryIndex = findBiomeIndexByQuery(activeManifest.biomes, pendingQueryBiome);
        pendingQueryBiome = '';
        stageIdx = queryIndex >= 0 ? queryIndex : Math.min(stageIdx, Math.max(0, activeManifest.biomes.length - 1));
        updateDailyObjective(activeManifest);
        renderBiomeTabs(activeManifest.biomes);
      }
      const biomeEntry = activeManifest.biomes[stageIdx] || activeManifest.biomes[0];
      activeBiomeType = biomeEntry.biomeType;
      [...biomeBar.querySelectorAll('.mx-biome-tab')].forEach((btn, i) => btn.setAttribute('aria-pressed', String(i === stageIdx)));
      if (sidebarTitle) sidebarTitle.textContent = labels.markers || 'Items';

      const target = getBiomeFromManifest(activeManifest, activeBiomeType, renderTier);
      const progressive = renderTier === 'hd' && target.liteGeometryUrl && target.liteGeometryUrl !== target.hdGeometryUrl
        && (!biomeEntry.geometryLiteBytes || !target.geometryBytes || biomeEntry.geometryLiteBytes < target.geometryBytes);
      const bundlePromise = loadBiomeBundle(activeLevel, activeBiomeType, signal, renderTier, activeManifest);
      let meta = target;
      const hdHit = progressive ? cachedGeometry(target.hdGeometryUrl).then(hit => hit || cachedGeometry(target.fallbackGeometryUrl)) : null;
      const initialGeometry = async () => {
        const hit = await hdHit;
        signal.throwIfAborted();
        if (progressive && !hit) meta = getBiomeFromManifest(activeManifest, activeBiomeType, 'lite');
        const onProgress = pct => {
          if (!signal.aborted) setLoading(true, (labels.loadingGeometry || 'Loading map…') + ' ' + pct + '%', pct, false);
        };
        if (hit) onProgress(100);
        return hit || prefetchGeometryBuffer(meta.geometryUrl, {
          signal, fallbackUrl: meta.fallbackGeometryUrl, expectedBytes: meta.geometryBytes, onProgress,
        });
      };
      const geometryBufferPromise = renderTier === '2d' ? null : initialGeometry();
      geometryBufferPromise?.catch(() => {});

      const bundle = await bundlePromise;
      if (signal.aborted) return;
      updateIntel(bundle);
      if (bundle.topMapUrl && renderTier !== '2d') {
        loadingBox.style.backgroundImage = `linear-gradient(rgba(8, 13, 20, .58), rgba(8, 13, 20, .82)), url(\"${bundle.topMapUrl}\")`;
      }
      if (activeBiomeType === 'Mesa' && typeof bundle.tombOpen === 'boolean') {
        tombBadge.hidden = false;
        tombBadge.dataset.open = String(bundle.tombOpen);
        tombBadge.textContent = bundle.tombOpen ? (labels.tombOpen || 'Tomb open') : (labels.tombBlocked || 'Tomb blocked');
      }
      buildMarkersAndSidebar(bundle.items);
      if (belltowersBtn) {
        const hasBelltowers = activeBiomeType === 'Swamp' || activeEntries.some((entry) => entry.id === 'belltower');
        belltowersBtn.hidden = !hasBelltowers;
      }
      if (initialRoutePending && routeIds.length) {
        routeStops = activeEntries
          .filter((entry) => routeIds.includes(entry.id) || routeIds.includes(entry.key))
          .map((entry) => ({ key: entry.key, id: entry.id, label: entry.title, pos: entry.pos, category: entry.category, color: entry.color, iconUrl: entry.iconUrl || '' }));
        initialRoutePending = false;
        pendingQueryPreset = '';
      } else if (pendingQueryPreset) {
        pendingViewerPreset = pendingQueryPreset;
        pendingQueryPreset = '';
        routeStops = [];
        switchTab('route');
      }
      renderRoutePanel();
      canvas.replaceWith(canvas.cloneNode());
      canvas = get('.mx-model');
      bindEditorCanvas();
      updateTierButtons();
      if (renderTier === '2d') {
        viewer = createPeak2DViewer(canvas, { biomeType: activeBiomeType, variant: bundle.variant, tombOpen: bundle.tombOpen, points: activeEntries, routePoints: activeRouteData || routeStops, topMapUrl: bundle.topMapUrl, fallbackTopMapUrl: bundle.fallbackTopMapUrl, topMapBounds: bundle.topMapBounds, labels, speedMultiplier, onReady: () => setLoading(false) });
        legendEl.textContent = labels.legend2d || 'WASD/Drag pan · Space/Scroll zoom · Click pin to inspect';
        setLoading(false);
        applyPendingCustomRoute();
        if (pendingViewerPreset) { const preset = pendingViewerPreset; pendingViewerPreset = ''; await applyRoutePreset(preset); }
        return;
      }
      slowLoadTimer = window.setTimeout(() => {
        if (signal.aborted || renderTier === '2d') return;
        action('switch2dLoading').hidden = false;
      }, 8000);
      const [materialsJson, mod] = await Promise.all([
        (materialsPromise ||= loadMaterialsBundle()).catch((err) => { materialsPromise = null; throw err; }),
        (map3dModulePromise ||= import(MAP_3D_MODULE_URL)).catch((err) => { map3dModulePromise = null; throw err; }),
        hdHit,
      ]);
      if (signal.aborted) return;
      const threeViewer = await mod.createPeakViewer(canvas, {
        geometryUrl: meta.geometryUrl,
        geometryBufferPromise,
        fallbackGeometryUrl: meta.fallbackGeometryUrl,
        hdGeometryUrl: target.hdGeometryUrl,
        hdFallbackUrl: getBiomeFromManifest(activeManifest, activeBiomeType, 'hd').fallbackGeometryUrl,
        hdBytes: biomeEntry.geometryBytes,
        expectedBytes: meta.geometryBytes,
        materialsJson,
        assetBase: bundle.assetBase,
        biomeType: activeBiomeType,
        points: activeEntries,
        routePoints: activeRouteData || routeStops,
        quality: renderTier,
        signal,
        onContextLost: () => {
          if (!signal.aborted) {
            statusPill && (statusPill.textContent = labels.fallbackTo2d || 'Switched to 2D Fast');
            setRenderTier('2d');
          }
        },
        onStageProgress: (pct) => setLoading(true, `${labels.loadingGeometry || 'Loading map…'} ${pct}%`, pct, false),
        onGeometryReady: ({ hasWallsToggle, wallsVisible: initialWallsVisible, upgrading }) => {
          if (signal.aborted) return;
          pillLabel.textContent = upgrading ? upgradeText : materialText;
          materialsPill.classList.toggle('is-upgrading', upgrading);
          clearTimeout(slowLoadTimer);
          action('switch2dLoading').hidden = true;
          setLoading(false);
          if (materialsPill) materialsPill.hidden = false;
          if (typeof initialWallsVisible === 'boolean') wallsVisible = initialWallsVisible;
          if (hasWallsToggle) {
            wallsBtn.hidden = false;
            wallsBtn.setAttribute('aria-pressed', String(!wallsVisible));
            wallsBtn.querySelector('span').textContent = wallsVisible ? (labels.hideWalls || 'Hide walls') : (labels.showWalls || 'Show walls');
          }
        },
        onModeChange: (mode) => updateModeButtons(mode),
        onMaterialsReady: ({ hasWallsToggle, wallsVisible: currentWallsVisible }) => {
          if (signal.aborted) return;
          materialsPill.hidden = true;
          if (typeof currentWallsVisible === 'boolean') wallsVisible = currentWallsVisible;
          wallsBtn.hidden = !hasWallsToggle;
          if (hasWallsToggle) {
            wallsBtn.setAttribute('aria-pressed', String(!wallsVisible));
            wallsBtn.querySelector('span').textContent = wallsVisible ? (labels.hideWalls || 'Hide walls') : (labels.showWalls || 'Show walls');
          }
          if (navigator.connection?.saveData || stageIdx + 1 >= activeManifest.biomes.length) return;
          const warmNext = () => {
            if (signal.aborted) return;
            const next = getBiomeFromManifest(activeManifest, stageIdx + 1, 'lite');
            if (!next.isLiteGeometry) return;
            prefetchGeometryBuffer(next.geometryUrl, {
              signal, priority: 'low', expectedBytes: next.geometryBytes,
            }).catch(() => {});
          };
          if (typeof requestIdleCallback === 'function') requestIdleCallback(warmNext, { timeout: 1500 });
          else window.setTimeout(warmNext, 1500);
        },
      });
      if (signal.aborted) {
        threeViewer?.dispose?.();
        return;
      }
      viewer = threeViewer;
      applyPendingCustomRoute();
      if (pendingViewerPreset) { const preset = pendingViewerPreset; pendingViewerPreset = ''; await applyRoutePreset(preset); }
    } catch (err) {
      if (signal.aborted) return;
      console.error('[peak-map] load error:', err);
      if (renderTier !== '2d') setLoading(true, labels.errorLoad || 'Unable to load map data for this level.', 100, true);
      else setLoading(false);
    }
  }

  // Wire controls
  action('modeOrbit').onclick = () => {
    updateModeButtons('orbit');
    viewer?.setCameraMode('orbit');
    resetVirtualMove();
  };
  action('modeFree').onclick = () => {
    updateModeButtons('free');
    viewer?.setCameraMode('free');
    syncTouchFlightVisibility('free');
  };

  if (joyBase && joyKnob) {
    const updateJoy = (ev) => {
      const rect = joyBase.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const maxR = Math.max(18, rect.width * 0.34);
      let dx = ev.clientX - cx;
      let dy = ev.clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR && dist > 0) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      joyKnob.style.transform = `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px))`;
      const nx = dx / maxR;
      const ny = -dy / maxR;
      touchMoveState.right = Math.abs(nx) < 0.08 ? 0 : nx;
      touchMoveState.forward = Math.abs(ny) < 0.08 ? 0 : ny;
      applyVirtualMove();
    };
    const releaseJoy = (ev) => {
      if (joyPointerId === null || (ev && ev.pointerId !== joyPointerId)) return;
      joyPointerId = null;
      touchMoveState.forward = 0;
      touchMoveState.right = 0;
      joyKnob.style.transform = 'translate(-50%, -50%)';
      applyVirtualMove();
    };
    joyBase.addEventListener('pointerdown', (ev) => {
      if (joyPointerId !== null) return;
      ev.preventDefault();
      ev.stopPropagation();
      joyPointerId = ev.pointerId;
      joyBase.setPointerCapture?.(ev.pointerId);
      updateJoy(ev);
    });
    joyBase.addEventListener('pointermove', (ev) => {
      if (ev.pointerId !== joyPointerId) return;
      ev.preventDefault();
      ev.stopPropagation();
      updateJoy(ev);
    });
    joyBase.addEventListener('pointerup', releaseJoy);
    joyBase.addEventListener('pointercancel', releaseJoy);
    joyBase.addEventListener('lostpointercapture', releaseJoy);
  }

  const bindAltHold = (btn, dir) => {
    if (!btn) return;
    const stop = () => {
      if (touchMoveState.up === dir) {
        touchMoveState.up = 0;
        applyVirtualMove();
      }
      btn.setAttribute('aria-pressed', 'false');
    };
    btn.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      btn.setPointerCapture?.(ev.pointerId);
      touchMoveState.up = dir;
      btn.setAttribute('aria-pressed', 'true');
      applyVirtualMove();
    });
    btn.addEventListener('pointerup', stop);
    btn.addEventListener('pointercancel', stop);
    btn.addEventListener('lostpointercapture', stop);
  };
  bindAltHold(touchUpBtn, 1);
  bindAltHold(touchDownBtn, -1);

  if (touchBoostBtn) {
    touchBoostBtn.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    touchBoostBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      touchMoveState.boost = !touchMoveState.boost;
      touchBoostBtn.setAttribute('aria-pressed', String(touchMoveState.boost));
      applyVirtualMove();
    });
  }

  window.addEventListener('blur', resetVirtualMove);
  window.addEventListener('resize', () => syncTouchFlightVisibility());
  wallsBtn.onclick = () => {
    wallsVisible = !wallsVisible;
    viewer?.setWallsVisible(wallsVisible);
    wallsBtn.setAttribute('aria-pressed', String(!wallsVisible));
    wallsBtn.querySelector('span').textContent = wallsVisible ? labels.hideWalls : labels.showWalls;
  };
  action('zoomIn').onclick = () => viewer?.zoomBy(1.32);
  action('zoomOut').onclick = () => viewer?.zoomBy(1 / 1.32);
  action('fit').onclick = () => viewer?.resetView();
  retryBtn.onclick = () => loadActiveBiome();
  if (speedBtn) {
    speedBtn.onclick = () => {
      speedMultiplier = speedMultiplier >= 3 ? 1 : speedMultiplier + 1;
      try { localStorage.setItem(MAP_SPEED_KEY, String(speedMultiplier)); } catch { /* ignore storage errors */ }
      syncSpeedButton();
      viewer?.setSpeedMultiplier?.(speedMultiplier);
    };
  }

  action('markers').onclick = () => switchTab('markers');
  action('items').onclick = () => switchTab('items');
  action('routeTab').onclick = () => { switchTab('route'); if (!routeStops.length) applyRoutePreset('safe'); };
  action('tier2d').onclick = () => setRenderTier('2d');
  action('tierLite').onclick = () => setRenderTier('lite');
  action('tierHd').onclick = () => setRenderTier('hd');
  action('switch2dLoading').onclick = () => setRenderTier('2d');
  const applyRoutePreset = async (preset) => {
    const requestToken = ++routeLoadToken;
    const requestLevel = activeLevel;
    const requestBiome = activeBiomeType;
    const verified = preset === 'safe' ? getVerifiedRoutesForBiome(await verifiedRoutesPromise, activeLevel, activeBiomeType)[0] : null;
    if (requestToken !== routeLoadToken || requestLevel !== activeLevel || requestBiome !== activeBiomeType) return;
    let route = verified ? { ...verified, source: 'verified-run' } : null;
    if (!route) { const precomputed = await loadPrecomputedClimbRoutes(activeLevel).catch(() => null); if (requestToken !== routeLoadToken || requestLevel !== activeLevel || requestBiome !== activeBiomeType) return; route = precomputed?.biomes?.[activeBiomeType]?.[preset] || null; route = route?.path?.length > 1 ? { ...route, source: 'physics-3d' } : null; }
    if (!route && viewer?.solveClimbRoute) {
      const summary = get('[data-mx-route-summary]');
      if (summary) summary.textContent = labels.routeSolving || 'Solving climb route…';
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
      if (requestToken !== routeLoadToken || requestLevel !== activeLevel || requestBiome !== activeBiomeType) return;
      const solved = viewer.solveClimbRoute(activeEntries, preset);
      if (requestToken !== routeLoadToken || requestLevel !== activeLevel || requestBiome !== activeBiomeType) return;
      if (solved?.path?.length > 1) route = { ...solved, source: 'physics-3d' };
    }
    activeRouteData = route || { stops: buildSmartRoute(activeEntries, preset), source: 'waypoint-only' };
    routeStops = activeRouteData.stops || buildSmartRoute(activeEntries, preset);
    const presetButtons = { safe: 'presetSafe', amulet: 'presetAmulet', loot: 'presetLoot', landmarks: 'presetLandmarks' };
    for (const [key, name] of Object.entries(presetButtons)) action(name)?.setAttribute('aria-pressed', String(key === preset));
    belltowersBtn?.setAttribute('aria-pressed', String(preset === 'belltowers'));
    renderRoutePanel(); switchTab('route');
  };
  action('presetSafe').onclick = () => applyRoutePreset('safe');
  action('presetAmulet').onclick = () => applyRoutePreset('amulet');
  action('presetLoot').onclick = () => applyRoutePreset('loot');
  action('presetLandmarks').onclick = () => applyRoutePreset('landmarks');
  if (belltowersBtn) {
    belltowersBtn.onclick = () => {
      highlightedIds.add('belltower');
      syncVisibility();
      applyRoutePreset('belltowers');
    };
  }
  action('editRoute').onclick = () => { if (isEditingRoute) exitEditMode(); else enterEditMode(); };
  action('undoRoute').onclick = () => { const previous = undoSnapshots.pop(); if (!previous) return; routeStops = previous; connectCustomRoute(); saveDraft(); renderRoutePanel(); };
  action('startBlankRoute').onclick = () => { pushUndo(); routeStops = []; activeStopKind = 'start'; syncEditorControls(); activeRouteData = { source: 'custom-route', biomeType: activeBiomeType, linkMode: customLinkMode, stops: [], path: [] }; saveDraft(); renderRoutePanel(); };
  action('doneEditRoute').onclick = () => exitEditMode();
  action('forkRoute').onclick = () => { activeRouteData = { ...(activeRouteData || {}), sharedFromUrl: false }; enterEditMode(routeStops); };
  action('backToSafe').onclick = () => { activeRouteData = null; routeStops = []; exitEditMode(); applyRoutePreset('safe'); };
  root.querySelectorAll('[data-mx-stop-kind]').forEach((button) => button.addEventListener('click', () => { activeStopKind = button.dataset.mxStopKind; root.querySelectorAll('[data-mx-stop-kind]').forEach((item) => item.setAttribute('aria-pressed', String(item === button))); }));
  root.querySelectorAll('[data-link-mode]').forEach((button) => button.addEventListener('click', () => { customLinkMode = button.dataset.linkMode; root.querySelectorAll('[data-link-mode]').forEach((item) => item.setAttribute('aria-pressed', String(item === button))); if (routeStops.length) { connectCustomRoute(); saveDraft(); renderRoutePanel(); } }));
  get('[data-mx-custom-title]')?.addEventListener('input', (event) => { customTitle = sanitizeText(event.target.value, 32); activeRouteData = { ...(activeRouteData || {}), title: customTitle }; saveDraft(); });
  action('clearRoute').onclick = () => { routeStops = []; clearCustomRouteDraft(localStorage, activeLevel, activeBiomeType); activeRouteData = null; isEditingRoute = false; setEditorVisibility(); renderRoutePanel(); syncRouteSuppression(); };
    const shareRouteBtn = action('shareRoute');
  if (shareRouteBtn) {
    shareRouteBtn.onclick = async () => {
      const sharedUrl = routeStops.length >= 2 ? buildCustomRouteShareUrl(location.href, { level: activeLevel, biomeType: activeBiomeType, route: { title: customTitle, linkMode: customLinkMode, stops: routeStops } }) : null;
      const params = new URLSearchParams(location.search);
      params.set('level', String(activeLevel));
      params.set('biome', activeBiomeType);
      params.set('route', routeStops.map((stop) => encodeURIComponent(stop.key || stop.id)).join(','));
      const targetUrl = sharedUrl || (location.origin + location.pathname + '?' + params.toString());
      try { await navigator.clipboard.writeText(targetUrl); } catch { /* ignore clipboard errors */ }
      const original = labels.shareRoute || 'Share Route URL';
      shareRouteBtn.textContent = labels.routeCopied || 'Route URL copied';
      setTimeout(() => { shareRouteBtn.textContent = original; }, 2200);
    };
  }

  action('exportPng').onclick = async () => {
    if (!routeStops.length || !viewer) return;
    const labeledStops = routeStops.map((stop, index) => ({ ...stop, label: stop.note || stop.localizedLabel || formatRouteStopLabel(stop, index) }));
    const captured = viewer.captureRouteExport?.(labeledStops) || {
      mapCanvas: viewer.captureFrameCanvas?.(),
      projectedStops: viewer.projectWorldPoints?.(labeledStops),
      viewportWidth: canvas.clientWidth,
      viewportHeight: canvas.clientHeight,
    };
    if (!captured?.mapCanvas || !captured?.projectedStops) return;
    const button = action('exportPng');
    const gainText = get('[data-mx-route-gain]')?.textContent || '+0m';
    const distText = get('[data-mx-route-dist]')?.textContent || '0m';
    await exportRoutePng({
      mapCanvas: captured.mapCanvas,
      projectedStops: captured.projectedStops,
      viewportWidth: captured.viewportWidth,
      viewportHeight: captured.viewportHeight,
      title: customTitle || biomeDisplayName(activeBiomeType),
      subtitle: `${labels.levelLabel || 'Level'} #${activeLevel} · ${biomeDisplayName(activeBiomeType)}`,
      statsText: `${routeStops.length} ${labels.routeStops || 'Stops'} · ${gainText} · ${distText}`,
      legendItems: [
        { color: '#22c55e', label: labels.routeModeWalk || 'Walk' },
        { color: '#fbbf24', label: labels.routeModeClimb || 'Climb' },
        { color: '#f97316', label: labels.routeModeSteep || 'Steep' },
        { color: '#ef4444', label: labels.routeModeGear || 'Gear' },
      ],
      filename: `peak-level-${activeLevel}-${activeBiomeType.toLowerCase()}-route.png`,
    });
    const original = labels.routeExportPng || 'Export PNG';
    button.textContent = labels.routePngExported || 'PNG exported';
    window.setTimeout(() => { button.textContent = original; }, 2200);
  };

  action('exportRoute').onclick = async () => { try { const draft = exportRouteAsVerifiedDraft({ level: activeLevel, biomeType: activeBiomeType, title: biomeDisplayName(activeBiomeType) + ' Level #' + activeLevel + ' Route', author: activeRouteData?.author || 'PEAK Wiki User', sourceUrl: activeRouteData?.sourceUrl || undefined, route: activeRouteData || { stops: routeStops }, stops: routeStops.map(stop => ({ label: stop.label || stop.localizedLabel || stop.id || stop.kind, kind: stop.kind || 'midpoint', pos: stop.pos })) }); await navigator.clipboard.writeText(JSON.stringify(draft, null, 2)); const button = action('exportRoute'); const original = button.textContent; button.textContent = labels.routeExported || 'Route JSON copied'; window.setTimeout(() => { button.textContent = original; }, 2200); } catch { /* ignore clipboard errors */ } };
  action('importRoute').onclick = () => { const dialog = document.createElement('dialog'); dialog.className = 'mx-import-dialog'; const form = document.createElement('form'); form.method = 'dialog'; const title = document.createElement('h2'); title.textContent = labels.routeImportTitle || 'Import route'; const hint = document.createElement('p'); hint.textContent = labels.routeImportHint || 'Paste route JSON or a coordinate array.'; const textarea = document.createElement('textarea'); textarea.required = true; textarea.placeholder = '[[0, 5, -360], [12, 42, -210], ...]'; const error = document.createElement('p'); error.hidden = true; error.setAttribute('role', 'alert'); const actions = document.createElement('div'); const cancel = document.createElement('button'); cancel.type = 'button'; cancel.dataset.cancel = ''; cancel.textContent = labels.close || 'Cancel'; const submit = document.createElement('button'); submit.type = 'submit'; submit.textContent = labels.routeImportApply || 'Apply'; actions.append(cancel, submit); form.append(title, hint, textarea, error, actions); dialog.append(form); document.body.append(dialog); cancel.onclick = () => dialog.close(); form.onsubmit = (event) => { event.preventDefault(); try { activeRouteData = importRouteFromJson(textarea.value, { level: activeLevel, biomeType: activeBiomeType }); routeStops = activeRouteData.stops; dialog.close(); renderRoutePanel(); } catch { error.hidden = false; error.textContent = labels.routeImportError || 'Invalid route JSON or coordinates.'; } }; dialog.addEventListener('close', () => dialog.remove(), { once: true }); dialog.showModal(); };

  searchInput.oninput = syncVisibility;
  showFoundInput.onchange = syncVisibility;

  action('defaults').onclick = () => {
    highlightedIds = new Set(DEFAULT_HIGHLIGHTED_ITEMS);
    syncVisibility();
  };
  action('highValue').onclick = () => { highlightedIds = new Set(activeEntries.filter((entry) => entry.category === 'amulet' || ['ancient-luggage', 'big-luggage', 'explorers-luggage', 'tomb-entrance', 'capybara-hot-spring', 'capybara-oasis'].includes(entry.id)).map((entry) => entry.id)); syncVisibility(); };
  action('hazards').onclick = () => { highlightedIds = new Set(activeEntries.filter((entry) => entry.category === 'enemy').map((entry) => entry.id)); syncVisibility(); };
  action('showAll').onclick = () => {
    highlightedIds = new Set(activeEntries.map((e) => e.id));
    syncVisibility();
  };
  action('hideAll').onclick = () => {
    highlightedIds = new Set();
    syncVisibility();
  };

  action('previous').onclick = () => stepSelected(-1);
  action('next').onclick = () => stepSelected(1);
  action('dismiss').onclick = () => selectEntry(null);
  action('mark').onclick = () => {
    if (!selectedEntry) return;
    if (foundKeys.has(selectedEntry.key)) foundKeys.delete(selectedEntry.key);
    else foundKeys.add(selectedEntry.key);
    saveFound();
    syncVisibility();
    if (selectedEntry) selectEntry(selectedEntry, false);
  };

  action('toggleSidebar').onclick = () => {
    const collapsed = board.classList.toggle('is-sidebar-collapsed');
    action('toggleSidebar').setAttribute('aria-pressed', String(collapsed));
  };

  // Prevent Ctrl+Wheel inside the map workspace from zooming the browser page
  board?.addEventListener('wheel', (event) => {
    if (event.ctrlKey) event.preventDefault();
  }, { passive: false, capture: true });

  // Guard accidental Ctrl+W / tab-close while actively flying in FreeCam or editing a custom route
  window.addEventListener('beforeunload', (event) => {
    if (currentCameraMode === 'free' || isEditingRoute) {
      event.preventDefault();
      event.returnValue = '';
    }
  });

  // Native <dialog> fullscreen modal
  const dialog = document.createElement('dialog');
  dialog.className = 'mx-fullscreen';
  dialog.setAttribute('aria-label', labels.map || 'Interactive 3D map');
  dialog.addEventListener('cancel', (event) => { if (detailOpen) { event.preventDefault(); closeDetail(); } });
  board.after(dialog);
  action('fullscreen').onclick = () => {
    dialog.append(board);
    dialog.showModal();
    try { navigator.keyboard?.lock?.(['KeyW', 'KeyA', 'KeyS', 'KeyD'])?.catch?.(() => {}); } catch { /* unsupported */ }
  };
  action('closeScreen').onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    try { navigator.keyboard?.unlock?.(); } catch { /* unsupported */ }
    dialog.before(board);
    action('fullscreen')?.focus({ preventScroll: true });
  });

  async function renderDayPopover() {
    if (!dayPopover || !daySchedule) return;
    dayPopover.hidden = false;
    dayLabelBtn?.setAttribute('aria-expanded', 'true');
    daySchedule.textContent = labels.intelLoading || 'Loading…';
    const index = await levelsIndexPromise;
    daySchedule.replaceChildren();
    for (let offset = -2; offset <= 4; offset += 1) {
      const win = getResetWindow(Date.now(), offset);
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.dayOffset = String(offset);
      button.setAttribute('aria-current', overrideLevel === null && offset === dayOffset ? 'date' : 'false');
      const relative = offset === 0
        ? (labels.today || 'Today')
        : offset === -1
          ? (labels.yesterday || 'Yesterday')
          : offset === 1
            ? (labels.tomorrow || 'Tomorrow')
            : (offset < 0
              ? (labels.daysAgo || '{n}d ago').replace('{n}', String(Math.abs(offset)))
              : (labels.inDays || '+{n}d').replace('{n}', String(offset)));
      const data = Array.isArray(index)
        ? index[win.levelIndex]
        : (index?.levels?.[win.levelIndex] || index?.levels?.find((l) => l.level === win.levelIndex));
      const rawBiomes = Array.isArray(data?.biomes) ? data.biomes : [];
      const getBiomeType = (item) => (typeof item === 'string' ? item : item?.biomeType || item?.name || '');
      const biomes = rawBiomes.slice(0, 4).map((item) => biomeDisplayName(getBiomeType(item))).join(' · ');
      const isAscentGold = getBiomeType(rawBiomes[1]) === 'Tropics'
        && getBiomeType(rawBiomes[2]) === 'Alpine'
        && getBiomeType(rawBiomes[3]) === 'Volcano';

      const relEl = document.createElement('strong');
      relEl.textContent = relative;
      const metaEl = document.createElement('span');
      metaEl.textContent = `${formatDateDisplay(win.dateKey)} · ${labels.levelLabel || 'Level'} #${win.levelIndex}`;
      if (isAscentGold) {
        const goldPill = document.createElement('span');
        goldPill.className = 'mx-ascent-gold';
        goldPill.title = labels.ascentGoldHint || 'Tropics → Alpine → Volcano (best rotation for Ascent 5–7)';
        goldPill.textContent = `★ ${labels.ascentGoldPill || 'Ascent Gold'}`;
        metaEl.append(document.createTextNode(' '), goldPill);
      }
      const biomesEl = document.createElement('small');
      biomesEl.textContent = biomes;
      button.append(relEl, metaEl, biomesEl);
      button.onclick = () => {
        overrideLevel = null;
        dayOffset = offset;
        activeManifest = null;
        stageIdx = 0;
        routeStops = [];
        resetRouteState();
      initialRoutePending = false;
        pendingQueryBiome = '';
        pendingQueryPreset = '';
        closeDayPopover();
        updateHeaderState();
        loadActiveBiome();
      };
      daySchedule.append(button);
    }
  }
  function closeDayPopover() {
    if (dayPopover) dayPopover.hidden = true;
    dayLabelBtn?.setAttribute('aria-expanded', 'false');
  }
  function jumpToDate(value) {
    if (!value) return;
    const target = Date.parse(value + 'T17:00:00Z');
    if (Number.isNaN(target)) return;
    dayOffset = Math.round((target - getResetWindow(Date.now(), 0).startMs) / 86400000);
    overrideLevel = null;
    activeManifest = null;
    stageIdx = 0;
    routeStops = [];
    resetRouteState();
    initialRoutePending = false;
    pendingQueryBiome = '';
    pendingQueryPreset = '';
    closeDayPopover();
    updateHeaderState();
    loadActiveBiome();
  }

  // Day navigation
  function stepDay(delta) {
    overrideLevel = null;
    dayOffset = Math.max(-30, Math.min(7, dayOffset + delta));
    activeManifest = null;
    stageIdx = 0;
    routeStops = [];
    resetRouteState();
      initialRoutePending = false;
    pendingQueryBiome = '';
    pendingQueryPreset = '';
    updateHeaderState();
    loadActiveBiome();
  }
  if (prevDayBtn) prevDayBtn.onclick = () => stepDay(-1);
  if (nextDayBtn) nextDayBtn.onclick = () => stepDay(1);
  if (dayLabelBtn) {
    dayLabelBtn.setAttribute('aria-expanded', 'false');
    dayLabelBtn.onclick = () => (dayPopover?.hidden ? renderDayPopover() : closeDayPopover());
  }
  if (jumpDateInput) jumpDateInput.onchange = (event) => jumpToDate(event.target.value);
  if (jumpLevelGoBtn && jumpLevelInput) {
    jumpLevelGoBtn.onclick = () => {
      const value = Number(jumpLevelInput.value);
      if (!Number.isInteger(value) || value < 0 || value > 207) return;
      overrideLevel = value;
      activeManifest = null;
      stageIdx = 0;
      routeStops = [];
      resetRouteState();
      initialRoutePending = false;
      pendingQueryBiome = '';
      pendingQueryPreset = '';
      closeDayPopover();
      updateHeaderState();
      loadActiveBiome();
    };
  }
  if (backToTodayBtn) {
    backToTodayBtn.onclick = () => {
      overrideLevel = null;
      dayOffset = 0;
      activeManifest = null;
      stageIdx = 0;
      routeStops = [];
      resetRouteState();
      initialRoutePending = false;
      pendingQueryBiome = '';
      pendingQueryPreset = '';
      closeDayPopover();
      updateHeaderState();
      loadActiveBiome();
    };
  }
  document.addEventListener('click', (event) => {
    if (dayPopover && !dayPopover.hidden && !event.target.closest('.mx-day-wrap')) closeDayPopover();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && dayPopover && !dayPopover.hidden) {
      e.preventDefault();
      closeDayPopover();
    }
  });

  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && detailOpen) {
      e.preventDefault();
      closeDetail();
      return;
    }
    if (e.key === 'Escape' && selectedEntry) {
      e.preventDefault();
      selectEntry(null);
    }
  });

  get('.mx-viewport').addEventListener('click', (e) => {
    if (!e.target.closest('.mx-marker')) selectEntry(null);
  });

  updateHeaderState();
  loadActiveBiome();
}

const root = document.querySelector('[data-map-3d-explorer], [data-map-reference]');
if (root) startExplorer(root);

function openTimes() {
  if (location.hash === '#reset-times') {
    const el = document.querySelector('#reset-times');
    if (el) el.open = true;
  }
}
window.addEventListener('hashchange', openTimes);
document.querySelectorAll('a[href="#reset-times"]').forEach((link) => {
  link.addEventListener('click', () => {
    const el = document.querySelector('#reset-times');
    if (el) el.open = true;
  });
});
openTimes();
