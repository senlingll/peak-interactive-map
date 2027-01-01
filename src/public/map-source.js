export const API_BASE = '/api/map/';
export const CDN_ASSET_BASE = 'https://maps.peak-game.wiki/';
const STATIC_LEVEL_INDEX_URL = '/map-data/level-index.json';
const STATIC_MATERIALS_URL = '/map-data/materials.json';

export function resolveAssetBase() {
  if (typeof location !== 'undefined' && location.protocol === 'https:'
      && !/^(?:127\.0\.0\.1|localhost)$/.test(location.hostname)) {
    return CDN_ASSET_BASE;
  }
  return API_BASE;
}
export const PEAK_POOL_SIZE = 208;
export const PEAK_DAY_MS = 86_400_000;
// Verified PEAK v3.2.0 daily rotation anchor (2025-06-14 17:00 UTC -> Level_0, modulo 208)
export const PEAK_ANCHOR_UTC = Date.UTC(2025, 5, 14, 17, 0, 0);

export const CATEGORY_ORDER = ['amulet', 'luggage', 'food', 'enemy', 'landmark', 'gear'];

export const CATEGORY_COLORS = {
  amulet: '#d946ef',
  luggage: '#f59e0b',
  food: '#22c55e',
  enemy: '#ef4444',
  landmark: '#38bdf8',
  gear: '#a855f7',
};

export const DEFAULT_HIGHLIGHTED_ITEMS = new Set([
  'scouts-ambition',
  'scouts-generosity',
  'scouts-initiative',
  'scouts-tenacity',
  'tomb-entrance',
  'belltower',
  'capybara-hot-spring',
  'capybara-oasis',
]);

export const BIOME_STAGE_LABELS = {
  Shore: { en: 'Shore', icon: 'shore' },
  Tropics: { en: 'Tropics', icon: 'tropics' },
  Roots: { en: 'Roots', icon: 'roots' },
  Alpine: { en: 'Alpine', icon: 'alpine' },
  Mesa: { en: 'Mesa', icon: 'mesa' },
  Swamp: { en: 'Gloom + Citadel', icon: 'citadel' },
  Volcano: { en: 'Caldera + The Kiln', icon: 'kiln' },
  Nadir: { en: 'Nadir', icon: 'citadel' },
};

export const ITEM_CATEGORY_MAP = {
  'scouts-ambition': 'amulet',
  'scouts-generosity': 'amulet',
  'scouts-initiative': 'amulet',
  'scouts-tenacity': 'amulet',
  'scouts-honor': 'amulet',

  'ancient-luggage': 'luggage',
  'big-luggage': 'luggage',
  'regular-luggage': 'luggage',
  'explorers-luggage': 'luggage',
  'clown-luggage': 'luggage',
  'mimic-luggage': 'luggage',

  'aloe-vera': 'food',
  'beehive': 'food',
  'berry-bush': 'food',
  'yellow-winterberry': 'food',
  'orange-winterberry': 'food',
  'napberry': 'food',
  'medicinal-root': 'food',
  'scorchberry': 'food',
  'kingberry': 'food',
  'crispberry': 'food',
  'clusterberry': 'food',
  'egg-nest': 'food',
  'frog': 'food',
  'hot-dog': 'food',
  'big-egg': 'food',
  'small-egg': 'food',
  'coconut': 'food',
  'mushroom': 'food',
  'shelf-fungus': 'food',
  'bounce-fungus': 'food',
  'remedy-fungus': 'food',
  'warp-fungus': 'food',

  'antlion': 'enemy',
  'beetle': 'enemy',
  'spider': 'enemy',
  'flytrap': 'enemy',
  'scorpion': 'enemy',
  'tick': 'enemy',
  'early-worm': 'enemy',
  'jellyfish': 'enemy',
  'urchin': 'enemy',

  'ancient-statue': 'landmark',
  'ancient-idol': 'landmark',
  'campfire': 'landmark',
  'tomb-entrance': 'landmark',
  'belltower': 'landmark',
  'capybara-hot-spring': 'landmark',
  'capybara-oasis': 'landmark',
  'mirage': 'landmark',
  'strange-gem': 'landmark',

  'backpack': 'gear',
  'bing-bong': 'gear',
  'binoculars': 'gear',
  'bugle': 'gear',
  'compass': 'gear',
  'dynamite': 'gear',
  'flare': 'gear',
  'flying-disc': 'gear',
  'guidebook': 'gear',
  'lantern': 'gear',
  'torch': 'gear',
  'rope-spool': 'gear',
  'rope-cannon': 'gear',
  'piton': 'gear',
  'chain-launcher': 'gear',
  'parasol': 'gear',
  'portable-stove': 'gear',
  'conch': 'gear',
  'magic-bean': 'gear',
  'sunscreen': 'gear',
  'ritual-dagger': 'gear',
};

