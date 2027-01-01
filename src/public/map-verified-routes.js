export const VALID_ROUTE_MODES = new Set(['start', 'walk', 'climb', 'steep', 'gear', 'aid', 'drop', 'summit']);
export const VALID_BIOME_TYPES = new Set(['Shore', 'Tropics', 'Roots', 'Alpine', 'Mesa', 'Swamp', 'Volcano', 'Nadir']);
const platforms = new Set(['bilibili', 'douyin', 'youtube', 'steam', 'mod', 'manual', 'other']);
const validLevel = value => Number.isInteger(value) && value >= 0 && value <= 207;
const round = value => Math.round(value * 10) / 10;

function check(condition, field) {
  if (!condition) throw new Error('Invalid route ' + field);
}

function text(value, field, max, required = false) {
  if (!required && value === undefined) return '';
  check(typeof value === 'string' && value.length <= max && (!required || value.trim()), field);
  return value.trim();
}

function date(value, field) {
  check(typeof value === 'string' && /^\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?)?$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value.slice(0, 10)).toISOString().startsWith(value.slice(0, 10)), field);
  return value;
}

function coordinates(values, field) {
  check(Array.isArray(values) && values.length === 3 && Array.from(values).every(value => Number.isFinite(value) && Math.abs(value) < 20000), field);
  return [...values];
}

function normalizeStops(stops) {
  check(Array.isArray(stops) && stops.length >= 2, 'stops (minimum 2)');
  return Array.from(stops, (stop, index) => {
    const field = 'stops[' + index + ']';
    const normalized = {
      label: text(stop?.label, field + '.label', 120, true),
      kind: text(stop.kind, field + '.kind', 60, true),
      pos: coordinates(stop.pos, field + '.pos'),
    };
    for (const key of ['key', 'id', 'note']) {
      if (stop[key] != null) normalized[key] = text(stop[key], field + '.' + key, 300);
    }
    return normalized;
  });
}

function normalizePath(path) {
  check(Array.isArray(path) && path.length >= 2, 'path (minimum 2)');
  return Array.from(path, (point, index) => {
    const tuple = Array.isArray(point);
    const field = 'path[' + index + ']';
    if (tuple) check(point.length === 3 || point.length === 4, field);
    const [x, y, z] = coordinates(tuple ? point.slice(0, 3) : [point?.x, point?.y, point?.z], field);
    const supplied = tuple ? point[3] : point.mode;
    const mode = supplied === undefined ? (index ? 'walk' : 'start') : supplied;
    const restLedge = point.restLedge === undefined ? false : point.restLedge;
    check(VALID_ROUTE_MODES.has(mode) && typeof restLedge === 'boolean', field + ' mode/restLedge');
    return { x, y, z, mode, restLedge };
  });
}

function metrics(path, supplied = {}) {
  const distances = { walk: 0, climb: 0, steep: 0, gear: 0, aid: 0 };
  let totalGain = 0, surfaceDistance = 0, gearSegments = 0, restLedgeCount = 0;
  for (const [index, point] of path.entries()) {
    if (point.restLedge) restLedgeCount++;
    if (!index) continue;
    const previous = path[index - 1];
    const dy = point.y - previous.y;
    const distance = Math.hypot(point.x - previous.x, dy, point.z - previous.z);
    totalGain += Math.max(0, dy);
    surfaceDistance += distance;
    if (point.mode in distances) distances[point.mode] += distance;
    if (point.mode === 'gear' && previous.mode !== 'gear') gearSegments++;
  }
  const stats = { totalGain: round(totalGain), surfaceDistance: round(surfaceDistance), restLedgeCount, gearSegments };
  for (const [mode, distance] of Object.entries(distances)) {
    stats[mode + 'Pct'] = surfaceDistance ? Math.round(100 * distance / surfaceDistance) : 0;
  }
  for (const key of Object.keys(stats)) {
    if (supplied[key] === undefined) continue;
    const value = supplied[key];
    check(Number.isFinite(value) && value >= 0 && (!key.endsWith('Pct') || value <= 100), key);
    if (key === 'gearSegments' || key === 'restLedgeCount') check(Number.isInteger(value), key);
    stats[key] = value;
  }
  stats.feasible = supplied.feasible === undefined ? !supplied.gearNeeded && !stats.gearSegments : supplied.feasible;
  check(typeof stats.feasible === 'boolean', 'feasible');
  return stats;
}

export function validateVerifiedRoute(route) {
  check(typeof route?.id === 'string' && /^[a-z0-9][a-z0-9_-]{1,79}$/i.test(route.id), 'id');
  const { id, level, biomeType, corridorSide = 'center', gearNeeded = false, ascentLevel = null, sourcePlatform, sourceUrl } = route;
  check(validLevel(level), 'level');
  check(VALID_BIOME_TYPES.has(biomeType), 'biomeType');
  check(['left', 'center', 'right'].includes(corridorSide), 'corridorSide');
  check(typeof gearNeeded === 'boolean', 'gearNeeded');
  check(ascentLevel === null || (Number.isInteger(ascentLevel) && ascentLevel >= 0 && ascentLevel <= 7), 'ascentLevel');
  check(platforms.has(sourcePlatform), 'sourcePlatform');
  if (sourceUrl !== undefined) {
    check(typeof sourceUrl === 'string' && /^https:\/\/[^/\\\s]/.test(sourceUrl) && !/[\\\s]/.test(sourceUrl) && URL.canParse(sourceUrl), 'sourceUrl (https:// required)');
  }
  const stops = normalizeStops(route.stops), path = normalizePath(route.path);
  return {
    id, level, biomeType, corridorSide, gearNeeded, ascentLevel, sourcePlatform, sourceKind: 'verified-run',
    title: text(route.title, 'title', 120, true), summary: text(route.summary, 'summary', 300),
    gearNotes: text(route.gearNotes, 'gearNotes', 160), author: text(route.author, 'author', 60, true),
    verifiedAt: date(route.verifiedAt, 'verifiedAt'), ...(sourceUrl === undefined ? {} : { sourceUrl }),
    stops, path, ...metrics(path, route),
  };
}

