/* 地面渲染：四叉树连续 LOD（顶点渐变，无裂缝无跳变），高度取自与物理同一批数组；雪 / 冰 / 岩一体材质；全图太阳阴影贴图。 */
import * as THREE from 'three';
import { G, Pass, rt, lit, dfgFit } from '../render/common.js';
import { TERRAIN_PARS } from './terrain_glsl.js';
import { SNOW_PARS, SNOW_PARS2, SNOW_MAIN, SNOW_LIGHT_END } from './snow_glsl.js';
import { loadArray } from '../render/tex.js';
import { patchUniforms } from './patch.js';
import { NH, NM, FAR_N, DET_N, NC } from './terrain.js';
const S0 = 1.5, ROOT = 12288, K = 2.4;

const LAYERS = ['snow_powder', 'snow_wind', 'snow_ice', 'rock1_n', 'rock1_c', 'rock2_n', 'rock2_c', 'snow_sast', 'ice_crack'];
/* 压雪车方向场：每条雪道一个通道，存到中线的有符号横向距离（米）；端头顺直延长。各道互不插值，交汇处才不会拧成漩涡 */
function groomField(T) {
  const m = T.meta, L = m.pistes.slice(0, 3).map((p) => { const l = p.line, n = l.length, e = (a, b) => { const d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; return [a[0] + (a[0] - b[0]) / d * 90, a[1] + (a[1] - b[1]) / d * 90]; }; return [e(l[0], l[2]), ...l, e(l[n - 1], l[n - 3])]; }), xs = L.flat().map((q) => q[0]), zs = L.flat().map((q) => q[1]), x0 = Math.min(...xs), z0 = Math.min(...zs), w = Math.ceil((Math.max(...xs) - x0) / 4), h = Math.ceil((Math.max(...zs) - z0) / 4), d = new Float32Array(w * h * 4).fill(999), R = 64;
  L.forEach((l, c) => { const B = new Float32Array(w * h).fill(1e9); for (let k = 1; k < l.length; k++) { const a = l[k - 1], b = l[k], ex = b[0] - a[0], ez = b[1] - a[1], q = Math.hypot(ex, ez) || 1, i0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - R - x0) / 4)), i1 = Math.min(w - 1, Math.ceil((Math.max(a[0], b[0]) + R - x0) / 4)), j0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - R - z0) / 4)), j1 = Math.min(h - 1, Math.ceil((Math.max(a[1], b[1]) + R - z0) / 4));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = x0 + (i + .5) * 4, z = z0 + (j + .5) * 4, t = Math.min(1, Math.max(0, ((x - a[0]) * ex + (z - a[1]) * ez) / (q * q))), dx = x - a[0] - ex * t, dz = z - a[1] - ez * t, r = Math.hypot(dx, dz), p = j * w + i; if (r < B[p]) { B[p] = r; d[p * 4 + c] = Math.sign(-dx * ez + dz * ex || 1) * r; } } } });
  const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; const a = m.pistes[0].line, e = a[a.length - 1], b = a[a.length - 6], l = Math.hypot(e[0] - b[0], e[1] - b[1]);
  return { tex: t, rect: new THREE.Vector4(x0, z0, w * 4, h * 4), half: new THREE.Vector3(...m.pistes.slice(0, 3).map((p) => p.half)), pad: new THREE.Vector4(m.lift.base[0], m.lift.base[1], -(e[1] - b[1]) / l, (e[0] - b[0]) / l) };
}

const DEPTH_MOVE = 'vec3 transformed = tVert();';
const VPARS = TERRAIN_PARS + /* glsl */`
attribute vec4 aNode; uniform vec3 uEye; uniform float uM; varying float vMorph;
vec3 tVert(){ float cell = aNode.z / uM; vec2 g = position.xz; vec2 w = aNode.xy + g * cell; float D = length(vec3(w - uEye.xz, uEye.y)); float m = clamp((D - aNode.z * 3.82) / (aNode.z * .94), 0., 1.); g -= fract(g * .5) * 2. * m; w = aNode.xy + g * cell; vMorph = m; float det = 1. - smoothstep(500., 900., D); float h = terrainH(w, det); if (D < 60.) h += .25 * (defH(w + vec2(.05, .0)) + defH(w - vec2(.05, 0.)) + defH(w + vec2(0., .05)) + defH(w - vec2(0., .05))); return vec3(w.x, h, w.y); }
`;