// Items that have verified WebP icons in /media/items/<slug>.webp
export const ICON_FILE_OVERRIDES = {
  'early-worm': 'the-early-worm.webp',
  'scouts-ambition': 'scouts-ambition.webp',
  'scouts-generosity': 'scouts-generosity.webp',
  'scouts-initiative': 'scouts-initiative.webp',
  'scouts-tenacity': 'scouts-tenacity.webp',
  'ancient-luggage': 'ancient-luggage.webp',
  'big-luggage': 'big-luggage.webp',
  'explorers-luggage': 'explorers-luggage.webp',
  'regular-luggage': 'regular-luggage.webp',
  'clown-luggage': 'clown-luggage.webp',
  'ancient-statue': 'ancient-statue.webp',
  'campfire': 'campfire.webp',
  'tomb-entrance': 'tomb-entrance.webp',
  'belltower': 'belltower.webp',
  'capybara-hot-spring': 'capybara-hot-spring.webp',
  'capybara-oasis': 'capybara-oasis.webp',
  'beetle': 'beetle.svg',
  'antlion': 'antlion.webp',
  'spider': 'spider.svg',
  'flytrap': 'flytrap.webp',
  'mirage': 'mirage.svg',
  'berry-bush': 'berry-bush.svg',
  'egg-nest': 'egg-nest.svg',
  'aloe-vera': 'aloe-vera.webp',
  'ancient-idol': 'ancient-idol.webp',
  'backpack': 'backpack.webp',
  'beehive': 'beehive.webp',
  'bing-bong': 'bing-bong.webp',
  'binoculars': 'binoculars.webp',
  'bugle': 'bugle.webp',
  'compass': 'compass.webp',
  'dynamite': 'dynamite.webp',
  'big-egg': 'big-egg.webp',
  'small-egg': 'small-egg.webp',
  'coconut': 'coconut.webp',
  'rope-spool': 'rope-spool.webp',
  'rope-cannon': 'rope-cannon.webp',
  'chain-launcher': 'chain-launcher.webp',
  'parasol': 'parasol.webp',
  'portable-stove': 'portable-stove.webp',
  'sunscreen': 'sunscreen.webp',
  'ritual-dagger': 'ritual-dagger.webp',
  'flare': 'flare.webp',
  'flying-disc': 'flying-disc.webp',
  'guidebook': 'guidebook.webp',
  'lantern': 'lantern.webp',
  'magic-bean': 'magic-bean.webp',
  'piton': 'piton.webp',
  'conch': 'conch.webp',
  'frog': 'frog.webp',
  'hot-dog': 'hot-dog.webp',
  'strange-gem': 'strange-gem.webp',
  'scorpion': 'scorpion.webp',
  'tick': 'tick.webp',
  'torch': 'torch.webp',
  'yellow-winterberry': 'yellow-winterberry.webp',
  'orange-winterberry': 'orange-winterberry.webp',
  'napberry': 'napberry.webp',
  'medicinal-root': 'medicinal-root.webp',
  'scorchberry': 'scorchberry.webp',
  'shelf-fungus': 'shelf-fungus.webp',
  'bounce-fungus': 'bounce-fungus.webp',
  'remedy-fungus': 'remedy-fungus.webp',
  'warp-fungus': 'warp-fungus.webp',
};

const LABEL_OVERRIDES = {
  'scouts-ambition': "Scout's Ambition",
  'scouts-generosity': "Scout's Generosity",
  'scouts-initiative': "Scout's Initiative",
  'scouts-tenacity': "Scout's Tenacity",
  'explorers-luggage': "Explorer's Luggage",
  'tomb-entrance': 'Tomb Entrance',
  'capybara-hot-spring': 'Capybara Hot Spring',
  'capybara-oasis': 'Capybara Oasis',
  'ancient-statue': 'Ancient Statue',
  'ancient-idol': 'Ancient Idol',
  'bing-bong': 'Bing Bong',
  'early-worm': 'Early Worm',
  'egg-nest': 'Egg Nest',
  'aloe-vera': 'Aloe Vera',
  'strange-gem': 'Strange Gem',
  'flying-disc': 'Flying Disc',
  'big-luggage': 'Big Luggage',
  'regular-luggage': 'Regular Luggage',
  'ancient-luggage': 'Ancient Luggage',
  'clown-luggage': 'Clown Luggage',
};

const chineseVariants = {
  Default: '标准', BlackSand: '黑沙滩', SnakeBeach: '蛇湾', Pillars: '石柱林', Clearcut: '伐木区',
  DynamiteHell: '炸药地狱', TumblerHell: '滚石地狱', BlueBeach: '蓝沙滩', RedBeach: '红沙滩',
  Lava: '岩浆', CactusForest: '仙人掌林', Ivy: '常春藤', GeyserHell: '喷泉地狱',
  ScorpionsHell: '毒蝎地狱', CacusHell: '仙人掌地狱', CactusHell: '仙人掌地狱', Bombs: '炸弹', JellyHell: '水母地狱',
};

