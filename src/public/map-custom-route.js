export const CUSTOM_ROUTE_VERSION = 'v1';
export const MAX_CUSTOM_STOPS = 16;
export const MAX_TITLE_LENGTH = 32;
export const MAX_NOTE_LENGTH = 16;
export const CUSTOM_STOP_KINDS = ['start', 'ledge', 'gear', 'hazard', 'item', 'summit'];
export const CUSTOM_LINK_MODES = ['surface', 'direct'];

const DRAFT_KEY = 'peak-custom-route-draft-v1';
const MAX_COORDINATE = 5000;

function isValidPosition(pos) {
  return Array.isArray(pos) && pos.length === 3 && pos.every(value => Number.isFinite(value) && Math.abs(value) <= MAX_COORDINATE);
}

export function sanitizeText(value, maxLen) {
  const text = String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  return Array.from(text).slice(0, maxLen).join('');
}

export function normalizeCustomStop(stop, index = 0) {
  if (!stop || !isValidPosition(stop.pos)) return null;
  const pos = stop.pos.map(value => Math.round(value * 2) / 2);
  const kind = CUSTOM_STOP_KINDS.includes(stop.kind) ? stop.kind : 'ledge';
  const fallbackLabel = `Stop ${index + 1}`;
  const label = sanitizeText(stop.label || fallbackLabel, MAX_TITLE_LENGTH) || fallbackLabel;
  const note = sanitizeText(stop.note, MAX_NOTE_LENGTH);
  const key = sanitizeText(stop.key || stop.id || `custom-stop-${index + 1}`, 64) || `custom-stop-${index + 1}`;
  const id = sanitizeText(stop.id || key, 64) || key;
  return { key, id, kind, label, note, pos };
}

export function normalizeCustomRoute(input) {
  if (!input || !Array.isArray(input.stops) || input.stops.length < 1 || input.stops.length > MAX_CUSTOM_STOPS) return null;
  const stops = input.stops.map(normalizeCustomStop).filter(Boolean);
  if (stops.length !== input.stops.length) return null;
  const linkMode = CUSTOM_LINK_MODES.includes(input.linkMode) ? input.linkMode : 'surface';
  return { version: CUSTOM_ROUTE_VERSION, source: 'custom-route', title: sanitizeText(input.title, MAX_TITLE_LENGTH), linkMode, stops };
}

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function encodeBase64(bytes) {
  if (typeof btoa === 'function') {
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  }
  let encoded = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index];
    const second = index + 1 < bytes.length ? bytes[index + 1] : 0;
    const third = index + 2 < bytes.length ? bytes[index + 2] : 0;
    encoded += BASE64_CHARS[first >> 2];
    encoded += BASE64_CHARS[((first & 3) << 4) | (second >> 4)];
    encoded += index + 1 < bytes.length ? BASE64_CHARS[((second & 15) << 2) | (third >> 6)] : '=';
    encoded += index + 2 < bytes.length ? BASE64_CHARS[third & 63] : '=';
  }
  return encoded;
}

function decodeBase64(encoded) {
  if (typeof atob === 'function') {
    const binary = atob(encoded);
    return Uint8Array.from(binary, character => character.charCodeAt(0));
  }
  const output = [];
  for (let index = 0; index < encoded.length; index += 4) {
    const a = BASE64_CHARS.indexOf(encoded[index]);
    const b = BASE64_CHARS.indexOf(encoded[index + 1]);
    const c = encoded[index + 2] === '=' ? 0 : BASE64_CHARS.indexOf(encoded[index + 2]);
    const d = encoded[index + 3] === '=' ? 0 : BASE64_CHARS.indexOf(encoded[index + 3]);
    if ([a, b, c, d].some(value => value < 0)) throw new Error('Invalid base64');
    output.push((a << 2) | (b >> 4));
    if (encoded[index + 2] !== '=') output.push(((b & 15) << 4) | (c >> 2));
    if (encoded[index + 3] !== '=') output.push(((c & 3) << 6) | d);
  }
  return Uint8Array.from(output);
}

function toBase64Url(text) {
  return encodeBase64(new TextEncoder().encode(text)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(encoded) {
  const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - encoded.length % 4) % 4);
  return new TextDecoder().decode(decodeBase64(base64));
}