export class Ground {
  constructor(renderer, T, q) { this.r = renderer; this.T = T; this.q = q; }
  async init(base, deform) {
    const T = this.T, r = this.r, fl = !!r.extensions.get('OES_texture_float_linear'); r.extensions.get('EXT_color_buffer_float'); this.fl = fl; const N = THREE.NearestFilter;
    const ft = (d, n, f = N) => { const t = new THREE.DataTexture(d, n, n, THREE.RedFormat, THREE.FloatType); t.minFilter = t.magFilter = f; t.unpackAlignment = 4; t.needsUpdate = true; return t; };
    this.tH = ft(T.H, NH, fl ? THREE.LinearFilter : N); this.tF = ft(T.F, FAR_N, fl ? THREE.LinearFilter : N);
    const hd = new Uint16Array(T.D.length), H = THREE.DataUtils.toHalfFloat; for (let i = 0; i < hd.length; i++) hd[i] = H(T.D[i]); this.tD = new THREE.DataTexture(hd, DET_N, DET_N, THREE.RGBAFormat, THREE.HalfFloatType); Object.assign(this.tD, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, needsUpdate: true });
    this.mData = new Uint8Array(NM * NM * 8); this.mData.set(T.M[0], 0); this.mData.set(T.M[1], NM * NM * 4); this.tM = new THREE.DataArrayTexture(this.mData, NM, NM, 2); Object.assign(this.tM, { minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 4, needsUpdate: true });
    const fr = new Uint8Array(1024 * 1024 * 2); for (let i = 0; i < 1048576; i++) { fr[i * 2] = T.farRock[i]; fr[i * 2 + 1] = T.farForest[i]; } const tFR = new THREE.DataTexture(fr, 1024, 1024, THREE.RGFormat); Object.assign(tFR, { minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, unpackAlignment: 2, needsUpdate: true });
    this.tX = await loadArray(r, LAYERS.map((n) => new URL('tex/' + n + '.ktx2', base)), { aniso: 8, max: this.q.micro }); const gr = groomField(T);
    // 梯度贴图：GPU 按 B 样条导数算
    const grad = (n, cell, more) => `uniform highp sampler2D s;${more ? ' uniform highp sampler2D tFR;' : ''} void main(){ ivec2 p = ivec2(gl_FragCoord.xy); float v[9]; for (int j = 0; j < 3; j++) for (int i = 0; i < 3; i++) v[j * 3 + i] = texelFetch(s, clamp(p + ivec2(i - 1, j - 1), ivec2(0), ivec2(${n - 1})), 0).r; float gx = ((v[2] - v[0]) + 4. * (v[5] - v[3]) + (v[8] - v[6])) / 12.; float gz = ((v[6] - v[0]) + 4. * (v[7] - v[1]) + (v[8] - v[2])) / 12.; gl_FragColor = vec4(vec2(gx, gz) / float(${cell}), ${more ? 'textureLod(tFR, vUv, 0.).rg' : '0., 1.'}); }`;
    const gt = { format: THREE.RGFormat, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: this.q.aniso }; this.rN = rt(NH, NH, gt); this.rNF = rt(FAR_N, FAR_N, { ...gt, format: THREE.RGBAFormat }); /* 远景：rg 坡度、ba 岩石和树林 */ this.pN = new Pass(grad(NH, 2), { s: { value: this.tH } }); new Pass(grad(FAR_N, 12, true), { s: { value: this.tF }, tFR: { value: tFR } }).render(r, this.rNF); tFR.dispose(); this.pN.render(r, this.rN);
    // 太阳阴影：逐步放大步长沿太阳方向走，存影子顶面高度 + 半影
    const st = { type: fl ? THREE.FloatType : THREE.HalfFloatType, format: THREE.RGBAFormat }, sn = this.q.tsun; this.rS = rt(sn, sn, st); /* rg 近处 6 km、ba 全图 24 km，两张合一张 */
    const march = `uniform highp sampler2D tH, tF; uniform vec3 uS; float hAt(vec2 p){ vec2 a = p / 6144. + .5; vec2 q = abs(p); if (max(q.x, q.y) < 3050.) return texture2D(tH, a).r; return texture2D(tF, p / 24576. + .5).r; }
      vec2 sun(float uHalf, float uT0){ vec2 p = (vUv - .5) * 2. * uHalf; float se = max(uS.y, .01); vec2 d = normalize(uS.xz); float te = se / length(uS.xz); float t = uT0, best = -1e4, bt = 0.; for (int i = 0; i < 84; i++) { float s = hAt(p + d * t) - t * te; if (s > best) { best = s; bt = t; } t *= 1.092; if (t > 9000. || t * te > 1900.) break; } return vec2(best, .35 + bt * .0062); }
      void main(){ gl_FragColor = vec4(sun(3072., 5.), sun(12288., 26.)); }`;
    this.su = { tH: { value: this.tH }, tF: { value: this.tF }, uS: G.uSunDir }; this.pS = new Pass(march, this.su); G.uTSun.value = this.rS.texture;
    /* 网格 */
    const M = (this.M = this.q.grid), geo = new THREE.InstancedBufferGeometry(), pos = new Float32Array((M + 1) * (M + 1) * 3), idx = []; for (let j = 0; j <= M; j++) for (let i = 0; i <= M; i++) { pos.set([i, 0, j], (j * (M + 1) + i) * 3); if (i < M && j < M) { const a = j * (M + 1) + i, b = a + 1, c = a + M + 1, d = c + 1; if ((i + j) & 1) idx.push(a, c, b, b, c, d); else idx.push(a, c, d, a, d, b); } }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); geo.setIndex(idx); this.nodes = new THREE.InstancedBufferAttribute(new Float32Array(4 * 2048), 4); this.nodes.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('aNode', this.nodes); this.geo = geo;
    const U = (this.U = { uSpr: G.uSpr, uNight: G.uNight, uLamp: G.uLamp, tH: { value: this.tH }, tF: { value: this.tF }, tD: { value: this.tD }, ...patchUniforms(T.patch, THREE.Vector4), tM: { value: this.tM }, tN: { value: this.rN.texture }, tNF: { value: this.rNF.texture }, tX: { value: this.tX }, tGr: { value: gr.tex }, uGr: { value: gr.rect }, uGrHalf: { value: gr.half }, uPad: { value: gr.pad }, uScour: { value: 0 }, uLake: { value: ((l) => l ? new THREE.Vector4((l.x0 + l.x1) / 2, l.level, (l.z0 + l.z1) / 2, 1) : new THREE.Vector4())(this.T.meta.lakes[0]) }, uEye: { value: new THREE.Vector3() }, uM: { value: M }, uFresh: { value: .3 }, uTreeFar: { value: this.q.treeFar }, uQual: { value: 1 }, uGlint: { value: 1 }, ...deform.u });
    const mat = (this.mat = new THREE.MeshStandardMaterial({ roughness: .7, metalness: 0 }));
    lit(mat, { key: 'ground', uniforms: U, vpars: VPARS, vbegin: DEPTH_MOVE, fpars: '' + TERRAIN_PARS + SNOW_PARS, fpars2: SNOW_PARS2, f: {
      map_fragment: SNOW_MAIN, roughnessmap_fragment: 'float roughnessFactor = rg;', normal_fragment_maps: 'normal = normalize( ( viewMatrix * vec4( Nw, 0. ) ).xyz );',
      lights_fragment_end: THREE.ShaderChunk.lights_fragment_end + SNOW_LIGHT_END,
    }, after: dfgFit });
    const depth = new THREE.MeshDepthMaterial(); depth.onBeforeCompile = (s) => { Object.assign(s.uniforms, U); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + VPARS).replace('#include <begin_vertex>', DEPTH_MOVE); }; depth.customProgramCacheKey = () => 'groundDepth';
    const mesh = (this.mesh = new THREE.Mesh(geo, mat)); mesh.name = 'ground'; mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = this.q.terrainShadow; mesh.customDepthMaterial = depth; mesh.layers.enable(1); mesh.onBeforeShadow = () => { geo.instanceCount = this.nearN; }; mesh.onAfterShadow = () => { geo.instanceCount = this.count; };
    // 粗包围高度，做剔除
    const mn = (this.mm = { n: 128, a: new Float32Array(128 * 128), b: new Float32Array(128 * 128) }); for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) { let a = 1e9, b = -1e9; for (let y = 0; y <= 16; y += 2) for (let x = 0; x <= 16; x += 2) { const v = T.F[Math.min(FAR_N - 1, j * 16 + y) * FAR_N + Math.min(FAR_N - 1, i * 16 + x)]; if (v < a) a = v; if (v > b) b = v; } mn.a[j * 128 + i] = a - 60; mn.b[j * 128 + i] = b + 60; }
    this.dirty = false; T.onChunk((i, j) => this._chunk(i, j)); this.box = new THREE.Box3(); this.frus = new THREE.Frustum(); this.pm = new THREE.Matrix4(); this.sunKey = ''; return this;
  }
  /* 块到了：整张贴图延后一帧合并上传（64 块最多传 64 次，加载期内每 0.4 秒至多一次） */
  _chunk() { this.dirty = true; }
  flush(now) { if (!this.dirty || (now - (this.lastUp || -1) < 0.4 && this.T.loaded < NC * NC)) return false; this.dirty = false; this.lastUp = now; this.mData.set(this.T.M[0], 0); this.mData.set(this.T.M[1], NM * NM * 4); this.tH.needsUpdate = true; this.tM.needsUpdate = true; this.pN.render(this.r, this.rN); this.sunKey = ''; return true; }
  shadowPass(force) { const s = G.uSunDir.value, k = [s.x, s.y, s.z].map((v) => v.toFixed(3)).join(); if (k === this.sunKey && !force) return; this.sunKey = k; this.pS.render(this.r, this.rS); }
  update(cam, eye) {
    const A = this.nodes.array, T = this.T; let n = 0; const agl = Math.max(0, eye.y - T.height(eye.x, eye.z)); this.U.uEye.value.set(eye.x, agl, eye.z); this.pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); this.frus.setFromProjectionMatrix(this.pm); const far = [], near = [], mm = this.mm, box = this.box;
    const rec = (x, z, s) => {
      const dx = Math.max(0, x - eye.x, eye.x - x - s), dz = Math.max(0, z - eye.z, eye.z - z - s), d = Math.hypot(dx, dz, agl);
      let lo = 1e9, hi = -1e9; const a = Math.floor((x + ROOT) / 192), b = Math.floor((z + ROOT) / 192), c = Math.max(1, Math.round(s / 192)); if (c <= 32) { for (let j = b; j < b + c; j += Math.max(1, c >> 3)) for (let i = a; i < a + c; i += Math.max(1, c >> 3)) { const k = Math.min(127, j) * 128 + Math.min(127, i); if (mm.a[k] < lo) lo = mm.a[k]; if (mm.b[k] > hi) hi = mm.b[k]; } if (c > 8) { lo -= 300; hi += 300; } } else { lo = -900; hi = 2600; }
      box.min.set(x, lo, z); box.max.set(x + s, hi, z + s); const vis = this.frus.intersectsBox(box), nr = d < 17; if (!vis && !nr) return;
      if (s > S0 * 1.01 && d < K * s) { const h = s / 2; rec(x, z, h); rec(x + h, z, h); rec(x, z + h, h); rec(x + h, z + h, h); return; } (nr ? near : far).push(x, z, s, 0);
    };
    for (const i of [-1, 0]) for (const j of [-1, 0]) rec(i * ROOT, j * ROOT, ROOT);
    const all = near.concat(far); n = Math.min(2048, all.length / 4); A.set(n * 4 < all.length ? all.slice(0, n * 4) : all); this.nodes.needsUpdate = true; this.nearN = Math.min(n, near.length / 4); this.count = this.geo.instanceCount = n;
  }
}
