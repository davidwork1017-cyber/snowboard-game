/* 雪面变形与痕迹：四级跟着玩家滚动的环形贴图（20 m / 2 cm、102 m / 10 cm、819 m / 0.4 m、3277 m / 1.6 m）。
   近两级是真实几何（顶点位移 + 逐像素梯度），远两级只参与着色，用来看见滑过的整条线。
   所有痕迹都存一份矢量记录，窗口滚动露出新边时从记录重画，所以走远再回来痕迹还在；新雪按累计降雪量把旧痕迹慢慢填平。
   别人的滑痕、动物脚印、树坑（oldtracks.js）是同样格式的记录。

   接口：
     deform.stamp({ x0,z0,x1,z1, half 半宽, depth 沟深, rim 雪沿平均高, side -1..1 雪沿偏向(行进方向右为正),
                    tilt -1..1 刃侧更深(右为正), pow 0..1 松雪程度, id 同一条线的编号 })   相邻两次首尾相接时自动连成一条带
     deform.pit(x, z, r, depth, rim)   一个坑（落地、摔倒、雪块砸的坑）
     deform.update(x, z, dt, snowfall, scour)
     deform.reset()  传送时调用：只断开当前这条线，不清历史；deform.clear() 全清 */
import * as THREE from 'three';
import { ONCE, rtArray } from '../render/common.js';
export const REC = 20, HALF = 3072, CELL = 64;
const MAX = 2048, HIST = 24000;
export const cellKey = (x, z) => (Math.floor((x + HALF) / CELL) + 64) * 1024 + Math.floor((z + HALF) / CELL) + 64;

const VERT = /* glsl */`
attribute vec4 aP, aN, aC, aD, aE; varying vec2 vP; varying vec4 vC; varying vec3 vL; varying vec2 vK; uniform vec2 uO; uniform float uS, uMinW;
void main(){ float k = aE.w; vec4 c = mix(aC, aD, position.x); float rim = max(c.z, c.w);
  if (k > 1.5) { float w = max(aC.x * 1.6 + rim * 5. + .05, uMinW * 2.); vP = aP.xy + (vec2(position.x, position.y) * 2. - 1.) * w; vL = vec3(aP.xy, 0.); vC = aC; }
  else { float w = max(c.x * 1.35 + rim * 9. + .10, uMinW * 2.); vec2 p = mix(aP.xy, aP.zw, position.x), n = normalize(mix(aN.xy, aN.zw, position.x)); float v = (position.y * 2. - 1.) * w; vP = p + n * v; vL = vec3(v, mix(aE.x, aE.y, position.x), aE.z); vC = c; }
  vK = vec2(k, 0.); vec2 q = (vP - uO) / uS; gl_Position = vec4(q * 2. - 1., 0., 1.); }`;