const variantDisplayOverrides = {
  CacusHell: 'Cactus Hell',
};

export function formatVariantName(variant, locale = 'en') {
  if (locale === 'zh' && Object.hasOwn(chineseVariants, variant)) return chineseVariants[variant];
  if (variant === 'NoVariant') return '';
  if (!variant || variant === 'Default' || variant === 'None') return '';
  if (Object.hasOwn(variantDisplayOverrides, variant)) return variantDisplayOverrides[variant];
  return String(variant).replace(/([a-z])([A-Z])/g, '$1 $2').trim();
}

export function getResetWindow(nowMs = Date.now(), dayOffset = 0) {
  const shifted = nowMs + dayOffset * PEAK_DAY_MS;
  const elapsed = Math.floor((shifted - PEAK_ANCHOR_UTC) / PEAK_DAY_MS);
  const startMs = PEAK_ANCHOR_UTC + elapsed * PEAK_DAY_MS;
  const endMs = startMs + PEAK_DAY_MS;
  const levelIndex = ((elapsed % PEAK_POOL_SIZE) + PEAK_POOL_SIZE) % PEAK_POOL_SIZE;
  const startIso = new Date(startMs).toISOString();
  const endIso = new Date(endMs).toISOString();
  return {
    dayIndex: elapsed,
    levelIndex,
    startMs,
    endMs,
    startIso,
    endIso,
    dateKey: startIso.slice(0, 10),
    dayOffset,
  };
}

export function classifyItem(id) {
  const cleanId = String(id || '').toLowerCase();
  let category = ITEM_CATEGORY_MAP[cleanId];
  if (!category) {
    if (cleanId.startsWith('scouts-')) category = 'amulet';
    else if (cleanId.includes('luggage')) category = 'luggage';
    else if (/(berry|fungus|mushroom|root|egg|aloe|hive|coconut|food)/.test(cleanId)) category = 'food';
    else if (/(antlion|beetle|spider|flytrap|scorpion|tick|worm|urchin|jelly)/.test(cleanId)) category = 'enemy';
    else if (/(tomb|belltower|capybara|statue|campfire|idol|mirage|gem)/.test(cleanId)) category = 'landmark';
    else category = 'gear';
  }
  const label = LABEL_OVERRIDES[cleanId]
    || cleanId.replaceAll('-', ' ').replace(/\b[a-z]/g, (ch) => ch.toUpperCase()).replace(/^Scouts /, "Scout's ");
  const iconFile = ICON_FILE_OVERRIDES[cleanId];
  return {
    id: cleanId,
    category,
    label,
    color: CATEGORY_COLORS[category] || '#94a3b8',
    iconUrl: iconFile ? `/media/items/${iconFile}` : '',
  };
}

const PHANTOM_PREFAB_ORIGINS = {
  Shore: [
    ['campfire', [12.57, 307.73, 100.53]],
    ['campfire', [14.6, 290.7, 101.5]],
  ],
  Tropics: [
    ['campfire', [13.34, 586.93, 523.48]],
    ['campfire', [14.7, 569.9, 526.0]],
  ],
  Roots: [
    ['campfire', [13.34, 586.93, 523.48]],
    ['campfire', [14.7, 569.9, 526.0]],
  ],
  Alpine: [
    ['capybara-hot-spring', [0, 658.3, 829.1]],
    ['campfire', [0, 861.8, 1208.2]],
    ['napberry', [0, 675.7, 1107.2]],
  ],
  Mesa: [
    ['antlion', [0, 563.0, 790.6]],
    ['mirage', [0, 563.0, 717.7]],
    ['campfire', [0, 841.9, 1226.0]],
    ['campfire', [0, 861.8, 1208.2]],
  ],
  Volcano: [
    ['campfire', [0, 0, 0]],
    ['campfire', [0, 821.0, 1711.26]],
  ],
};

