const DEFAULT_GRID_LIMIT = 160;
const DEFAULT_CELL_SIZE = 3.5;
const STATIC_TERRAIN_BUDGET = 360000;
const INSTANCED_TERRAIN_BUDGET = 120000;
const AID_BUDGET = 25000;
const HAZARD_BUDGET = 15000;
const LAYER_MERGE_Y = 2.2;
const WALK_SLOPE_COS = 0.67;
const SAFE_CLIMB_METERS = 12;
const STEEP_CLIMB_METERS = 16.5;
const MAX_STEP_DROP = 6.5;
const MAX_JUMP_GAP = 4.5;
const DEG = 180 / Math.PI;
const BIOME_ENTRY_HINTS = {
  Shore: [-10, 5, -363],
  Tropics: [-6, 226, 182],
  Roots: [6, 290, 142],
  Alpine: [-2, 498, 695],
  Mesa: [-11, 495, 650],
  Swamp: [2, 776, 1363],
  Volcano: [-10, 805, 1365],
  Nadir: [-2, 738, 199],
};

const IGNORE_RE = /BushLeaves|TreeLeaves|Monstera|Cattail|REeds|Grass|Foliage_Bush|Foliage_Palmtree|Foliage Pine|Foliage Snow|Foliage Ivy|Waterfall|BingBongPlush|Yuzu_Berry|Medallion|Luggage|Lid|Backpack|Capybara|Lilypad|AntlionTeeth|AntlionHead|AntlionPincer|Glow Shroom|Mushroom_Cluster/i;
const AID_RE = [/Jungle_HangingVine|Hanging Vine/i, /M_LavaVine/i, /Chain/i, /M_ShelfShroom|BounceFungus/i];
const HAZARD_RE = /M_Urchin|Arrow_Shooter/i;
const SOLID_RE = /Splitmesh|SwampGround|Ramp_In|Mesh_Ground|Mesh_Worn|Base|Onsen|Statue|GiantTree|TreeBark|Basalt_Column|Dolo|Rock_Hold|Rock|M_RealSaltRock|M_Rock|M_SwampRock|M_temple_stone|M_SaltRock|M_Driftwood|Plane|Wings|Heightmap|Desert|Sand|Lava|Mesa|RedWood|Kiln|Planks|RopeBridge|Bridge|LavaBridge|LavaPlatform|BeachPillar|Generated_mesh|Cliff|Ruin|MineShaft|Trunk|Pillar/i;

function finiteNumber(value, fallback = 0) { return Number.isFinite(Number(value)) ? Number(value) : fallback; }
function readVector(vector) { return { x: finiteNumber(vector?.x ?? vector?.[0]), y: finiteNumber(vector?.y ?? vector?.[1]), z: finiteNumber(vector?.z ?? vector?.[2]) }; }
function meshName(mesh) { return String(mesh?.name ?? mesh?.userData?.sourceName ?? mesh?.userData?.originalName ?? mesh?.userData?.materialName ?? ''); }
function meshLabel(mesh) { return [mesh?.name, mesh?.userData?.materialName, mesh?.userData?.sourceName, Array.isArray(mesh?.material) ? mesh.material.map((material) => material?.name).join(' ') : mesh?.material?.name].filter(Boolean).join(' '); }
function triangleCount(mesh) { const position = mesh?.geometry?.attributes?.position; if (!position?.array) return 0; return mesh.geometry.index?.array ? Math.floor(mesh.geometry.index.array.length / 3) : Math.floor(position.array.length / (position.itemSize || 3) / 3); }
function materialKey(mesh) { const material = Array.isArray(mesh?.material) ? mesh.material[0] : mesh?.material; return String(material?.uuid ?? material?.name ?? mesh?.userData?.material ?? ''); }
function lodKey(name) { return name.replace(/(?:_)?LOD_[0-3](?:_[^ ]*)?/gi, '').replace(/[_-]+$/, ''); }
function aidForName(name) { if (/Jungle_HangingVine|Hanging Vine/i.test(name)) return 'vine'; if (/M_LavaVine/i.test(name)) return 'vine'; if (/Chain/i.test(name)) return 'chain'; if (/M_ShelfShroom|BounceFungus/i.test(name)) return 'shroom'; return null; }

export function classifyTerrainMesh(mesh, options = {}) {
  const source = mesh?.mesh || mesh || {};
  const name = meshLabel(source);
  const lower = name.toLowerCase();
  if (source?.userData?.isOcean || source?.isOcean || IGNORE_RE.test(name) || /ocean|sky/i.test(lower)) return { role: 'ignore', priority: 0 };
  if (/sourceName/i.test(name) && !/M_(?:Rock|SwampRock|RealSaltRock|SaltRock|temple_stone)/i.test(name)) return { role: 'ignore', priority: 0 };
  if (HAZARD_RE.test(name)) return { role: 'hazard', priority: 30 };
  const aidType = aidForName(name);
  if (aidType) return { role: 'aid', aidType, priority: 50 };
  if (SOLID_RE.test(name) || !name) {
    return { role: 'terrain', priority: source.isInstancedMesh ? 90 : 200 };
  }
  return { role: 'ignore', priority: 0 };
}

