const PALETTE = {
  Shore: ['#c88d63', '#765446'], Tropics: ['#4f8a64', '#244b3d'], Roots: ['#7d624b', '#3a4035'],
  Alpine: ['#c7d9df', '#667d8a'], Mesa: ['#c1764c', '#553b36'], Caldera: ['#8a5b50', '#332d30'],
  Gloom: ['#5c7768', '#293b37'], Citadel: ['#8c8173', '#38383c'],
};

function hash(x, z) {
  return (Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
}

function shade(hex, amount) {
  const value = Number.parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, (value >> 16) + amount));
  const g = Math.max(0, Math.min(255, ((value >> 8) & 255) + amount));
  const b = Math.max(0, Math.min(255, (value & 255) + amount));
  return `rgb(${r} ${g} ${b})`;
}

function createModel(canvas, unusedUrl, biome, points, signal) {
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('Canvas 3D unavailable');
  const [ground, cliff] = PALETTE[biome] ?? PALETTE.Shore;
  const state = { yaw: -.44, pitch: -.78, target: { x: 0, y: 4, z: -90 }, scale: 1 };
  const positions = points.map(point => point.pos);
  let width = 0;
  let height = 0;

  function rotate(point) {
    const cy = Math.cos(state.yaw), sy = Math.sin(state.yaw);
    const x = point.x * cy - point.z * sy;
    const z = point.x * sy + point.z * cy;
    const cp = Math.cos(state.pitch), sp = Math.sin(state.pitch);
    return { x, y: point.y * cp - z * sp, z: point.y * sp + z * cp };
  }

  function project(point) {
    const rotated = rotate({ x: point[0] - state.target.x, y: point[1] - state.target.y, z: point[2] - state.target.z });
    const depth = Math.max(140, rotated.z + 820);
    const factor = 450 * state.scale / depth;
    return { x: width / 2 + rotated.x * factor, y: height / 2 - rotated.y * factor, z: depth };
  }

  function polygon(pointsToDraw, fill) {
    context.beginPath();
    context.moveTo(pointsToDraw[0].x, pointsToDraw[0].y);
    pointsToDraw.slice(1).forEach(point => context.lineTo(point.x, point.y));
    context.closePath();
    context.fillStyle = fill;
    context.fill();
  }

  function drawTree(x, z, size, depth) {
    const base = project([x, 6, z]);
    const trunk = project([x, 40, z]);
    const top = project([x, 90 + size * .2, z]);
    context.strokeStyle = depth % 2 ? '#65442f' : '#80543b';
    context.lineWidth = Math.max(2, 5 * state.scale / 2);
    context.beginPath(); context.moveTo(base.x, base.y); context.lineTo(trunk.x, trunk.y); context.stroke();
    const radius = Math.max(7, size * state.scale / 4);
    context.fillStyle = depth % 2 ? '#2f6f58' : '#4d986a';
    context.beginPath(); context.moveTo(top.x, top.y); context.lineTo(trunk.x - radius, trunk.y + radius * .75);
    context.lineTo(trunk.x + radius, trunk.y + radius * .75); context.closePath(); context.fill();
    context.fillStyle = depth % 2 ? '#3e8761' : '#68aa72';
    context.beginPath(); context.moveTo(top.x, top.y - radius * .35); context.lineTo(trunk.x - radius * .72, trunk.y + radius * .2);
    context.lineTo(trunk.x + radius * .72, trunk.y + radius * .2); context.closePath(); context.fill();
  }

  function draw() {
    width = canvas.clientWidth || 800;
    height = canvas.clientHeight || 450;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(height * ratio)) {
      canvas.width = Math.floor(width * ratio); canvas.height = Math.floor(height * ratio);
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const sky = context.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, '#bfe8e8'); sky.addColorStop(.58, '#dff3ed'); sky.addColorStop(1, '#8fc9c6');
    context.fillStyle = sky; context.fillRect(0, 0, width, height);
    context.fillStyle = '#94c9c5';
    context.beginPath(); context.moveTo(0, height * .54); context.lineTo(width * .18, height * .4);
    context.lineTo(width * .36, height * .49); context.lineTo(width * .58, height * .32);
    context.lineTo(width * .77, height * .48); context.lineTo(width, height * .35);
    context.lineTo(width, height); context.lineTo(0, height); context.fill();
    context.fillStyle = 'rgba(255,255,255,.2)';
    context.fillRect(0, height * .56, width, height * .02);

    const cells = [];
    for (let gx = -7; gx < 7; gx++) for (let gz = -8; gz < 8; gz++) {
      const nx = gx / 7, nz = (gz + .3) / 8;
      const distance = Math.hypot(nx, nz);
      if (distance > 1.08) continue;
      const x = gx * 48, z = gz * 48 - 95;
      const edge = Math.max(0, 1 - distance);
      const h = -14 + edge * 54 + Math.sin(gx * .8) * 8 + Math.cos(gz * .7) * 7 + hash(gx, gz) * 12;
      const corners = [[x, h, z], [x + 48, h + hash(gx + 1, gz) * 9, z],
        [x + 48, h + hash(gx + 1, gz + 1) * 9, z + 48], [x, h + hash(gx, gz + 1) * 9, z + 48]];
      cells.push({ corners, depth: corners.reduce((sum, p) => sum + project(p).z, 0) / 4, edge, gx, gz });
    }
    cells.sort((a, b) => b.depth - a.depth).forEach((cell, index) => {
      const projected = cell.corners.map(project);
      const bottom = cell.corners.map(point => project([point[0], -42, point[2]]));
      polygon([projected[0], projected[1], bottom[1], bottom[0]], shade(cliff, -8));
      polygon([projected[1], projected[2], bottom[2], bottom[1]], shade(cliff, -20));
      const lighting = Math.round(18 * (cell.gx / 7) - 10 * (cell.gz / 8));
      polygon(projected, index % 13 === 0 ? shade(ground, 12) : shade(ground, lighting));
      if (cell.edge > .35 && index % 3 === 0) {
        context.strokeStyle = 'rgba(45,81,68,.18)'; context.lineWidth = 1;
        context.beginPath(); context.moveTo(projected[0].x, projected[0].y); context.lineTo(projected[2].x, projected[2].y); context.stroke();
      }
    });
    for (let i = 0; i < 21; i++) {
      const x = hash(i, 4) * 520 - 260, z = hash(i, 6) * 540 - 365;
      const base = project([x, 16, z]);
      const top = project([x, 16 + 18 + (i % 4) * 8, z]);
      const size = Math.max(5, 12 * state.scale / 2);
      polygon([{ x: base.x - size, y: base.y }, { x: base.x, y: top.y }, { x: base.x + size, y: base.y }], shade(cliff, -16));
    }
    for (let i = 0; i < 17; i++) drawTree(hash(i, 1) * 420 - 210, hash(i, 2) * 420 - 320, 26 + (i % 4) * 8, i);
    context.fillStyle = 'rgba(255,255,255,.22)';
    context.fillRect(0, height * .78, width, height * .22);
    positions.forEach((position, index) => {
      const point = project(position);
      const pin = points[index].pin;
      if (!pin) return;
      pin.style.left = `${point.x}px`; pin.style.top = `${point.y}px`;
      pin.style.transform = `translate(-50%, -50%) scale(${Math.max(.55, Math.min(1.5, 1 / Math.max(.75, state.scale * .55)))})`;
      pin.style.zIndex = String(Math.max(1, Math.round(10000 - point.z)));
    });
  }

  function reset() { state.yaw = -.44; state.pitch = -.78; state.scale = 1; state.target = { x: 0, y: 4, z: -90 }; draw(); }
  function rotateScene(dx, dy) { state.yaw -= dx * .008; state.pitch = Math.max(-1.1, Math.min(.35, state.pitch + dy * .008)); draw(); }
  function center(point) { state.target = { x: point.pos[0], y: point.pos[1], z: point.pos[2] }; draw(); }
  signal?.addEventListener('abort', () => context.clearRect(0, 0, canvas.width, canvas.height), { once: true });
  reset();
  return { reset, draw, rotate: rotateScene, center, hasTerrain: true };
}

export { createModel };