export function isPhantomPrefabItem(biomeType, id, pos, biomeMeta = {}) {
  if (Object.is(pos[0], -0) || pos.every((coordinate) => coordinate === 0)) return true;
  if (biomeType === 'Mesa' && id === 'tomb-entrance' && biomeMeta.tombOpen === false) return true;
  const bounds = biomeMeta.topMapBounds;
  if (Array.isArray(bounds) && bounds.length === 4) {
    const [minX, maxX, minZ, maxZ] = bounds;
    if (pos[0] < minX - 100 || pos[0] > maxX + 100 || pos[2] < minZ - 100 || pos[2] > maxZ + 100) return true;
  }
  const origins = PHANTOM_PREFAB_ORIGINS[biomeType] || [];
  return origins.some(([originId, originPos]) => originId === id
    && originPos.every((coordinate, index) => Math.abs(pos[index] - coordinate) <= 0.1));
}
export function parseBiomeItems(payload, expectedLevel, expectedBiome, biomeMeta = {}) {
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.items)) {
    throw new Error('Malformed biome items payload');
  }
  const biomeType = payload.biomeType || expectedBiome;
  if (expectedLevel !== undefined && payload.level !== expectedLevel) {
    throw new Error('Level mismatch in biome items');
  }
  if (expectedBiome && biomeType !== expectedBiome) {
    throw new Error('Biome mismatch in biome items');
  }
  if (payload.items.length > 2000) {
    throw new Error('Unexpectedly large biome items payload');
  }
  const result = [];
  for (const row of payload.items) {
    const id = row?.id;
    const pos = row?.pos;
    if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,79}$/.test(id)
        || !Array.isArray(pos) || pos.length !== 3
        || !pos.every((n) => Number.isFinite(n) && Math.abs(n) < 20000)) {
      throw new Error('Invalid 3D marker coordinate');
    }
    if (isPhantomPrefabItem(biomeType, id, pos, biomeMeta)) continue;
    if (id === 'belltower') {
      const tower = result.find((item) => item.id === id
        && Math.hypot(item.pos[0] - pos[0], item.pos[2] - pos[2]) <= 5
        && Math.abs(item.pos[1] - pos[1]) <= 15);
      if (tower) {
        if (pos[1] > tower.pos[1]) tower.pos = [...pos];
        continue;
      }
    }
    const meta = classifyItem(id);
    result.push({
      ...meta,
      pos: [pos[0], pos[1], pos[2]],
    });
  }
  return result;
}


export function computeBiomeIntel(items, biomeMeta = {}) {
  const rows = Array.isArray(items) ? items : [];
  const count = (predicate) => rows.filter(predicate).length;
  const enemies = count((item) => item.category === 'enemy');
  const variant = String(biomeMeta.variant || '').toLowerCase();
  const isStarterShore = biomeMeta.biomeType === 'Shore';
  const hazardLevel = /\b(?:hell|bombs|lava|snake)\b|snakebeach/.test(variant) || (!isStarterShore && enemies >= 24)
    ? 'extreme'
    : /fire|toxic|danger|storm|spider/.test(variant) || (!isStarterShore && enemies >= 14)
      ? 'high'
      : enemies >= 6
        ? 'moderate'
        : 'calm';
  const ys = rows.map((item) => Number(item.pos?.[1])).filter(Number.isFinite);
  return {
    totalItems: rows.length,
    amulets: count((item) => item.category === 'amulet'),
    ancientLuggage: count((item) => item.id === 'ancient-luggage'),
    bigLuggage: count((item) => item.id === 'big-luggage'),
    regularLuggage: count((item) => item.category === 'luggage' && !['ancient-luggage', 'big-luggage', 'explorers-luggage'].includes(item.id)),
    enemies,
    landmarks: count((item) => item.category === 'landmark'),
    minY: ys.length ? Math.round(Math.min(...ys)) : 0,
    maxY: ys.length ? Math.round(Math.max(...ys)) : 0,
    hazardLevel,
  };
}

