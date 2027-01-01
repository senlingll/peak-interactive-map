import {
  Color,
  DataTexture,
  DoubleSide,
  FrontSide,
  MathUtils,
  Mesh,
  MeshDepthMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  NoColorSpace,
  RepeatWrapping,
  RGBADepthPacking,
  RGBAFormat,
  SRGBColorSpace,
  TextureLoader,
  Vector2,
  Vector3,
} from 'three';

const CRATER_CUTAWAY_COS_HALF_ANGLE = Math.cos(Math.PI / 3);
export const WALLS_HIDDEN_OPACITY = 0.1;

async function yieldToMain() {
  if (typeof scheduler !== 'undefined' && typeof scheduler.yield === 'function') {
    await scheduler.yield();
  } else {
    await new Promise((r) => setTimeout(r, 0));
  }
}

let whiteTex;
let blackTex;

function getWhiteTexture() {
  if (!whiteTex) {
    whiteTex = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, RGBAFormat);
    whiteTex.needsUpdate = true;
  }
  return whiteTex;
}

function getBlackTexture() {
  if (!blackTex) {
    blackTex = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, RGBAFormat);
    blackTex.needsUpdate = true;
  }
  return blackTex;
}

function worldPosAndNormalChunk(posVar, normVar) {
  return `
    vec4 ${posVar}Local = vec4( transformed, 1.0 );
    vec3 ${normVar}Local = objectNormal;
    #ifdef USE_INSTANCING
      ${posVar}Local = instanceMatrix * ${posVar}Local;
      mat3 ${normVar}InstMat = mat3( instanceMatrix );
      ${normVar}Local /= vec3(
        max( dot( ${normVar}InstMat[ 0 ], ${normVar}InstMat[ 0 ] ), 1e-6 ),
        max( dot( ${normVar}InstMat[ 1 ], ${normVar}InstMat[ 1 ] ), 1e-6 ),
        max( dot( ${normVar}InstMat[ 2 ], ${normVar}InstMat[ 2 ] ), 1e-6 )
      );
      ${normVar}Local = ${normVar}InstMat * ${normVar}Local;
    #endif
    ${posVar} = ( modelMatrix * ${posVar}Local ).xyz;
    ${normVar} = normalize( mat3( modelMatrix ) * ${normVar}Local );`;
}

function col3(arr, fallback = [1, 1, 1]) {
  if (!Array.isArray(arr) || arr.length < 3) return new Color(...fallback);
  return new Color(arr[0], arr[1], arr[2]);
}

function alphaOf(arr, fallback = 0) {
  return Array.isArray(arr) && Number.isFinite(arr[3]) ? arr[3] : fallback;
}

function vec2Of(arr, fallback = [0, 1]) {
  if (!Array.isArray(arr) || arr.length < 2) return new Vector2(...fallback);
  return new Vector2(arr[0], arr[1]);
}

function vec3Of(arr, fallback = [0, 0, 0]) {
  if (!Array.isArray(arr) || arr.length < 3) return new Vector3(...fallback);
  return new Vector3(arr[0], arr[1], arr[2]);
}

function flt(floats, key, fallback = 0) {
  const value = floats?.[key];
  return Number.isFinite(value) ? value : fallback;
}

function flag(floats, key, fallback = false) {
  const value = floats?.[key];
  if (value === undefined || value === null) return fallback ? 1 : 0;
  return value > 0.5 ? 1 : 0;
}

export class PeakMaterialLibrary {
  constructor(materialsJson, assetBase = '/api/map/', { quality = 'hd' } = {}) {
    this.data = materialsJson || {};
    this.assetBase = assetBase.endsWith('/') ? assetBase : `${assetBase}/`;
    this.quality = quality === 'lite' ? 'lite' : 'hd';
    this.loader = new TextureLoader();
    this.loader.setCrossOrigin('anonymous');
    this.textureCache = new Map();
    this.materialCache = new Map();
    this.animatedUniforms = [];
    this.cutawayUniforms = [];
    this.wallClones = new WeakMap();
    this.kilnCutawayClones = new WeakMap();
    this.clonedMaterials = new Set();
  }

  loadTexture(relPath, { colorSpace = SRGBColorSpace, repeat = null, offset = null } = {}) {
    if (!relPath) return Promise.resolve(null);
    const key = `${this.quality}|${relPath}|${colorSpace}|${repeat ? repeat.join(',') : ''}|${offset ? offset.join(',') : ''}`;
    if (this.textureCache.has(key)) return this.textureCache.get(key);
    const litePath = this.quality === 'lite' && relPath.startsWith('materials/textures/')
      ? relPath.replace(/^materials\/textures\//, 'materials/textures-lite/')
      : relPath;
    const paths = litePath === relPath ? [relPath] : [litePath, relPath];
    const promise = (async () => {
      for (const path of paths) {
        try {
          const tex = await this.loader.loadAsync(this.assetBase + path.replace(/^\/+/, ''));
          tex.colorSpace = colorSpace;
          tex.wrapS = RepeatWrapping;
          tex.wrapT = RepeatWrapping;
          if (repeat) tex.repeat.set(repeat[0], repeat[1]);
          if (offset) tex.offset.set(offset[0], offset[1]);
          tex.needsUpdate = true;
          return tex;
        } catch {
          // 轻量纹理缺失时回退到原始纹理。
        }
      }
      return null;
    })();
    this.textureCache.set(key, promise);
    return promise;
  }

  findRawMaterial(shaderType, name) {
    if (shaderType && this.data[shaderType]?.[name]) {
      return { bucket: shaderType, raw: this.data[shaderType][name] };
    }
    for (const [bucket, map] of Object.entries(this.data)) {
      if (map && typeof map === 'object' && map[name]) {
        return { bucket, raw: map[name] };
      }
    }
    return null;
  }

  async getMaterial(shaderType, name, opts = {}) {
    const found = this.findRawMaterial(shaderType, name);
    if (!found) return null;
    const { bucket, raw } = found;
    const secondUv = Boolean(opts.secondUv);
    const cacheKey = `${bucket}::${name}::${secondUv ? 'uv1' : 'uv0'}`;
    if (this.materialCache.has(cacheKey)) return this.materialCache.get(cacheKey);
    const promise = this.quality === 'lite'
      ? this.#buildLiteMaterial(bucket, raw, { secondUv })
      : this.#buildMaterial(bucket, raw, { secondUv });
    this.materialCache.set(cacheKey, promise);
    return promise;
  }

  async #buildMaterial(bucket, raw, opts) {
    switch (bucket) {
      case 'rock': return this.#buildRock(raw, opts);
      case 'foliage': return this.#buildFoliage(raw);
      case 'water': return this.#buildWater(raw);
      case 'standard': return this.#buildStandard(raw, opts);
      case 'ice': return this.#buildIce(raw);
      case 'lava': return this.#buildLava(raw);
      case 'lavastream': return this.#buildLavaStream(raw);
      case 'vine': return this.#buildVine(raw);
      case 'waterfall': return this.#buildWaterfall(raw);
      case 'jelly': return this.#buildJelly(raw);
      case 'fogsurface': return this.#buildFogSurface(raw);
      default: return this.#buildBasemap(raw);
    }
  }

  async #buildLiteMaterial(bucket, raw) {
    const c = raw.colors || {};
    const f = raw.floats || {};
    const tf = raw.textureFiles || {};
    const mainPath = tf._BaseTexture || tf._MainTex || tf._BaseMap || null;
    const mainTex = await this.loadTexture(mainPath, { colorSpace: SRGBColorSpace });
    let mat;

