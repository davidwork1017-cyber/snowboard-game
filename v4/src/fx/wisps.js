/* 雪幕：板刃、板头板尾、落地圈甩出来的雪，由几千个小雪缕叠成。每个雪缕是一小片朝镜头的软絮，顺着飞行方向拉长，边飞边胀边变稀，
   稀的地方散成一粒一粒。位置是「阻力 + 重力 + 风」的解析解，发射时写一次，之后全在顶点着色器里算，不占 CPU，也不用排序（颜色接近，前后次序看不出）。
   调用的人只管「从哪条线上甩、往外多快、往上多快」：
   const l = w.open(道); w.push(l, 列) 每帧一次; w.close(l); w.ring(道, 列数组) 一次放一圈; w.update(t)
   列：{ x,y,z 出发点, t, vx,vy,vz 带走的速度, ox,oy,oz 向外的速度, up 向上的速度, life, d 浓度 0..1, ice, g,gx,gz 地面相对高和坡；可选 pf 1 雪团 2 雪尘、tb 乱流 0.5、wd 出发处的宽 0.10、sz 缕的大小 1、q 缕数倍率 1 } */
import * as THREE from 'three';
import { COMMON_GLSL } from '../render/common.js';
import { BASE, PREMUL, SUNV, CLEAR, FLY, VIEW, TINT, GRAIN, upload } from './glsl.js';
const N = { low: 420, mid: 1100, high: 2600, ultra: 3600 }, RATE = { low: 0.3, mid: 0.55, high: 1, ultra: 1.35 };
/* 炸开的一圈（起跳、落地）数量少的档位：[每列几片, 放大, 拖丝的比例]。片数少还画小圆团，就成了一颗颗棉球 */
const RING = { low: [0.5, 1.22, 0.5], mid: [0.72, 1.12, 0.3], high: [1, 1, 0], ultra: [1.35, 1, 0] };
/* 一股一股：沿出发线缓慢起伏的甩出力度 */
const jet = (x) => Math.sin(x * 2.3) * 0.30 + Math.sin(x * 5.9 + 1.7) * 0.32 + Math.sin(x * 14.3 + 0.6) * 0.24 + Math.sin(x * 33) * 0.14;
export class Wisps {
  constructor(q) {
    const n = (this.n = N[q.id] || N.high); this.rate = RATE[q.id] || 1; this.rg = RING[q.id] || RING.high; this.k = 1; this.i = this.i0 = 0; this.end = -1; this.t = 0; this.s = 91; this.L = [0, 1, 2, 3].map(() => ({ open: false, p: null, len: 0, acc: 0, seed: 0 }));
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); const at = (k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); return a; }; this.A = at('aA'); this.B = at('aB'); this.C = at('aC'); this.D = at('aD'); this.A.array.fill(-1e6); g.instanceCount = n;
    this.u = { ...BASE, ...VIEW, uT: { value: 0 } };
    const m = new THREE.ShaderMaterial({ uniforms: this.u, ...PREMUL,
      vertexShader: SUNV + 'uniform highp vec3 uCam; uniform vec2 uWind; uniform highp float uT; uniform vec3 uVel, uSunDir;\n' + CLEAR + FLY + /* glsl */`attribute vec4 aA, aB, aC, aD; /* aA 起点,出生 aB 初速,起始大小 aC 地面相对高,坡xz,寿命 aD 浓度,种子,甩起的高低 0..1,冰 */ varying vec2 vQ; varying vec4 vA, vB; varying vec3 vW, vR, vU;
        void main(){ gl_Position = vec4(2., 2., 2., 1.); float t = uT - aA.w, kd = floor(aC.w / 10.), lf = aC.w - kd * 10., puf = step(abs(kd - 1.), .5), dus = step(1.5, kd); /* 寿命 +10 = 炸开的一团（落地）：几乎不拉长，按甩出的方向分向光背光；+20 = 雪尘（起跳、第一人称落地）：单片半透明，全是细粒 */ if (t < 0. || t > lf) return; float e = t / lf, k = mix(2.0, 3.0, fract(aD.y * 7.7)) * mix(1., .5, aD.w); vec3 vt = flyVt(uWind * .75, k * mix(1.7, 2.6, e)); vec3 p = flyPos(aA.xyz, aB.xyz, vt, k, t), vel = vt + (aB.xyz - vt) * exp(-k * t);
          /* 胀大：甩得越快散得越开 */ float sp0 = length(aB.xyz), sz = aB.w * (1. + (2.6 + .32 * sp0) * (1. - exp(-t * 2.1)) * mix(1., .55, aD.w)); float gy = aA.y + aC.x + dot(aC.yz, p.xz - aA.xz); if (p.y < gy) { p.y = gy; vel.y = 0.; }
          vec3 v = p - uCam; float d = length(v); v /= max(d, 1e-3); vec3 rv = vel - uVel * mix(.45, .75, uWay.w), a = rv - v * dot(rv, v); float s = length(a); vec3 up = vec3(0., 1., 0.), ax = s > .05 ? a / s : normalize(up - v * v.y), bx = normalize(cross(ax, v)); float st = 1. + min(1.5, s * .25) * exp(-t * 1.6) * mix(1., .5, puf); vQ = position.xy * .84 /* 絮的边缘在半径 0.84 以外已经看不见，不画 */; vec3 w = p + (ax * vQ.y * st + bx * vQ.x) * sz; vR = bx; vU = ax; vW = w;
          float al = aD.x * mix(1., .6, dus * uWay.w) * pow(aB.w / sz, 1.25) * 2.4 * smoothstep(0., .035, t) * pow(1. - e, 1.1) * clearView(p, sz * mix(1., .5 + .5 * st, uWay.w)) * smoothstep(mix(.62, .40, dus), mix(.26, .10, dus), sz / d) /* 贴脸的大片最费填充，先淡掉 */ * smoothstep(mix(.5, .2, uWay.w), mix(2.6, 1.5, uWay.w), d - sz * .8); vec3 od = aB.xyz - uVel * .55; float lit = .5 + .5 * dot(od / max(length(od), .1), uSunDir); vA = vec4(al, aD.y + puf * 10. + dus * 20., mix(aD.z, clamp(lit * 1.25 - .15 + .25 * (aD.z - .5), 0., 1.), puf * .85) - puf * .22 * (1. - smoothstep(.02, .24, t)) /* 刚翻起来的雪自己挡着光，偏蓝灰，散开才透亮 */, aD.w); vB = vec4(sunAt(p + vec3(0., .3, 0.)), lampAt(p), w.y - (aA.y + aC.x + dot(aC.yz, w.xz - aA.xz)), sz); if (al < .025) return; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);         }`,
      fragmentShader: COMMON_GLSL + TINT + GRAIN + /* glsl */`
        #ifdef DEPTH_ONLY
        uniform highp mat4 projectionMatrix;
        #endif
        uniform highp sampler3D uCloudN; varying vec2 vQ; varying vec4 vA, vB; varying vec3 vW, vR, vU;
        void main(){ float dus = step(15., vA.y), puf = step(5., vA.y) - dus, r2 = dot(vQ, vQ); if (r2 > 1. || vB.z < -.02) discard; vec2 o = vec2(vA.y * 17.3, vA.y * 5.9); vec2 n0 = textureLod(uCloudN, vec3(vQ * vec2(.26, .13) + o, vA.y * 3.7), 0.).rg, n1 = textureLod(uCloudN, vec3(vQ * vec2(.62, .27) + o.yx, vA.y * 9.1), 0.).rg;
          float thin = max(1. - smoothstep(.10, .55, vA.x), .75 * puf) /* 炸开的雪团一直咬边，不成棉球 */ * (1. - .8 * uFogCol.w); /* 快散时从边上往里咬，不留圆团 */ float core = max(0., 1. - r2 * (1. + thin * 2.6 * (1. - n0.g))), x = core * (.35 + .65 * core) * (.35 + 1.15 * (n0.r * .62 + n1.r * .38)); float den = vA.x * mix(smoothstep(.16 + .16 * thin, .92, x), x * x * 1.3 * smoothstep(.22, .85, n0.r + n1.r * .5), dus) * smoothstep(-.02, .12 + .3 * vB.w, vB.z); den = 1. - exp(-den * 1.9); if (den < .006) discard; float dist = distance(vW, uCam);
          float gr = grainy(uCloudN, vQ * vB.w + o, vA.y * 3., clamp(den * 1.15 + .04, 0., 1.), dist); float a = min(den * mix(gr * 1.25, 1., mix(mix(.40, .82, smoothstep(.25, .9, vB.w)), .12, vA.w) * mix(1., .35, dus)), mix(.92, .26, dus)); if (a < .005) discard;
          #ifdef DEPTH_ONLY
          /* 越浓越近：最浓处是雪自己的距离，稀的地方按倍数退到远处，雾就在边缘上连续过渡，没有硬轮廓 */ float c1 = 1. - dot(vQ, vQ); a = 1. - exp(-vA.x * smoothstep(-.02, .12 + .3 * vB.w, vB.z) * c1 * c1 * smoothstep(.25, .75, n0.r) * 2.2); /* 只用大块的噪声，边缘不碎，也不露出椭圆 */ if (a < .012) discard; float D0 = max(dist, 1.), far = mix(14000., 160., smoothstep(.4, .9, uFogCol.w)) /* 浓雾一百多米就全白，过渡只在这段距离里做 */, D = D0 * pow(max(far / D0, 1.), 1. - smoothstep(.12, 1., a)); gl_FragDepth = (projectionMatrix[2][2] * -D + projectionMatrix[3][2]) / D * .5 + .5; gl_FragColor = vec4(1.); return;
          #endif
          vec3 V = normalize(uCam - vW), N = normalize(vR * vQ.x + vU * vQ.y * .8 + V * (.25 + core * .8) + (vec3(n1.r, n0.g, n1.g) - .5) * 1.6); float f = max(dot(V, -uSunDir), 0.), nl = dot(N, uSunDir); vec3 sc = snowSun(.35);
          /* 里面和下面的自己挡光，外面和高处透亮 */ float sh = mix(.34, 1.10, smoothstep(.0, .75, vA.z + (n0.g - .5) * .5)) * mix(1.1, .62, den); vec3 sun = sc * vB.x * sh * (.25 * clamp(nl * .7 + .4, 0., 1.) + .035 + (pow(f, 3.) * .34 + pow(f, 16.) * .75) * (1. - den * .55) + vA.w * pow(max(nl, 0.), 6.) * .5 * gr);
          float up = clamp(N.y * .4 + .35 + .4 * vA.z, 0., 1.), day = vB.x * (1. - uNight); /* 背阴和夜里天光本身就蓝，不再乘一次蓝 */ vec3 amb = snowAmb(vB.x) * mix(mix(mix(mix(vec3(.75, .78, .80), vec3(.56, .66, .80), uNight), mix(vec3(1.00, 1.04, 1.06), vec3(.84, .94, 1.08), uNight), up), mix(vec3(.36, .47, .66), vec3(.68, .78, .97), up) * 1.04, day), vec3(1.0, 1.02, 1.03) * (.86 + .18 * N.y), uFogCol.w) * (.86 + .22 * gr); amb *= mix(vec3(1.), vec3(.66, .73, .86), den * clamp(.5 - nl, 0., 1.) * vB.x * (1. - uFogCol.w) * (1. - pow(f, 2.) * .9)); /* 背光面自己挡光，才能从晒白的雪地上分出来 */
          /* 炸开的雪团：背光的一侧压成蓝灰，不然白叠白像贴纸 */ vec3 bd = mix(vec3(1.), mix(vec3(.40, .50, .68), vec3(1.06), smoothstep(.10, .80, vA.z + (n0.g - .5) * .55 + (n1.r - .5) * .30 + N.y * .12)), (puf + dus * .8) * (1. - uFogCol.w) * (.6 + .4 * max(den, dus)));
          gl_FragColor = vec4(aerial((sun + amb) * bd * 1.12 + vec3(1., .60, .30) * vB.y * .30, vW) * a, a); }` });
    const o = (this.mesh = new THREE.Mesh(g, m)); o.frustumCulled = false; o.renderOrder = 6; o.name = 'snowWisps'; o.visible = false;
    /* 体积雾、动态模糊按深度合成，飞雪不写深度就会被背景的雾整个盖掉（暴风雪里雪墙在天际线处被切平）。有雾时浓的地方补写一次深度 */
    const dm = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: m.vertexShader, fragmentShader: m.fragmentShader, transparent: true, side: THREE.DoubleSide }); dm.defines = { DEPTH_ONLY: 1 }; dm.colorWrite = false; dm.depthWrite = true; dm.blending = THREE.NoBlending; const z = (this.deep = new THREE.Mesh(g, dm)); z.frustumCulled = false; z.renderOrder = 8; z.visible = false; o.add(z);
  }
  /* pipe：半管的墙面，见 ground.js。没给就全按平面 */
  R() { this.s = Math.imul(this.s, 1103515245) + 12345 | 0; return ((this.s >>> 8) & 65535) / 65536; }
  set level(k) { this.k = k; }
  open(lane, seed) { const l = this.L[lane]; l.open = true; l.p = null; l.len = 0; l.acc = 0; l.seed = (seed ?? this.R()) * 50; return l; }
  close(l) { l.open = false; l.p = null; }
  _one(c, len, seed, dt = 0) {
    const R = () => this.R(), q = (this.i++ % this.n) * 4, A = this.A.array, B = this.B.array, C = this.C.array, D = this.D.array, pf = c.pf || 0, j = pf ? 0.75 + 0.5 * R() : 1 + jet(len * 1.4 + seed), f = Math.pow(R(), 0.8), a = 0.04 + f * 1.36, sp = (0.45 + 0.55 * Math.sqrt(R())) * j, oc = Math.cos(a) * sp, us = Math.sin(a) * sp, tb = c.tb ?? 0.5, wd = c.wd ?? 0.10;
    A[q] = c.x + (R() - 0.5) * wd; A[q + 1] = c.y + R() * 0.05; A[q + 2] = c.z + (R() - 0.5) * wd; A[q + 3] = c.t - dt; if (c.wait) { /* 晚一点才掀起来：起点跟着人往前挪，贴着坡面 */ const w = c.wait * R(), dx = c.vx * w, dz = c.vz * w, sl = c.gx * dx + c.gz * dz, up = Math.max(0, c.vy * w - sl); A[q] += dx; A[q + 1] += sl + up; A[q + 2] += dz; A[q + 3] += w; c = { ...c, g: c.g - up }; } B[q] = c.vx * (0.86 + 0.22 * R()) + c.ox * oc + (c.ux || 0) * us + (R() - 0.5) * tb; B[q + 1] = c.vy + (c.oy || 0) * oc + c.up * us + (R() - 0.5) * tb * 0.6; B[q + 2] = c.vz * (0.86 + 0.22 * R()) + c.oz * oc + (c.uz || 0) * us + (R() - 0.5) * tb; B[q + 3] = (0.045 + 0.075 * R() * R()) * (c.sz ?? 1) * (1 - 0.35 * (c.ice || 0)); const life = c.life * (0.55 + 0.75 * R()); C[q] = c.g; C[q + 1] = c.gx; C[q + 2] = c.gz; C[q + 3] = life + pf * 10; D[q] = c.d * (0.6 + 0.6 * R()); D[q + 1] = R(); D[q + 2] = clamp01(f * 0.7 + 0.3 * sp); D[q + 3] = c.ice || 0; const w = this.pipe && this.pipe.land(A[q], A[q + 1], A[q + 2], B[q], B[q + 1], B[q + 2], (2 + (D[q + 1] * 7.7) % 1) * (1 - 0.5 * D[q + 3]), life); if (w) { C[q] = w.g; C[q + 1] = w.gx; C[q + 2] = w.gz; C[q + 3] = Math.max(0.05, w.life) + pf * 10; } this.end = Math.max(this.end, c.t + life + (c.wait || 0));
  }
  /* 这一帧从上一处到这一处之间均匀补满 */
  push(l, c) {
    if (!l.open) return; const p = l.p; l.p = c; if (!p) return; const dt = Math.max(0, c.t - p.t), d = Math.hypot(c.x - p.x, c.y - p.y, c.z - p.z), v = Math.hypot(c.ox, c.oy || 0, c.oz, c.up); l.acc += (dt * 520 + d * 34) * c.d * (c.q ?? 1) * this.rate * this.k * Math.min(1.3, 0.35 + v * 0.11); const n = Math.min(60, Math.floor(l.acc)); l.acc -= n; const o = {};
    for (let i = 0; i < n; i++) { const f = (i + this.R()) / n; for (const k in c) o[k] = p[k] + (c[k] - p[k]) * f; o.t = c.t; this._one(o, l.len + d * f, l.seed, dt * (1 - f)); } l.len += d;
  }
  ring(lane, cols, seed = 0) { let len = 0; const [rate, big, silk] = this.rg, m = 7 * rate * this.k; cols.forEach((c) => { const n = Math.floor(m * c.d * (c.q ?? 1) + this.R()); for (let k = 0; k < n; k++) { const s = c.pf === 1 && silk && this.R() < silk; this._one(big === 1 ? c : { ...c, pf: s ? 0 : c.pf, sz: (c.sz ?? 1) * big * (s ? 0.9 : 1), d: c.d * (s ? 0.62 : 0.72) }, len, seed * 50); } len += 0.11; }); }
  /* 给雪面投影用：抽样报出位置、大小、浓度 */
  shade(t, fn) { const A = this.A.array, B = this.B.array, C = this.C.array, D = this.D.array; for (let i = this.i0s | 0; i < this.n; i += 9) { const q = i * 4, a = t - A[q + 3], e = a / (C[q + 3] % 10); if (a < 0.01 || e >= 1) continue; const k = 2.5, s = (1 - Math.exp(-k * a)) / k, sz = B[q + 3] * (1 + (2.6 + 0.32 * Math.hypot(B[q], B[q + 1], B[q + 2])) * (1 - Math.exp(-a * 2.1))); fn(A[q] + B[q] * s, Math.max(0, B[q + 1] * s - 1.7 * (a - s) - C[q]), A[q + 2] + B[q + 2] * s, sz, D[q] * (1 - e) * (1 - e), a); } }
  clear() { this.A.array.fill(-1e6); upload([this.A], 0, this.n, this.n); for (const l of this.L) this.close(l); this.end = -1; this.i0 = this.i; }
  update(t) { this.t = t; this.u.uT.value = t; this.mesh.visible = t < this.end; this.deep.visible = this.u.uFogCol.value.w > 0.25; const k = this.i - this.i0; if (k > 0) { upload([this.A, this.B, this.C, this.D], this.i0, k, this.n); this.i0 = this.i; } }
}
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