const FRAG = /* glsl */`
precision highp int; uniform float uMinW; uniform vec2 uEnc; varying vec2 vP; varying vec4 vC; varying vec3 vL; varying vec2 vK;
uint hu(ivec2 p, int k){ uint h = uint(p.x) * 374761393u + uint(p.y) * 668265263u + uint(k) * 1274126177u; h = (h ^ (h >> 13)) * 1103515245u; h = (h ^ (h >> 16)) * 1597334677u; return h ^ (h >> 15); }
float h1(ivec2 p, int k){ return float(hu(p, k) >> 8) / 16777216.; }
float vn(vec2 p, int k){ vec2 i = floor(p), f = p - i; f = f * f * (3. - 2. * f); ivec2 q = ivec2(i); return mix(mix(h1(q, k), h1(q + ivec2(1, 0), k), f.x), mix(h1(q + ivec2(0, 1), k), h1(q + ivec2(1, 1), k), f.x), f.y); }
/* 雪块：格子大小 c，出现概率 p，返回高度 */
float lumps(vec2 P, float c, float p, int k){ vec2 q = P / c; ivec2 i0 = ivec2(floor(q)); float m = 0.; for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { ivec2 i1 = i0 + ivec2(i, j); float r = h1(i1, k); if (r > p) continue; vec2 o = vec2(h1(i1, k + 1), h1(i1, k + 2)); float R = .20 + .34 * h1(i1, k + 3) * h1(i1, k + 4); vec2 d = q - vec2(i1) - o; float a = h1(i1, k + 5) * 6.283; d = mat2(cos(a), sin(a), -sin(a), cos(a)) * d; d.x *= 1. + .8 * h1(i1, k + 6); float l = dot(d, d) / (R * R); if (l < 1.) m = max(m, sqrt(1. - l) * R * c * (.7 + .5 * h1(i1, k + 7))); } return m; }
void main(){
  float D = vC.y, tr = 0., up = 0.; float w1 = vn(vP * 1.15, 1), w2 = vn(vP * 4.1, 2), w3 = vn(vP * 12.5, 3), pw = min(vK.x, 1.);
  if (uMinW > .1) { /* 远处两级：只留平滑的凹槽，窄于一格的按覆盖率变浅 */
    float h = max(vC.x * 1.1, uMinW), a = vK.x > 1.5 ? length(vP - vL.xy) : abs(vL.x); float k = min(1., vC.x * 1.1 / h) * (1. - smoothstep(.55, 1., a / h)); gl_FragColor = vec4(D * k / uEnc.x, max(vC.z, vC.w) * k / uEnc.y, 0., 1.); return; }
  if (vK.x > 1.5) { /* 坑：不圆，边缘塌 */
    vec2 q = vP - vL.xy; float r = length(q) / vC.x; r += (w1 - .5) * .5 + (w2 - .5) * .35 + (w3 - .5) * .15; tr = D * (1. - smoothstep(.15, 1.05, r)) * (.8 + .4 * w2); up = vC.z * exp(-pow((r - 1.25) * 2.4, 2.)) * smoothstep(.9, 1.1, r) * (.2 + 1.6 * w2 * w2); if (vC.z > .012) up = max(up, lumps(vP, .13, .5 * exp(-max(r - 1., 0.) * 2.2), 40) * step(1., r)); }
  else {
    float v = vL.x, side = sign(v), rimH = v > 0. ? vC.w : vC.z; float h = vC.x * (1. + pw * (w1 - .5) * .30) + (w2 - .5) * (.012 + .055 * pw) + (w3 - .5) * (.012 + .02 * pw); h = max(h, .02); float a = abs(v), x = a / h, o = a - h;
    /* 沟：压实雪里是一侧深的浅 V，粉雪里是宽 U，边上一段段塌下来 */
    float bank = clamp(v / h * vL.z * .5 + .5, 0., 1.), vee = mix(1., .22 + .78 * bank * bank, (1. - pw) * abs(vL.z)); tr = D * vee * (1. - smoothstep(mix(.82, .52, pw), 1.06, x));
    float sl = smoothstep(.50, .72, vn(vP * 2.1 + 7., 9)) * pw; tr = max(tr, D * .42 * sl * (1. - smoothstep(.04, .15, o))); tr *= .86 + .28 * w2 * pw; tr -= pw * lumps(vP, .10, .16, 60) * smoothstep(1., .7, x) * .8; tr = max(tr, 0.);
    /* 沿：外侧抛得远、内侧薄；底下一道断断续续的低堆，上面是大小不一的雪块 */
    if (rimH > .0008 && o > -.03) { float W = .035 + rimH * 3.4; float gap = smoothstep(.22, .62, vn(vec2(vL.y * .9, side * 7.), 11) * .55 + w1 * .45); float ridge = rimH * 1.15 * exp(-pow(max(o - W * .30, 0.) / W, 1.3)) * smoothstep(-.02, .05 + .06 * pw, o) * (.15 + 1.15 * gap) * (.55 + .9 * w2 * w2 + .35 * (w3 - .5));
      float p = clamp(rimH * 14., 0., 1.) * exp(-max(o, 0.) / (W * 1.35)) * (.30 + .9 * gap); float ch = max(lumps(vP, .058, p * .60, 20) , max(lumps(vP, .115, p * .42 * smoothstep(.008, .03, rimH), 30), lumps(vP, .21, p * .26 * smoothstep(.025, .06, rimH), 50))); up = max(ridge, ch * step(0., o) + ridge * .4); }
  }
  if (tr < .0004 && up < .0004) discard; gl_FragColor = vec4(tr / uEnc.x, up / uEnc.y, 0., 1.); }`;