export function buildSmartRoute(items, preset = 'landmarks') {
  const rows = Array.isArray(items) ? items.filter((item) => Array.isArray(item?.pos) && item.pos.length >= 3 && item.pos.every(Number.isFinite)) : [];
  const height = (item) => Number(item.pos[1]) || 0;
  const distance3d = (a, b) => Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2]);
  const byIds = (...ids) => rows.filter((item) => ids.includes(item.id));
  const maxHeight = rows.reduce((max, item) => Math.max(max, height(item)), -Infinity);
  const meaningfulRows = rows.filter((item) => maxHeight < 80 || height(item) > 0);
  const climbRows = meaningfulRows.filter((item) => item.category === 'amulet' || ['explorers-luggage', 'ancient-luggage', 'big-luggage', 'regular-luggage', 'backpack'].includes(item.id));
  const dedupe = (itemsToUse, radius = 35) => {
    const result = [];
    for (const item of [...itemsToUse].sort((a, b) => height(a) - height(b) || a.pos[2] - b.pos[2])) {
      if (!result.some((kept) => kept.id === item.id && distance3d(kept, item) <= radius)) result.push(item);
    }
    return result;
  };
  const chooseCorridor = (itemsToUse, limit = 7) => {
    const pool = dedupe(itemsToUse.filter((item) => meaningfulRows.includes(item)));
    if (pool.length <= limit) return pool;
    const low = height(pool[0]);
    const high = height(pool[pool.length - 1]);
    const selected = [];
    for (let index = 0; index < limit; index++) {
      const target = low + ((high - low) * index) / Math.max(1, limit - 1);
      const candidate = pool.filter((item) => !selected.includes(item)).sort((a, b) => Math.abs(height(a) - target) - Math.abs(height(b) - target))[0];
      if (candidate) selected.push(candidate);
    }
    return selected.sort((a, b) => height(a) - height(b) || a.pos[2] - b.pos[2]);
  };
  const fillClimbGaps = (selected) => {
    const ordered = [...selected].sort((a, b) => height(a) - height(b));
    const additions = [];
    for (let index = 0; index < ordered.length - 1; index++) {
      const from = ordered[index];
      const to = ordered[index + 1];
      const gap = height(to) - height(from);
      if (gap <= 78) continue;
      const bands = Math.min(3, Math.ceil(gap / 80) - 1);
      for (let band = 1; band <= bands; band++) {
        const t = band / (bands + 1);
        const targetY = height(from) + gap * t;
        const candidate = climbRows.filter((item) => !ordered.includes(item) && !additions.includes(item) && height(item) > height(from) + 8 && height(item) < height(to) - 8).sort((a, b) => Math.abs(height(a) - targetY) - Math.abs(height(b) - targetY))[0];
        if (candidate) additions.push(candidate);
      }
    }
    return [...ordered, ...additions].sort((a, b) => height(a) - height(b) || a.pos[2] - b.pos[2]);
  };
  const summit = [...meaningfulRows].sort((a, b) => height(b) - height(a)).find((item) => ['campfire', 'ancient-statue', 'belltower'].includes(item.id)) || [...meaningfulRows].sort((a, b) => height(b) - height(a))[0];
  let selected;
  if (preset === 'amulet') selected = chooseCorridor([...byIds('ancient-statue', 'campfire', 'belltower'), ...rows.filter((item) => item.category === 'amulet')], 6);
  else if (preset === 'belltowers') selected = chooseCorridor(byIds('belltower'), 8);
  else if (preset === 'loot') selected = chooseCorridor(rows.filter((item) => ['ancient-luggage', 'big-luggage', 'explorers-luggage', 'regular-luggage', 'backpack'].includes(item.id)), 6);
  else selected = chooseCorridor(byIds('tomb-entrance', 'capybara-hot-spring', 'capybara-oasis', 'ancient-statue', 'campfire', 'belltower'), 7);
  if (!selected.length && meaningfulRows.length) selected = chooseCorridor(meaningfulRows, 5);
  if (summit && selected.length && !selected.includes(summit)) selected.push(summit);
  return fillClimbGaps(dedupe(selected)).slice(0, 8).map((item, index) => ({ key: item.id + ':' + item.pos.join(',') + ':' + index, id: item.id, label: item.label, pos: item.pos, category: item.category, color: item.color, iconUrl: item.iconUrl || '' }));
}

export function routeStopMatchesEntry(stop, entry, tolerance = 0.25) {
  return Boolean(stop && entry && stop.id === entry.id && Array.isArray(stop.pos) && Array.isArray(entry.pos)
    && Math.hypot(stop.pos[0] - entry.pos[0], stop.pos[1] - entry.pos[1], stop.pos[2] - entry.pos[2]) < tolerance);
}

export * from './map-verified-routes.js?v=20261230-custom-v8';
export { buildSurfaceGrid, findSurfacePath, findSurfaceGridPath, classifyTerrainMesh, solveBiomeClimbRoute, nearestLayer, WALK_SLOPE_COS, SAFE_CLIMB_METERS, STEEP_CLIMB_METERS } from './map-route-surface.js?v=20261230-custom-v8';
const jsonCache = new Map();
const inflightJson = new Map();
const INDEX_KEY = 'peak-level-index-cache-v1';
const ASSET_CACHE = 'peak-map-assets-v1';
const geometryCache = new Map();
let cacheGeneration = 0;
let materialsPromise = null;

function consumeEarlyBoot(url, kind) {
  if (typeof window === 'undefined' || !kind) return null;
  const entry = window.__peakEarlyBoot?.[kind];
  if (!entry || entry.url !== url || !entry.promise) return null;
  delete window.__peakEarlyBoot[kind];
  return entry.promise;
}

export function detectRecommendedTier({ userAgent, coarsePointer, maxTouchPoints, innerWidth, renderer, hardwareConcurrency, deviceMemory, connection } = {}) {
  return coarsePointer || (maxTouchPoints > 0 && innerWidth <= 960) || innerWidth < 768
    || /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent)
    || /Mali|Adreno|SwiftShader|llvmpipe|Microsoft Basic Render|Intel.*(?:UHD|HD)/i.test(renderer)
    || (hardwareConcurrency > 0 && hardwareConcurrency <= 4) || (deviceMemory > 0 && deviceMemory <= 4)
    || connection?.saveData || ['slow-2g', '2g', '3g'].includes(connection?.effectiveType) ? 'lite' : 'hd';
}