export function encodeCustomRoute(route) {
  const normalized = normalizeCustomRoute(route);
  if (!normalized || normalized.stops.length < 2) return null;
  const stops = normalized.stops.map(stop => {
    const tuple = [Math.round(stop.pos[0] * 2), Math.round(stop.pos[1] * 2), Math.round(stop.pos[2] * 2), CUSTOM_STOP_KINDS.indexOf(stop.kind)];
    if (stop.note) tuple.push(stop.note);
    return tuple;
  });
  const payload = normalized.title ? [1, CUSTOM_LINK_MODES.indexOf(normalized.linkMode), normalized.title, stops] : [1, CUSTOM_LINK_MODES.indexOf(normalized.linkMode), stops];
  return `${CUSTOM_ROUTE_VERSION}.${toBase64Url(JSON.stringify(payload))}`;
}

export function decodeCustomRoute(encoded) {
  try {
    if (typeof encoded !== 'string' || encoded.length > 4096 || !encoded.startsWith(`${CUSTOM_ROUTE_VERSION}.`)) return null;
    const body = encoded.slice(3);
    if (!body || !/^[A-Za-z0-9_-]+$/.test(body)) return null;
    const payload = JSON.parse(fromBase64Url(body));
    if (!Array.isArray(payload) || (payload.length !== 3 && payload.length !== 4) || payload[0] !== 1) return null;
    const linkModeIdx = payload[1];
    if (!Number.isInteger(linkModeIdx) || linkModeIdx < 0 || linkModeIdx > 1) return null;
    const title = payload.length === 4 ? payload[2] : '';
    const rawStops = payload.length === 4 ? payload[3] : payload[2];
    if (typeof title !== 'string' || sanitizeText(title, MAX_TITLE_LENGTH) !== title || Array.from(title).length > MAX_TITLE_LENGTH) return null;
    if (!Array.isArray(rawStops) || rawStops.length < 2 || rawStops.length > MAX_CUSTOM_STOPS) return null;
    const stops = rawStops.map((tuple, index) => {
      if (!Array.isArray(tuple) || (tuple.length !== 4 && tuple.length !== 5)) return null;
      const [x, y, z, kindIdx, note = ''] = tuple;
      if (![x, y, z].every(value => Number.isInteger(value) && Math.abs(value) <= MAX_COORDINATE * 2)) return null;
      if (!Number.isInteger(kindIdx) || kindIdx < 0 || kindIdx >= CUSTOM_STOP_KINDS.length) return null;
      if (typeof note !== 'string' || sanitizeText(note, MAX_NOTE_LENGTH) !== note || Array.from(note).length > MAX_NOTE_LENGTH) return null;
      return normalizeCustomStop({ key: `custom-stop-${index + 1}`, id: `custom-stop-${index + 1}`, kind: CUSTOM_STOP_KINDS[kindIdx], label: `Stop ${index + 1}`, note, pos: [x / 2, y / 2, z / 2] }, index);
    });
    if (stops.some(stop => !stop)) return null;
    return { version: CUSTOM_ROUTE_VERSION, source: 'custom-route', title, linkMode: CUSTOM_LINK_MODES[linkModeIdx], stops };
  } catch {
    return null;
  }
}
export function buildCustomRouteShareUrl(baseHref, { level, biomeType, route } = {}) {
  try {
    const encoded = encodeCustomRoute(route);
    if (!encoded) return null;
    const url = new URL(baseHref);
    if (Number.isInteger(level)) url.searchParams.set('level', String(level)); else url.searchParams.delete('level');
    if (typeof biomeType === 'string' && biomeType.trim()) url.searchParams.set('biome', biomeType.trim()); else url.searchParams.delete('biome');
    url.searchParams.set('cr', encoded);
    url.searchParams.delete('route');
    url.searchParams.delete('preset');
    return url.toString();
  } catch {
    return null;
  }
}

export function readCustomRouteFromSearch(search) {
  try {
    const params = new URLSearchParams(search || '');
    const route = decodeCustomRoute(params.get('cr') || '');
    if (!route) return null;
    const value = params.get('level');
    const level = /^-?\d+$/.test(value || '') ? Number(value) : null;
    return { route, level: Number.isInteger(level) ? level : null, biome: (params.get('biome') || '').trim() };
  } catch {
    return null;
  }
}

function draftStorageKey(level, biomeType) {
  return `${DRAFT_KEY}:${Number.isInteger(level) ? level : ''}:${sanitizeText(biomeType, 64)}`;
}

export function saveCustomRouteDraft(storage, level, biomeType, route) {
  try {
    if (!storage) return false;
    const normalized = normalizeCustomRoute(route);
    if (!normalized) return false;
    storage.setItem(draftStorageKey(level, biomeType), JSON.stringify(normalized));
    return true;
  } catch {
    return false;
  }
}

