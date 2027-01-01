import { DynamicDrawUsage, Frustum, InstancedMesh, MathUtils, Matrix4, Vector3 } from 'three';

export class LodChainController {
  constructor(root) {
    this.chains = [];
    this.frustum = new Frustum();
    this.viewProjection = new Matrix4();
    this.planes = new Float64Array(24);
    this.lastView = new Float64Array(35);
    this.hasLastView = false;

    root.updateMatrixWorld(true);
    const worldMat = new Matrix4();
    const instMat = new Matrix4();
    const tmpCenter = new Vector3();

    root.traverse((node) => {
      const meta = node.userData?.lodChain;
      if (!meta || !Array.isArray(meta.heights) || !Array.isArray(meta.levels)) return;

      const parts = [];
      for (const child of node.children) {
        const partIdx = child.userData?.lodPart;
        if (partIdx === undefined || !(child instanceof InstancedMesh)) continue;
        parts[partIdx] = {
          mesh: child,
          source: new Float32Array(child.instanceMatrix.array),
          written: 0,
        };
      }

      const count = parts[0]?.mesh?.count ?? 0;
      if (!parts.length || !count || parts.some((p) => !p || p.mesh.count !== count)) return;

      const firstMesh = parts[0].mesh;
      firstMesh.geometry.computeBoundingSphere();
      const sphere = firstMesh.geometry.boundingSphere;
      if (!sphere) return;

      const centers = new Float32Array(3 * count);
      const radii = new Float32Array(count);
      const sizes = new Float32Array(count);
      const sizeRatio = Number.isFinite(meta.sizeRatio) ? meta.sizeRatio : 2;

      for (let i = 0; i < count; i++) {
        firstMesh.getMatrixAt(i, instMat);
        worldMat.multiplyMatrices(firstMesh.matrixWorld, instMat);
        radii[i] = sphere.radius * worldMat.getMaxScaleOnAxis();
        sizes[i] = radii[i] * sizeRatio;
        tmpCenter.copy(sphere.center).applyMatrix4(worldMat);
        centers[3 * i] = tmpCenter.x;
        centers[3 * i + 1] = tmpCenter.y;
        centers[3 * i + 2] = tmpCenter.z;
      }

      for (const part of parts) {
        part.mesh.frustumCulled = false;
        part.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      }

      this.chains.push({
        count,
        heights: meta.heights,
        levels: meta.levels,
        parts,
        centers,
        radii,
        sizes,
        chosen: new Int8Array(count).fill(-1),
      });
    });
  }

  get instanceCount() {
    return this.chains.reduce((sum, chain) => sum + chain.count, 0);
  }

  #viewChanged(camera, lodBias) {
    const last = this.lastView;
    const wm = camera.matrixWorld.elements;
    const pm = camera.projectionMatrix.elements;
    let changed = !this.hasLastView;
    for (let i = 0; i < 16; i++) {
      if (last[i] !== wm[i]) changed = true;
      if (last[16 + i] !== pm[i]) changed = true;
      last[i] = wm[i];
      last[16 + i] = pm[i];
    }
    const extras = [lodBias, camera.zoom, camera.fov];
    for (let i = 0; i < 3; i++) {
      if (last[32 + i] !== extras[i]) changed = true;
      last[32 + i] = extras[i];
    }
    this.hasLastView = true;
    return changed;
  }

  update(camera, lodBias = 2.0) {
    if (!this.chains.length) return;
    camera.updateMatrixWorld();
    if (!this.#viewChanged(camera, lodBias)) return;

    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.viewProjection);

    const planes = this.planes;
    for (let i = 0; i < 6; i++) {
      const plane = this.frustum.planes[i];
      planes[4 * i] = plane.normal.x;
      planes[4 * i + 1] = plane.normal.y;
      planes[4 * i + 2] = plane.normal.z;
      planes[4 * i + 3] = plane.constant;
    }

    const cam = camera.matrixWorld.elements;
    const cx = cam[12];
    const cy = cam[13];
    const cz = cam[14];
    const projScale = lodBias / (2 * (Math.tan(MathUtils.degToRad(camera.fov) / 2) / camera.zoom));

    for (const chain of this.chains) {
      const { count, heights, levels, parts, centers, radii, sizes, chosen } = chain;
      const lastLevel = heights.length - 1;
      for (const part of parts) part.written = 0;

      for (let i = 0; i < count; i++) {
        const px = centers[3 * i];
        const py = centers[3 * i + 1];
        const pz = centers[3 * i + 2];
        const radius = radii[i];

        let visible = true;
        for (let p = 0; p < 24; p += 4) {
          if (planes[p] * px + planes[p + 1] * py + planes[p + 2] * pz + planes[p + 3] < -radius) {
            visible = false;
            break;
          }
        }
        if (!visible) continue;

        let levelIdx = 0;
        if (lodBias > 0) {
          const dx = px - cx;
          const dy = py - cy;
          const dz = pz - cz;
          const dist = Math.max(Math.sqrt(dx * dx + dy * dy + dz * dz), 0.001);
          const relHeight = (sizes[i] * projScale) / dist;
          while (levelIdx < lastLevel && relHeight < heights[levelIdx]) levelIdx++;

          let prev = chosen[i];
          if (prev < 0) prev = levelIdx;
          else if (levelIdx > prev && relHeight < 0.95 * heights[prev]) prev = levelIdx;
          else if (levelIdx < prev && relHeight >= 1.05 * heights[prev - 1]) prev = levelIdx;
          chosen[i] = prev;
          levelIdx = prev;
        }

        const partIndices = levels[levelIdx] || levels[0];
        for (const pIdx of partIndices) {
          const part = parts[pIdx];
          if (!part) continue;
          const dst = part.mesh.instanceMatrix.array;
          const srcOffset = 16 * i;
          const dstOffset = 16 * part.written;
          for (let k = 0; k < 16; k++) dst[dstOffset + k] = part.source[srcOffset + k];
          part.written += 1;
        }
      }

      for (const part of parts) {
        const { mesh, written } = part;
        mesh.count = written;
        mesh.visible = written > 0;
        if (written > 0) {
          mesh.instanceMatrix.clearUpdateRanges();
          mesh.instanceMatrix.addUpdateRange(0, 16 * written);
          mesh.instanceMatrix.needsUpdate = true;
        }
      }
    }
  }

  dispose() {
    for (const chain of this.chains) {
      for (const { mesh, source } of chain.parts) {
        mesh.instanceMatrix.array.set(source);
        mesh.count = chain.count;
        mesh.visible = true;
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
    this.chains.length = 0;
  }
}
