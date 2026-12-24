/* 雪块：真有体积的小雪团（扰动过的二十面体），会翻滚、落地后停住再慢慢陷没。不透明，不吃混合填充率。
   飞行是解析解，发射时写一次；落地时刻在发射时用 CPU 算好。add({x,y,z,vx,vy,vz,size,life}) */
import * as THREE from 'three';
import { COMMON_GLSL } from '../render/common.js';
import { BASE, SUNV, FLY, TINT, VIEW, upload } from './glsl.js';
const N = { low: 0, mid: 90, high: 220, ultra: 320 };
export class Clods {
  constructor(T, q) {
    this.T = T; const n = (this.n = N[q.id] ?? N.high); this.i = this.i0 = 0; this.end = -1; this.t = 0; const src = new THREE.IcosahedronGeometry(1, 1), g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', src.getAttribute('position')); const at = (k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, n) * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); return a; };
    this.A = at('aA'); this.B = at('aB'); this.C = at('aC'); this.A.array.fill(-1e6); g.instanceCount = n; this.u = { ...BASE, uT: { value: 0 }, uSkyA: VIEW.uSkyA };
    const m = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: SUNV + 'uniform highp vec3 uCam; uniform vec2 uWind; uniform highp float uT;\n' + FLY + /* glsl */`attribute vec4 aA, aB, aC; /* aA 起点,出生 aB 初速,尺寸 aC 落地时刻,寿命,种子,地面高 */ varying vec3 vN, vW, vO; varying vec3 vL;
      void main(){ gl_Position = vec4(2., 2., 2., 1.); float t = uT - aA.w; if (t < 0. || t > aC.y) return; float tf = min(t, aC.x), k = .30; vec3 c = flyPos(aA.xyz, aB.xyz, flyVt(uWind * .25, k), k, tf); float land = step(aC.x, t), sz = aB.w; if (land > .5) c.y = aC.w + sz * .35; float d = distance(c, uCam); sz *= smoothstep(.45, 1.4, d) * smoothstep(0., .04, t) * (1. - smoothstep(aC.y - .5, aC.y, t)); /* 贴近镜头缩没，不糊脸 */
        vec3 n = normalize(position), q = n * 2.1 + aC.z * 17.; float b = sin(q.x + 1.3 * sin(q.y)) * .5 + sin(q.y * 1.7 + q.z) * .3 + sin(q.z * 2.9 + q.x * 1.3) * .2; vec3 o = n * (1. + .42 * b) * (vec3(1.) + .38 * sin(vec3(3.1, 7.7, 5.3) * aC.z * 6.));
        vec3 ax = normalize(sin(vec3(12.9, 78.2, 37.7) * (aC.z + .13)) + 1e-3); float an = aC.z * 30. + tf * (5. + 9. * fract(aC.z * 7.3)), s = sin(an), co = cos(an); mat3 R = mat3(co) + (1. - co) * outerProduct(ax, ax) + s * mat3(0., ax.z, -ax.y, -ax.z, 0., ax.x, ax.y, -ax.x, 0.); vec3 w = R * o; vN = R * n; vO = n + aC.z * 9.; vW = c + w * sz; vL = vec3(sunAt(c), lampAt(c), smoothstep(-1., .6, w.y)); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.); }`,
      fragmentShader: COMMON_GLSL + TINT + /* glsl */`uniform highp sampler3D uCloudN; varying vec3 vN, vW, vO; varying vec3 vL;
      void main(){ vec3 fn = normalize(cross(dFdx(vW), dFdy(vW))), V = normalize(uCam - vW); if (dot(fn, V) < 0.) fn = -fn; vec2 a = textureLod(uCloudN, vO * .31, 0.).rg, b = textureLod(uCloudN, vO * .97, 0.).rg; vec3 N = normalize(normalize(vN) * .45 + fn * .75 + (vec3(a.r, b.r, b.g) - .5) * .9); float nl = dot(N, uSunDir), f = max(dot(V, -uSunDir), 0.), e = pow(1. - max(dot(N, V), 0.), 2.);
        vec3 c = snowSun(.4) * vL.x * (.27 * clamp(nl * .72 + .28, 0., 1.) + pow(f, 5.) * e * .35) + snowAmb(vL.x) * mix(mix(vec3(.60, .69, .82), vec3(.86, .92, 1.), clamp(N.y * .5 + .5, 0., 1.)) * mix(.62, 1., vL.z), vec3(1.22), uFogCol.w * .9) * (.80 + .3 * b.g) + vec3(1., .60, .30) * vL.y * .3; gl_FragColor = vec4(aerial(c, vW), 1.); }` });
    const o = (this.mesh = new THREE.Mesh(g, m)); o.frustumCulled = false; o.visible = false; o.name = 'snowClods';
  }
  add(o) {
    if (!this.n) return; const i = this.i++ % this.n, q = i * 4, A = this.A.array, B = this.B.array, C = this.C.array, k = 0.3, vt = -9.8 / k; let t = 0, x = o.x, y = o.y, z = o.z, h = this.T.sample(x, z).h; const pos = (t) => { const e = (1 - Math.exp(-k * t)) / k; x = o.x + o.vx * e; z = o.z + o.vz * e; y = o.y + vt * t + (o.vy - vt) * e; h = this.T.sample(x, z).h; return y < h; };
    while (t < 2.4 && !pos(t + 0.06)) t += 0.06; let a = t, b = t + 0.06; for (let j = 0; j < 4; j++) { const m = (a + b) / 2; if (pos(m)) b = m; else a = m; } pos(b); A[q] = o.x; A[q + 1] = o.y; A[q + 2] = o.z; A[q + 3] = this.t; B[q] = o.vx; B[q + 1] = o.vy; B[q + 2] = o.vz; B[q + 3] = o.size; const life = b + 0.9 + 0.8 * (o.r ?? 0.5); C[q] = b; C[q + 1] = life; C[q + 2] = o.r ?? (i * 0.618) % 1; C[q + 3] = h; this.end = Math.max(this.end, this.t + life);
  }
  clear() { this.A.array.fill(-1e6); upload([this.A], 0, this.n, this.n); this.i0 = this.i; this.end = -1; }
  update(t) { this.t = t; this.u.uT.value = t; this.mesh.visible = this.n > 0 && t < this.end; const k = this.i - this.i0; if (k > 0) { upload([this.A, this.B, this.C], this.i0, k, this.n); this.i0 = this.i; } }
}