export function loadCustomRouteDraft(storage, level, biomeType) {
  try {
    if (!storage) return null;
    const raw = storage.getItem(draftStorageKey(level, biomeType));
    return raw ? normalizeCustomRoute(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function clearCustomRouteDraft(storage, level, biomeType) {
  try {
    if (!storage) return false;
    storage.removeItem(draftStorageKey(level, biomeType));
    return true;
  } catch {
    return false;
  }
}

const KIND_COLORS = { start: '#10b981', summit: '#f97316', gear: '#ef4444', hazard: '#f43f5e' };

function projectedPoint(projected, index) {
  const stop = projected?.stop || projected;
  return { x: Number(projected?.screenX ?? projected?.canvasX ?? projected?.x), y: Number(projected?.screenY ?? projected?.canvasY ?? projected?.y), stop, index };
}

function intersects(a, b, padding = 6) {
  return !(a.right + padding < b.left || a.left - padding > b.right || a.bottom + padding < b.top || a.top - padding > b.bottom);
}
export function composeRoutePosterCanvas({
  mapCanvas,
  projectedStops = [],
  viewportWidth = 0,
  viewportHeight = 0,
  title = '',
  subtitle = '',
  statsText = '',
  legendItems = [],
  documentRef = globalThis.document,
} = {}) {
  const sourceWidth = Math.max(1, mapCanvas?.width || 1280);
  const sourceHeight = Math.max(1, mapCanvas?.height || 720);
  const width = Math.max(960, sourceWidth);
  const scale = width / sourceWidth;
  const height = Math.max(1, Math.round(sourceHeight * scale));
  const refWidth = Math.max(1, Number(viewportWidth) || mapCanvas?.clientWidth || sourceWidth);
  const refHeight = Math.max(1, Number(viewportHeight) || mapCanvas?.clientHeight || sourceHeight);
  const projScaleX = width / refWidth;
  const projScaleY = height / refHeight;
  const canvas = documentRef.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return canvas;
  context.drawImage(mapCanvas, 0, 0, width, height);
  const headerH = 74;
  const footerH = Array.isArray(legendItems) && legendItems.length ? 36 : 0;
  const gradient = context.createLinearGradient(0, 0, 0, headerH);
  gradient.addColorStop(0, 'rgba(10, 18, 28, 0.92)');
  gradient.addColorStop(1, 'rgba(10, 18, 28, 0.54)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, headerH);
  context.fillStyle = '#ffffff';
  context.font = '700 24px system-ui, sans-serif';
  context.fillText(sanitizeText(title, MAX_TITLE_LENGTH), 24, 30);
  context.font = '14px system-ui, sans-serif';
  context.fillStyle = '#dbeafe';
  context.fillText(sanitizeText(subtitle, 120), 24, 54);
  context.textAlign = 'right';
  context.fillStyle = '#fde68a';
  context.font = '600 15px system-ui, sans-serif';
  context.fillText(sanitizeText(statsText, 120), width - 24, 42);
  context.textAlign = 'left';

  const scaledStops = projectedStops
    .map(projectedPoint)
    .filter(item => Number.isFinite(item.x) && Number.isFinite(item.y) && item.stop?.visible !== false)
    .map(item => ({ ...item, x: item.x * projScaleX, y: item.y * projScaleY }))
    .filter(item => item.x >= 12 && item.x <= width - 12 && item.y >= headerH + 6 && item.y <= height - footerH - 6);

  const occupied = scaledStops.map(item => ({ left: item.x - 15, top: item.y - 15, right: item.x + 15, bottom: item.y + 15 }));
  const drawPill = (x, y, w, h, radius) => {
    if (typeof context.roundRect === 'function') {
      context.beginPath();
      context.roundRect(x, y, w, h, radius);
      context.fill();
      if (typeof context.stroke === 'function') context.stroke();
    } else {
      context.fillRect(x, y, w, h);
    }
  };

  for (const projected of scaledStops) {
    const stop = projected.stop || {};
    const effectiveKind = stop.kind === 'start' && projected.index > 0 ? 'ledge' : stop.kind;
    const accent = KIND_COLORS[effectiveKind] || '#fbbf24';
    context.beginPath();
    context.fillStyle = accent;
    context.arc(projected.x, projected.y, 14, 0, Math.PI * 2);
    context.fill();
    if (typeof context.stroke === 'function') {
      context.strokeStyle = '#07131b';
      context.lineWidth = 2.4;
      context.stroke();
    }
    context.fillStyle = '#0b141b';
    context.font = '800 13px system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(String(projected.index + 1), projected.x, projected.y + 0.5);
    context.textAlign = 'left';

    const alt = `${Math.round(Number(stop.pos?.[1]) || 0)}m`;
    const noteText = sanitizeText(stop.note, MAX_NOTE_LENGTH);
    const labelText = sanitizeText(stop.label, MAX_TITLE_LENGTH);
    const label = noteText
      ? `${noteText} · ${alt}`
      : effectiveKind === 'ledge'
        ? alt
        : `${labelText || `Stop ${projected.index + 1}`} · ${alt}`;
    context.font = '600 13px system-ui, sans-serif';
    const pillWidth = Math.min(width - 28, Math.max(64, (context.measureText?.(label).width || label.length * 7.5) + 20));
    const pillHeight = 25;
    const minTop = headerH + 8;
    const maxBottom = height - footerH - 8;
    const candidates = [
      [projected.x + 24, projected.y - pillHeight / 2],
      [projected.x - 24 - pillWidth, projected.y - pillHeight / 2],
      [projected.x - pillWidth / 2, projected.y - 24 - pillHeight],
      [projected.x - pillWidth / 2, projected.y + 24],
      [projected.x + 22, projected.y - 22 - pillHeight],
      [projected.x - 22 - pillWidth, projected.y - 22 - pillHeight],
      [projected.x + 22, projected.y + 22],
      [projected.x - 22 - pillWidth, projected.y + 22],
    ];
    let chosen = null;
    for (const [cx, cy] of candidates) {
      const box = { left: cx, top: cy, right: cx + pillWidth, bottom: cy + pillHeight };
      if (box.left >= 10 && box.right <= width - 10 && box.top >= minTop && box.bottom <= maxBottom && !occupied.some(other => intersects(box, other, 4))) {
        chosen = box;
        break;
      }
    }
    if (!chosen) continue;
    occupied.push(chosen);
    context.fillStyle = 'rgba(10, 18, 28, 0.90)';
    context.strokeStyle = accent;
    context.lineWidth = 1.4;
    drawPill(chosen.left, chosen.top, pillWidth, pillHeight, 12.5);
    context.fillStyle = '#ffffff';
    context.textBaseline = 'middle';
    context.fillText(label, chosen.left + 10, chosen.top + pillHeight / 2 + 0.5);
  }
  context.textBaseline = 'alphabetic';
  if (footerH) {
    context.fillStyle = 'rgba(10, 18, 28, 0.90)';
    context.fillRect(0, height - footerH, width, footerH);
    let cursor = 20;
    context.font = '600 12px system-ui, sans-serif';
    for (const item of legendItems) {
      const label = sanitizeText(item?.label, 32);
      if (!label) continue;
      context.fillStyle = item?.color || '#fbbf24';
      context.fillRect(cursor, height - 24, 12, 12);
      cursor += 18;
      context.fillStyle = '#e5e7eb';
      context.fillText(label, cursor, height - 13);
      cursor += (context.measureText?.(label).width || label.length * 7.5) + 22;
    }
  }
  return canvas;
}

export async function exportRoutePng({
  mapCanvas,
  projectedStops,
  viewportWidth,
  viewportHeight,
  title,
  subtitle,
  statsText,
  legendItems,
  filename = 'custom-route.png',
  documentRef = globalThis.document,
} = {}) {
  const canvas = composeRoutePosterCanvas({ mapCanvas, projectedStops, viewportWidth, viewportHeight, title, subtitle, statsText, legendItems, documentRef });
  const safeFilename = `${sanitizeText(filename, 96).replace(/[^\w.-]+/g, '-') || 'custom-route'}`.replace(/\.png$/i, '') + '.png';
  let dataUrl = '';
  if (typeof canvas.toBlob === 'function' && typeof FileReader !== 'undefined') {
    await new Promise(resolve => canvas.toBlob(blob => {
      if (!blob) return resolve();
      const reader = new FileReader();
      reader.onload = () => { dataUrl = reader.result; resolve(); };
      reader.onerror = () => resolve();
      reader.readAsDataURL(blob);
    }, 'image/png'));
  }
  if (!dataUrl && typeof canvas.toDataURL === 'function') dataUrl = canvas.toDataURL('image/png');
  try {
    const anchor = documentRef.createElement('a');
    anchor.download = safeFilename;
    anchor.href = dataUrl;
    anchor.click();
  } catch {
    return { ok: false, filename: safeFilename, width: canvas.width, height: canvas.height, dataUrl };
  }
  return { ok: true, filename: safeFilename, width: canvas.width, height: canvas.height, dataUrl };
}