const immutable = url => /\.[a-f0-9]{8,}\.(glb|json|webp)$/i.test(url);

async function cachedResponse(url) {
  try {
    if (immutable(url) && typeof caches !== 'undefined') return await (await caches.open(ASSET_CACHE)).match(url);
  } catch {}
  return null;
}

async function persistAsset(url, response) {
  try {
    if (!immutable(url) || typeof caches === 'undefined') return;
    const copy = response.clone();
    const cache = await caches.open(ASSET_CACHE);
    await cache.put(url, copy);
    const keys = await cache.keys();
    await Promise.all(keys.slice(0, Math.max(0, keys.length - 48)).map(key => cache.delete(key)));
  } catch {}
}

export async function cachedGeometry(url) {
  if (geometryCache.has(url)) return geometryCache.get(url);
  const response = await cachedResponse(url);
  try { return response?.ok ? await response.arrayBuffer() : null; } catch { return null; }
}

function raceAbort(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => { signal.removeEventListener('abort', onAbort); resolve(val); },
      (err) => { signal.removeEventListener('abort', onAbort); reject(err); },
    );
  });
}

async function fetchJsonUrlCached(url, signal, { shared = false } = {}) {
  if (jsonCache.has(url)) return jsonCache.get(url);
  if (shared && inflightJson.has(url)) {
    return raceAbort(inflightJson.get(url), signal);
  }
  const generation = cacheGeneration;
  const run = (async () => {
    const cached = immutable(url) && await cachedResponse(url);
    const early = !cached && consumeEarlyBoot(url, url === STATIC_MATERIALS_URL ? 'materials' : url.includes('/items.') ? 'items' : null);
    const response = cached || (early ? await early : await fetch(url, {
      signal: shared ? undefined : signal,
      priority: 'high',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    }));
    if (!response.ok) throw new Error(`Map API ${response.status}: ${url}`);
    const ct = response.headers.get('content-type') || '';
    if (!/^application\/json(?:;|$)/i.test(ct)) {
      throw new Error(`Invalid content type for ${url}`);
    }
    if (!cached) void persistAsset(url, response);
    const data = await response.json();
    if (url === STATIC_LEVEL_INDEX_URL && !validIndex(data)) throw new Error('Invalid level index');
    if (generation === cacheGeneration) {
      jsonCache.set(url, data);
      if (url === STATIC_LEVEL_INDEX_URL) {
        try { localStorage.setItem(INDEX_KEY, JSON.stringify({ timestamp: Date.now(), data })); } catch {}
      }
    }
    return data;
  })();
  if (shared) {
    inflightJson.set(url, run);
    run.finally(() => {
      if (inflightJson.get(url) === run) inflightJson.delete(url);
    }).catch(() => {});
    return raceAbort(run, signal);
  }
  return run;
}

async function fetchJsonCached(path, signal, base = API_BASE, opts = {}) {
  const cleanPath = path.replace(/^\/+/, '');
  if (base !== API_BASE) {
    try {
      return await fetchJsonUrlCached(base + cleanPath, signal, opts);
    } catch (err) {
      if (signal?.aborted) throw err;
    }
  }
  return fetchJsonUrlCached(API_BASE + cleanPath, signal, opts);
}

export function clearMapSourceCache() {
  jsonCache.clear();
  inflightJson.clear();
  cacheGeneration++;
  geometryCache.clear();
  try { localStorage.removeItem(INDEX_KEY); } catch {}
  try { return globalThis.caches?.delete?.(ASSET_CACHE).catch(() => {}); } catch {}
}

export function loadMaterialsBundle(signal) {
  if (!materialsPromise) {
    materialsPromise = (async () => {
      if (typeof window !== 'undefined') {
        try { return await fetchJsonUrlCached(STATIC_MATERIALS_URL, undefined, { shared: true }); }
        catch (err) { if (signal?.aborted) throw err; }
      }
      return fetchJsonCached('materials.json', undefined, resolveAssetBase(), { shared: true });
    })();
    materialsPromise.catch(() => { materialsPromise = null; });
  }
  return raceAbort(materialsPromise, signal);
}

function validIndex(index) {
  const levels = Array.isArray(index) ? index : index?.levels;
  return Array.isArray(levels) && levels.some(level => Number.isInteger(level?.level) && level.biomes?.length);
}