    if (bucket === 'foliage') {
      const shape = await this.loadTexture(tf._Shape, { colorSpace: SRGBColorSpace });
      const isOpaque = /opaque/i.test(raw.shader || '') || /opaque/i.test(raw.name || '');
      const baseCol = col3(c._BaseColor || raw.baseColor, [0.25, 0.55, 0.24]);
      const col1 = col3(c._Color1, [baseCol.r, baseCol.g, baseCol.b]);
      const col2 = col3(c._Color2, [baseCol.r, baseCol.g, baseCol.b]);
      const amt1 = alphaOf(c._Color1, 0) * 0.4;
      const amt2 = alphaOf(c._Color2, 0) * 0.25;
      const foliageColor = baseCol.clone().lerp(col1, amt1).lerp(col2, amt2).multiply(col3(c._Tint, [1, 1, 1]));
      const texInf = flt(f, '_TextureInfluence', 0);
      const alphaClip = shape && !isOpaque ? MathUtils.clamp(flt(f, '_AlphaClip', flt(f, '_AlphaCutoff', 0.38)), 0.15, 0.85) : 0;
      mat = new MeshLambertMaterial({
        color: foliageColor,
        emissive: foliageColor.clone().multiplyScalar(0.24),
        map: getWhiteTexture(),
        alphaTest: alphaClip,
        transparent: false,
        side: DoubleSide,
      });
      if (shape && !isOpaque) {
        mat.customProgramCacheKey = () => 'peak-lite-foliage-cutout';
        mat.onBeforeCompile = (shader) => {
          shader.uniforms.tLiteShape = { value: shape };
          shader.uniforms.uLiteTexInf = { value: texInf };
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform sampler2D tLiteShape; uniform float uLiteTexInf;')
            .replace('#include <map_fragment>', `vec4 liteShapeSample = texture2D( tLiteShape, vMapUv );
              diffuseColor.rgb *= mix( vec3( 1.0 ), max( liteShapeSample.rgb, vec3( 0.48 ) ), uLiteTexInf * 0.65 );
              diffuseColor.a *= liteShapeSample.a;`);
        };
      }
    } else if (bucket === 'rock' || bucket === 'ice') {
      const baseCol = col3(c._BaseColor || raw.baseColor, [0.35, 0.4, 0.42]);
      const c1 = col3(c._Color1, [baseCol.r, baseCol.g, baseCol.b]);
      const a1 = alphaOf(c._Color1, 0) * 0.45;
      const sideCol = baseCol.clone().lerp(c1, a1).multiply(col3(c._Tint, [1, 1, 1]));
      const topColor = col3(c._TopColor || c._Color1, [0.7, 0.75, 0.78]);
      const topColor1 = col3(c._TopColor1 || c._Color2, [0.86, 0.9, 0.92]);
      mat = new MeshLambertMaterial({
        color: sideCol,
        ...(mainTex ? { map: mainTex } : {}),
      });
      mat.customProgramCacheKey = () => 'peak-lite-rock';
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uLiteTopColor = { value: topColor };
        shader.uniforms.uLiteTopColor1 = { value: topColor1 };
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPositionRock; varying vec3 vWorldNormalRock;')
          .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
            ${worldPosAndNormalChunk('vWorldPositionRock', 'vWorldNormalRock')}`);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPositionRock; varying vec3 vWorldNormalRock; uniform vec3 uLiteTopColor; uniform vec3 uLiteTopColor1;')
          .replace('#include <map_fragment>', `#include <map_fragment>
            float liteTop = smoothstep(0.35, 0.82, vWorldNormalRock.y);
            diffuseColor.rgb = mix(diffuseColor.rgb, mix(uLiteTopColor, uLiteTopColor1, liteTop), liteTop * 0.52);`);
      };
    } else if (bucket === 'water') {
      const waterCol = col3(c._WaterColorPrimary, [0.14, 0.54, 0.64]).lerp(col3(c._WaterColorShallow, [0.49, 0.77, 0.91]), 0.24);
      const useRadial = flag(f, '_UseRadialMask', raw.name === 'M_WaterTest') > 0.5;
      mat = new MeshLambertMaterial({
        color: waterCol,
        emissive: waterCol.clone().multiplyScalar(0.18),
        transparent: useRadial,
        opacity: 1,
        depthWrite: true,
      });
      if (useRadial) {
        mat.customProgramCacheKey = () => 'peak-lite-water-radial';
        mat.onBeforeCompile = (shader) => {
          shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vLiteWaterPos; varying vec3 vLiteWaterNorm;')
            .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
              ${worldPosAndNormalChunk('vLiteWaterPos', 'vLiteWaterNorm')}`);
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vLiteWaterPos; varying vec3 vLiteWaterNorm;')
            .replace('#include <alphatest_fragment>', `float liteWaterR = length( vLiteWaterPos.xz ) / 3200.0;
              float liteWaterA = 1.0 - smoothstep( 0.78, 1.0, liteWaterR );
              if ( liteWaterA < 0.02 ) discard;
              diffuseColor.a *= liteWaterA;
              #include <alphatest_fragment>`);
        };
      }
    } else if (bucket === 'lava' || bucket === 'lavastream') {
      mat = new MeshLambertMaterial({
        color: col3(c._BaseColor || raw.baseColor, [2.2, 0.35, 0.04]),
        emissive: col3(c._BaseColor || raw.baseColor, [2.2, 0.35, 0.04]),
        ...(mainTex ? { map: mainTex } : {}),
        transparent: true,
      });
      mat.customProgramCacheKey = () => 'peak-lite-lava';
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uLiteLavaCenter = { value: new Vector2(0, 1520) };
        shader.uniforms.uLiteLavaRadius = { value: 215 };
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vLiteWorldPosition; varying vec3 vLiteWorldNormal;')
          .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
            ${worldPosAndNormalChunk('vLiteWorldPosition', 'vLiteWorldNormal')}`);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vLiteWorldPosition; varying vec3 vLiteWorldNormal; uniform vec2 uLiteLavaCenter; uniform float uLiteLavaRadius;')
          .replace('#include <alphatest_fragment>', `float liteCalderaFade = 1.0 - smoothstep(uLiteLavaRadius * 0.78, uLiteLavaRadius, distance(vLiteWorldPosition.xz, uLiteLavaCenter));
            if (liteCalderaFade < 0.02) discard;
            diffuseColor.a *= liteCalderaFade;
            #include <alphatest_fragment>`);
      };
    } else {
      const transparent = ['waterfall', 'jelly', 'fogsurface'].includes(bucket);
      mat = new MeshLambertMaterial({
        color: col3(c._BaseColor || c._Color || c._WhiteWater || c._SplashColor || raw.baseColor, [0.8, 0.82, 0.8]),
        ...(mainTex ? { map: mainTex } : {}),
        transparent,
        opacity: bucket === 'waterfall' ? 0.72 : bucket === 'jelly' ? 0.82 : bucket === 'fogsurface' ? 0.28 : 1,
        depthWrite: !['waterfall', 'fogsurface'].includes(bucket),
        side: ['waterfall', 'fogsurface'].includes(bucket) ? DoubleSide : FrontSide,
        alphaTest: bucket === 'vine' ? 0.35 : 0,
      });
    }
    mat.name = raw.name;
    mat.userData.shaderType = bucket === 'basemap' ? (raw.shaderType || 'basemap') : bucket;
    return mat;
  }

  async #buildRock(raw, { secondUv = false } = {}) {
    const c = raw.colors || {};
    const f = raw.floats || {};
    const tf = raw.textureFiles || {};
    const [tex1, tex2, tex3, baseTex, topTex, topTex2, topMaskTex] = await Promise.all([
      this.loadTexture(tf._Texture1, { colorSpace: SRGBColorSpace }),
      this.loadTexture(tf._Texture2, { colorSpace: SRGBColorSpace }),
      this.loadTexture(tf._Texture3, { colorSpace: SRGBColorSpace }),
      this.loadTexture(tf._BaseTexture || tf._MainTex, { colorSpace: SRGBColorSpace }),
      this.loadTexture(tf._TopTex, { colorSpace: SRGBColorSpace }),
      this.loadTexture(tf._TopTex2, { colorSpace: SRGBColorSpace }),
      this.loadTexture(tf._TopColorMaskTex || tf._TopColorTex, { colorSpace: SRGBColorSpace }),
    ]);

    const mat = new MeshStandardMaterial({
      roughness: MathUtils.clamp(1 - flt(f, '_BaseSmooth', 0.1) * 0.45, 0.55, 1.0),
      metalness: MathUtils.clamp(flt(f, '_BaseMetallic', flt(f, '_Metallic', 0)), 0, 0.35),
      map: baseTex ?? getWhiteTexture(),
    });
    mat.name = raw.name;
    mat.userData.shaderType = 'rock';

    const useUV2 = flag(f, '_UseUV2', false) > 0.5;
    if (secondUv && useUV2) mat.defines = { ROCK_SECOND_UV: '' };

    const uv1 = flt(f, '_UV1', 1);
    const uv2 = flt(f, '_UV2', 1);
    const uv3 = flt(f, '_UV3', 1);
    const triplanar1 = f._Triplanar1On !== undefined ? flag(f, '_Triplanar1On', true) : flag(f, '_Triplanar1', true);
    const triplanar2 = f._Triplanar2On !== undefined ? flag(f, '_Triplanar2On', true) : flag(f, '_Triplanar2', true);
    const triplanar3 = f._Triplanar3On !== undefined ? flag(f, '_Triplanar3On', true) : flag(f, '_Triplanar3', true);
    const globalWorldScale = flt(f, '_GlobalWorldScale', 0.1);
    const triplanarScale = f._TriplanarScale !== undefined ? flt(f, '_TriplanarScale', 0.1) : globalWorldScale;
    const topUV1 = flt(f, '_TopUV1', 1);
    const topUV2 = flt(f, '_TopUV2', 1);
    const topColorTexScale = flt(f, '_TopColorTexScale', 0.3);
    const topColorTexInfluence = f._TopColorTexInfuence !== undefined
      ? flt(f, '_TopColorTexInfuence', 0)
      : flt(f, '_TopColorTexInfluence', 0);
    const hasTopColorSystem = Boolean(c._TopColor1) && flag(f, '_UseTopColor', true) > 0.5;
    const hueShifts = c._HueShifts1 || c._HueShifts || [0, 0, 0];
    const hueStr = f._HueStr1 !== undefined ? flt(f, '_HueStr1', 0) : flt(f, '_HueStr', 0);
    const color2 = c._Color21 || c._Color2 || [0, 0, 0, 0];

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.tTex1 = { value: tex1 ?? getWhiteTexture() };
      shader.uniforms.tTex2 = { value: tex2 ?? getBlackTexture() };
      shader.uniforms.tTex3 = { value: tex3 ?? getWhiteTexture() };
      shader.uniforms.uHasTexture2 = { value: tex2 ? 1 : 0 };
      shader.uniforms.uHasBaseTexture = { value: baseTex ? 1 : 0 };
      shader.uniforms.uBaseColor = { value: col3(c._BaseColor || raw.baseColor, [0.5, 0.5, 0.5]) };
      shader.uniforms.uColor1 = { value: col3(c._Color1, [0.5, 0.5, 0.5]) };
      shader.uniforms.uColor21 = { value: col3(color2, [0.5, 0.5, 0.5]) };
      shader.uniforms.uColor3 = { value: col3(c._Color3, [0.5, 0.5, 0.5]) };
      shader.uniforms.uTint = { value: col3(c._Tint, [1, 1, 1]) };
      shader.uniforms.uAmount1 = { value: alphaOf(c._Color1, 0) };
      shader.uniforms.uAmount2 = { value: alphaOf(color2, 0) };
      shader.uniforms.uAmount3 = { value: alphaOf(c._Color3, 0) };
      shader.uniforms.uRemap1 = { value: vec2Of(c._Remap1, [0, 1]) };
      shader.uniforms.uRemap2 = { value: vec2Of(c._Remap2, [0, 1]) };
      shader.uniforms.uRemap3 = { value: vec2Of(c._Remap3, [0, 1]) };
      shader.uniforms.uScale1 = { value: 0.1 * uv1 };
      shader.uniforms.uScale2 = { value: 0.1 * uv2 };
      shader.uniforms.uScale3 = { value: 0.1 * uv3 };
      shader.uniforms.uUv1 = { value: uv1 };
      shader.uniforms.uUv2 = { value: uv2 };
      shader.uniforms.uUv3 = { value: uv3 };
      shader.uniforms.uTriplanar1 = { value: triplanar1 };
      shader.uniforms.uTriplanar2 = { value: triplanar2 };
      shader.uniforms.uTriplanar3 = { value: triplanar3 };
      shader.uniforms.uFlip1 = { value: flag(f, '_Flip1', false) };
      shader.uniforms.uFlip2 = { value: flag(f, '_Flip2', false) };
      shader.uniforms.uFlip3 = { value: flag(f, '_Flip3', false) };
      shader.uniforms.uHueShifts1 = { value: vec3Of(hueShifts, [0, 0, 0]) };
      shader.uniforms.uHueStr1 = { value: hueStr };
      shader.uniforms.uTopHueShifts = { value: vec2Of(c._TopHueShifts, [0, 0]) };
      shader.uniforms.uTopHueStr = { value: flt(f, '_TopHueStr', 0) };
      shader.uniforms.uTopScale1 = { value: globalWorldScale * topUV1 };
      shader.uniforms.uTopScale2 = { value: globalWorldScale * topUV2 };
      shader.uniforms.tTopTex = { value: topTex ?? getWhiteTexture() };
      shader.uniforms.tTopTex2 = { value: topTex2 ?? getWhiteTexture() };
      shader.uniforms.uHasTopColorSystem = { value: hasTopColorSystem ? 1 : 0 };
      shader.uniforms.uUseLocalTopColor = { value: flag(f, '_UseLocalTopColor', false) };
      shader.uniforms.uLocalTopDirection = { value: vec3Of(c._LocalTopDirection, [0, 1, 0]) };
      shader.uniforms.uTopColorAmount = { value: flt(f, '_TopColorAmount', 0) };
      shader.uniforms.uTopColorBase = { value: col3(c._TopColor, [1, 1, 1]) };
      shader.uniforms.uTopColor1 = { value: col3(c._TopColor1, [1, 1, 1]) };
      shader.uniforms.uTopColor2 = { value: col3(c._TopColor2, [1, 1, 1]) };
      shader.uniforms.uTopAmount1 = { value: alphaOf(c._TopColor1, 0) };
      shader.uniforms.uTopAmount2 = { value: alphaOf(c._TopColor2, 0) };
      shader.uniforms.uTopRemap1 = { value: vec2Of(c._TopRemap1, [0, 1]) };
      shader.uniforms.uTopRemap2 = { value: vec2Of(c._TopRemap2, [0, 1]) };
      shader.uniforms.uFlipTop1 = { value: flag(f, '_FlipTop1', false) };
      shader.uniforms.tTopColorMaskTex = { value: topMaskTex ?? getWhiteTexture() };
      shader.uniforms.uTopColorTexInfluence = { value: topColorTexInfluence };
      shader.uniforms.uTopUv1 = { value: topUV1 };
      shader.uniforms.uTopUv2 = { value: topUV2 };
      shader.uniforms.uTopTriplanar1 = { value: flag(f, '_TopTriplanar1On', true) };
      shader.uniforms.uTopTriplanar2 = { value: flag(f, '_TopTriplanar2On', true) };
      shader.uniforms.uUvTopColor = { value: flag(f, '_UVTopColor', false) };
      shader.uniforms.uTopColorTexScale = { value: topColorTexScale };
      shader.uniforms.uTopColorShadowAmount = { value: flt(f, '_TopColorShadowAmount', 0) };
      shader.uniforms.uTopColorShadowSmoothstep = { value: vec2Of(c._TopColorShadowSmoothstep, [0, 1]) };
      shader.uniforms.uTopColorMaskScale = { value: triplanarScale * topColorTexScale };
      shader.uniforms.uTopColorRemap = { value: vec2Of(c._TopColorRemap, [0.5, 0.8]) };

      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWorldPositionRock;
          varying vec3 vWorldNormalRock;
          varying vec3 vLocalNormalRock;
          varying vec2 vMeshUvRock;
          #ifdef ROCK_SECOND_UV
            #ifndef USE_UV1
              attribute vec2 uv1;
            #endif
            varying vec2 vMeshUv1Rock;
          #endif`)
        .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
          ${worldPosAndNormalChunk('vWorldPositionRock', 'vWorldNormalRock')}
          vLocalNormalRock = objectNormal;
          #ifdef USE_UV
            vMeshUvRock = vec2( uv.x, 1.0 - uv.y );
          #else
            vMeshUvRock = vec2( 0.0 );
          #endif
          #ifdef ROCK_SECOND_UV
            vMeshUv1Rock = vec2( uv1.x, 1.0 - uv1.y );
          #endif`);

      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWorldPositionRock;
          varying vec3 vWorldNormalRock;
          varying vec3 vLocalNormalRock;
          varying vec2 vMeshUvRock;
          #ifdef ROCK_SECOND_UV
            varying vec2 vMeshUv1Rock;
          #endif
          uniform sampler2D tTex1;
          uniform sampler2D tTex2;
          uniform sampler2D tTex3;
          uniform float uHasTexture2;
          uniform float uHasBaseTexture;
          uniform vec3 uBaseColor;
          uniform vec3 uColor1;
          uniform vec3 uColor21;
          uniform vec3 uColor3;
          uniform vec3 uTint;
          uniform float uAmount1;
          uniform float uAmount2;
          uniform float uAmount3;
          uniform vec2 uRemap1;
          uniform vec2 uRemap2;
          uniform vec2 uRemap3;
          uniform float uScale1;
          uniform float uScale2;
          uniform float uScale3;
          uniform float uUv1;
          uniform float uUv2;
          uniform float uUv3;
          uniform float uTriplanar1;
          uniform float uTriplanar2;
          uniform float uTriplanar3;
          uniform float uFlip1;
          uniform float uFlip2;
          uniform float uFlip3;
          uniform vec3 uHueShifts1;
          uniform float uHueStr1;
          uniform vec2 uTopHueShifts;
          uniform float uTopHueStr;
          uniform float uTopUv1;
          uniform float uTopUv2;
          uniform float uTopTriplanar1;
          uniform float uTopTriplanar2;
          uniform float uUvTopColor;
          uniform float uTopColorTexScale;
          uniform float uTopColorShadowAmount;
          uniform vec2 uTopColorShadowSmoothstep;
          uniform float uTopScale1;
          uniform float uTopScale2;
          uniform sampler2D tTopTex;
          uniform sampler2D tTopTex2;
          uniform float uHasTopColorSystem;
          uniform float uUseLocalTopColor;
          uniform vec3 uLocalTopDirection;
          uniform float uTopColorAmount;
          uniform vec3 uTopColorBase;
          uniform vec3 uTopColor1;
          uniform vec3 uTopColor2;
          uniform float uTopAmount1;
          uniform float uTopAmount2;
          uniform vec2 uTopRemap1;
          uniform vec2 uTopRemap2;
          uniform float uFlipTop1;
          uniform sampler2D tTopColorMaskTex;
          uniform float uTopColorTexInfluence;
          uniform float uTopColorMaskScale;
          uniform vec2 uTopColorRemap;

          vec4 rockSampleUnity( sampler2D tex, vec2 uv ) {
            return texture2D( tex, vec2( uv.x, 1.0 - uv.y ) );
          }
          float rockLayerWeight( float sampleValue, vec2 remap, float amount ) {
            float t = clamp( ( sampleValue - remap.x ) / max( remap.y - remap.x, 1e-5 ), 0.0, 1.0 );
            t = t * t * ( 3.0 - 2.0 * t );
            return t * amount;
          }
          vec3 rockRgb2hcv( vec3 c ) {
            vec4 p = ( c.g < c.b ) ? vec4( c.bg, -1.0, 2.0 / 3.0 ) : vec4( c.gb, 0.0, -1.0 / 3.0 );
            vec4 q = ( c.r < p.x ) ? vec4( p.xyw, c.r ) : vec4( c.r, p.yzx );
            float chroma = q.x - min( q.w, q.y );
            float hue = abs( ( q.w - q.y ) / ( 6.0 * chroma + 1e-10 ) + q.z );
            return vec3( hue, chroma, q.x );
          }
          vec3 rockHsv2rgb( vec3 hsv ) {
            vec3 rgb = clamp( abs( mod( hsv.x * 6.0 + vec3( 0.0, 4.0, 2.0 ), 6.0 ) - 3.0 ) - 1.0, 0.0, 1.0 );
            return hsv.z * mix( vec3( 1.0 ), rgb, hsv.y );
          }
          vec3 rockHueRotate( vec3 color, float hueOffset, float strength ) {
            vec3 hcv = rockRgb2hcv( color );
            float sat = hcv.y / max( hcv.z, 1e-5 );
            vec3 rotated = rockHsv2rgb( vec3( fract( hcv.x + hueOffset ), sat, hcv.z ) );
            return mix( color, rotated, strength );
          }`)
        .replace('#include <map_fragment>', `{
          vec3 n = normalize( vWorldNormalRock );
          vec2 uvXRaw = vWorldPositionRock.zy;
          vec2 uvZRaw = vWorldPositionRock.xy;
          vec2 uvYRaw = vWorldPositionRock.xz;
          bool useXAxis = abs( n.x ) >= abs( n.z );
          bool isHorizontal = abs( n.y ) >= 0.7;
          vec2 sideUVRaw = useXAxis ? uvXRaw : uvZRaw;
          if ( isHorizontal ) sideUVRaw = uvYRaw;

          #ifdef ROCK_SECOND_UV
            vec2 sideMeshUv = vMeshUv1Rock;
          #else
            vec2 sideMeshUv = vMeshUvRock;
          #endif

          float m1 = uTriplanar1 > 0.5 ? texture2D( tTex1, sideUVRaw * uScale1 ).r : rockSampleUnity( tTex1, sideMeshUv * uUv1 ).r;
          float m2 = uTriplanar2 > 0.5 ? texture2D( tTex2, sideUVRaw * uScale2 ).r : rockSampleUnity( tTex2, sideMeshUv * uUv2 ).r;
          float m3 = uTriplanar3 > 0.5 ? texture2D( tTex3, sideUVRaw * uScale3 ).r : rockSampleUnity( tTex3, sideMeshUv * uUv3 ).r;
          m1 = mix( m1, 1.0 - m1, uFlip1 );
          m2 = mix( m2, 1.0 - m2, uFlip2 );
          m3 = mix( m3, 1.0 - m3, uFlip3 );

          float w1 = rockLayerWeight( m1, uRemap1, uAmount1 );
          float w2 = rockLayerWeight( m2, uRemap2, uAmount2 ) * uHasTexture2;
          float w3 = rockLayerWeight( m3, uRemap3, uAmount3 );

          vec3 detail = mix( vec3( 1.0 ), texture2D( map, vMapUv ).rgb, uHasBaseTexture );
          vec3 sideColor = uBaseColor * detail;
          sideColor = mix( sideColor, uColor1, w1 );
          sideColor = mix( sideColor, uColor21, w2 );
          sideColor = mix( sideColor, uColor3, w3 );
          sideColor *= uTint;

          float hueAngle = w1 * uHueShifts1.x + w2 * uHueShifts1.y + w3 * uHueShifts1.z;
          sideColor = rockHueRotate( sideColor, hueAngle, uHueStr1 );

          vec3 rockColor = sideColor;
          if ( uHasTopColorSystem > 0.5 ) {
            float maskSample = uUvTopColor > 0.5
              ? rockSampleUnity( tTopColorMaskTex, vMeshUvRock * uTopColorTexScale ).r
              : texture2D( tTopColorMaskTex, sideUVRaw * uTopColorMaskScale ).r;

            float shadowEase = rockLayerWeight( ( 1.0 - n.y ) + maskSample, uTopColorShadowSmoothstep, 1.0 );
            sideColor *= 1.0 - uTopColorShadowAmount * ( 1.0 - shadowEase );

            float mTop1 = uTopTriplanar1 > 0.5
              ? texture2D( tTopTex, uvYRaw * uTopScale1 ).r
              : rockSampleUnity( tTopTex, vMeshUvRock * uTopUv1 ).r;
            mTop1 = mix( mTop1, 1.0 - mTop1, uFlipTop1 );
            float wTop1 = rockLayerWeight( mTop1, uTopRemap1, uTopAmount1 );
            float mTop2 = uTopTriplanar2 > 0.5
              ? texture2D( tTopTex2, uvYRaw * uTopScale2 ).r
              : rockSampleUnity( tTopTex2, vMeshUvRock * uTopUv2 ).r;
            float wTop2 = rockLayerWeight( mTop2, uTopRemap2, uTopAmount2 );

            vec3 topColor = uTopColorBase;
            topColor = mix( topColor, uTopColor1, wTop1 );
            topColor = mix( topColor, uTopColor2, wTop2 );
            topColor *= uTint;
            topColor = rockHueRotate( topColor, wTop1 * uTopHueShifts.x + wTop2 * uTopHueShifts.y, uTopHueStr );

            vec3 localDir = length( uLocalTopDirection ) > 1e-4 ? normalize( uLocalTopDirection ) : vec3( 0.0, 1.0, 0.0 );
            float elevation = uUseLocalTopColor > 0.5
              ? dot( normalize( vLocalNormalRock ), localDir )
              : n.y;
            float maskRaw = ( maskSample * uTopColorTexInfluence ) + elevation;
            float topWeight = clamp( rockLayerWeight( maskRaw, uTopColorRemap, 1.0 ) * uTopColorAmount, 0.0, 1.0 );
            rockColor = mix( sideColor, topColor, topWeight );
          }
          diffuseColor.rgb = clamp( rockColor, vec3( 0.0 ), vec3( 1.0 ) );
          vec3 rockHdrGlow = max( rockColor - vec3( 1.0 ), vec3( 0.0 ) );
          if ( rockHdrGlow.r + rockHdrGlow.g + rockHdrGlow.b > 0.001 ) {
            totalEmissiveRadiance += clamp( rockHdrGlow / ( vec3( 1.0 ) + rockHdrGlow * 0.25 ), vec3( 0.0 ), vec3( 2.2 ) ) * 0.38;
          }
        }`);
    };
    return mat;
  }

  async #buildFoliage(raw) {
    const c = raw.colors || {};
    const f = raw.floats || {};
    const tf = raw.textureFiles || {};
    const st = raw.textureST || {};
    const isOpaque = /opaque/i.test(raw.shader || '') || /opaque/i.test(raw.name || '');
    const alphaClip = isOpaque ? 0 : MathUtils.clamp(flt(f, '_AlphaClip', flt(f, '_AlphaCutoff', 0.5)), 0, 0.95);
    const shapeOpts = {
      colorSpace: SRGBColorSpace,
    };
    const [shape, tex1, tex2, tex3] = await Promise.all([
      this.loadTexture(tf._Shape, shapeOpts),
      this.loadTexture(tf._Texture1, { colorSpace: SRGBColorSpace }),
      this.loadTexture(tf._Texture2, { colorSpace: SRGBColorSpace }),
      this.loadTexture(tf._Texture3, { colorSpace: SRGBColorSpace }),
    ]);

    const vertexAOAmount = flt(f, '_VertexAOAmount', 0);
    const mat = new MeshStandardMaterial({
      roughness: 1,
      metalness: 0,
      vertexColors: vertexAOAmount > 0,
      side: DoubleSide,
      alphaTest: shape ? alphaClip : 0,
      map: tex1 ?? getWhiteTexture(),
    });
    mat.name = raw.name;
    mat.userData.shaderType = 'foliage';
    if (shape && alphaClip > 0) {
      mat.userData.depthMaterial = new MeshDepthMaterial({
        depthPacking: RGBADepthPacking,
        map: shape,
        alphaTest: alphaClip,
        side: DoubleSide,
      });
    }

    const modeFor = (idx) => {
      if (flag(f, `_TopDown${idx}On`, false) > 0.5) return 2;
      const tri = f[`_Triplanar${idx}On`] !== undefined
        ? flag(f, `_Triplanar${idx}On`, idx > 1)
        : flag(f, `_Triplanar${idx}`, idx > 1);
      return tri > 0.5 ? 1 : 0;
    };

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.tShape = { value: shape ?? getWhiteTexture() };
      shader.uniforms.tTex1 = { value: tex1 ?? getWhiteTexture() };
      shader.uniforms.tTex2 = { value: tex2 ?? getWhiteTexture() };
      shader.uniforms.tTex3 = { value: tex3 ?? getWhiteTexture() };
      shader.uniforms.uUvScales = { value: new Vector3(flt(f, '_UV1', 1), flt(f, '_UV2', 1), flt(f, '_UV3', 1)) };
      shader.uniforms.uLayerModes = { value: new Vector3(modeFor(1), modeFor(2), modeFor(3)) };
      shader.uniforms.uBaseColor = { value: col3(c._BaseColor || raw.baseColor, [0.25, 0.5, 0.25]) };
      shader.uniforms.uColor1 = { value: col3(c._Color1, [0.25, 0.5, 0.25]) };
      shader.uniforms.uColor2 = { value: col3(c._Color2, [0.25, 0.5, 0.25]) };
      shader.uniforms.uColor3 = { value: col3(c._Color3, [0.25, 0.5, 0.25]) };
      shader.uniforms.uTint = { value: col3(c._Tint, [1, 1, 1]) };
      shader.uniforms.uAmount1 = { value: alphaOf(c._Color1, 0) };
      shader.uniforms.uAmount2 = { value: alphaOf(c._Color2, 0) };
      shader.uniforms.uAmount3 = { value: alphaOf(c._Color3, 0) };
      shader.uniforms.uRemap1 = { value: vec2Of(c._Remap1, [0, 1]) };
      shader.uniforms.uRemap2 = { value: vec2Of(c._Remap2, [0, 1]) };
      shader.uniforms.uRemap3 = { value: vec2Of(c._Remap3, [0, 1]) };
      shader.uniforms.uTextureInfluence = { value: flt(f, '_TextureInfluence', 0) };
      shader.uniforms.uVertexAOAmount = { value: vertexAOAmount };
      shader.uniforms.uHueShifts = { value: vec3Of(c._HueShifts, [0, 0, 0]) };
      shader.uniforms.uHueShiftStr = { value: flt(f, '_HueShiftStr', 0) };
      shader.uniforms.uHasShape = { value: shape ? 1 : 0 };
      shader.uniforms.uIsOpaque = { value: isOpaque ? 1 : 0 };

      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWorldPositionFoliage;
          varying vec3 vWorldNormalFoliage;`)
        .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
          ${worldPosAndNormalChunk('vWorldPositionFoliage', 'vWorldNormalFoliage')}`);

      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWorldPositionFoliage;
          varying vec3 vWorldNormalFoliage;
          uniform sampler2D tShape;
          uniform sampler2D tTex1;
          uniform sampler2D tTex2;
          uniform sampler2D tTex3;
          uniform vec3 uUvScales;
          uniform vec3 uLayerModes;
          uniform vec3 uBaseColor;
          uniform vec3 uColor1;
          uniform vec3 uColor2;
          uniform vec3 uColor3;
          uniform vec3 uTint;
          uniform float uAmount1;
          uniform float uAmount2;
          uniform float uAmount3;
          uniform vec2 uRemap1;
          uniform vec2 uRemap2;
          uniform vec2 uRemap3;
          uniform float uTextureInfluence;
          uniform float uVertexAOAmount;
          uniform vec3 uHueShifts;
          uniform float uHueShiftStr;
          uniform float uHasShape;
          uniform float uIsOpaque;

          vec3 foliageRgbToHsv( vec3 c ) {
            vec4 K = vec4( 0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0 );
            vec4 p = mix( vec4( c.bg, K.wz ), vec4( c.gb, K.xy ), step( c.b, c.g ) );
            vec4 q = mix( vec4( p.xyw, c.r ), vec4( c.r, p.yzx ), step( p.x, c.r ) );
            float d = q.x - min( q.w, q.y );
            float e = 1.0e-10;
            return vec3( abs( q.z + ( q.w - q.y ) / ( 6.0 * d + e ) ), d / ( q.x + e ), q.x );
          }
          vec3 foliageHsvToRgb( vec3 c ) {
            vec3 p = clamp( abs( fract( c.xxx + vec3( 1.0, 2.0 / 3.0, 1.0 / 3.0 ) ) * 6.0 - 3.0 ) - 1.0, 0.0, 1.0 );
            return c.z * mix( vec3( 1.0 ), p, c.y );
          }
          float foliageLayerWeight( float sampleValue, vec2 remap, float amount ) {
            float t = clamp( ( sampleValue - remap.x ) / max( remap.y - remap.x, 1e-5 ), 0.0, 1.0 );
            t = t * t * ( 3.0 - 2.0 * t );
            return t * amount;
          }`)
        .replace('#include <map_fragment>', `{
          vec3 n = normalize( vWorldNormalFoliage );
          vec2 uvZRaw = vWorldPositionFoliage.xy;
          vec2 uvXRaw = vWorldPositionFoliage.zy;
          vec2 uvYRaw = vWorldPositionFoliage.xz;
          bool useXAxis = abs( n.x ) >= abs( n.z );
          bool isTopFacing = abs( n.y ) >= 0.7;
          vec2 uvTriplanar = useXAxis ? uvXRaw : uvZRaw;
          if ( isTopFacing ) uvTriplanar = uvYRaw;

          vec2 layerUv1 = uLayerModes.x > 1.5 ? vWorldPositionFoliage.xz : ( uLayerModes.x > 0.5 ? uvTriplanar * 0.1 : vMapUv );
          vec2 layerUv2 = uLayerModes.y > 1.5 ? vWorldPositionFoliage.xz : ( uLayerModes.y > 0.5 ? uvTriplanar * 0.1 : vMapUv );
          vec2 layerUv3 = uLayerModes.z > 1.5 ? vWorldPositionFoliage.xz : ( uLayerModes.z > 0.5 ? uvTriplanar * 0.1 : vMapUv );
          float m1 = texture2D( tTex1, layerUv1 * uUvScales.x ).r;
          float m2 = texture2D( tTex2, layerUv2 * uUvScales.y ).r;
          float m3 = texture2D( tTex3, layerUv3 * uUvScales.z ).r;

          float w1 = foliageLayerWeight( m1, uRemap1, uAmount1 );
          float w2 = foliageLayerWeight( m2, uRemap2, uAmount2 );
          float w3 = foliageLayerWeight( m3, uRemap3, uAmount3 );

          vec3 foliageColor = uBaseColor;
          foliageColor = mix( foliageColor, uColor1, w1 );
          foliageColor = mix( foliageColor, uColor2, w2 );
          foliageColor = mix( foliageColor, uColor3, w3 );
          foliageColor *= uTint;

          vec3 hsv = foliageRgbToHsv( foliageColor );
          hsv.x += dot( vec3( w1, w2, w3 ), uHueShifts );
          foliageColor = mix( foliageColor, foliageHsvToRgb( hsv ), uHueShiftStr );

          #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
            foliageColor *= mix( 1.0, vColor.r, uVertexAOAmount );
          #endif

          if ( uHasShape > 0.5 ) {
            vec4 shapeSample = texture2D( tShape, vMapUv );
            foliageColor *= mix( vec3( 1.0 ), shapeSample.rgb, uTextureInfluence );
            diffuseColor.a = uIsOpaque > 0.5 ? 1.0 : shapeSample.a;
          }
          diffuseColor.rgb = foliageColor;
        }`)
        .replace('#include <color_fragment>', '');
    };
    return mat;
  }

  async #buildWater(raw) {
    const c = raw.colors || {};
    const f = raw.floats || {};
    const tf = raw.textureFiles || {};
    const [seaNoise, seaNoise1, foam, seaFoam, cloudtex, cloudtex2] = await Promise.all([
      this.loadTexture(tf._SeaNoise, { colorSpace: NoColorSpace }),
      this.loadTexture(tf._SeaNoise1, { colorSpace: NoColorSpace }),
      this.loadTexture(tf._Foam, { colorSpace: NoColorSpace }),
      this.loadTexture(tf._SeaFoam, { colorSpace: NoColorSpace }),
      this.loadTexture(tf._Cloudtex, { colorSpace: SRGBColorSpace }),
      this.loadTexture(tf._Cloudtex2, { colorSpace: SRGBColorSpace }),
    ]);

    const mat = new MeshStandardMaterial({
      roughness: 0.16,
      metalness: 0,
      transparent: true,
      depthWrite: false,
    });
    mat.name = raw.name;
    mat.userData.shaderType = 'water';

    const secondary = c._WaterColorSecodary || c._WaterColorSecondary || c._WaterColorPrimary;

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = { value: 0 };
      shader.uniforms.tSeaNoise = { value: seaNoise ?? getBlackTexture() };
      shader.uniforms.tSeaNoise1 = { value: seaNoise1 ?? seaNoise ?? getBlackTexture() };
      shader.uniforms.tFoam = { value: foam ?? getBlackTexture() };
      shader.uniforms.tSeaFoam = { value: seaFoam ?? getBlackTexture() };
      shader.uniforms.tCloudtex = { value: cloudtex ?? getBlackTexture() };
      shader.uniforms.tCloudtex2 = { value: cloudtex2 ?? cloudtex ?? getBlackTexture() };
      shader.uniforms.uHasSeaFoam = { value: seaFoam ? 1 : 0 };
      shader.uniforms.tDepth = { value: getWhiteTexture() };
      shader.uniforms.uHasDepth = { value: 0 };
      shader.uniforms.uCameraNear = { value: 0.5 };
      shader.uniforms.uCameraFar = { value: 25000 };
      shader.uniforms.uResolution = { value: new Vector2(1, 1) };
      shader.uniforms.uWaterColorPrimary = { value: col3(c._WaterColorPrimary, [0.14, 0.54, 0.64]) };
      shader.uniforms.uWaterColorSecodary = { value: col3(secondary, [0.16, 0.50, 0.60]) };
      shader.uniforms.uWaterColorShallow = { value: col3(c._WaterColorShallow, [0.49, 0.77, 0.91]) };
      shader.uniforms.uWaterTint = { value: col3(c._WaterTint, [1, 1, 1]) };
      shader.uniforms.uWaterTintPreFoam = { value: col3(c._WaterTintPreFoam, [1, 1, 1]) };
      shader.uniforms.uFoamTint = { value: col3(c._FoamTint, [1, 1, 1]) };
      shader.uniforms.uDepth = { value: Math.max(flt(f, '_Depth', 24), 0.1) };
      shader.uniforms.uFoamSmooth = { value: vec2Of(c._FoamSmooth, [0.46, 0.55]) };
      shader.uniforms.uFoamTextureScale = { value: flt(f, '_FoamTextureScale', 0.02) };
      shader.uniforms.uFoamNoisespeed = { value: flt(f, '_FoamNoisespeed', 0.005) };
      shader.uniforms.uFoamSeanoiseamount = { value: flt(f, '_FoamSeanoiseamount', 0.98) };
      shader.uniforms.uSeaFoamTextureScale = { value: flt(f, '_SeaFoamTextureScale', 0.12) };
      shader.uniforms.uSeaFoamNoisespeed = { value: flt(f, '_SeaFoamNoisespeed', 0.05) };
      shader.uniforms.uSeaFoamSmoothness = { value: vec2Of(c._SeaFoamSmoothness, [0.03, 0.74]) };
      shader.uniforms.uSeaNoiseScale = { value: flt(f, '_SeaNoiseScale', 0.01) };
      shader.uniforms.uSeaNoiseSpeed = { value: flt(f, '_SeaNoiseSpeed', 0.01) };
      shader.uniforms.uSeaNoiseAmount = { value: flt(f, '_SeaNoiseAmount', 1.0) };
      shader.uniforms.uCloudscale = { value: Math.max(flt(f, '_Cloudscale', 1.0), 0.01) };
      shader.uniforms.uCloudTightness = { value: vec2Of(c._CloudTightness, [0.4, 0.6]) };
      shader.uniforms.uCloudIntensity = { value: flt(f, '_CloudIntensity', 0.2) };
      shader.uniforms.uSpecularsmooth = { value: vec2Of(c._Specularsmooth, [0.05, 0.5]) };
      shader.uniforms.uSpecularIntensity = { value: flt(f, '_SpecularIntensity', 0.3) };
      shader.uniforms.uSpecularPower = { value: flt(f, '_SpecularPower', 1.0) };
      shader.uniforms.uUseRadialMask = { value: flag(f, '_UseRadialMask', raw.name === 'M_WaterTest') };

      mat.userData.uniforms = shader.uniforms;
      this.animatedUniforms.push(shader.uniforms);

      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWorldPositionWater;
          varying vec3 vWorldNormalWater;
          varying float vViewZWater;`)
        .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
          ${worldPosAndNormalChunk('vWorldPositionWater', 'vWorldNormalWater')}`)
        .replace('#include <project_vertex>', `#include <project_vertex>
          vViewZWater = mvPosition.z;`);

      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWorldPositionWater;
          varying vec3 vWorldNormalWater;
          varying float vViewZWater;
          uniform float uTime;
          uniform sampler2D tSeaNoise;
          uniform sampler2D tSeaNoise1;
          uniform sampler2D tFoam;
          uniform sampler2D tSeaFoam;
          uniform sampler2D tCloudtex;
          uniform sampler2D tCloudtex2;
          uniform sampler2D tDepth;
          uniform float uHasDepth;
          uniform float uCameraNear;
          uniform float uCameraFar;
          uniform vec2 uResolution;
          uniform vec3 uWaterColorPrimary;
          uniform vec3 uWaterColorSecodary;
          uniform vec3 uWaterColorShallow;
          uniform vec3 uWaterTint;
          uniform vec3 uWaterTintPreFoam;
          uniform vec3 uFoamTint;
          uniform float uDepth;
          uniform vec2 uFoamSmooth;
          uniform float uFoamTextureScale;
          uniform float uFoamNoisespeed;
          uniform float uFoamSeanoiseamount;
          uniform float uSeaFoamTextureScale;
          uniform float uSeaFoamNoisespeed;
          uniform vec2 uSeaFoamSmoothness;
          uniform float uSeaNoiseScale;
          uniform float uSeaNoiseSpeed;
          uniform float uSeaNoiseAmount;
          uniform float uCloudscale;
          uniform vec2 uCloudTightness;
          uniform float uCloudIntensity;
          uniform vec2 uSpecularsmooth;
          uniform float uSpecularIntensity;
          uniform float uSpecularPower;
          uniform float uUseRadialMask;
          uniform float uHasSeaFoam;

          float waterSmooth( float x, vec2 remap ) {
            float t = clamp( ( x - remap.x ) / max( remap.y - remap.x, 1e-5 ), 0.0, 1.0 );
            return t * t * ( 3.0 - 2.0 * t );
          }`)
        .replace('#include <map_fragment>', `{
          vec2 worldXZ = vWorldPositionWater.xz;
          float t = uTime;
          vec2 scrollA = vec2( t * uSeaNoiseSpeed, t * uSeaNoiseSpeed * 0.7 );
          vec2 scrollB = vec2( t * uSeaNoiseSpeed * -0.6, t * uSeaNoiseSpeed * 0.9 );
          float noiseA = texture2D( tSeaNoise, worldXZ * uSeaNoiseScale + scrollA ).r;
          float noiseB = texture2D( tSeaNoise1, worldXZ * uSeaNoiseScale * 0.6667 + scrollB ).r;
          float colorBlendWeight = clamp( mix( noiseA, noiseB, 0.5 ) * uSeaNoiseAmount, 0.0, 1.0 );

          vec2 foamScroll = worldXZ * uFoamTextureScale + vec2( t * uFoamNoisespeed );
          vec2 foamOffset = ( vec2( noiseA, noiseB ) - 0.5 ) * uFoamSeanoiseamount * 0.1;
          float foamA = texture2D( tFoam, foamScroll ).r;
          float foamB = texture2D( tFoam, foamScroll + foamOffset ).r;
          float foamMask = waterSmooth( foamA - foamB, uFoamSmooth );

          vec2 seaFoamUv = worldXZ * uSeaFoamTextureScale + vec2( t * uSeaFoamNoisespeed );
          float seaFoamSample = texture2D( tSeaFoam, seaFoamUv ).r;
          float seaFoamMask = waterSmooth( seaFoamSample, uSeaFoamSmoothness ) * uHasSeaFoam;
          foamMask = clamp( foamMask + seaFoamMask * 0.45, 0.0, 1.0 );

          float fade = 1.0;
          if ( uHasDepth > 0.5 ) {
            vec2 screenUv = gl_FragCoord.xy / max( uResolution, vec2( 1.0 ) );
            float sceneDepthSample = texture2D( tDepth, screenUv ).x;
            float sceneViewZ = perspectiveDepthToViewZ( sceneDepthSample, uCameraNear, uCameraFar );
            float depthDiff = abs( sceneViewZ - vViewZWater );
            fade = smoothstep( 0.0, 1.0, clamp( depthDiff / uDepth, 0.0, 1.0 ) );
            float shoreFoam = ( 1.0 - smoothstep( 0.0, 3.5, depthDiff ) ) * 0.65;
            foamMask = clamp( foamMask + shoreFoam, 0.0, 1.0 );
          }

          vec3 colorFar = mix( uWaterColorPrimary, uWaterColorSecodary, colorBlendWeight );
          vec3 waterColor = mix( uWaterColorShallow, colorFar, fade );

          float radial = 1.0;
          if ( uUseRadialMask > 0.5 ) {
            float r = length( worldXZ ) / 3200.0;
            radial = 1.0 - smoothstep( 0.78, 1.0, r );
          }

          vec3 color = waterColor * uWaterTintPreFoam;
          vec3 viewDirWorld = normalize( cameraPosition - vWorldPositionWater );
          vec3 reflectDir = reflect( -viewDirWorld, normalize( vWorldNormalWater ) );
          vec2 cloudUv1 = equirectUv( reflectDir ) * uCloudTightness.x / max( uCloudscale, 1e-4 );
          vec2 cloudUv2 = equirectUv( reflectDir ) * uCloudTightness.y / max( uCloudscale, 1e-4 );
          vec3 cloud = mix( texture2D( tCloudtex, cloudUv1 ).rgb, texture2D( tCloudtex2, cloudUv2 ).rgb, 0.5 );
          color += cloud * uCloudIntensity;
          color = clamp( color, 0.0, 1.0 );
          color += foamMask * uFoamTint.rgb * 0.55;
          color *= uWaterTint;

          diffuseColor.rgb = clamp( color, 0.0, 1.0 );
          diffuseColor.a = radial;
        }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = clamp( mix( uSpecularsmooth.y, uSpecularsmooth.x, uSpecularIntensity * uSpecularPower ), 0.06, 1.0 );`);
    };
    return mat;
  }

  async #buildStandard(raw, { secondUv = false } = {}) {
    const c = raw.colors || {};
    const f = raw.floats || {};
    const tf = raw.textureFiles || {};
    const st = raw.textureST || {};
    const mainKey = tf._BaseTexture ? '_BaseTexture' : tf._MainTex ? '_MainTex' : tf._BaseMap ? '_BaseMap' : null;
    const mainST = mainKey ? st[mainKey] : null;
    const [baseTex, tex1, tex2, tex3] = await Promise.all([
      mainKey ? this.loadTexture(tf[mainKey], {
        colorSpace: SRGBColorSpace,
        repeat: mainST ? [mainST[0], mainST[1]] : null,
        offset: mainST ? [mainST[2], mainST[3]] : null,
      }) : Promise.resolve(null),
      this.loadTexture(tf._Texture1, { colorSpace: SRGBColorSpace }),
      this.loadTexture(tf._Texture2, { colorSpace: SRGBColorSpace }),
      this.loadTexture(tf._Texture3, { colorSpace: SRGBColorSpace }),
    ]);

    const alphaClip = flt(f, '_AlphaClip', 0) > 0.05 ? flt(f, '_AlphaCutoff', flt(f, '_Cutoff', 0.5)) : 0;
    const mat = new MeshStandardMaterial({
      roughness: MathUtils.clamp(1 - flt(f, '_BaseSmooth', flt(f, '_Smoothness', 0.25)) * 0.55, 0.35, 1.0),
      metalness: MathUtils.clamp(flt(f, '_BaseMetallic', flt(f, '_Metallic', 0)), 0, 0.75),
      map: baseTex ?? getWhiteTexture(),
      vertexColors: false,
      alphaTest: alphaClip,
    });
    mat.name = raw.name;
    mat.userData.shaderType = 'standard';

    const useUV2 = flag(f, '_UseUV2', false) > 0.5;
    if (secondUv && useUV2) mat.defines = { STD_SECOND_UV: '' };

    const uv1 = flt(f, '_UV1', 1);
    const uv2 = flt(f, '_UV2', 1);
    const uv3 = flt(f, '_UV3', 1);
    const color2 = c._Color21 || c._Color2 || [0, 0, 0, 0];
    const emissive = c._EmissionColor;
    if (Array.isArray(emissive) && (emissive[0] > 0.01 || emissive[1] > 0.01 || emissive[2] > 0.01)) {
      mat.emissive = col3(emissive, [0, 0, 0]);
      mat.emissiveIntensity = 1.0;
    }

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.tTex1 = { value: tex1 ?? getWhiteTexture() };
      shader.uniforms.tTex2 = { value: tex2 ?? getWhiteTexture() };
      shader.uniforms.tTex3 = { value: tex3 ?? getWhiteTexture() };
      shader.uniforms.uHasBaseTexture = { value: baseTex ? 1 : 0 };
      shader.uniforms.uBaseTexAmount = { value: flt(f, '_BaseTexAmount', 1) };
      shader.uniforms.uBaseColor = { value: col3(c._BaseColor || raw.baseColor, [0.75, 0.75, 0.75]) };
      shader.uniforms.uColor1 = { value: col3(c._Color1, [0.75, 0.75, 0.75]) };
      shader.uniforms.uColor21 = { value: col3(color2, [0.75, 0.75, 0.75]) };
      shader.uniforms.uColor3 = { value: col3(c._Color3, [0.75, 0.75, 0.75]) };
      shader.uniforms.uTint = { value: col3(c._Tint, [1, 1, 1]) };
      shader.uniforms.uAmount1 = { value: tex1 ? alphaOf(c._Color1, 0) : 0 };
      shader.uniforms.uAmount2 = { value: tex2 ? alphaOf(color2, 0) : 0 };
      shader.uniforms.uAmount3 = { value: tex3 ? alphaOf(c._Color3, 0) : 0 };
      shader.uniforms.uRemap1 = { value: vec2Of(c._Remap1, [0, 1]) };
      shader.uniforms.uRemap2 = { value: vec2Of(c._Remap2, [0, 1]) };
      shader.uniforms.uRemap3 = { value: vec2Of(c._Remap3, [0, 1]) };
      shader.uniforms.uScale1 = { value: 0.1 * uv1 };
      shader.uniforms.uScale2 = { value: 0.1 * uv2 };
      shader.uniforms.uScale3 = { value: 0.1 * uv3 };
      shader.uniforms.uUv1 = { value: uv1 };
      shader.uniforms.uUv2 = { value: uv2 };
      shader.uniforms.uUv3 = { value: uv3 };
      shader.uniforms.uTriplanar1 = { value: flag(f, '_Triplanar1', false) };
      shader.uniforms.uTriplanar2 = { value: flag(f, '_Triplanar2', false) };
      shader.uniforms.uTriplanar3 = { value: flag(f, '_Triplanar3', false) };

      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWorldPositionStd;
          varying vec3 vWorldNormalStd;
          #ifdef STD_SECOND_UV
            #ifndef USE_UV1
              attribute vec2 uv1;
            #endif
            varying vec2 vUv1Std;
          #endif`)
        .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
          ${worldPosAndNormalChunk('vWorldPositionStd', 'vWorldNormalStd')}
          #ifdef STD_SECOND_UV
            vUv1Std = vec2( uv1.x, 1.0 - uv1.y );
          #endif`);

      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWorldPositionStd;
          varying vec3 vWorldNormalStd;
          #ifdef STD_SECOND_UV
            varying vec2 vUv1Std;
          #endif
          uniform sampler2D tTex1;
          uniform sampler2D tTex2;
          uniform sampler2D tTex3;
          uniform float uHasBaseTexture;
          uniform float uBaseTexAmount;
          uniform vec3 uBaseColor;
          uniform vec3 uColor1;
          uniform vec3 uColor21;
          uniform vec3 uColor3;
          uniform vec3 uTint;
          uniform float uAmount1;
          uniform float uAmount2;
          uniform float uAmount3;
          uniform vec2 uRemap1;
          uniform vec2 uRemap2;
          uniform vec2 uRemap3;
          uniform float uScale1;
          uniform float uScale2;
          uniform float uScale3;
          uniform float uUv1;
          uniform float uUv2;
          uniform float uUv3;
          uniform float uTriplanar1;
          uniform float uTriplanar2;
          uniform float uTriplanar3;
          float standardLayerWeight( float sampleValue, vec2 remap, float amount ) {
            float t = clamp( ( sampleValue - remap.x ) / max( remap.y - remap.x, 1e-5 ), 0.0, 1.0 );
            t = t * t * ( 3.0 - 2.0 * t );
            return t * amount;
          }`)
        .replace('#include <map_fragment>', `{
          vec3 n = normalize( vWorldNormalStd );
          vec2 uvXRaw = vWorldPositionStd.zy;
          vec2 uvZRaw = vWorldPositionStd.xy;
          vec2 uvYRaw = vWorldPositionStd.xz;
          bool useXAxis = abs( n.x ) >= abs( n.z );
          bool isHorizontal = abs( n.y ) >= 0.7;
          vec2 sideUVRaw = useXAxis ? uvXRaw : uvZRaw;
          if ( isHorizontal ) sideUVRaw = uvYRaw;

          #ifdef STD_SECOND_UV
            float m1 = uTriplanar1 > 0.5 ? texture2D( tTex1, sideUVRaw * uScale1 ).r : texture2D( tTex1, vec2( vUv1Std.x * uUv1, 1.0 - vUv1Std.y * uUv1 ) ).r;
            float m2 = uTriplanar2 > 0.5 ? texture2D( tTex2, sideUVRaw * uScale2 ).r : texture2D( tTex2, vec2( vUv1Std.x * uUv2, 1.0 - vUv1Std.y * uUv2 ) ).r;
            float m3 = uTriplanar3 > 0.5 ? texture2D( tTex3, sideUVRaw * uScale3 ).r : texture2D( tTex3, vec2( vUv1Std.x * uUv3, 1.0 - vUv1Std.y * uUv3 ) ).r;
          #else
            float m1 = texture2D( tTex1, uTriplanar1 > 0.5 ? sideUVRaw * uScale1 : vMapUv * uUv1 ).r;
            float m2 = texture2D( tTex2, uTriplanar2 > 0.5 ? sideUVRaw * uScale2 : vMapUv * uUv2 ).r;
            float m3 = texture2D( tTex3, uTriplanar3 > 0.5 ? sideUVRaw * uScale3 : vMapUv * uUv3 ).r;
          #endif

          float w1 = standardLayerWeight( m1, uRemap1, uAmount1 );
          float w2 = standardLayerWeight( m2, uRemap2, uAmount2 );
          float w3 = standardLayerWeight( m3, uRemap3, uAmount3 );

          vec4 baseSample = texture2D( map, vMapUv );
          vec3 albedo = mix( uBaseColor, baseSample.rgb * uBaseColor, uHasBaseTexture * uBaseTexAmount );
          albedo = mix( albedo, uColor1, w1 );
          albedo = mix( albedo, uColor21, w2 );
          albedo = mix( albedo, uColor3, w3 );
          albedo *= uTint;
          diffuseColor.rgb = albedo;
          diffuseColor.a *= mix( 1.0, baseSample.a, uHasBaseTexture );
        }`);
    };
    return mat;
  }

  async #buildIce(raw) {
    const c = raw.colors || {};
    const f = raw.floats || {};
    const tf = raw.textureFiles || {};
    const [baseTex, tex1, tex2, tex3, topColorTex] = await Promise.all([
      this.loadTexture(tf._BaseTexture || tf._MainTex, { colorSpace: SRGBColorSpace }),
      this.loadTexture(tf._Texture1, { colorSpace: SRGBColorSpace }),
      this.loadTexture(tf._Texture2, { colorSpace: SRGBColorSpace }),
      this.loadTexture(tf._Texture3, { colorSpace: SRGBColorSpace }),
      this.loadTexture(tf._TopColorMaskTex || tf._TopColorTex, { colorSpace: SRGBColorSpace }),
    ]);

    const specPower = flt(f, '_SpecularPower', 4);
    const mat = new MeshStandardMaterial({
      roughness: MathUtils.clamp(1 - specPower / 16, 0.2, 0.9),
      metalness: MathUtils.clamp((flt(f, '_SpecularAmount', 0) + flt(f, '_AddSpecular', 0)) * 0.12, 0, 0.35),
      map: baseTex ?? getWhiteTexture(),
    });
    mat.name = raw.name;
    mat.userData.shaderType = 'ice';

    const uv1 = flt(f, '_UV1', 1);
    const uv2 = flt(f, '_UV2', 1);
    const uv3 = flt(f, '_UV3', 1);
    const color2 = c._Color21 || c._Color2 || [0, 0, 0, 0];
    const topInf = f._TopColorTexInfuence !== undefined ? flt(f, '_TopColorTexInfuence', 0.5) : flt(f, '_TopColorTexInfluence', 0.5);

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.tTex1 = { value: tex1 ?? getWhiteTexture() };
      shader.uniforms.tTex2 = { value: tex2 ?? getWhiteTexture() };
      shader.uniforms.tTex3 = { value: tex3 ?? getWhiteTexture() };
      shader.uniforms.tTopColorTex = { value: topColorTex ?? getWhiteTexture() };
      shader.uniforms.uHasTopColorTex = { value: topColorTex ? 1 : 0 };
      shader.uniforms.uHasBaseTexture = { value: baseTex ? 1 : 0 };
      shader.uniforms.uBaseColor = { value: col3(c._BaseColor || raw.baseColor, [0.55, 0.72, 0.88]) };
      shader.uniforms.uTint = { value: col3(c._Tint, [1, 1, 1]) };
      shader.uniforms.uColor1 = { value: col3(c._Color1, [0.7, 0.85, 0.95]) };
      shader.uniforms.uAmount1 = { value: alphaOf(c._Color1, 0) };
      shader.uniforms.uRemap1 = { value: vec2Of(c._Remap1, [0, 1]) };
      shader.uniforms.uScale1 = { value: 0.1 * uv1 };
      shader.uniforms.uFlip1 = { value: flag(f, '_Flip1', false) };
      shader.uniforms.uColor21 = { value: col3(color2, [0.6, 0.78, 0.92]) };
      shader.uniforms.uAmount2 = { value: alphaOf(color2, 0) };
      shader.uniforms.uRemap2 = { value: vec2Of(c._Remap2, [0, 1]) };
      shader.uniforms.uScale2 = { value: 0.1 * uv2 };
      shader.uniforms.uFlip2 = { value: flag(f, '_Flip2', false) };
      shader.uniforms.uColor3 = { value: col3(c._Color3, [0.85, 0.93, 0.98]) };
      shader.uniforms.uAmount3 = { value: alphaOf(c._Color3, 0) };
      shader.uniforms.uRemap3 = { value: vec2Of(c._Remap3, [0, 1]) };
      shader.uniforms.uScale3 = { value: 0.1 * uv3 };
      shader.uniforms.uFlip3 = { value: flag(f, '_Flip3', false) };
      shader.uniforms.uTopScale = { value: flt(f, '_TriplanarScale', 0.2) * flt(f, '_TopColorTexScale', 0.3) };
      shader.uniforms.uTopColorTexInfluence = { value: topInf };
      shader.uniforms.uTopColorRemap = { value: vec2Of(c._TopColorRemap, [0.6, 0.85]) };
      shader.uniforms.uTopColor = { value: col3(c._TopColor, [0.88, 0.93, 0.98]) };
      shader.uniforms.uTopColorSecondary = { value: col3(c._TopColorSecondary || c._TopColor, [0.95, 0.97, 1.0]) };
      shader.uniforms.uTopColorAlpha = { value: alphaOf(c._TopColor, flt(f, '_TopColorAmount', 0.85)) };

      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWorldPositionIce;
          varying vec3 vWorldNormalIce;`)
        .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
          ${worldPosAndNormalChunk('vWorldPositionIce', 'vWorldNormalIce')}`);

      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWorldPositionIce;
          varying vec3 vWorldNormalIce;
          uniform sampler2D tTex1;
          uniform sampler2D tTex2;
          uniform sampler2D tTex3;
          uniform sampler2D tTopColorTex;
          uniform float uHasTopColorTex;
          uniform float uHasBaseTexture;
          uniform vec3 uBaseColor;
          uniform vec3 uTint;
          uniform vec3 uColor1;
          uniform float uAmount1;
          uniform vec2 uRemap1;
          uniform float uScale1;
          uniform float uFlip1;
          uniform vec3 uColor21;
          uniform float uAmount2;
          uniform vec2 uRemap2;
          uniform float uScale2;
          uniform float uFlip2;
          uniform vec3 uColor3;
          uniform float uAmount3;
          uniform vec2 uRemap3;
          uniform float uScale3;
          uniform float uFlip3;
          uniform float uTopScale;
          uniform float uTopColorTexInfluence;
          uniform vec2 uTopColorRemap;
          uniform vec3 uTopColor;
          uniform vec3 uTopColorSecondary;
          uniform float uTopColorAlpha;
          float iceWeight( float v, vec2 r, float a ) {
            float d = r.y - r.x;
            float t = clamp( ( v - r.x ) / ( abs( d ) < 1e-5 ? 1e-5 : d ), 0.0, 1.0 );
            return t * t * ( 3.0 - 2.0 * t ) * a;
          }`)
        .replace('#include <map_fragment>', `{
          vec3 n = normalize( vWorldNormalIce );
          vec2 sideUV = abs( n.y ) >= 0.7 ? vWorldPositionIce.xz : ( abs( n.x ) >= abs( n.z ) ? vWorldPositionIce.zy : vWorldPositionIce.xy );
          float s1 = mix( texture2D( tTex1, sideUV * uScale1 ).r, 1.0 - texture2D( tTex1, sideUV * uScale1 ).r, uFlip1 );
          float s2 = mix( texture2D( tTex2, sideUV * uScale2 ).r, 1.0 - texture2D( tTex2, sideUV * uScale2 ).r, uFlip2 );
          float s3 = mix( texture2D( tTex3, sideUV * uScale3 ).r, 1.0 - texture2D( tTex3, sideUV * uScale3 ).r, uFlip3 );
          float w1 = iceWeight( s1, uRemap1, uAmount1 );
          float w2 = iceWeight( s2, uRemap2, uAmount2 );
          float w3 = iceWeight( s3, uRemap3, uAmount3 );
          vec3 detail = mix( vec3( 1.0 ), texture2D( map, vMapUv ).rgb, uHasBaseTexture );
          vec3 col = uBaseColor * detail;
          col = mix( col, uColor1, w1 );
          col = mix( col, uColor21, w2 );
          col = mix( col, uColor3, w3 );
          col *= uTint;

          float topSample = uHasTopColorTex > 0.5 ? texture2D( tTopColorTex, sideUV * uTopScale ).r : 0.5;
          vec3 snow = mix( uTopColor, uTopColorSecondary, clamp( topSample, 0.0, 1.0 ) ) * uTint;
          float bw = iceWeight( topSample * uTopColorTexInfluence + n.y, uTopColorRemap, 1.0 );
          col = mix( col, snow, clamp( bw * uTopColorAlpha, 0.0, 1.0 ) );
          diffuseColor.rgb = col;
        }`);
    };
    return mat;
  }

  async #buildLava(raw) {
    const c = raw.colors || {};
    const f = raw.floats || {};
    const tf = raw.textureFiles || {};
    const [tex1, tex2, tex3, distortTex, baseTex] = await Promise.all([
      this.loadTexture(tf._Texture1, { colorSpace: SRGBColorSpace }),
      this.loadTexture(tf._Texture2, { colorSpace: SRGBColorSpace }),
      this.loadTexture(tf._Texture3, { colorSpace: SRGBColorSpace }),
      this.loadTexture(tf._Distorttex || tf._DistortTex, { colorSpace: NoColorSpace }),
      this.loadTexture(tf._BaseTexture || tf._MainTex, { colorSpace: SRGBColorSpace }),
    ]);

    const mat = new MeshStandardMaterial({
      roughness: 1,
      metalness: 0,
      transparent: true,
      map: baseTex ?? getWhiteTexture(),
    });
    mat.name = raw.name;
    mat.userData.shaderType = 'lava';

    const color2 = c._Color21 || c._Color2 || [4, 0.3, 0, 0.25];

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = { value: 0 };
      shader.uniforms.uLavaCenterXZ = { value: new Vector2(0, 1520) };
      shader.uniforms.uLavaMaxRadius = { value: 215.0 };
      shader.uniforms.tDepth = { value: getWhiteTexture() };
      shader.uniforms.uHasDepth = { value: 0 };
      shader.uniforms.uCameraNear = { value: 0.5 };
      shader.uniforms.uCameraFar = { value: 25000 };
      shader.uniforms.uResolution = { value: new Vector2(1, 1) };
      shader.uniforms.tTex1 = { value: tex1 ?? getWhiteTexture() };
      shader.uniforms.tTex2 = { value: tex2 ?? getWhiteTexture() };
      shader.uniforms.tTex3 = { value: tex3 ?? getWhiteTexture() };
      shader.uniforms.tDistort = { value: distortTex ?? getWhiteTexture() };
      shader.uniforms.tBaseTexture = { value: baseTex ?? getWhiteTexture() };
      shader.uniforms.uHasBaseTexture = { value: baseTex ? 1 : 0 };
      shader.uniforms.uBaseTexAmount = { value: flt(f, '_BaseTexAmount', 0) };
      shader.uniforms.uBaseColor = { value: col3(c._BaseColor || raw.baseColor, [3.5, 0.3, 0.02]) };
      shader.uniforms.uColor1 = { value: col3(c._Color1, [2.8, 0.18, 0]) };
      shader.uniforms.uColor21 = { value: col3(color2, [6.0, 0.3, 0]) };
      shader.uniforms.uColor3 = { value: col3(c._Color3, [0.4, 0.02, 0.01]) };
      shader.uniforms.uTint = { value: col3(c._Tint, [1, 1, 1]) };
      shader.uniforms.uAmount1 = { value: alphaOf(c._Color1, 0.7) };
      shader.uniforms.uAmount2 = { value: alphaOf(color2, 0.25) };
      shader.uniforms.uAmount3 = { value: alphaOf(c._Color3, 0.45) };
      shader.uniforms.uRemap1 = { value: vec2Of(c._Remap1, [0, 1]) };
      shader.uniforms.uRemap2 = { value: vec2Of(c._Remap2, [0.28, 0.56]) };
      shader.uniforms.uRemap3 = { value: vec2Of(c._Remap3, [0.12, 0.36]) };
      shader.uniforms.uUv1 = { value: flt(f, '_UV1', 0.1) };
      shader.uniforms.uUv2 = { value: flt(f, '_UV2', 0.05) };
      shader.uniforms.uUv3 = { value: flt(f, '_UV3', 0.01) };
      shader.uniforms.uFlip1 = { value: flag(f, '_Flip1', false) };
      shader.uniforms.uFlip2 = { value: flag(f, '_Flip2', false) };
      shader.uniforms.uFlip3 = { value: flag(f, '_Flip3', false) };
      shader.uniforms.uScrollSpeed = { value: vec3Of(c._ScrollSpeed, [0.02, -0.015, 0.01]) };
      shader.uniforms.uDistortAmount = { value: flt(f, '_DistortAmount', 1.2) };
      shader.uniforms.uEdgeColor = { value: col3(c._EdgeColor, [6.0, 1.2, 0.0]) };
      shader.uniforms.uEdgeTightness = { value: vec2Of(c._EdgeTightness, [0.2, 0.8]) };

      mat.userData.uniforms = shader.uniforms;
      this.animatedUniforms.push(shader.uniforms);

      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWorldPositionLava;
          varying vec3 vWorldNormalLava;
          varying float vViewZLava;`)
        .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
          ${worldPosAndNormalChunk('vWorldPositionLava', 'vWorldNormalLava')}`)
        .replace('#include <project_vertex>', `#include <project_vertex>
          vViewZLava = mvPosition.z;`);

      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWorldPositionLava;
          varying vec3 vWorldNormalLava;
          varying float vViewZLava;
          uniform float uTime;
          uniform vec2 uLavaCenterXZ;
          uniform float uLavaMaxRadius;
          uniform sampler2D tDepth;
          uniform float uHasDepth;
          uniform float uCameraNear;
          uniform float uCameraFar;
          uniform vec2 uResolution;
          uniform sampler2D tTex1;
          uniform sampler2D tTex2;
          uniform sampler2D tTex3;
          uniform sampler2D tDistort;
          uniform sampler2D tBaseTexture;
          uniform float uHasBaseTexture;
          uniform float uBaseTexAmount;
          uniform vec3 uBaseColor;
          uniform vec3 uColor1;
          uniform vec3 uColor21;
          uniform vec3 uColor3;
          uniform vec3 uTint;
          uniform float uAmount1;
          uniform float uAmount2;
          uniform float uAmount3;
          uniform vec2 uRemap1;
          uniform vec2 uRemap2;
          uniform vec2 uRemap3;
          uniform float uUv1;
          uniform float uUv2;
          uniform float uUv3;
          uniform float uFlip1;
          uniform float uFlip2;
          uniform float uFlip3;
          uniform vec3 uScrollSpeed;
          uniform float uDistortAmount;
          uniform vec3 uEdgeColor;
          uniform vec2 uEdgeTightness;
          float lavaLayerWeight( float sampleValue, vec2 remap, float amount ) {
            float t = clamp( ( sampleValue - remap.x ) / max( remap.y - remap.x, 1e-5 ), 0.0, 1.0 );
            t = t * t * ( 3.0 - 2.0 * t );
            return t * amount;
          }`)
        .replace('#include <map_fragment>', `{
          vec3 n = normalize( vWorldNormalLava );
          vec2 sideUv = abs( n.y ) >= 0.7 ? vWorldPositionLava.xz : ( abs( n.x ) >= abs( n.z ) ? vWorldPositionLava.zy : vWorldPositionLava.xy );
          vec2 distortUvA = ( sideUv * 0.01 ) + vec2( uTime * 0.01 ) * -2.0;
          vec2 distortUvB = ( sideUv * 0.01 ) + vec2( uTime * 0.01 );
          float distortSample = texture2D( tDistort, distortUvA ).r * texture2D( tDistort, distortUvB ).r;
          distortSample = clamp( distortSample, 0.0, 1.0 ) * 2.0 - 1.0;
          vec2 distortedUv = sideUv + vec2( distortSample ) * uDistortAmount;

          float s1 = mix( texture2D( tTex1, ( distortedUv + uScrollSpeed.x * uTime ) * uUv1 ).r, 1.0 - texture2D( tTex1, ( distortedUv + uScrollSpeed.x * uTime ) * uUv1 ).r, uFlip1 );
          float s2 = mix( texture2D( tTex2, ( distortedUv + uScrollSpeed.y * uTime ) * uUv2 ).r, 1.0 - texture2D( tTex2, ( distortedUv + uScrollSpeed.y * uTime ) * uUv2 ).r, uFlip2 );
          float s3 = mix( texture2D( tTex3, ( distortedUv + uScrollSpeed.z * uTime ) * uUv3 ).r, 1.0 - texture2D( tTex3, ( distortedUv + uScrollSpeed.z * uTime ) * uUv3 ).r, uFlip3 );

          float w1 = lavaLayerWeight( s1, uRemap1, uAmount1 );
          float w2 = lavaLayerWeight( s2, uRemap2, uAmount2 );
          float w3 = lavaLayerWeight( s3, uRemap3, uAmount3 );

          vec3 base = mix( uBaseColor, uBaseColor * texture2D( tBaseTexture, vMapUv ).rgb, uBaseTexAmount * uHasBaseTexture );
          vec3 gradient = base;
          gradient = mix( gradient, uColor1, w1 );
          gradient = mix( gradient, uColor21, w2 );
          gradient = mix( gradient, uColor3, w3 );
          gradient *= uTint;

          if ( uHasDepth > 0.5 ) {
            vec2 screenUv = gl_FragCoord.xy / max( uResolution, vec2( 1.0 ) );
            float sceneDepthSample = texture2D( tDepth, screenUv ).x;
            float sceneViewZ = perspectiveDepthToViewZ( sceneDepthSample, uCameraNear, uCameraFar );
            float depthDiff = abs( sceneViewZ - vViewZLava );
            float shoreFade = clamp( depthDiff * 0.3333, 0.0, 1.0 );
            float edgeWeight = lavaLayerWeight( 1.0 - shoreFade, uEdgeTightness, 1.0 );
            gradient += uEdgeColor * edgeWeight * 0.25;
          }

          float lavaDist = length( vWorldPositionLava.xz - uLavaCenterXZ ) / max( uLavaMaxRadius, 1.0 );
          float lavaFade = 1.0 - smoothstep( 0.62, 0.98, lavaDist );
          if ( lavaFade < 0.02 ) discard;

          diffuseColor.rgb = vec3( 0.0 );
          diffuseColor.a = lavaFade;
          totalEmissiveRadiance += gradient * lavaFade;
        }`);
    };
    return mat;
  }

  async #buildLavaStream(raw) {
    const c = raw.colors || {};
    const mat = new MeshStandardMaterial({
      color: 0x000000,
      emissive: col3(c._Color1 || c._BaseColor || raw.baseColor, [3.0, 0.35, 0.03]),
      emissiveIntensity: 1.0,
      roughness: 1,
      metalness: 0,
    });
    mat.name = raw.name;
    mat.userData.shaderType = 'lavastream';
    return mat;
  }

  async #buildVine(raw) {
    const c = raw.colors || {};
    const f = raw.floats || {};
    const tf = raw.textureFiles || {};
    const [shape, tex1, tex2, tex3] = await Promise.all([
      this.loadTexture(tf._Shape, { colorSpace: SRGBColorSpace }),
      this.loadTexture(tf._Texture1, { colorSpace: SRGBColorSpace }),
      this.loadTexture(tf._Texture2, { colorSpace: SRGBColorSpace }),
      this.loadTexture(tf._Texture3, { colorSpace: SRGBColorSpace }),
    ]);
    const alphaClip = shape ? MathUtils.clamp(flt(f, '_AlphaClip', 0.45), 0, 0.9) : 0;
    const mat = new MeshStandardMaterial({
      roughness: 1,
      metalness: 0,
      side: DoubleSide,
      alphaTest: alphaClip,
      map: shape ?? getWhiteTexture(),
    });
    mat.name = raw.name;
    mat.userData.shaderType = 'vine';

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.tShape = { value: shape ?? getWhiteTexture() };
      shader.uniforms.uHasShape = { value: shape ? 1 : 0 };
      shader.uniforms.tTex1 = { value: tex1 ?? getWhiteTexture() };
      shader.uniforms.tTex2 = { value: tex2 ?? getWhiteTexture() };
      shader.uniforms.tTex3 = { value: tex3 ?? getWhiteTexture() };
      shader.uniforms.uBaseColor = { value: col3(c._BaseColor || raw.baseColor, [0.16, 0.28, 0.14]) };
      shader.uniforms.uColor1 = { value: col3(c._Color1, [0.22, 0.34, 0.16]) };
      shader.uniforms.uColor2 = { value: col3(c._Color2, [0.12, 0.22, 0.10]) };
      shader.uniforms.uColor3 = { value: col3(c._Color3, [0.1, 0.16, 0.08]) };
      shader.uniforms.uTint = { value: col3(c._Tint, [1, 1, 1]) };
      shader.uniforms.uAmount1 = { value: alphaOf(c._Color1, 0) };
      shader.uniforms.uAmount2 = { value: alphaOf(c._Color2, 0) };
      shader.uniforms.uAmount3 = { value: alphaOf(c._Color3, 0) };
      shader.uniforms.uRemap1 = { value: vec2Of(c._Remap1, [0, 1]) };
      shader.uniforms.uRemap2 = { value: vec2Of(c._Remap2, [0, 1]) };
      shader.uniforms.uRemap3 = { value: vec2Of(c._Remap3, [0, 1]) };
      shader.uniforms.uScale1 = { value: 0.1 * flt(f, '_UV1', 1) };
      shader.uniforms.uScale2 = { value: 0.1 * flt(f, '_UV2', 1) };
      shader.uniforms.uScale3 = { value: 0.1 * flt(f, '_UV3', 1) };

      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWorldPositionVine;
          varying vec3 vWorldNormalVine;`)
        .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
          ${worldPosAndNormalChunk('vWorldPositionVine', 'vWorldNormalVine')}`);

      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWorldPositionVine;
          varying vec3 vWorldNormalVine;
          uniform sampler2D tShape;
          uniform float uHasShape;
          uniform sampler2D tTex1;
          uniform sampler2D tTex2;
          uniform sampler2D tTex3;
          uniform vec3 uBaseColor;
          uniform vec3 uColor1;
          uniform vec3 uColor2;
          uniform vec3 uColor3;
          uniform vec3 uTint;
          uniform float uAmount1;
          uniform float uAmount2;
          uniform float uAmount3;
          uniform vec2 uRemap1;
          uniform vec2 uRemap2;
          uniform vec2 uRemap3;
          uniform float uScale1;
          uniform float uScale2;
          uniform float uScale3;
          float vineWeight( float v, vec2 r, float a ) {
            float t = clamp( ( v - r.x ) / max( r.y - r.x, 1e-5 ), 0.0, 1.0 );
            return t * t * ( 3.0 - 2.0 * t ) * a;
          }`)
        .replace('#include <map_fragment>', `{
          vec3 n = normalize( vWorldNormalVine );
          vec2 uv = abs( n.y ) >= 0.7 ? vWorldPositionVine.xz : ( abs( n.x ) >= abs( n.z ) ? vWorldPositionVine.zy : vWorldPositionVine.xy );
          float w1 = vineWeight( texture2D( tTex1, uv * uScale1 ).r, uRemap1, uAmount1 );
          float w2 = vineWeight( texture2D( tTex2, uv * uScale2 ).r, uRemap2, uAmount2 );
          float w3 = vineWeight( texture2D( tTex3, uv * uScale3 ).r, uRemap3, uAmount3 );
          vec3 col = uBaseColor;
          col = mix( col, uColor1, w1 );
          col = mix( col, uColor2, w2 );
          col = mix( col, uColor3, w3 );
          col *= uTint;
          if ( uHasShape > 0.5 ) {
            vec4 s = texture2D( tShape, vMapUv );
            col *= s.rgb;
            diffuseColor.a = s.a;
          }
          diffuseColor.rgb = col;
        }`);
    };
    return mat;
  }

  async #buildWaterfall(raw) {
    const c = raw.colors || {};
    const tf = raw.textureFiles || {};
    const whiteWater = await this.loadTexture(tf._WhiteWaterTex || tf._MainTex, { colorSpace: SRGBColorSpace });
    const mat = new MeshStandardMaterial({
      color: col3(c._WhiteWater || c._SplashColor || raw.baseColor, [0.85, 0.95, 1.0]),
      ...(whiteWater ? { map: whiteWater } : {}),
      transparent: true,
      opacity: 0.72,
      roughness: 0.25,
      metalness: 0,
      side: DoubleSide,
      depthWrite: false,
    });
    mat.name = raw.name;
    mat.userData.shaderType = 'waterfall';
    return mat;
  }

  async #buildJelly(raw) {
    const c = raw.colors || {};
    const tf = raw.textureFiles || {};
    const mainTex = await this.loadTexture(tf._MainTex || tf._Texture || tf._Texture1, { colorSpace: SRGBColorSpace });
    const mat = new MeshStandardMaterial({
      color: col3(c._Color || c._BaseColor || raw.baseColor, [0.9, 0.5, 0.8]),
      ...(mainTex ? { map: mainTex } : {}),
      roughness: 0.35,
      metalness: 0.05,
      transparent: true,
      opacity: 0.82,
    });
    mat.name = raw.name;
    mat.userData.shaderType = 'jelly';
    return mat;
  }

  async #buildFogSurface(raw) {
    const c = raw.colors || {};
    const mat = new MeshStandardMaterial({
      color: col3(c._Color || c._BaseColor || raw.baseColor, [0.75, 0.85, 0.92]),
      transparent: true,
      opacity: 0.28,
      roughness: 1,
      metalness: 0,
      depthWrite: false,
      side: DoubleSide,
    });
    mat.name = raw.name;
    mat.userData.shaderType = 'fogsurface';
    return mat;
  }

  async #buildBasemap(raw) {
    const c = raw.colors || {};
    const tf = raw.textureFiles || {};
    const firstTex = tf._BaseMap || tf._MainTex || tf._BaseTexture || Object.values(tf)[0];
    const tex = await this.loadTexture(firstTex, { colorSpace: SRGBColorSpace });
    const mat = new MeshStandardMaterial({
      color: col3(c._BaseColor || c._Color || raw.baseColor, [0.85, 0.85, 0.85]),
      ...(tex ? { map: tex } : {}),
      roughness: 0.88,
      metalness: 0,
    });
    mat.name = raw.name;
    mat.userData.shaderType = raw.shaderType || 'basemap';
    return mat;
  }

  wrapCraterCutaway(mesh, material, craterCenter, wallsVisibleFn, biomeType = '') {
    const isVolcanoWall = mesh.userData?.volcanoWalls === true || /volcanowall|kilnwall|craterwall/i.test(mesh.name || '');
    const isCitadelWall = mesh.userData?.citadelWalls === true || /citadelwall/i.test(mesh.name || '');
    if (isVolcanoWall) {
      mesh.material = material;
      mesh.userData.isOuterVolcanoWall = true;
      mesh.visible = Boolean(wallsVisibleFn());
      return true;
    }
    if (!isCitadelWall && biomeType === 'Volcano' && craterCenter && material.userData?.shaderType === 'rock') {
      let clone = this.kilnCutawayClones.get(material);
      if (!clone) {
        clone = material.clone();
        clone.name = `${material.name}_kiln_cutaway`;
        clone.transparent = false;
        clone.opacity = 1;
        clone.depthWrite = true;
        clone.side = material.side;
        clone.userData = { ...material.userData, isKilnCutawayClone: true };
        this.clonedMaterials.add(clone);
        const origCompile = material.onBeforeCompile;
        const baseKey = typeof material.customProgramCacheKey === 'function'
          ? material.customProgramCacheKey()
          : `${material.userData?.shaderType || 'rock'}-${this.quality}`;
        clone.customProgramCacheKey = () => `${baseKey}-kiln-cutaway-${clone.defines?.ROCK_SECOND_UV !== undefined ? 'uv1' : 'uv0'}`;
        clone.onBeforeCompile = (shader, renderer) => {
          origCompile?.call(clone, shader, renderer);
          shader.uniforms.uCraterCenter = { value: craterCenter };
          shader.uniforms.uCraterCutawayEnabled = { value: wallsVisibleFn() ? 0 : 1 };
          shader.fragmentShader = `uniform vec3 uCraterCenter;
            uniform float uCraterCutawayEnabled;\n`
            + shader.fragmentShader
              .replace('#include <alphatest_fragment>', `
                if ( uCraterCutawayEnabled > 0.5 && vWorldPositionRock.y < 1166.0 ) {
                  vec2 kilnRelXZ = vWorldPositionRock.xz - uCraterCenter.xz;
                  float kilnRXZ = length( kilnRelXZ );
                  vec2 kilnToCamXZ = cameraPosition.xz - uCraterCenter.xz;
                  float kilnCamDistXZ = length( kilnToCamXZ );
                  if ( kilnCamDistXZ > 42.0 ) {
                    if ( kilnRXZ > 92.0 && ( vWorldPositionRock.y > 846.0 || vWorldPositionRock.z > uCraterCenter.z - 80.0 ) ) discard;
                    if ( vWorldPositionRock.y > 860.0 ) {
                      if ( kilnRXZ > 84.0 ) discard;
                      float kilnForward = dot( kilnRelXZ, kilnToCamXZ / kilnCamDistXZ );
                      if ( kilnForward > 2.0 ) discard;
                    }
                  }
                }
                #include <alphatest_fragment>`);
          clone.userData.uCraterCutawayEnabledUniform = shader.uniforms.uCraterCutawayEnabled;
          this.cutawayUniforms.push(shader.uniforms.uCraterCutawayEnabled);
        };
        this.kilnCutawayClones.set(material, clone);
      }
      mesh.material = clone;
      return false;
    }
    if (!isCitadelWall) {
      mesh.material = material;
      return false;
    }
    let clone = this.wallClones.get(material);
    if (!clone) {
      clone = material.clone();
      clone.name = `${material.name}_cutaway`;
      clone.transparent = true;
      clone.userData = { ...material.userData, isWallsMaterialClone: true };
      clone.onBeforeCompile = material.onBeforeCompile;
      this.clonedMaterials.add(clone);
      this.wallClones.set(material, clone);
    }
    mesh.material = clone;
    return true;
  }

  wrapSwampSkirtFade(mesh, material) {
    const prevCompile = material.onBeforeCompile;
    const clone = material.clone();
    clone.name = `${material.name}_SwampSkirt`;
    clone.transparent = true;
    clone.depthWrite = true;
    clone.userData = { ...material.userData, isSwampSkirtClone: true };
    this.clonedMaterials.add(clone);
    clone.onBeforeCompile = (shader, renderer) => {
      prevCompile?.call(clone, shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace('#include <alphatest_fragment>', `
        float swampFadeX = 1.0 - smoothstep( 172.0, 224.0, abs( vWorldPositionRock.x ) );
        float swampFadeFront = smoothstep( 1250.0, 1315.0, vWorldPositionRock.z );
        float swampFadeBack = 1.0 - smoothstep( 1860.0, 1920.0, vWorldPositionRock.z );
        float swampMask = swampFadeX * swampFadeFront * swampFadeBack;
        if ( swampMask < 0.03 ) discard;
        diffuseColor.a *= swampMask;
        #include <alphatest_fragment>`);
    };
    mesh.material = clone;
  }

  async applyToScene(scene, { biomeType = '', craterCenter = null, wallsVisibleFn = () => true, onProgress = null, onBatchApplied = null } = {}) {
    const groups = new Map();
    const fogNodes = [];
    const wallMeshes = [];
    let totalMeshes = 0;

    scene.traverse((node) => {
      if (!(node instanceof Mesh) || !node.material || Array.isArray(node.material)) return;
      const mat = node.material;
      const shaderType = mat.userData?.shaderType || '';
      const hasUv1 = Boolean(node.geometry?.hasAttribute('uv1'));
      const key = `${shaderType}::${mat.name}::${hasUv1 ? '1' : '0'}`;
      if (!groups.has(key)) groups.set(key, { shaderType, name: mat.name, secondUv: hasUv1, meshes: [] });
      groups.get(key).meshes.push(node);
      totalMeshes += 1;
    });

    const depthHiddenMeshes = [];
    let doneMeshes = 0;
    onProgress?.(0, totalMeshes);

    // Kick off all texture/material builds concurrently over HTTP/2, then apply in 35ms yielded batches for smooth INP.
    const prepared = [...groups.values()].map((group) => ({
      group,
      promise: this.getMaterial(group.shaderType, group.name, { secondUv: group.secondUv })
        .catch((err) => {
          console.warn(`[peak-shaders] skipped material "${group.name}":`, err?.message || err);
          return null;
        }),
    }));

    let deadline = performance.now() + 35;
    for (const item of prepared) {
      const { group, promise } = item;
      const built = await promise;
      if (built) {
        for (const mesh of group.meshes) {
          const origMat = mesh.material;
          if (biomeType === 'Swamp' && mesh.name === 'Heightmap Mesh' && built.userData?.shaderType === 'rock') {
            this.wrapSwampSkirtFade(mesh, built);
          } else if (this.wrapCraterCutaway(mesh, built, craterCenter, wallsVisibleFn, biomeType)) {
            wallMeshes.push(mesh);
          }
          if (built.userData?.shaderType === 'water' || built.userData?.shaderType === 'lava') {
            depthHiddenMeshes.push(mesh);
          }
          if (built.userData?.shaderType === 'fogsurface') {
            mesh.renderOrder = 1001;
            fogNodes.push(mesh);
          }
          if (origMat && origMat !== mesh.material) origMat.dispose?.();
        }
      }
      doneMeshes += group.meshes.length;
      onProgress?.(doneMeshes, totalMeshes);
      if (performance.now() >= deadline) {
        onBatchApplied?.();
        await yieldToMain();
        deadline = performance.now() + 35;
      }
    }
    return { fogNodes, wallMeshes, depthHiddenMeshes };
  }

  updateFrame(elapsedSeconds, { depthTexture = null, camera = null, width = 1, height = 1, lavaCenterXZ = null, lavaMaxRadius = null } = {}) {
    for (const uniforms of this.animatedUniforms) {
      if (uniforms.uTime) uniforms.uTime.value = elapsedSeconds;
      if (lavaCenterXZ && uniforms.uLavaCenterXZ) uniforms.uLavaCenterXZ.value.set(lavaCenterXZ[0], lavaCenterXZ[1]);
      if (lavaMaxRadius && uniforms.uLavaMaxRadius) uniforms.uLavaMaxRadius.value = lavaMaxRadius;
      if (lavaCenterXZ && uniforms.uLiteLavaCenter) uniforms.uLiteLavaCenter.value.set(lavaCenterXZ[0], lavaCenterXZ[1]);
      if (lavaMaxRadius && uniforms.uLiteLavaRadius) uniforms.uLiteLavaRadius.value = lavaMaxRadius;
      if (uniforms.tDepth) {
        uniforms.tDepth.value = depthTexture ?? getWhiteTexture();
        if (uniforms.uHasDepth) uniforms.uHasDepth.value = depthTexture ? 1 : 0;
      }
      if (camera) {
        if (uniforms.uCameraNear) uniforms.uCameraNear.value = camera.near;
        if (uniforms.uCameraFar) uniforms.uCameraFar.value = camera.far;
      }
      if (uniforms.uResolution) uniforms.uResolution.value.set(width, height);
    }
  }

  setWallsVisible(visible, wallMeshes = []) {
    const nextVisible = Boolean(visible);
    for (const u of this.cutawayUniforms) u.value = nextVisible ? 0 : 1;
    for (const mesh of wallMeshes) {
      if (mesh.userData?.isOuterVolcanoWall) {
        mesh.visible = nextVisible;
        continue;
      }
      const m = mesh.material;
      if (!m || m.userData?.isKilnCutawayClone || m.userData?.uCraterCutawayEnabledUniform) continue;
      m.opacity = nextVisible ? 1 : WALLS_HIDDEN_OPACITY;
      m.depthWrite = nextVisible;
      m.needsUpdate = true;
    }
  }

  dispose() {
    for (const promise of this.materialCache.values()) {
      promise.then((mat) => {
        mat?.userData?.depthMaterial?.dispose?.();
        mat?.dispose?.();
      }).catch(() => {});
    }
    for (const promise of this.textureCache.values()) {
      promise.then((tex) => tex?.dispose?.()).catch(() => {});
    }
    this.materialCache.clear();
    this.textureCache.clear();
    for (const clone of this.clonedMaterials) clone.dispose?.();
    this.clonedMaterials.clear();
    this.animatedUniforms.length = 0;
    this.cutawayUniforms.length = 0;
  }
}