class Cells { // 按 64 m 格存记录
  constructor() { this.m = new Map(); }
  add(k, f, o = 0) { let c = this.m.get(k); if (!c) this.m.set(k, (c = { n: 0, a: new Float32Array(REC * 32) })); if (c.n * REC >= c.a.length) { const b = new Float32Array(c.a.length * 2); b.set(c.a); c.a = b; } c.a.set(o || f.length > REC ? f.subarray(o, o + REC) : f, c.n++ * REC); return c; }
}

export class Deform {
  constructor(renderer, res = 1024) {
    this.r = renderer; const far = res >= 1024 ? 2048 : 1024, k = far / 2048; this.L = [
      { S: 20.48, n: res, enc: [1, 1] }, { S: 102.4, n: res, enc: [1, 1] }, { S: 819.2 * k, n: far, enc: [.5, .25] }, { S: 3276.8 * k, n: far, enc: [.5, .25] }];
    /* 近两级、远两级各一张两层的数组贴图：材质里只占两个采样器 */ const P = [0, 2].map((i) => { const l = this.L[i]; return rtArray(l.n, l.n, 2, { format: THREE.RGFormat, type: i < 2 ? THREE.HalfFloatType : THREE.UnsignedByteType, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: false, minFilter: THREE.LinearFilter }); }); this.L.forEach((l, i) => { l.t = P[i >> 1]; l.z = i & 1; l.c = null; });
    this.u = { uDef: { value: new THREE.Vector4(1e9, 1e9, this.L[0].S, this.L[1].S) }, uDef2: { value: new THREE.Vector4(this.L[2].S, this.L[3].S, far, 0) } }; this.u.tDefA = { value: P[0].texture }; this.u.tDefB = { value: P[1].texture };
    const g = (this.g = new THREE.InstancedBufferGeometry()); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); this.buf = new Float32Array(MAX * REC); this.ib = new THREE.InstancedInterleavedBuffer(this.buf, REC); this.ib.setUsage(THREE.DynamicDrawUsage); ['aP', 'aN', 'aC', 'aD', 'aE'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.ib, 4, i * 4)));
    this.m = new THREE.ShaderMaterial({ side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: { uS: { value: 1 }, uO: { value: new THREE.Vector2() }, uMinW: { value: 0 }, uEnc: { value: new THREE.Vector2(1, 1) } }, vertexShader: VERT, fragmentShader: FRAG });
    this.mesh = new THREE.Mesh(g, this.m); this.mesh.frustumCulled = false; this.sc = new THREE.Scene(); this.sc.add(this.mesh); this.cam = new THREE.Camera();
    this.fm = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, uniforms: { k: { value: 1 } }, vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: 'uniform float k; void main(){ gl_FragColor = vec4(k); }' })); this.fm.frustumCulled = false; this.fs = new THREE.Scene(); this.fs.add(this.fm);
    ONCE.push({ scene: this.sc }, { scene: this.fs }); this.old = null; /* oldtracks.js 接进来 */ this.clear();
  }
  clear() { this.hist = new Float32Array(HIST * REC); this.birth = new Float32Array(HIST); this.hn = 0; this.hcell = new Map(); this.q = []; this.line = new Map(); this.acc = 0; this.fk = [0, 0, 0, 0]; this.dirtyAll = true; }
  reset() { this.line.clear(); }
  /* 加载时把「慢慢填平」那一遍在两种贴图的一个角上各画一次，系数 1，内容不变；不然要等下雪刮风才第一次用到 */
  warm() { const r = this.r, a = r.autoClear, t = r.getRenderTarget(); r.autoClear = false; this.fm.material.uniforms.k.value = 1; for (const T of new Set(this.L.map((l) => l.t))) { T.scissorTest = true; T.scissor.set(0, 0, 1, 1); r.setRenderTarget(T, 0); r.render(this.fs, this.cam); T.scissorTest = false; T.scissor.set(0, 0, T.width, T.height); } r.setRenderTarget(t); r.autoClear = a; }
  stamp(s) {
    if (this.q.length > 6000) return; const dx = s.x1 - s.x0, dz = s.z1 - s.z0, l = Math.hypot(dx, dz); if (l < 1e-4) return; const nx = -dz / l, nz = dx / l, id = s.id || 0, p = this.line.get(id), rim = s.rim || 0, sd = s.side || 0, pw = s.pow === undefined ? Math.min(1, s.depth / .10) : s.pow;
    /* 雪沿：偏向的一侧抛出 1.8 倍，另一侧只剩薄薄一层 */
    const rL = rim * Math.max(.15, 1 - sd * .9), rR = rim * Math.max(.15, 1 + sd * .9); const f = new Float32Array(REC); f[0] = s.x0; f[1] = s.z0; f[2] = s.x1; f[3] = s.z1; f[4] = f[6] = nx; f[5] = f[7] = nz; f[8] = f[12] = s.half; f[9] = f[13] = s.depth; f[10] = f[14] = rL; f[11] = f[15] = rR; f[16] = 0; f[17] = l; f[18] = s.tilt || 0; f[19] = Math.min(1, pw);
    if (p && Math.hypot(p[2] - s.x0, p[3] - s.z0) < .02) { let ax = p[6] + nx, az = p[7] + nz; const m = Math.hypot(ax, az); if (m > .5) { ax /= m; az /= m; p[6] = f[4] = ax; p[7] = f[5] = az; } f[8] = p[12]; f[9] = p[13]; f[10] = p[14]; f[11] = p[15]; f[16] = p[17]; f[17] = p[17] + l; }
    this.line.set(id, f); this.q.push(f);
  }
  lift(id = 0) { this.line.delete(id); }
  pit(x, z, r, depth, rim = 0) { const f = new Float32Array(REC); f[0] = f[2] = x; f[1] = f[3] = z; f[4] = f[6] = 1; f[8] = f[12] = r; f[9] = f[13] = depth; f[10] = f[11] = f[14] = f[15] = rim; f[19] = 2; this.q.push(f); }
  _keep(f) { const i = this.hn % HIST; if (this.hn >= HIST) { const o = cellKey(this.hist[i * REC], this.hist[i * REC + 1]), c = this.hcell.get(o); if (c) { const j = c.indexOf(i); if (j >= 0) c.splice(j, 1); } } this.hist.set(f, i * REC); this.birth[i] = this.acc; this.hn++; const k = cellKey(f[0], f[1]); let c = this.hcell.get(k); if (!c) this.hcell.set(k, (c = [])); c.push(i); }
  /* 把记录画进第 k 级的 [x0,x1)×[z0,z1)（绝对纹素坐标）；src 为空时画历史和旧痕迹，否则只画 src */
  _draw(k, X0, X1, Z0, Z1, src) {
    const l = this.L[k], tx = l.S / l.n, u = this.m.uniforms, far = k > 1, mg = 2.5 + (far ? tx * 3 : 0), ax = X0 * tx - mg, bx = X1 * tx + mg, az = Z0 * tx - mg, bz = Z1 * tx + mg; let n = 0; const B = this.buf; const rects = []; for (let i = Math.floor(X0 / l.n); i * l.n < X1; i++) for (let j = Math.floor(Z0 / l.n); j * l.n < Z1; j++) { const a = Math.max(X0, i * l.n), b = Math.min(X1, (i + 1) * l.n), c = Math.max(Z0, j * l.n), d = Math.min(Z1, (j + 1) * l.n); if (b > a && d > c) rects.push([i, j, a - i * l.n, c - j * l.n, b - a, d - c]); }
    u.uS.value = l.S; u.uMinW.value = far ? tx * .8 : 0; u.uEnc.value.set(l.enc[0], l.enc[1]); const T = l.t;
    const flush = () => { if (!n) return; this.ib.clearUpdateRanges(); this.ib.addUpdateRange(0, n * REC); this.ib.needsUpdate = true; this.g.instanceCount = n; T.scissorTest = true; for (const [i, j, a, c, w, h] of rects) { T.scissor.set(a, c, w, h); u.uO.value.set(i * l.S, j * l.S); this.r.setRenderTarget(T, l.z); this.r.render(this.sc, this.cam); } n = 0; };
    const put = (a, o, s, near) => { const x = a[o], z = a[o + 1]; if (x < ax || x > bx || z < az || z > bz || (far && near)) return; for (let i = 0; i < REC; i++) B[n * REC + i] = a[o + i]; if (s < .999) { const p = n * REC; B[p + 9] *= s; B[p + 13] *= s; B[p + 10] *= s; B[p + 11] *= s; B[p + 14] *= s; B[p + 15] *= s; } if (++n === MAX) flush(); };
    if (src) for (const f of src) put(f, 0, 1, false); else {
      const c = (v) => Math.floor((v + HALF) / CELL) + 64, old = this.old, os = Math.exp(-(this.acc + .15)); for (let i = c(ax); i <= c(bx); i++) for (let j = c(az); j <= c(bz); j++) { const key = i * 1024 + j, h = this.hcell.get(key); if (h) for (const q of h) { const s = Math.exp(this.birth[q] - this.acc); if (s > .03) put(this.hist, q * REC, s, false); } if (old && os > .05) { const a = old.lines.m.get(key); if (a) for (let q = 0; q < a.n; q++) put(a.a, q * REC, os, false); if (!far) { const b = old.near(i - 64, j - 64); if (b) for (let q = 0; q < b.n; q++) put(b.a, q * REC, b.a[q * REC + 19] > 1.5 ? 1 : os, true); } } }
    }
    flush(); T.scissorTest = false; T.scissor.set(0, 0, l.n, l.n);
  }
  update(x, z, dt, snowfall = 0, scour = 0) {
    const r = this.r, ac = r.autoClear, old = r.getRenderTarget(), cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(); r.autoClear = false; r.setClearColor(0, 0); const df = dt * (snowfall * .0045 + scour * .002); this.acc += df; if (this.old) { this.old.update(x, z); if (this.old.fresh) { this.old.fresh = false; this.L[2].c = this.L[3].c = null; this.L[1].c = null; } } if (this.dirtyAll) { for (const l of this.L) l.c = null; this.dirtyAll = false; }
    for (let k = 0; k < 4; k++) {
      const l = this.L[k], n = l.n, tx = l.S / n, q = k < 2 ? 8 : 16, cx = Math.round(x / tx / q) * q, cz = Math.round(z / tx / q) * q, T = l.t, c = l.c, h = n / 2;
      const fill = (X0, X1, Z0, Z1) => { T.scissorTest = true; for (let i = Math.floor(X0 / n); i * n < X1; i++) for (let j = Math.floor(Z0 / n); j * n < Z1; j++) { const a = Math.max(X0, i * n), b = Math.min(X1, (i + 1) * n), e = Math.max(Z0, j * n), d = Math.min(Z1, (j + 1) * n); T.scissor.set(a - i * n, e - j * n, b - a, d - e); r.setRenderTarget(T, l.z); r.clear(true, false, false); } T.scissorTest = false; this._draw(k, X0, X1, Z0, Z1); };
      if (!c || Math.abs(cx - c[0]) >= n || Math.abs(cz - c[1]) >= n) fill(cx - h, cx + h, cz - h, cz + h); else { const dx = cx - c[0], dz = cz - c[1]; if (dx) fill(dx > 0 ? c[0] + h : cx - h, dx > 0 ? cx + h : c[0] - h, cz - h, cz + h); if (dz) fill(cx - h, cx + h, dz > 0 ? c[1] + h : cz - h, dz > 0 ? cz + h : c[1] - h); } l.c = [cx, cz];
      this.fk[k] += df; if (this.fk[k] > (k < 2 ? .01 : .05)) { this.fm.material.uniforms.k.value = Math.exp(-this.fk[k]); r.setRenderTarget(T, l.z); r.render(this.fs, this.cam); this.fk[k] = 0; }
      if (this.q.length) this._draw(k, cx - h, cx + h, cz - h, cz + h, this.q);
    }
    for (const f of this.q) { const p = this.pend; if (p && f[19] < 1.5 && Math.hypot(p[2] - f[0], p[3] - f[1]) < .02 && Math.hypot(p[2] - p[0], p[3] - p[1]) < .28) { p[2] = f[2]; p[3] = f[3]; p[6] = f[6]; p[7] = f[7]; for (let i = 12; i < 16; i++) p[i] = f[i]; p[17] = f[17]; } else { if (p) this._keep(p); this.pend = f.slice(); } }
    this.q.length = 0; this.u.uDef.value.set(x, z, this.L[0].S, this.L[1].S); r.autoClear = ac; r.setClearColor(cc, ca); r.setRenderTarget(old);
  }
  dispose() { for (const l of this.L) l.t.dispose(); }
}
export { Cells };