export async function loadLevelsIndex(signal) {
  signal?.throwIfAborted();
  if (typeof window !== 'undefined') {
    if (jsonCache.has(STATIC_LEVEL_INDEX_URL)) return jsonCache.get(STATIC_LEVEL_INDEX_URL);
    let cached;
    try { cached = JSON.parse(localStorage.getItem(INDEX_KEY)); } catch {}
    const refresh = fetchJsonUrlCached(STATIC_LEVEL_INDEX_URL, signal, { shared: true });
    if (Number.isFinite(cached?.timestamp) && validIndex(cached.data)) {
      jsonCache.set(STATIC_LEVEL_INDEX_URL, cached.data);
      window.setTimeout(() => refresh.catch(() => {}), 10000);
      return cached.data;
    }
    try { return await refresh; } catch (err) {
      if (signal?.aborted) throw err;
    }
  }
  try {
    return await fetchJsonCached('levels.json', signal, API_BASE, { shared: true });
  } catch (err) {
    if (signal?.aborted) throw err;
    return null;
  }
}

export async function loadLevelManifest(levelIndex, signal) {
  if (!Number.isInteger(levelIndex) || levelIndex < 0 || levelIndex >= PEAK_POOL_SIZE) {
    throw new Error(`Invalid level index: ${levelIndex}`);
  }
  const manifestPath = `levels/level-${levelIndex}/manifest.json`;
  const assetBase = resolveAssetBase();
  if (typeof window !== 'undefined') {
    try {
      const index = await loadLevelsIndex(signal);
      const levels = Array.isArray(index) ? index : index?.levels;
      const hit = Array.isArray(levels)
        ? (levels[levelIndex]?.level === levelIndex ? levels[levelIndex] : levels.find((l) => l && l.level === levelIndex))
        : null;
      if (hit && Array.isArray(hit.biomes) && hit.biomes.length) {
        return index?.build && !hit.build ? { build: index.build, ...hit } : hit;
      }
    } catch (err) {
      if (signal?.aborted) throw err;
    }
  }
  try {
    const manifest = await fetchJsonCached(manifestPath, signal, assetBase, { shared: true });
    if (manifest && Array.isArray(manifest.biomes) && manifest.biomes.length) return manifest;
  } catch (err) {
    if (signal?.aborted) throw err;
  }
  if (assetBase !== CDN_ASSET_BASE) {
    try {
      const manifest = await fetchJsonCached(manifestPath, signal, CDN_ASSET_BASE, { shared: true });
      if (manifest && Array.isArray(manifest.biomes) && manifest.biomes.length) return manifest;
    } catch (err) {
      if (signal?.aborted) throw err;
    }
  }
  if (typeof window !== 'undefined') {
    const index = await loadLevelsIndex(signal);
    if (signal?.aborted) signal.throwIfAborted();
    const levels = Array.isArray(index) ? index : index?.levels;
    if (Array.isArray(levels)) {
      const hit = levels[levelIndex]?.level === levelIndex
        ? levels[levelIndex]
        : levels.find((l) => l && l.level === levelIndex);
      if (hit && Array.isArray(hit.biomes) && hit.biomes.length) {
        return index?.build && !hit.build ? { build: index.build, ...hit } : hit;
      }
    }
  }
  return fetchJsonCached(manifestPath, signal, assetBase, { shared: true });
}

export function getBiomeFromManifest(manifest, biomeIndexOrType, quality = 'hd') {
  if (!manifest || !Array.isArray(manifest.biomes) || !manifest.biomes.length) {
    throw new Error(`Empty manifest for level ${manifest?.level ?? 'unknown'}`);
  }
  const biome = typeof biomeIndexOrType === 'number'
    ? manifest.biomes[biomeIndexOrType]
    : manifest.biomes.find((b) => b.biomeType === biomeIndexOrType);
  if (!biome || !biome.geometryFile || !biome.itemsFile) {
    throw new Error(`Biome not found in level ${manifest.level}`);
  }
  const assetBase = resolveAssetBase();
  const baseDir = `levels/level-${manifest.level}/${biome.biomeType}/`;
  const useLite = quality === 'lite' && Boolean(biome.geometryLiteFile);
  const selectedGeoFile = useLite ? biome.geometryLiteFile : biome.geometryFile;
  const selectedGeoBytes = useLite ? (biome.geometryLiteBytes || biome.geometryBytes || 0) : (biome.geometryBytes || 0);
  const fallbackBase = assetBase === CDN_ASSET_BASE ? API_BASE : CDN_ASSET_BASE;
  return {
    biome,
    baseDir,
    geometryUrl: assetBase + baseDir + selectedGeoFile,
    fallbackGeometryUrl: fallbackBase + baseDir + selectedGeoFile,
    hdGeometryUrl: assetBase + baseDir + biome.geometryFile,
    liteGeometryUrl: biome.geometryLiteFile ? assetBase + baseDir + biome.geometryLiteFile : null,
    geometryBytes: selectedGeoBytes,
    isLiteGeometry: useLite,
    topMapUrl: biome.topMapFile ? assetBase + baseDir + biome.topMapFile : null,
    fallbackTopMapUrl: biome.topMapFile ? fallbackBase + baseDir + biome.topMapFile : null,
    topMapBounds: Array.isArray(biome.topMapBounds) && biome.topMapBounds.length === 4 ? biome.topMapBounds : null,
    assetBase,
  };
}