function emptyDataset() { return { version: 1, updatedAt: null, routes: [] }; }

export function parseVerifiedRoutesPayload(payload, { strict = false } = {}) {
  const dataset = emptyDataset();
  try {
    check((payload?.version === undefined || payload.version === 1) && Array.isArray(payload?.routes), 'dataset');
    if (payload.updatedAt != null) dataset.updatedAt = date(payload.updatedAt, 'updatedAt');
  } catch (error) {
    if (strict) throw error;
    console.warn(error.message);
    return dataset;
  }
  for (const record of payload.routes) {
    try {
      check(!record?.draft, 'draft cannot be published');
      dataset.routes.push(validateVerifiedRoute(record));
    } catch (error) {
      if (strict) throw error;
      console.warn('Skipping verified route:', error.message);
    }
  }
  return dataset;
}

export function getVerifiedRoutesForBiome(dataset, level, biomeType) {
  return dataset.routes.filter(route => route.level === level && route.biomeType === biomeType)
    .sort((left, right) => Date.parse(right.verifiedAt) - Date.parse(left.verifiedAt));
}

const cache = new Map();
export function clearVerifiedRoutesCache() { cache.clear(); }

async function load(url, signal, parse, fallback) {
  if (cache.has(url)) return cache.get(url);
  try {
    const response = await fetch(url, { signal });
    if (!response.ok) return fallback;
    const result = parse(await response.json());
    cache.set(url, result);
    return result;
  } catch {
    return fallback;
  }
}

export function loadVerifiedRoutes(signal) {
  return load('/map-data/verified-routes.json', signal, parseVerifiedRoutesPayload, emptyDataset());
}

export async function loadPrecomputedClimbRoutes(levelIndex, signal) {
  if (!validLevel(levelIndex)) return null;
  return load('/map-data/routes/level-' + levelIndex + '.json', signal, payload => {
    check(payload?.level === levelIndex && payload.biomes && typeof payload.biomes === 'object' && !Array.isArray(payload.biomes), 'precomputed level');
    return payload;
  }, null);
}

export function exportRouteAsVerifiedDraft({ level, biomeType, title, author, sourceUrl, sourcePlatform = 'manual', gearNotes, route, stops = route?.stops }) {
  const pins = normalizeStops(stops).map(stop => ({ ...stop, pos: stop.pos.map(round) }));
  const points = normalizePath(route?.path?.length ? route.path : pins.map(pin => pin.pos));
  const path = points.map(({ x, y, z, mode, restLedge }) => restLedge
    ? { x: round(x), y: round(y), z: round(z), mode, restLedge }
    : [round(x), round(y), round(z), mode]);
  const draft = {
    id: 'run-' + level + '-' + String(biomeType).toLowerCase() + '-' + Date.now(),
    level, biomeType, title, author, sourceUrl, sourcePlatform, gearNotes, draft: true,
    sourceKind: 'verified-run', source: route?.source === 'physics-3d' ? 'physics-3d' : 'custom',
    verifiedAt: new Date().toISOString(), corridorSide: route?.corridorSide ?? 'center',
    gearNeeded: Boolean(route?.gearNeeded || route?.gearSegments || points.some(point => point.mode === 'gear')),
    stops: pins, path,
  };
  validateVerifiedRoute(draft);
  return draft;
}

export function importRouteFromJson(rawInput, { level, biomeType } = {}) {
  const input = typeof rawInput === 'string' ? JSON.parse(rawInput) : rawInput;
  if (input?.sourceKind === 'verified-run' || input?.verifiedAt !== undefined || input?.author !== undefined && input?.id !== undefined) {
    const route = validateVerifiedRoute(input);
    if (input.draft) return { ...route, draft: true, source: input.source === 'physics-3d' ? 'physics-3d' : 'custom' };
    return { ...route, source: 'verified-run' };
  }
  const precomputed = input?.preset !== undefined;
  const path = normalizePath(Array.isArray(input) ? input : precomputed ? input.path : input?.points);
  const indices = path.length === 2 ? [0, 1] : [0, Math.floor(path.length / 2), path.length - 1];
  const stops = precomputed ? normalizeStops(input.stops) : indices.map(index => {
    const { x, y, z } = path[index];
    const kind = !index ? 'start' : index === path.length - 1 ? 'summit' : 'midpoint';
    return { kind, label: kind[0].toUpperCase() + kind.slice(1), pos: [x, y, z] };
  });
  level = input?.level ?? level;
  biomeType = input?.biomeType ?? biomeType;
  if (level !== undefined) check(validLevel(level), 'level');
  if (biomeType !== undefined) check(VALID_BIOME_TYPES.has(biomeType), 'biomeType');
  return { level, biomeType, stops, path, ...metrics(path, precomputed ? input : {}),
    ...(precomputed ? { preset: input.preset, source: 'physics-3d' } : { source: 'imported-track' }) };
}
