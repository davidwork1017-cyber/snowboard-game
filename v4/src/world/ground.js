/* 地面渲染：四叉树连续 LOD（顶点渐变，无裂缝无跳变），高度取自与物理同一批数组；雪 / 冰 / 岩一体材质；全图太阳阴影贴图。 */
import * as THREE from 'three';
import { G, CAP, Pass, rt, lit, dfgFit } from '../render/common.js';
import { TERRAIN_PARS } from './terrain_glsl.js';
import { SNOW_PARS, SNOW_PARS2, SNOW_MAIN, SNOW_LIGHT_END } from './snow_glsl.js';
import { loadArray } from '../render/tex.js';
import { patchUniforms } from './patch.js';
import { NH, NM, FAR_N, DET_N, NC } from './terrain.js';
import { Bounds, select, NODES } from './cull.js';

const LAYERS = ['snow_powder', 'snow_drift', 'snow_ice', 'rock1_n', 'rock1_c', 'rock2_n', 'rock2_c', 'snow_sast', 'ice_crack', 'snow_near'];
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
/* 半管和网格差 7°，陡沿会切成一排锯齿：离沿口不到半格的顶点挪到沿口线上。只看等效格子大小，相邻两级 LOD 挪得一样，不会裂 */
vec2 lipSnap(vec2 w, float c){ if (uPi.y <= 0.) return vec2(0.); vec2 X = w - uPk.xy, n = vec2(-uPk.w, uPk.z); float s = dot(X, uPk.zw), t = dot(X, n), e = sign(t) * uPi.z - t; if (abs(e) > c * .5 || s < 4. || s > uPi.w + 20.) return vec2(0.); return n * e * smoothstep(4., 2.5, c); }
vec3 tVert(){ float cell = aNode.z / uM; vec2 g = position.xz; vec2 w = aNode.xy + g * cell; float D = length(vec3(w - uEye.xz, uEye.y)); float m = clamp((D - aNode.z * 3.82) / (aNode.z * .94), 0., 1.); g -= fract(g * .5) * 2. * m; w = aNode.xy + g * cell; w += lipSnap(w, cell * (1. + m)); vMorph = m; float det = 1. - smoothstep(500., 900., D); float h = terrainH(w, det); if (D < 60.) h += .25 * (defH(w + vec2(.05, .0)) + defH(w - vec2(.05, 0.)) + defH(w + vec2(0., .05)) + defH(w - vec2(0., .05))); return vec3(w.x, h, w.y); }
`;

export class Ground {
  constructor(renderer, T, q) { this.r = renderer; this.T = T; this.q = q; }
  async init(base, deform) {
    const T = this.T, r = this.r, fl = CAP.linear; this.fl = fl; const N = THREE.NearestFilter;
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
    const st = { type: fl && CAP.float ? THREE.FloatType : THREE.HalfFloatType, format: THREE.RGBAFormat }, sn = this.q.tsun; this.rS = rt(sn, sn, st); /* rg 近处 6 km、ba 全图 24 km，两张合一张 */
    const march = `uniform highp sampler2D tH, tF; uniform vec3 uS; uniform highp vec4 uPk, uPi; /* 这张图不知道地上挖了半管，管里从管外开始找挡光的山；管壁自己的影子由 pipeSun 和近处级联阴影给 */ float near(vec2 p){ vec2 X = p - uPk.xy; float s = dot(X, uPk.zw), t = abs(dot(X, vec2(-uPk.w, uPk.z))); return uPi.y <= 0. ? 0. : 26. * smoothstep(uPi.z + 6., uPi.z + 3., t) * smoothstep(-34., -22., s) * smoothstep(uPi.w + 60., uPi.w + 45., s); } float hAt(vec2 p){ vec2 a = p / 6144. + .5; vec2 q = abs(p); if (max(q.x, q.y) < 3050.) return texture2D(tH, a).r; return texture2D(tF, p / 24576. + .5).r; }
      vec2 sun(float uHalf, float uT0){ vec2 p = (vUv - .5) * 2. * uHalf; float se = max(uS.y, .01); vec2 d = normalize(uS.xz); float te = se / length(uS.xz); float t = uT0 + near(p), best = -1e4, bt = 0.; for (int i = 0; i < 84; i++) { float s = hAt(p + d * t) - t * te; if (s > best) { best = s; bt = t; } t *= 1.092; if (t > 9000. || t * te > 1900.) break; } return vec2(best, .35 + bt * .0062); }
      void main(){ gl_FragColor = vec4(sun(3072., 5.), sun(12288., 26.)); }`;
    const pu = patchUniforms(T.patch, THREE.Vector4); this.su = { tH: { value: this.tH }, tF: { value: this.tF }, uS: G.uSunDir, uPk: pu.uPk, uPi: pu.uPi }; this.pS = new Pass(march, this.su); G.uTSun.value = this.rS.texture;
    /* 网格 */
    const M = (this.M = this.q.grid), geo = new THREE.InstancedBufferGeometry(), pos = new Float32Array((M + 1) * (M + 1) * 3), idx = []; for (let j = 0; j <= M; j++) for (let i = 0; i <= M; i++) { pos.set([i, 0, j], (j * (M + 1) + i) * 3); if (i < M && j < M) { const a = j * (M + 1) + i, b = a + 1, c = a + M + 1, d = c + 1; if ((i + j) & 1) idx.push(a, c, b, b, c, d); else idx.push(a, c, d, a, d, b); } }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); geo.setIndex(idx); this.nodes = new THREE.InstancedBufferAttribute(new Float32Array(4 * NODES), 4); this.nodes.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('aNode', this.nodes); this.geo = geo;
    const U = (this.U = { uSpr: G.uSpr, uNight: G.uNight, uLamp: G.uLamp, tH: { value: this.tH }, tF: { value: this.tF }, tD: { value: this.tD }, ...patchUniforms(T.patch, THREE.Vector4), tM: { value: this.tM }, tN: { value: this.rN.texture }, tNF: { value: this.rNF.texture }, tX: { value: this.tX }, tGr: { value: gr.tex }, uGr: { value: gr.rect }, uGrHalf: { value: gr.half }, uPad: { value: gr.pad }, uScour: { value: 0 }, uLake: { value: ((l) => l ? new THREE.Vector4((l.x0 + l.x1) / 2, l.level, (l.z0 + l.z1) / 2, 1) : new THREE.Vector4())(this.T.meta.lakes[0]) }, uEye: { value: new THREE.Vector3() }, uM: { value: M }, uFresh: { value: .3 }, uTreeFar: { value: this.q.treeFar }, uQual: { value: 1 }, uGlint: { value: 1 }, ...deform.u });
    const mat = (this.mat = new THREE.MeshStandardMaterial({ roughness: .7, metalness: 0 }));
    lit(mat, { key: 'ground', uniforms: U, vpars: VPARS, vbegin: DEPTH_MOVE, fpars: '' + TERRAIN_PARS + SNOW_PARS, fpars2: SNOW_PARS2, sun: 'gSun *= pipeSun( vWp );', f: {
      map_fragment: SNOW_MAIN, roughnessmap_fragment: 'float roughnessFactor = rg;', normal_fragment_maps: 'normal = normalize( ( viewMatrix * vec4( Nw, 0. ) ).xyz );',
      lights_fragment_end: THREE.ShaderChunk.lights_fragment_end + SNOW_LIGHT_END,
    }, after: dfgFit });
    const depth = new THREE.MeshDepthMaterial(); depth.onBeforeCompile = (s) => { Object.assign(s.uniforms, U); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + VPARS).replace('#include <begin_vertex>', DEPTH_MOVE); }; depth.customProgramCacheKey = () => 'groundDepth';
    const mesh = (this.mesh = new THREE.Mesh(geo, mat)); mesh.name = 'ground'; mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = this.q.terrainShadow; mesh.customDepthMaterial = depth; mesh.layers.enable(1); mesh.onBeforeShadow = () => { geo.instanceCount = this.nearN; }; mesh.onAfterShadow = () => { geo.instanceCount = this.count; };
    this.bounds = new Bounds(T); // 真实的包围高度，做剔除
    this.up = []; this.stale = false; T.onChunk((i, j) => this._chunk(i, j)); this.frus = new THREE.Frustum(); this.pm = new THREE.Matrix4(); this.sunKey = ''; return this;
  }
  /* 块到了先排队，每帧最多传两块（约 1.8 MB，两三毫秒），高度、遮罩、坡度同一帧换好；整张重传 38 MB 会卡三十多毫秒 */
  _chunk(i, j) { this.up.push([i, j]); this.bounds.chunk(i, j); }
  _send(list) { this._span(`terrain upload x${list.length}`, () => this._sendNow(list)); }
  _sendNow(list) {
    const r = this.r, T = this.T, n = NH / NC, m = NM / NC, a = this.box ||= new THREE.Box3(), b = this.box2 ||= new THREE.Box2(), p = this.at ||= new THREE.Vector3(), N = this.rN;
    /* 只当数据源用的壳：和正式贴图共用数组，自己从不上显卡 */ this.sH ||= new THREE.DataTexture(T.H, NH, NH, THREE.RedFormat, THREE.FloatType); this.sM ||= new THREE.Data3DTexture(this.mData, NM, NM, 2);
    list.forEach(([i, j], k) => { const last = k === list.length - 1; b.min.set(i * n, j * n); b.max.set((i + 1) * n, (j + 1) * n); r.copyTextureToTexture(this.sH, this.tH, b, p.set(i * n, j * n, 0));
      for (let l = 0; l < 2; l++) for (let y = j * m; y < (j + 1) * m; y++) { const s = (y * NM + i * m) * 4; this.mData.set(T.M[l].subarray(s, s + m * 4), l * NM * NM * 4 + s); } a.min.set(i * m, j * m, 0); a.max.set((i + 1) * m, (j + 1) * m, 2); this.tM.mipmapsAutoUpdate = last; r.copyTextureToTexture(this.sM, this.tM, a, p.set(i * m, j * m, 0));
      /* 坡度取 3×3，往外多算一格 */ const x = Math.max(0, i * n - 1), z = Math.max(0, j * n - 1); N.scissorTest = true; N.scissor.set(x, z, Math.min(NH, (i + 1) * n + 1) - x, Math.min(NH, (j + 1) * n + 1) - z); N.texture.generateMipmaps = last; this._span('slope redraw', () => this.pN.render(r, N)); });
    this.tM.mipmapsAutoUpdate = N.texture.generateMipmaps = true; N.scissorTest = false;
  }
  /* all：遮罩盖着换地方时一次传完。山影和天光每 0.4 秒至多重算一次，返回真表示该重算了 */
  flush(now, all) { const q = this.up; if (q.length) { this._send(q.splice(0, all ? q.length : 2)); this.stale = true; } if (!this.stale || (!all && q.length && now - (this.lastUp ?? -1) < 0.4)) return false; this.lastUp = now; this.stale = false; if (!q.length) this.bounds.settle(); this.sunKey = ''; return true; }
  shadowPass(force) { const s = G.uSunDir.value, k = [s.x, s.y, s.z].map((v) => v.toFixed(3)).join(); if (k === this.sunKey && !force) return; this.sunKey = k; this._span('sun shadow', () => this.pS.render(this.r, this.rS)); }
  /* debug=1 或 manual=1 时在性能录制的「时间」一栏标出这一段（只含主线程提交，显卡上的部分看同一帧的 GPU 栏）；平常不打 */
  _span(name, f) { if (!this.marks) { f(); return; } const t = performance.now(); f(); performance.measure(name, { start: t }); }
  update(cam, eye) {
    const agl = Math.max(0, eye.y - this.T.height(eye.x, eye.z)); this.U.uEye.value.set(eye.x, agl, eye.z); this.pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); this.frus.setFromProjectionMatrix(this.pm);
    const o = select(this.bounds, this.frus.planes, eye, agl, this.nodes.array); this.nodes.needsUpdate = true; this.nearN = o.near; this.count = this.geo.instanceCount = o.n;
  }
}