function transform(x, y, z, matrix, target, offset) {
  const m = matrix || [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  target[offset] = m[0] * x + m[4] * y + m[8] * z + m[12];
  target[offset + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
  target[offset + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
}
function identityMatrix() { const matrix = new Float64Array(16); matrix[0] = matrix[5] = matrix[10] = matrix[15] = 1; return matrix; }
function instanceMatrix(mesh, index, target) {
  const result = target || identityMatrix();
  if (!mesh.isInstancedMesh || typeof mesh.getMatrixAt !== 'function') return mesh.matrixWorld?.elements || mesh.matrixWorld || result;
  mesh.getMatrixAt(index, { elements: result, fromArray(array, offset = 0) { result.set(array.slice(offset, offset + 16)); return this; } });
  const world = mesh.matrixWorld?.elements || mesh.matrixWorld;
  if (!world || world.length < 16) return result;
  const copy = new Float64Array(result);
  for (let column = 0; column < 4; column++) for (let row = 0; row < 4; row++) result[column * 4 + row] = world[row] * copy[column * 4] + world[4 + row] * copy[column * 4 + 1] + world[8 + row] * copy[column * 4 + 2] + world[12 + row] * copy[column * 4 + 3];
  return result;
}
function pushSurface(bucket, x, y, z, normalY, classification) {
  const bin = Math.round(y / LAYER_MERGE_Y);
  let layer = bucket[0];
  if (bucket._bins) {
    const bins = bucket._bins;
    layer = bins.get(bin) || bins.get(bin - 1) || bins.get(bin + 1);
  } else if (layer && Math.abs(bin - bucket._firstBin) > 1) layer = null;
  const hazardPenalty = classification.role === 'hazard' ? 45 : 0;
  if (!layer || Math.abs(layer.y - y) >= LAYER_MERGE_Y) {
    const created = { x, y, z, normalY, rawNormalY: normalY, aidType: classification.aidType || null,
      role: classification.role, hazardPenalty, count: 1, maxNormalY: normalY, minNormalY: normalY,
      walkableHits: normalY >= WALK_SLOPE_COS ? 1 : 0 };
    if (!bucket.length) bucket._firstBin = bin;
    else {
      bucket._bins ||= new Map([[bucket._firstBin, bucket[0]]]);
      bucket._bins.set(bin, created);
    }
    bucket.push(created);
    return;
  }
  const count = layer.count++;
  layer.x = (layer.x * count + x) / layer.count;
  layer.y = (layer.y * count + y) / layer.count;
  layer.z = (layer.z * count + z) / layer.count;
  layer.normalY = (layer.normalY * count + normalY) / layer.count;
  layer.rawNormalY = layer.minNormalY = Math.min(layer.minNormalY, normalY);
  layer.maxNormalY = Math.max(layer.maxNormalY, normalY);
  if (normalY >= WALK_SLOPE_COS) layer.walkableHits++;
  if (classification.aidType) layer.aidType ||= classification.aidType;
  if (hazardPenalty) layer.hazardPenalty = hazardPenalty;
}

function selectLayers(sorted) {
  if (sorted.length <= 16) return sorted;
  const selected = [sorted[0], sorted.at(-1)];
  while (selected.length < 16) {
    let best, bestScore = -1;
    for (const layer of sorted) {
      if (selected.includes(layer)) continue;
      let gap = Infinity;
      for (const other of selected) gap = Math.min(gap, Math.abs(other.y - layer.y));
      const score = gap + (layer.walkable ? sorted[0].y - sorted.at(-1).y + 1 : 0);
      if (score > bestScore) { best = layer; bestScore = score; }
    }
    selected.push(best);
  }
  return selected.sort((a, b) => b.y - a.y);
}

function cellIndex(grid, x, z) { const column = Math.floor((x - grid.originX) / grid.cellSize); const row = Math.floor((z - grid.originZ) / grid.cellSize); return row >= 0 && row < grid.rows && column >= 0 && column < grid.columns ? row * grid.columns + column : -1; }

export function buildSurfaceGrid(terrainMeshes, bounds, options = {}) {
  const min = readVector(bounds?.min);
  const max = readVector(bounds?.max);
  const spanX = Math.max(1, max.x - min.x);
  const spanZ = Math.max(1, max.z - min.z);
  const maxCells = Math.max(8, Math.min(260, Number(options.maxCells) || DEFAULT_GRID_LIMIT));
  const requestedCell = Number(options.cellSize) || DEFAULT_CELL_SIZE;
  const cellSize = Math.max(requestedCell, Math.max(spanX, spanZ) / maxCells);
  const columns = Math.max(1, Math.min(maxCells, Math.ceil(spanX / cellSize)));
  const rows = Math.max(1, Math.min(maxCells, Math.ceil(spanZ / cellSize)));
  const grid = { cellSize, originX: min.x, originZ: min.z, rows, columns, minRow: 0, maxRow: rows - 1, minColumn: 0, maxColumn: columns - 1 };
  const buckets = Array.from({ length: rows * columns }, () => []);
  function sample(x, y, z, normalY, classification) {
    const target = cellIndex(grid, x, z);
    if (target >= 0 && y >= min.y - 50 && y <= max.y + 50) {
      pushSurface(buckets[target], x, y, z, normalY, classification);
    }
  }
  function sampleEdge(ax, ay, az, bx, by, bz, normalY, classification) {
    const steps = Math.min(12, Math.ceil(Math.abs(by - ay) / 2));
    for (let step = 1; step < steps; step++) {
      const ratio = step / steps;
      sample(ax + (bx - ax) * ratio, ay + (by - ay) * ratio, az + (bz - az) * ratio, normalY, classification);
    }
  }
  const entries = (Array.isArray(terrainMeshes) ? terrainMeshes : []).map((entry) => ({ mesh: entry?.mesh || entry, classification: classifyTerrainMesh(entry?.mesh || entry, options) })).filter(({ mesh, classification }) => mesh?.visible !== false && classification.role !== 'ignore' && mesh.geometry?.attributes?.position?.array);
  const lodGroups = new Map();
  for (const item of entries) {
    const key = lodKey(meshName(item.mesh)) + '|' + materialKey(item.mesh) + '|' + (item.mesh.isInstancedMesh ? item.mesh.count || 0 : 1);
    const previous = lodGroups.get(key);
    if (!previous || triangleCount(item.mesh) < triangleCount(previous.mesh)) lodGroups.set(key, item);
  }
  const selected = entries.filter((item) => {
    if (!/LOD_[0-3]/i.test(meshName(item.mesh))) return true;
    const key = lodKey(meshName(item.mesh)) + '|' + materialKey(item.mesh) + '|' + (item.mesh.isInstancedMesh ? item.mesh.count || 0 : 1);
    return lodGroups.get(key) === item;
  });
  const matrix = new Float64Array(16);
  const transformed = new Float64Array(9);
  const categoryBudget = {
    static: Number(options.staticBudget) || STATIC_TERRAIN_BUDGET,
    instanced: Number(options.instancedBudget) || INSTANCED_TERRAIN_BUDGET,
    aid: Number(options.aidBudget) || AID_BUDGET,
    hazard: Number(options.hazardBudget) || HAZARD_BUDGET,
  };
  const buildDeadline = Number.isFinite(options.maxBuildMs) ? performance.now() + options.maxBuildMs : Infinity;
  let buildSteps = 0;
  const categoryUsed = { static: 0, instanced: 0, aid: 0, hazard: 0 };
  const staticRasterSeen = new Set();
  const categoryEntries = {
    static: selected.filter(({ mesh, classification }) => classification.role === 'terrain' && !mesh.isInstancedMesh),
    instanced: selected.filter(({ mesh, classification }) => classification.role === 'terrain' && mesh.isInstancedMesh),
    aid: selected.filter(({ classification }) => classification.role === 'aid'),
    hazard: selected.filter(({ classification }) => classification.role === 'hazard'),
  };
  const meshBudget = (category, count) => Math.max(category === 'instanced' ? 4000 : 1, Math.floor(categoryBudget[category] / Math.max(1, count)));

  for (const category of ['static', 'instanced', 'aid', 'hazard']) {
    if (performance.now() >= buildDeadline) break;
    const items = categoryEntries[category].sort((left, right) => {
      if (category !== 'static') return 0;
      const core = (item) => /SwampGround|Splitmesh|Ramp_In|Mesh_Ground|Heightmap|Base|Generated_mesh|LavaBridge|Cliff|Desert|Ruin/i.test(meshName(item.mesh)) ? 1 : 0;
      return core(right) - core(left);
    });
    const fairBudget = category === 'static' ? categoryBudget.static : meshBudget(category, items.length);
    for (const item of items) {
      if (performance.now() >= buildDeadline) break;
      const mesh = item.mesh;
      const position = mesh.geometry.attributes.position;
      const index = mesh.geometry.index?.array;
      const vertices = position.array;
      const itemSize = position.itemSize || 3;
      const instanceCount = mesh.isInstancedMesh ? Math.max(0, mesh.count || 0) : 1;
      const triangles = triangleCount(mesh);
      const remaining = categoryBudget[category] - categoryUsed[category];
      if (remaining <= 0) break;
      const localBudget = Math.min(remaining, category === 'instanced' ? Math.ceil(fairBudget / instanceCount) : fairBudget);
      const hugeStaticStride = !options.highRes && category === 'static' && triangles > 60000 ? Math.ceil(triangles / 30000) : 1;
      const stride = Math.max(hugeStaticStride, Math.ceil(triangles / Math.max(1, localBudget)));
      if (typeof mesh.updateMatrixWorld === 'function') mesh.updateMatrixWorld(true);
      for (let instance = 0; instance < instanceCount && categoryUsed[category] < categoryBudget[category]; instance++) {
        if ((++buildSteps & 63) === 0 && performance.now() >= buildDeadline) break;
        const worldMatrix = instanceMatrix(mesh, instance, matrix);
        for (let tri = 0; tri < triangles && categoryUsed[category] < categoryBudget[category]; tri += stride) {
          if ((++buildSteps & 255) === 0 && performance.now() >= buildDeadline) break;
          const ai = index ? index[tri * 3] : tri * 3;
          const bi = index ? index[tri * 3 + 1] : tri * 3 + 1;
          const ci = index ? index[tri * 3 + 2] : tri * 3 + 2;
          const a = ai * itemSize, b = bi * itemSize, c = ci * itemSize;
          if (c + 2 >= vertices.length) continue;
          const local_ax = typeof position.getX === 'function' ? position.getX(ai) : vertices[a];
          const local_ay = typeof position.getY === 'function' ? position.getY(ai) : vertices[a + 1];
          const local_az = typeof position.getZ === 'function' ? position.getZ(ai) : vertices[a + 2];
          const local_bx = typeof position.getX === 'function' ? position.getX(bi) : vertices[b];
          const local_by = typeof position.getY === 'function' ? position.getY(bi) : vertices[b + 1];
          const local_bz = typeof position.getZ === 'function' ? position.getZ(bi) : vertices[b + 2];
          const local_cx = typeof position.getX === 'function' ? position.getX(ci) : vertices[c];
          const local_cy = typeof position.getY === 'function' ? position.getY(ci) : vertices[c + 1];
          const local_cz = typeof position.getZ === 'function' ? position.getZ(ci) : vertices[c + 2];
          transform(local_ax, local_ay, local_az, worldMatrix, transformed, 0);
          transform(local_bx, local_by, local_bz, worldMatrix, transformed, 3);
          transform(local_cx, local_cy, local_cz, worldMatrix, transformed, 6);
          const ax = transformed[0], ay = transformed[1], az = transformed[2];
          const bx = transformed[3], by = transformed[4], bz = transformed[5];
          const cx = transformed[6], cy = transformed[7], cz = transformed[8];
          const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
          const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
          const normalY = ny / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
          const classification = item.classification;
          sample(ax, ay, az, normalY, classification);
          sample(bx, by, bz, normalY, classification);
          sample(cx, cy, cz, normalY, classification);
          sample((ax + bx + cx) / 3, (ay + by + cy) / 3, (az + bz + cz) / 3, normalY, classification);
          if (category === 'static' && normalY < 0.5 && Math.max(ay, by, cy) - Math.min(ay, by, cy) > 2) {
            sampleEdge(ax, ay, az, bx, by, bz, normalY, classification);
            sampleEdge(bx, by, bz, cx, cy, cz, normalY, classification);
            sampleEdge(cx, cy, cz, ax, ay, az, normalY, classification);
          }
          if (category === 'static' && normalY > 0.1) {
            const denominator = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
            const minColumn = Math.max(0, Math.floor((Math.min(ax, bx, cx) - grid.originX) / grid.cellSize));
            const maxColumn = Math.min(grid.columns - 1, Math.ceil((Math.max(ax, bx, cx) - grid.originX) / grid.cellSize));
            const minRow = Math.max(0, Math.floor((Math.min(az, bz, cz) - grid.originZ) / grid.cellSize));
            const maxRow = Math.min(grid.rows - 1, Math.ceil((Math.max(az, bz, cz) - grid.originZ) / grid.cellSize));
            if (Math.abs(denominator) > 1e-8 && maxColumn - minColumn <= 64 && maxRow - minRow <= 64 && ((maxColumn - minColumn + 1) * (maxRow - minRow + 1) <= 64 || /SwampGround|Splitmesh/i.test(meshName(mesh)))) for (let row = minRow; row <= maxRow; row++) for (let column = minColumn; column <= maxColumn; column++) {
              const x = grid.originX + (column + 0.5) * grid.cellSize;
              const z = grid.originZ + (row + 0.5) * grid.cellSize;
              const aw = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / denominator;
              const bw = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / denominator;
              const cw = 1 - aw - bw;
              if (aw < -0.01 || bw < -0.01 || cw < -0.01) continue;
              const y = aw * ay + bw * by + cw * cy;
              if (y >= min.y - 50 && y <= max.y + 50) {
                const rasterKey = ((row * columns + column) << 12) ^ ((Math.round(y / LAYER_MERGE_Y) + 2048) & 0xfff);
                if (!staticRasterSeen.has(rasterKey)) {
                  staticRasterSeen.add(rasterKey);
                  pushSurface(buckets[row * grid.columns + column], x, y, z, normalY, classification);
                }
              }
            }
          }
          categoryUsed[category]++;
        }
      }
    }
  }

  const heightGrid = new Float32Array(rows * columns);
  heightGrid.fill(-Infinity);
  const cellLayers = Array.from({ length: rows * columns }, () => []);
  const layers = [];
  const cells = [];
  for (let index = 0; index < buckets.length; index++) {
    const row = Math.floor(index / columns), column = index % columns, sorted = buckets[index];
    if (!sorted.length) continue;
    if (sorted.length > 1) sorted.sort((a, b) => b.y - a.y);
    heightGrid[index] = sorted[0].y;
    for (const layer of sorted) {
      const overhead = sorted.length > 1 && sorted.some((other) => other.y > layer.y + 0.5 && other.y <= layer.y + 2 && other.role !== 'aid');
      layer.overhead = overhead;
      layer.overhang = overhead || layer.maxNormalY < -0.15;
      layer.walkable = layer.maxNormalY >= WALK_SLOPE_COS && !overhead;
    }
    const limited = selectLayers(sorted);
    for (const layer of limited) {
      layer.row = row;
      layer.column = column;
      layer.occupied = true;
      layer.cellSize = cellSize;
      layer.originX = grid.originX;
      layer.originZ = grid.originZ;
      layer.id = layers.length;
      layer.hazardPenalty ||= 0;
      layers.push(layer);
      cellLayers[index].push(layer);
    }
    cells.push(limited[0]);
  }
  const hazards = [];
  for (const item of [...(options.hazards || []), ...(options.hazardPoints || [])]) {
    const id = String(item?.id ?? item?.name ?? '').toLowerCase();
    const isItem = item && typeof item === 'object' && !Array.isArray(item) && ('id' in item || 'category' in item || 'name' in item);
    if (isItem) {
      if (item.category !== 'enemy' && !/antlion|scorpion|tick|spider|flytrap|jellyfish|beetle|urchin/.test(id)) continue;
      hazards.push(itemPosition(item));
    } else if (Array.isArray(item) || Number.isFinite(item?.x)) hazards.push(readVector(item));
  }
  const radius = Math.ceil(8 / cellSize);
  for (const hazard of hazards) {
    const center = cellIndex(grid, hazard.x, hazard.z);
    if (center < 0) continue;
    const row = Math.floor(center / columns), column = center % columns;
    for (let dr = -radius; dr <= radius; dr++) for (let dc = -radius; dc <= radius; dc++) {
      const rr = row + dr, cc = column + dc;
      if (rr < 0 || rr >= rows || cc < 0 || cc >= columns) continue;
      for (const layer of cellLayers[rr * columns + cc]) if (Math.hypot(layer.x - hazard.x, layer.z - hazard.z) <= 8 && Math.abs(layer.y - hazard.y) <= 8) layer.hazardPenalty += 35;
    }
  }
  return { ...grid, heightGrid, cellLayers, layers, cells, cellX: Float32Array.from(cells.map((cell) => cell.x)), cellZ: Float32Array.from(cells.map((cell) => cell.z)) };
}
function legacyGrid(input) {
  const cells = Array.isArray(input?.cells) ? input.cells.filter((cell) => cell?.occupied !== false) : []; if (!cells.length) return null;
  const rows = Math.max(1, input.rows || Math.max(...cells.map((cell) => Number(cell.row) || 0)) + 1), columns = Math.max(1, input.columns || Math.max(...cells.map((cell) => Number(cell.column) || 0)) + 1);
  const cellSize = Number(input.cellSize) || Math.max(1, ...cells.map((cell) => Math.abs(Number(cell.x) || 0)), ...cells.map((cell) => Math.abs(Number(cell.z) || 0))) || 1; const originX = Number.isFinite(input.originX) ? input.originX : Math.min(...cells.map((cell) => Number(cell.x) || 0)); const originZ = Number.isFinite(input.originZ) ? input.originZ : Math.min(...cells.map((cell) => Number(cell.z) || 0));
  const cellLayers = Array.from({ length: rows * columns }, () => []); const heightGrid = new Float32Array(rows * columns); heightGrid.fill(-Infinity); const layers = [];
  for (const cell of cells) { const index = (Number(cell.row) || 0) * columns + (Number(cell.column) || 0); const layer = { ...cell, id: layers.length, normalY: cell.normalY ?? 1, rawNormalY: cell.rawNormalY ?? 1, walkable: cell.walkable !== false, overhang: Boolean(cell.overhang), aidType: cell.aidType || null, hazardPenalty: cell.hazardPenalty || 0, occupied: true }; cellLayers[index].push(layer); layers.push(layer); heightGrid[index] = Math.max(heightGrid[index], layer.y); }
  return { ...input, rows, columns, cellSize, originX, originZ, heightGrid, cellLayers, layers, cells };
}
function ensureGrid(input) { return input?.cellLayers && input?.layers ? input : legacyGrid(input); }
export function nearestLayer(gridInput, point, options = {}) {
  const grid = ensureGrid(gridInput);
  if (!grid) return null;
  const x = finiteNumber(point?.x ?? point?.[0]);
  const z = finiteNumber(point?.z ?? point?.[2]);
  const hasY = point?.y !== undefined || Array.isArray(point) && point.length > 1;
  const y = finiteNumber(point?.y ?? point?.[1]);
  const center = cellIndex(grid, x, z);
  const radiusLimit = options.preferHorizontal ? 12 : 4;
  const collect = (allowAny) => {
    const candidates = [];
    if (center >= 0) {
      const row = Math.floor(center / grid.columns), column = center % grid.columns;
      for (let radius = 0; radius <= radiusLimit; radius++) for (let dr = -radius; dr <= radius; dr++) for (let dc = -radius; dc <= radius; dc++) {
        if (Math.max(Math.abs(dr), Math.abs(dc)) !== radius) continue;
        const rr = row + dr, cc = column + dc;
        if (rr < 0 || rr >= grid.rows || cc < 0 || cc >= grid.columns) continue;
        for (const layer of grid.cellLayers[rr * grid.columns + cc]) {
          if (!allowAny && options.walkable === true && !layer.walkable) continue;
          if (Number.isFinite(options.minY) && layer.y < options.minY) continue;
          if (Number.isFinite(options.maxY) && layer.y > options.maxY) continue;
          candidates.push(layer);
        }
      }
    }
    if (!candidates.length && allowAny) for (const layer of grid.layers) {
      if (Number.isFinite(options.minY) && layer.y < options.minY) continue;
      if (Number.isFinite(options.maxY) && layer.y > options.maxY) continue;
      candidates.push(layer);
    }
    return candidates;
  };
  let candidates = collect(options.walkable !== true);
  if (options.walkable === true && !candidates.length) candidates = collect(true);
  if (!candidates.length) candidates = collect(true);
  let best = null, bestScore = Infinity;
  for (const layer of candidates) {
    const horizontal = Math.hypot(layer.x - x, layer.z - z), vertical = hasY ? Math.abs(layer.y - y) : 0;
    const score = options.preferHorizontal ? horizontal * 1000 + vertical * 0.01 + (layer.walkable ? 0 : 100000) : horizontal ** 2 + vertical ** 2 + (options.walkable === true && !layer.walkable ? 1e9 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = layer;
    }
  }
  return best;
}
class MinHeap { constructor() { this.items = []; } push(id, score) { const item = [id, score]; this.items.push(item); let i = this.items.length - 1; while (i) { const parent = (i - 1) >> 1; if (this.items[parent][1] <= score) break; this.items[i] = this.items[parent]; i = parent; } this.items[i] = item; } pop() { if (!this.items.length) return null; const first = this.items[0], last = this.items.pop(); if (this.items.length) { let i = 0; while (true) { const left = i * 2 + 1; if (left >= this.items.length) break; const right = left + 1, child = right < this.items.length && this.items[right][1] < this.items[left][1] ? right : left; if (this.items[child][1] >= last[1]) break; this.items[i] = this.items[child]; i = child; } this.items[i] = last; } return first; } }
function edge(a, b, currentClimb, grid, isJump) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, horizontal = Math.hypot(dx, dz), dist = Math.hypot(horizontal, dy), maxDy = Math.max(20, grid.cellSize * 3);
  if (dy < -MAX_STEP_DROP || dy > maxDy) return null; if (!isJump && horizontal > Math.max(grid.cellSize * 1.6, MAX_JUMP_GAP) && Math.abs(dy) > 2) return null; if (b.overhang && dy > 2.5 && !b.aidType) return null;
  const walk = b.walkable && Math.abs(dy) <= Math.max(2.2, horizontal * 1.15) && Math.acos(Math.max(-1, Math.min(1, b.maxNormalY ?? b.normalY ?? 1))) <= 50 / DEG, drop = dy < -2.2;
  const aided = a.aidType || b.aidType;
  const nextClimb = walk || (b.walkable && (drop || aided)) ? 0
    : aided ? Math.min(SAFE_CLIMB_METERS, currentClimb + Math.max(0, dy) * 0.25)
    : currentClimb + Math.max(0, dy) + (!a.walkable && !b.walkable ? horizontal * 0.35 : 0);
  let mode, cost; if (isJump && horizontal > 6.5) { mode = 'gear'; cost = dist * 4.5 + 90; } else if (walk) { mode = 'walk'; cost = dist; } else if (aided) { mode = 'aid'; cost = dist * 1.1; } else if (drop) { mode = 'drop'; cost = dist * 1.3 + Math.abs(dy) * 0.6; } else if (nextClimb <= SAFE_CLIMB_METERS) { mode = 'climb'; cost = dist * 1.9 + Math.max(0, dy) * 0.7; } else if (nextClimb <= STEEP_CLIMB_METERS) { mode = 'steep'; cost = dist * 3.2 + Math.max(0, dy) * 2.2; } else { mode = 'gear'; cost = dist * 4.5 + 90 + Math.max(0, dy) * 6; }
  const longStepCost = grid.cellSize > MAX_JUMP_GAP && dy !== 0 ? Math.max(0, dist - grid.cellSize) * 8 : 0;
  const unsupportedCost = (b.role === 'aid' ? 45 : 0) + longStepCost;
  return { mode, nextClimb: mode === 'gear' ? 0 : nextClimb,
    cost: cost + unsupportedCost + (b.hazardPenalty || 0) + (isJump ? 45 : 0) };
}

function neighbors(grid, node, scratch, stamp, maxJump) {
  const { seenStamp, nearest, result } = scratch;
  result.length = 0;
  const radius = Math.max(2, Math.ceil(maxJump / grid.cellSize));
  for (let dr = -radius; dr <= radius; dr++) for (let dc = -radius; dc <= radius; dc++) {
    const row = node.row + dr, column = node.column + dc;
    if (row < 0 || row >= grid.rows || column < 0 || column >= grid.columns) continue;
    const jump = Math.abs(dr) > 1 || Math.abs(dc) > 1;
    const layers = grid.cellLayers[row * grid.columns + column];
    const limit = jump ? 8 : 3;
    let count = 0;
    for (const candidate of layers) {
      if (candidate === node || seenStamp[candidate.id] === stamp) continue;
      seenStamp[candidate.id] = stamp;
      const delta = Math.abs(candidate.y - node.y);
      let slot = count;
      while (slot && Math.abs(nearest[slot - 1].y - node.y) > delta) {
        nearest[slot] = nearest[slot - 1];
        slot--;
      }
      nearest[slot] = candidate;
      if (count < limit) count++;
    }
    for (let index = 0; index < count; index++) {
      const candidate = nearest[index];
      const dy = candidate.y - node.y;
      if (jump && (!candidate.walkable || dy < -MAX_STEP_DROP || dy > Math.max(14, grid.cellSize * 3)
        || Math.hypot(candidate.x - node.x, candidate.z - node.z) > maxJump)) continue;
      result.push(jump ? ~candidate.id : candidate.id);
    }
  }
  return result;
}
function climbBucket(value) { return value <= 0 ? 0 : value <= 4 ? 1 : value <= 8 ? 2 : value <= 12 ? 3 : value <= 16.5 ? 4 : 5; }
function pathPoint(node, mode = 'walk', continuousClimb = 0, restLedge = false) { return { x: node.x, y: node.y, z: node.z, mode, restLedge, slopeDeg: Math.round(Math.acos(Math.max(-1, Math.min(1, node.maxNormalY ?? node.normalY ?? 1))) * DEG), continuousClimb: Math.round(continuousClimb * 10) / 10, aidType: node.aidType || null, row: node.row, column: node.column, occupied: true }; }
function crossesBlockedColumn(grid, start, goal) {
  const direction = Math.sign(goal.column - start.column);
  if (!direction) return false;
  for (let column = start.column + direction; column !== goal.column; column += direction) {
    let occupied = false;
    for (let row = 0; row < grid.rows; row++) {
      if (grid.cellLayers[row * grid.columns + column].length) { occupied = true; break; }
    }
    if (occupied) continue;
    let canLand = false;
    for (let row = 0; row < grid.rows; row++) {
      const landing = grid.cellLayers[row * grid.columns + column + direction];
      if (landing.some(layer => layer.walkable)) { canLand = true; break; }
    }
    if (!canLand) return true;
  }
  return false;
}

export function findSurfacePath(inputGrid, from, to, options = {}) {
  if (options.maxJump == null && !options.biomeType && !options.biome) {
    const standard = findSurfacePath(inputGrid, from, to, { ...options, maxJump: 6.5 });
    return standard.length ? standard : findSurfacePath(inputGrid, from, to, { ...options, maxJump: 10 });
  }
  const grid = ensureGrid(inputGrid);
  if (!grid?.layers?.length) return [];
  const start = nearestLayer(grid, from), goal = nearestLayer(grid, to);
  if (!start || !goal) return [];
  const maxJump = options.maxJump ?? 6.5;
  if (maxJump <= 6.5 && crossesBlockedColumn(grid, start, goal)) return [];
  const weight = Number.isFinite(options.weight) ? options.weight : (grid.layers.length > 10000 ? 5 : 1.25);
  const stateCount = grid.layers.length * 6, gScore = new Float64Array(stateCount); gScore.fill(Infinity); const climbScore = new Float64Array(stateCount), came = new Int32Array(stateCount); came.fill(-1); const cameMode = new Array(stateCount), closed = new Uint8Array(stateCount), heap = new MinHeap(), startState = start.id * 6, heuristic = (node) => Math.hypot(node.x - goal.x, node.y - goal.y, node.z - goal.z); gScore[startState] = 0; heap.push(startState, heuristic(start) * weight); let found = -1, expanded = 0;
  const scratch = { seenStamp: new Int32Array(grid.layers.length), nearest: [], result: [] };
  const deadline = Number.isFinite(options.deadline) ? options.deadline : (Number.isFinite(options.maxTimeMs) ? performance.now() + options.maxTimeMs : Infinity);
  while (heap.items.length && expanded < Math.min(stateCount, options.maxExpanded || 120000)) {
    if ((expanded & 511) === 0 && performance.now() >= deadline) break;
    const state = heap.pop()[0], node = grid.layers[Math.floor(state / 6)];
    if (closed[state]) continue;
    closed[state] = 1;
    expanded++;
    if (node.id === goal.id) { found = state; break; }
    for (const encoded of neighbors(grid, node, scratch, expanded, maxJump)) {
      const isJump = encoded < 0;
      const next = grid.layers[isJump ? ~encoded : encoded];
      const transition = edge(node, next, climbScore[state], grid, isJump);
      if (!transition) continue;
      const nextState = next.id * 6 + climbBucket(transition.nextClimb), tentative = gScore[state] + transition.cost;
      if (closed[nextState] || tentative >= gScore[nextState]) continue;
      gScore[nextState] = tentative;
      climbScore[nextState] = transition.nextClimb;
      came[nextState] = state;
      cameMode[nextState] = transition.mode;
      heap.push(nextState, tentative + weight * heuristic(next));
    }
  }
  if (found < 0) return [];
  let path = [];
  for (let state = found; state >= 0; state = came[state]) {
    const node = grid.layers[Math.floor(state / 6)], mode = cameMode[state] || 'start';
    path.push(pathPoint(node, mode, climbScore[state], node.walkable && mode !== 'start' && mode !== 'gear' && climbScore[state] === 0));
  }
  path.reverse();
  if (path.length) { const expanded = [path[0]]; for (let index = 1; index < path.length; index++) { const previous = expanded[expanded.length - 1], current = path[index]; if (Math.abs(current.y - previous.y) > 8) { const steps = Math.ceil(Math.abs(current.y - previous.y) / 6); for (let step = 1; step < steps; step++) expanded.push({ ...current, x: previous.x + (current.x - previous.x) * step / steps, y: previous.y + (current.y - previous.y) * step / steps, z: previous.z + (current.z - previous.z) * step / steps, cliff: true, restLedge: false }); } expanded.push(current); } path = expanded; path[0].mode = 'start'; path[path.length - 1].mode = 'summit'; }

  return path;
}
function itemPosition(item) { const pos = item?.pos || item?.position || item?.coordinates || item; return readVector(pos); }
function itemId(item) { return String(item?.id ?? item?.name ?? item?.prefab ?? '').toLowerCase(); }
function itemMeta(item, point, legMode, legGain, legContinuousClimb) { return { key: itemId(item) || legMode + '-' + point.x + '-' + point.y + '-' + point.z, id: itemId(item) || null, label: item?.label || item?.name || itemId(item) || (legMode === 'start' ? 'Entry' : legMode === 'summit' ? 'Summit' : 'Stop'), kind: item?.kind || legMode || 'item', pos: [point.x, point.y, point.z], category: item?.category || null, color: item?.color || null, iconUrl: item?.iconUrl || null, legMode, legGain, legContinuousClimb }; }
function routeStopsForPreset(items, preset, start, summit) { const patterns = { amulet: /scouts-(?:ambition|generosity|initiative|tenacity|honor)|amulet/, loot: /ancient-luggage|big-luggage|explorers-luggage|regular-luggage|luggage|loot|pack/, belltowers: /belltower/, landmarks: /tomb-entrance|capybara-hot-spring|capybara-oasis|ancient-statue|campfire|belltower/ }, pattern = patterns[preset]; return (Array.isArray(items) ? items : []).map((item) => ({ item, point: itemPosition(item), id: itemId(item) })).filter(({ point, id }) => pattern?.test(id) && point.y > start.y + 8 && point.y < summit.y - 8).sort((a, b) => a.point.y - b.point.y).slice(0, 8); }
function chooseStart(grid, items, biomeType) {
  const layers = grid.layers.filter((layer) => layer.walkable);
  if (!layers.length) return null;
  const minZ = Math.min(...layers.map((layer) => layer.z));
  const maxZ = Math.max(...layers.map((layer) => layer.z));
  const frontCampfire = (Array.isArray(items) ? items : []).filter((item) => /campfire/.test(itemId(item))).sort((a, b) => itemPosition(a).z - itemPosition(b).z).find((item) => itemPosition(item).z <= minZ + (maxZ - minZ) * 0.35);
  const hints = { Shore: frontCampfire ? itemPosition(frontCampfire) : BIOME_ENTRY_HINTS.Shore, Tropics: BIOME_ENTRY_HINTS.Tropics, Roots: BIOME_ENTRY_HINTS.Roots, Alpine: BIOME_ENTRY_HINTS.Alpine, Mesa: BIOME_ENTRY_HINTS.Mesa, Swamp: BIOME_ENTRY_HINTS.Swamp, Volcano: BIOME_ENTRY_HINTS.Volcano, Nadir: BIOME_ENTRY_HINTS.Nadir };
  const minY = { Mesa: 470, Volcano: 785 }[biomeType];
  const maxY = { Tropics: 260, Roots: 360, Alpine: 560, Mesa: 560, Volcano: 855 }[biomeType];
  const start = nearestLayer(grid, hints[biomeType] || [layers[0].x, layers[0].y, minZ], { walkable: true, preferHorizontal: true, minY, maxY });
  return start || (minY === undefined ? layers.sort((a, b) => a.z - b.z || a.y - b.y)[0] : null);
}
function chooseSummit(grid, items, biomeType) {
  const valid = (Array.isArray(items) ? items : [])
    .filter(item => /campfire|ancient-statue|strange-gem|summit|statue/.test(itemId(item)))
    .sort((a, b) => itemPosition(b).y - itemPosition(a).y);
  const campfire = valid.find(item => /campfire/.test(itemId(item)));
  let selected = valid[0];
  if (biomeType === 'Mesa') selected = valid.find(item => /campfire|ancient-statue/.test(itemId(item)) && itemPosition(item).y <= 900);
  if (biomeType === 'Volcano') selected = valid.find(item => /strange-gem|ancient-statue/.test(itemId(item)) && itemPosition(item).y > 1000) || campfire;
  if (biomeType === 'Swamp') selected = valid.find(item => /strange-gem/.test(itemId(item)) || itemPosition(item).y > 900) || campfire;
  const maxY = biomeType === 'Mesa' ? 900 : Infinity;
  const highest = selected ? itemPosition(selected) : grid.layers.reduce((best, layer) => layer.y <= maxY && (!best || layer.y > best.y) ? layer : best, null);
  return highest && nearestLayer(grid, highest, { walkable: true, maxY });
}
function nearestPathPoint(path, node) { let best = path[0], bestDistance = Infinity; for (const point of path) { const distance = (point.x - node.x) ** 2 + (point.y - node.y) ** 2 + (point.z - node.z) ** 2; if (distance < bestDistance) { best = point; bestDistance = distance; } } return best; }
export function solveBiomeClimbRoute(gridInput, items = [], options = {}) {
  const grid = ensureGrid(gridInput), preset = options.preset || 'safe'; if (!grid?.layers?.length) return { preset, source: 'physics-3d', feasible: false, stops: [], path: [] }; const biomeType = options.biomeType || options.biome || null, start = chooseStart(grid, items, biomeType), summit = chooseSummit(grid, items, biomeType); if (!start || !summit) return { preset, source: 'physics-3d', feasible: false, stops: [], path: [] };
  const waypointEntries = preset === 'safe' ? [] : routeStopsForPreset(items, preset, start, summit);
  if (biomeType === 'Volcano' && preset === 'safe') {
    const camp = items.filter(item => /campfire/.test(itemId(item)) && itemPosition(item).y >= 840 && itemPosition(item).y <= 920)
      .sort((a, b) => itemPosition(b).z - itemPosition(a).z)[0];
    if (camp && itemPosition(camp).y < summit.y) waypointEntries.push({ item: camp, point: itemPosition(camp) });
  }
  const targets = [start, ...waypointEntries.map(entry => nearestLayer(grid, entry.point, { walkable: true })), summit];
  const optional = ['amulet', 'loot', 'landmarks'].includes(preset);
  const deadline = Number.isFinite(options.maxTimeMs) ? performance.now() + options.maxTimeMs : Infinity;
  const hasStrictBudget = Number.isFinite(options.maxTimeMs);
  const timedOptions = hasStrictBudget ? { ...options, deadline } : options;
  const retryMaxExpanded = hasStrictBudget ? (options.maxExpanded || 35000) : Math.max(options.maxExpanded || 120000, 320000);
  const legs = [];
  for (let index = 1; index < targets.length;) {
    if (performance.now() >= deadline) return { preset, source: 'physics-3d', feasible: false, stops: [], path: [] };
    let leg = findSurfacePath(grid, targets[index - 1], targets[index], timedOptions);
    if (!leg.length && performance.now() < deadline) {
      leg = findSurfacePath(grid, targets[index - 1], targets[index], { ...timedOptions, weight: 1.5, maxExpanded: retryMaxExpanded });
    }
    if (!leg.length && (biomeType === 'Mesa' || biomeType === 'Volcano') && performance.now() < deadline) {
      leg = findSurfacePath(grid, targets[index - 1], targets[index], { ...timedOptions, weight: 2.0, maxJump: 10, maxExpanded: retryMaxExpanded });
    }
    if (!leg.length && preset === 'safe' && targets.length === 2 && performance.now() < deadline) {
      const spanY = Math.max(1, summit.y - start.y);
      const midCandidates = (Array.isArray(items) ? items : [])
        .map(item => ({ item, point: itemPosition(item) }))
        .filter(({ point }) => Number.isFinite(point.y) && point.y > start.y + spanY * 0.3 && point.y < summit.y - spanY * 0.25)
        .sort((a, b) => Math.abs(a.point.y - (start.y + spanY * 0.5)) - Math.abs(b.point.y - (start.y + spanY * 0.5)))
        .slice(0, hasStrictBudget ? 2 : 6);
      for (const mid of midCandidates) {
        if (performance.now() >= deadline) break;
        const midNode = nearestLayer(grid, mid.point, { walkable: true });
        if (!midNode || midNode.id === start.id || midNode.id === summit.id) continue;
        const firstLeg = findSurfacePath(grid, start, midNode, { ...timedOptions, maxJump: 10 });
        if (!firstLeg.length || performance.now() >= deadline) continue;
        const secondLeg = findSurfacePath(grid, midNode, summit, { ...timedOptions, maxJump: 10 });
        if (secondLeg.length) {
          leg = firstLeg.concat(secondLeg.slice(1));
          break;
        }
      }
    }
    if (leg.length) {
      legs.push(leg);
      index++;
      continue;
    }
    if (!optional || targets.length === 2) return { preset, source: 'physics-3d', feasible: false, stops: [], path: [] };
    if (index === targets.length - 1) {
      legs.pop();
      index--;
    }
    targets.splice(index, 1);
    waypointEntries.splice(index - 1, 1);
  }
  const path = legs.flatMap((leg, index) => index ? leg.slice(1) : leg);
  let stopRows = [{ item: null, node: start, kind: 'start' }];
  if (preset === 'safe') {
    const spanY = Math.max(1, summit.y - start.y);
    const edgeMargin = Math.min(28, spanY * 0.14);
    const ledges = path
      .map((point, index) => ({ point, index }))
      .filter(({ point, index }) => index > 0 && index < path.length - 1 && point.restLedge
        && point.y >= start.y + edgeMargin && point.y <= summit.y - edgeMargin);
    const selectedLedges = [];
    const desiredCount = Math.min(4, Math.max(2, Math.floor(spanY / 75)));
    for (let slot = 1; slot <= desiredCount && ledges.length; slot++) {
      const targetY = start.y + (spanY * slot) / (desiredCount + 1);
      const candidate = ledges
        .filter((entry) => !selectedLedges.some((kept) => Math.abs(kept.point.y - entry.point.y) < Math.min(34, spanY * 0.16)
          && Math.hypot(kept.point.x - entry.point.x, kept.point.z - entry.point.z) < 40))
        .sort((a, b) => Math.abs(a.point.y - targetY) - Math.abs(b.point.y - targetY))[0];
      if (candidate) selectedLedges.push(candidate);
    }
    selectedLedges.sort((a, b) => a.index - b.index);
    const notableItems = (Array.isArray(items) ? items : []).filter((item) => {
      const id = itemId(item);
      return itemPosition(item).y > start.y + 8 && itemPosition(item).y < summit.y - 8 && (/campfire|ancient-statue|strange-gem|summit|statue/.test(id) || biomeType === 'Swamp' && /campfire/.test(id));
    });
    for (const entry of selectedLedges) {
      const nearby = notableItems.map((item) => ({ item, distance: Math.hypot(itemPosition(item).x - entry.point.x, itemPosition(item).y - entry.point.y, itemPosition(item).z - entry.point.z) })).filter(({ distance }) => distance <= 16).sort((a, b) => a.distance - b.distance)[0];
      stopRows.push({ item: nearby?.item || null, node: entry.point, kind: 'ledge' });
    }
  } else {
    stopRows = [{ item: null, node: start, kind: 'start' }];
    for (let index = 1; index < targets.length - 1; index++) stopRows.push({ item: waypointEntries[index - 1].item, node: targets[index], kind: 'item' });
  }
  stopRows.push({ item: null, node: summit, kind: 'summit' });
  const metrics = path.reduce((result, point, index) => { if (!index) return result; const previous = path[index - 1], dy = point.y - previous.y, dist = Math.hypot(point.x - previous.x, dy, point.z - previous.z); result.total += dist; result.gain += Math.max(0, dy); result[point.mode] = (result[point.mode] || 0) + dist; result.maxClimb = Math.max(result.maxClimb, point.continuousClimb || 0); if (point.restLedge && point.y > start.y + 8 && point.y < summit.y - 8) result.rest++; return result; }, { total: 0, gain: 0, maxClimb: 0, rest: 0, walk: 0, climb: 0, steep: 0, gear: 0, aid: 0, drop: 0 });
  const pct = (key) => metrics.total ? Math.round((metrics[key] || 0) / metrics.total * 100) : 0, gearSegments = path.filter((point, index) => index && point.mode === 'gear' && path[index - 1].mode !== 'gear').length, body = path.filter((point) => point.y >= start.y + (summit.y - start.y) * 0.15 && point.y <= start.y + (summit.y - start.y) * 0.85), centerX = grid.originX + grid.columns * grid.cellSize * 0.5, spanX = grid.columns * grid.cellSize, meanX = body.length ? body.reduce((sum, point) => sum + point.x, 0) / body.length : centerX, corridorSide = meanX < centerX - spanX * 0.08 ? 'left' : meanX > centerX + spanX * 0.08 ? 'right' : 'center';
  const stops = []; for (let index = 0; index < stopRows.length; index++) { const row = stopRows[index], point = index === 0 ? path[0] : index === stopRows.length - 1 ? path[path.length - 1] : nearestPathPoint(path, row.node), previous = index ? stops[index - 1] : null; stops.push(itemMeta(row.item, point, row.kind, previous ? Math.max(0, point.y - previous.pos[1]) : 0, point.continuousClimb || 0)); }
  return { preset, source: 'physics-3d', biomeType, corridorSide, feasible: path.length > 1 && gearSegments === 0, gearSegments, restLedgeCount: metrics.rest, walkPct: pct('walk'), climbPct: pct('climb'), steepPct: pct('steep'), gearPct: pct('gear'), aidPct: pct('aid'), maxContinuousClimb: Math.round(metrics.maxClimb * 10) / 10, totalGain: Math.round(metrics.gain * 10) / 10, surfaceDistance: Math.round(metrics.total * 10) / 10, stops, path };
}

export { WALK_SLOPE_COS, SAFE_CLIMB_METERS, STEEP_CLIMB_METERS, MAX_STEP_DROP, MAX_JUMP_GAP };
export const findSurfaceGridPath = findSurfacePath;