async function readBinaryWithProgress(url, { signal, expectedBytes = 0, onProgress = null, priority } = {}) {
  const cached = await cachedGeometry(url);
  signal?.throwIfAborted();
  if (cached) {
    onProgress?.(100);
    return cached;
  }
  const early = consumeEarlyBoot(url, 'glb');
  const response = early ? await early : await fetch(url, {
    signal,
    credentials: 'omit',
    redirect: 'error',
    priority,
  });
  if (!response.ok) throw new Error(`Failed to fetch 3D map (${response.status})`);
  void persistAsset(url, response);
  const headerBytes = Number(response.headers.get('content-length')) || 0;
  const total = Math.max(headerBytes, Number(expectedBytes) || 0);
  if (!response.body || typeof response.body.getReader !== 'function') {
    const buf = await response.arrayBuffer();
    onProgress?.(100);
    return buf;
  }
  const reader = response.body.getReader();
  // The manifest supplies the exact GLB byte count.  Preallocating avoids the
  // second full-size copy created by collecting chunks and merging them later.
  let buffer = total > 0 ? new Uint8Array(total) : null;
  let loaded = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value || !value.byteLength) continue;
    if (!buffer || loaded + value.byteLength > buffer.byteLength) {
      const next = new Uint8Array(Math.max(loaded + value.byteLength, buffer?.byteLength * 2 || 65_536));
      if (buffer) next.set(buffer.subarray(0, loaded));
      buffer = next;
    }
    buffer.set(value, loaded);
    loaded += value.byteLength;
    if (total > 0) {
      onProgress?.(Math.min(99, Math.round((loaded / total) * 100)));
    }
  }
  onProgress?.(100);
  return buffer ? (loaded === buffer.byteLength ? buffer.buffer : buffer.slice(0, loaded).buffer) : new ArrayBuffer(0);
}

export async function prefetchGeometryBuffer(
  geometryUrl,
  { signal, fallbackUrl = null, expectedBytes = 0, onProgress = null, priority = 'high' } = {},
) {
  const options = { signal, expectedBytes, onProgress, priority };
  const generation = cacheGeneration;
  let bytes;
  try {
    bytes = await readBinaryWithProgress(geometryUrl, options);
  } catch (err) {
    if (signal?.aborted || !fallbackUrl || fallbackUrl === geometryUrl) throw err;
    bytes = await readBinaryWithProgress(fallbackUrl, options);
  }
  signal?.throwIfAborted();
  if (immutable(geometryUrl) && generation === cacheGeneration) {
    geometryCache.set(geometryUrl, bytes);
    if (geometryCache.size > 2) geometryCache.delete(geometryCache.keys().next().value);
  }
  return bytes;
}

export async function loadBiomeBundle(levelIndex, biomeIndexOrType, signal, quality = 'hd', snapshot = null) {
  const manifest = snapshot || await loadLevelManifest(levelIndex, signal);
  const {
    biome,
    baseDir,
    geometryUrl,
    fallbackGeometryUrl,
    geometryBytes,
    hdGeometryUrl,
    liteGeometryUrl,
    isLiteGeometry,
    topMapUrl,
    fallbackTopMapUrl,
    topMapBounds,
    assetBase,
  } = getBiomeFromManifest(manifest, biomeIndexOrType, quality);
  let itemsRaw;
  const itemsPath = baseDir + biome.itemsFile;
  try {
    itemsRaw = await fetchJsonCached(itemsPath, signal, assetBase, { shared: true });
  } catch (err) {
    if (signal?.aborted) throw err;
    const fallbackBase = assetBase === CDN_ASSET_BASE ? API_BASE : CDN_ASSET_BASE;
    itemsRaw = await fetchJsonCached(itemsPath, signal, fallbackBase, { shared: true });
  }
  const items = parseBiomeItems(itemsRaw, levelIndex, biome.biomeType, {
    tombOpen: typeof biome.tombOpen === 'boolean' ? biome.tombOpen : null,
    topMapBounds,
  });
  return {
    level: levelIndex,
    biomeType: biome.biomeType,
    variant: biome.variant || '',
    tombOpen: typeof biome.tombOpen === 'boolean' ? biome.tombOpen : null,
    geometryUrl,
    fallbackGeometryUrl,
    hdGeometryUrl,
    geometryBytes,
    liteGeometryUrl,
    isLiteGeometry,
    topMapUrl,
    fallbackTopMapUrl,
    topMapBounds,
    assetBase,
    items,
    manifest,
  };
}
