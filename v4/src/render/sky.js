/* 物理天空：瑞利 + 米氏 + 臭氧单次散射（带多次散射近似）写进查找表；体积云光线步进到半球贴图；PMREM 环境光取自同一片天。 */
import * as THREE from 'three';
import { G, Pass, ONCE, rt, hdr, COMMON_GLSL } from './common.js';
const MOON = .045, RG = 6360e3, RT = 6420e3, HR = 8000, HM = 1200, ALT = 1900, SUN_E = 22, BR = [5.8e-6, 13.5e-6, 33.1e-6], BO = [0.65e-6, 1.5e-6, 0.085e-6];
/* CPU 端：太阳到 y 高度的透过率（和着色器同一模型） */
export function sunTransmit(elev, alt, bm) { let r = RG + ALT + alt; const mu = Math.sin(elev), b = r * mu, L = -b + Math.sqrt(Math.max(0, b * b - r * r + RT * RT)), n = 40, d = L / n; let oR = 0, oM = 0, oO = 0; for (let i = 0; i < n; i++) { const t = (i + 0.5) * d, h = Math.sqrt(r * r + t * t + 2 * r * mu * t) - RG; oR += Math.exp(-h / HR) * d; oM += Math.exp(-h / HM) * d; oO += Math.max(0, 1 - Math.abs(h - 25000) / 15000) * d; } return [0, 1, 2].map((c) => Math.exp(-(BR[c] * oR + bm * 1.1 * oM + BO[c] * oO))); }

const ATMOS = /* glsl */`
const float RG = 6360e3, RT = 6420e3; const vec3 BR = vec3(5.8, 13.5, 33.1) * 1e-6, BO = vec3(.65, 1.5, .085) * 1e-6; uniform float uBM; uniform vec3 uSunT, uSunM; uniform vec3 uE, uEM; vec3 uSun, eN;
float rs(vec3 o, vec3 d, float R){ float b = dot(o, d), c = dot(o, o) - R * R, q = b * b - c; if (q < 0.) return -1.; q = sqrt(q); return (-b - q > 0.) ? -b - q : -b + q; }
vec3 dens(float h){ return vec3(exp(-h / 8000.), exp(-h / 1200.), max(0., 1. - abs(h - 25000.) / 15000.)); }
vec3 ext(vec3 od){ return exp(-(BR * od.x + uBM * 1.1 * od.y + BO * od.z)); }
vec3 sunT(vec3 p){ float r = length(p), mu = dot(p, uSun) / r; float hor = -sqrt(max(0., 1. - (RG / r) * (RG / r))); float vis = smoothstep(hor - .012, hor + .012, mu); float L = rs(p, uSun, RT); vec3 od = vec3(0.); for (int i = 0; i < 8; i++) { float a = (float(i) + .5) / 8.; float t = L * a * a; od += dens(max(0., length(p + uSun * t) - RG)) * L * 2. * a / 8.; } return ext(od) * vis; }
vec3 scatter(vec3 d, vec3 sd, vec3 E){ uSun = sd; eN = E; vec3 o = vec3(0., RG + 1900., 0.); float gnd = rs(o, d, RG), L = rs(o, d, RT); if (d.y < 0. && gnd > 0.) L = min(L, gnd); float mu = dot(d, uSun), pr = .0596831 * (1. + mu * mu), g = .78, pm = .1193662 * ((1. - g * g) * (1. + mu * mu)) / ((2. + g * g) * pow(1. + g * g - 2. * g * mu, 1.5));
  vec3 od = vec3(0.), sum = vec3(0.); const int N = 28; float pt = 0.; for (int i = 0; i < N; i++) { float a = (float(i) + 1.) / float(N); float t = L * a * a * a, dt = t - pt; vec3 p = o + d * (pt + dt * .5); pt = t; vec3 ds = dens(max(0., length(p) - RG)) * dt; vec3 T = ext(od + ds * .5); od += ds; vec3 S = sunT(p); vec3 ms = .062 * S + vec3(.026, .030, .040) * smoothstep(-.18, .30, uSun.y); sum += T * (BR * ds.x * (pr * S + ms) + uBM * ds.y * (pm * S + ms)); }
  sum *= eN; float hz = exp(-max(d.y, 0.) * 11.) * smoothstep(-.05, .22, uSun.y); float l = dot(sum, vec3(.3, .5, .2)); return mix(sum, l * vec3(.90, 1.0, 1.10), hz * .72); }
`;
const DOME_UV = /* glsl */`
vec3 domeDir(vec2 uv){ float a = (uv.x - .5) * 6.2831853, e = uv.y * uv.y * 1.5707963; return vec3(sin(a) * cos(e), sin(e), -cos(a) * cos(e)); }
vec2 domeUv(vec3 d){ return vec2(atan(d.x, -d.z) * .15915494 + .5, sqrt(max(0., asin(clamp(d.y, 0., 1.)) / 1.5707963))); }
`;
const CLOUDS = /* glsl */`
precision highp sampler3D; uniform sampler3D uN; uniform vec4 uP; uniform vec4 uC; uniform vec3 uSun, uSunC, uAmbT, uAmbB; uniform float uT; uniform vec2 uTile; uniform float uCir;
${DOME_UV}
float H21(vec2 p){ p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
/* uP: 偏移xz、覆盖率、云底；uC: 厚度、密度、阴天混合、细节 */
float dn(vec3 p, bool fine){ float h = (p.y - uP.w) / uC.x; if (h < 0. || h > 1.) return 0.; vec3 wq = vec3((p.xz + uP.xy) / 2600., p.y / 1500.); p.xz += (vec2(textureLod(uN, wq, 0.).r, textureLod(uN, wq + .37, 0.).r) - .5) * 1100. * (.35 + h); /* 随高度扭曲，免得云边成竖直的墙 */ vec2 q = (p.xz + uP.xy) / 7200.; float n = textureLod(uN, vec3(q, .31 + h * .05), 0.).r * .72 + textureLod(uN, vec3(q * 3.1, .7 + h * .11), 0.).g * .28; float c = 1. - uP.z * .92; float prof = smoothstep(0., .10, h) * (1. - smoothstep(mix(.25, .8, uC.z), 1., h + (1. - smoothstep(c, c + .22, n)) * .35 * (1. - uC.z)));
  float d = smoothstep(c, c + .24 + .26 * h, n) * prof; if (fine && d > 0.) { float w = textureLod(uN, vec3((p.xz + uP.xy * 1.15) / 1150., p.y / 1150.), 0.).g * .6 + textureLod(uN, vec3((p.xz + uP.xy * 1.3) / 380., p.y / 380.), 0.).g * .4; d = clamp(d - (1. - d) * w * uC.w, 0., 1.); } return d * uC.y; }
float hg(float m, float g){ return .0795775 * (1. - g * g) / pow(1. + g * g - 2. * g * m, 1.5); }
void main(){
  vec3 d = domeDir(vUv); vec4 o = vec4(0., 0., 0., 1.); float e = max(d.y, .004);
  // 地球曲率：远处云层压向地平线
  float R = 6.36e6, b = R * e, t0 = -b + sqrt(b * b + 2. * R * uP.w + uP.w * uP.w), t1 = -b + sqrt(b * b + 2. * R * (uP.w + uC.x) + (uP.w + uC.x) * (uP.w + uC.x));
  if (uP.z > .02 && t0 < 90000.) {
    const int N = 40; float L = min(t1 - t0, 9000. + uC.x), dt = L / float(N), t = t0 + dt * H21(gl_FragCoord.xy); float mu = dot(d, uSun), ph = mix(min(hg(mu, .72), .42), hg(mu, -.18), .42) + .035; vec3 sum = vec3(0.); float T = 1.;
    for (int i = 0; i < N; i++) { vec3 p = d * t; p.y += t * t / (2. * R); float s = dn(p, true); if (s > 1e-4) {
        float od = 0., st = uC.x * .09; vec3 q = p; for (int j = 0; j < 5; j++) { q += uSun * st; od += dn(q, false) * st; st *= 1.7; }
        float h = clamp((p.y - uP.w) / uC.x, 0., 1.); float pw = 1. - exp(-s * 260.); vec3 S = uSunC * (exp(-od) * ph + exp(-od * .28) * ph * .45 + exp(-od * .08) * .018) * mix(1., pw * 1.6, .45) * .62 + mix(uAmbB, uAmbT, .25 + .75 * h) * .0795775 * 4. * (.35 + .65 * h);
        float a = exp(-s * dt); sum += T * S * (1. - a); T *= a; if (T < .01) break; } t += dt; }
    float f = exp(-t0 / 26000.); o = vec4(sum * f, mix(1., T, f)); }
  // 卷云
  if (uCir > .01 && d.y > .01) { vec2 p = d.xz / (d.y + .06) * 9000. + uP.xy * 1.6; vec2 w = vec2(textureLod(uN, vec3(p / 52000., .5), 0.).r, textureLod(uN, vec3(p / 52000., .1), 0.).r) - .5; /* 卷云：先用大尺度噪声把坐标扭弯，再取拉长不多的几层，丝会打弯、分叉、成片断开；高积云是另一块天区里的小团。拉得太长太直的话，透视一收就成了放射状条纹 */
    vec2 w2 = vec2(textureLod(uN, vec3(p / 17000., .3), 0.).g, textureLod(uN, vec3(p / 17000., .7), 0.).g) - .5; vec2 q = mat2(.88, .47, -.47, .88) * p + w * 1500. + w2 * 260.; float n = textureLod(uN, vec3(q.x / 23000., q.y / 11000., .2), 0.).r * .44 + textureLod(uN, vec3(q.x / 9500., q.y / 3600., .8), 0.).r * .28 + textureLod(uN, vec3(q.x / 3900., q.y / 1500., .4), 0.).r * .18 + textureLod(uN, vec3(q.x / 1500., q.y / 620., .1), 0.).r * .10;
    float m = smoothstep(.40, .72, textureLod(uN, vec3(p / 64000. + .13, .9), 0.).r); float a = smoothstep(.36, .86, n * (.55 + .65 * m)) * m; float pf = smoothstep(.50, .74, textureLod(uN, vec3(p / 41000. + .57, .6), 0.).r) * smoothstep(.05, .22, d.y), c1 = textureLod(uN, vec3((p + w2 * 160.) / 3900., .35), 0.).g * .62 + textureLod(uN, vec3((p + w2 * 90.) / 1500., .65), 0.).g * .38; a = max(a * .85, pf * smoothstep(.44, .78, c1) * .42) * uCir * .55 * smoothstep(.02, .20, d.y); float mu = dot(d, uSun); vec3 c = uSunC * (hg(mu, .6) * .55 + .05) + uAmbT * .22; o.rgb += o.a * c * a; o.a *= 1. - a; }
  gl_FragColor = o; }`;

export class Sky {
  constructor(renderer, noise) {
    this.r = renderer; const n = new THREE.Data3DTexture(noise, 64, 64, 64); n.format = THREE.RGFormat; n.type = THREE.UnsignedByteType; n.wrapS = n.wrapT = n.wrapR = THREE.RepeatWrapping; n.minFilter = n.magFilter = THREE.LinearFilter; n.unpackAlignment = 1; n.needsUpdate = true; this.noise = n; G.uCloudN.value = n;
    this.lut = rt(256, 128, { wrapS: THREE.RepeatWrapping }); this.dome = [hdr(1536, 512, { wrapS: THREE.RepeatWrapping }), hdr(1536, 512, { wrapS: THREE.RepeatWrapping })]; this.cur = 0; this.blend = 1; G.uSkyLut.value = this.lut.texture;
    const sun = (this.sun = { value: new THREE.Vector3() }); this.uBM = { value: 5e-6 }; this.uE = { value: new THREE.Vector3() };
    this.pLut = new Pass(ATMOS + 'void main(){ float v = vUv.y * 2. - 1.; float e = sign(v) * v * v * 1.5707963, a = (vUv.x - .5) * 6.2831853; if (e < 0.) e *= .08; vec3 d = vec3(sin(a) * cos(e), sin(e), -cos(a) * cos(e)); vec3 c = scatter(d, uSunT, uE); if (uEM.x > 1e-5) c += scatter(d, uSunM, uEM); c += vec3(.0011, .0017, .0030) * (1.4 - .5 * max(d.y, 0.)) * uEM.y / (22. * .035); gl_FragColor = vec4(c, 1.); }', { uSunT: (this.sunT = { value: new THREE.Vector3() }), uSunM: sun, uBM: this.uBM, uE: this.uE, uEM: (this.uEM = { value: new THREE.Vector3() }) });
    this.cu = { uN: { value: n }, uP: { value: new THREE.Vector4() }, uC: { value: new THREE.Vector4() }, uSun: sun, uSunC: { value: new THREE.Vector3() }, uAmbT: { value: new THREE.Vector3() }, uAmbB: { value: new THREE.Vector3() }, uT: G.uTime, uCir: { value: 0 } }; this.pCloud = new Pass(CLOUDS, this.cu);
    /* 画面天空与环境光用同一个着色器 */
    const frag = COMMON_GLSL + DOME_UV + `uniform sampler2D uD0, uD1; uniform float uB, uDisk, uEnv; uniform vec3 uDiskC; uniform vec4 uStar; uniform float uMoon;
      float sh(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
      float sn3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(sh(i), sh(i + vec3(1,0,0)), f.x), mix(sh(i + vec3(0,1,0)), sh(i + vec3(1,1,0)), f.x), f.y), mix(mix(sh(i + vec3(0,0,1)), sh(i + vec3(1,0,1)), f.x), mix(sh(i + vec3(0,1,1)), sh(i + vec3(1,1,1)), f.x), f.y), f.z); }
      /* 星空：绕天极慢转；两层格点，亮星少、暗星多，再加一条淡银河 */
      vec3 stars(vec3 d){ float a = uStar.y, ca = cos(a), sa = sin(a); vec3 q = vec3(d.x, d.y * .72 + d.z * .694, d.z * .72 - d.y * .694); q = vec3(ca * q.x - sa * q.z, q.y, sa * q.x + ca * q.z); vec3 c = vec3(0.);
        for (int l = 0; l < 2; l++) { float S = l == 0 ? 62. : 165.; vec3 p = q * S, i = floor(p); for (int k = 0; k < 8; k++) { vec3 o = i + vec3(k & 1, (k >> 1) & 1, k >> 2) - .5 + sign(fract(p) - .5) * .0; o = floor(p - .5) + vec3(k & 1, (k >> 1) & 1, k >> 2); float h = sh(o + 7.); if (h < (l == 0 ? .955 : .90)) continue; vec3 s = normalize(o + .5 + (vec3(sh(o + 1.), sh(o + 2.), sh(o + 3.)) - .5) * .8); float dd = length(cross(q, s)) , r = max(uStar.z * .85, .00055); if (dot(q, s) < 0.) continue; float m = pow(sh(o + 5.), l == 0 ? 5. : 3.), tw = 1. + .35 * sin(uTime * (3. + 5. * h) + h * 900.) * smoothstep(.7, .1, d.y); c += mix(vec3(1., .82, .66), vec3(.70, .82, 1.), sh(o + 9.)) * exp(-dd * dd / (r * r)) * (l == 0 ? .25 + 2.6 * m : .07 + .22 * m) * tw; } }
        float b = dot(q, normalize(vec3(.62, .35, -.70))), w = sn3(q * 5.) * .6 + sn3(q * 13.) * .4; c += vec3(.50, .56, .70) * .030 * exp(-b * b * 26.) * smoothstep(.25, .8, w + .15) ; return c * uStar.x * smoothstep(-.01, .16, d.y); }
      vec3 moonDisk(vec3 d){ vec3 M = uSunDir, X = normalize(cross(vec3(0., 1., 0.), M)), Y = cross(M, X); vec2 q = vec2(dot(d, X), dot(d, Y)) / .0088; float r = length(q); vec3 c = vec3(0.); if (dot(d, M) > 0.) { if (r < 1.05) { vec3 n = vec3(q, sqrt(max(0., 1. - r * r))); float m = sn3(n * 2.1 + 4.) * .6 + sn3(n * 5. + 9.) * .3 + sn3(n * 14.) * .1, lit_ = smoothstep(-.06, .30, dot(n, normalize(vec3(.50, .18, .72)))); c = mix(vec3(.46, .48, .52), vec3(1., .97, .90), smoothstep(.34, .62, m)) * (.72 + .28 * n.z) * lit_ * smoothstep(1.05, .97, r) * 1.6; } c += vec3(.55, .72, 1.) * (.030 * exp(-r * .42) + .006 * exp(-r * .06)); } return c; }
      vec3 skyAll(vec3 d){ vec3 c = skyLut(d); if (uStar.x > .001 && d.y > -.02 && uDisk > 0. * uStar.w) c += STARS; if (d.y > 0.) { vec2 uv = domeUv(d); vec4 k = mix(textureLod(uD0, uv, 0.), textureLod(uD1, uv, 0.), uB); float s = dot(d, uSunDir); vec3 sun = uDiskC * (smoothstep(.99995, .99998, s) * 900. + exp((s - 1.) * 5200.) * 3.0) * uDisk; c = (c + sun) * k.a + k.rgb; }
        c = mix(c, uFogCol.rgb * (.82 + .18 * clamp(d.y * 3. + .5, 0., 1.)), uFogCol.a * mix(1., smoothstep(1.1, .1, d.y), .35 * (1. - step(.999, uFogCol.a)))); return c; }`;
    this.su = { ...G, uD0: { value: null }, uD1: { value: null }, uB: { value: 1 }, uDisk: { value: 1 }, uDiskC: { value: new THREE.Vector3() }, uStar: { value: new THREE.Vector4(0, 0, .001, 0) }, uMoon: { value: 0 }, uEnv: { value: 0 }, uInv: { value: new THREE.Matrix4() } };
    const fragS = frag.replace('STARS', 'stars(d) + moonDisk(d) * uMoon'), fragE = frag.replace('STARS', 'vec3(0.)');
    this.pSky = new THREE.ShaderMaterial({ uniforms: this.su, depthTest: true, depthWrite: false, toneMapped: false, vertexShader: 'varying vec3 vD; uniform mat4 uInv; void main(){ gl_Position = vec4(position.xy, 1., 1.); vec4 a = uInv * vec4(position.xy, 1., 1.); vD = a.xyz / a.w; }', fragmentShader: 'varying vec3 vD;\n' + fragS + 'void main(){ gl_FragColor = vec4(skyAll(normalize(vD)), 1.); }' });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); this.mesh = new THREE.Mesh(g, this.pSky); this.mesh.frustumCulled = false; this.mesh.renderOrder = 900; this.mesh.name = 'sky';
    const inv = new THREE.Matrix4(), rot = new THREE.Matrix4(); this.mesh.onBeforeRender = (r, s, c) => { rot.extractRotation(c.matrixWorld); inv.copy(c.projectionMatrixInverse); this.su.uInv.value.multiplyMatrices(rot, inv); this.su.uStar.value.z = 1.3 / (c.projectionMatrix.elements[5] * .5 * (r.getRenderTarget() ? r.getRenderTarget().height : 900)); };
    const envMat = new THREE.ShaderMaterial({ uniforms: this.su, side: THREE.BackSide, depthWrite: false, toneMapped: false, vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying vec3 vD;\n' + fragE.replace('* uDisk;', '* uDisk * 0.;') + 'void main(){ vec3 d = normalize(vD); vec3 c = skyAll(vec3(d.x, max(d.y, .0), d.z)); c = mix(uGround * (.75 + .25 * smoothstep(0., -.4, d.y)), c, smoothstep(-.08, .02, d.y)); gl_FragColor = vec4(min(c, vec3(60.)), 1.); }' });
    this.envScene = new THREE.Scene(); this.envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), envMat)); ONCE.push({ scene: this.envScene }); this.pm = new THREE.PMREMGenerator(renderer); this.env = null; this.key = ''; this.tile = -1; this.t = 0; this.last = -1e9;
  }
  /* 依据天气算太阳、天光、曝光。返回 true 表示天空需要重画 */
  setup(w, time) {
    /* 谁在打光：night 0 太阳、1 月亮。外部只给 night 不给 trueElev 时，按 night 把真太阳压到地平线下 */
    const n = this.n = w.night || 0, el = w.sunElev, az = w.sunAzim, te = w.trueElev !== undefined && (w.trueElev !== el || !n) ? w.trueElev : el + (-.28 - el) * n, ta = w.trueAzim === undefined ? az : w.trueAzim, K = w.light === undefined ? 1 : w.light, dir = (v, e, a) => v.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)), S = dir(this.sun.value, el, az); G.uSunDir.value.copy(S); dir(this.sunT.value, te, ta);
    this.uBM.value = 6e-6 + 26e-6 * w.haze; this.uE.value.setScalar(SUN_E * (te < -.30 ? 0 : 1)); const MO = SUN_E * MOON * n; this.uEM.value.set(MO * .80, MO * .92, MO * 1.12); const T0 = sunTransmit(el, 700, this.uBM.value), T = n > .01 ? T0.map((v, i) => v * MOON * n * [.80, .94, 1.14][i]) : T0, vis = w.sunVis, V0 = Math.max(vis, .06 * n); G.uSunCol.value.set(T[0], T[1], T[2]).multiplyScalar(SUN_E * V0 * K);
    this.su.uDiskC.value.set(T0[0], T0[1], T0[2]).multiplyScalar(n > .01 ? 0 : vis * vis * 2.2 * K); this.cu.uSunC.value.set(T[0], T[1], T[2]).multiplyScalar(SUN_E * K); const cl = Math.max(0, 1 - w.overcast * 1.4); this.su.uStar.value.x = n * n * .06 * cl; this.su.uStar.value.y = (w.hour || 0) * .2618; this.su.uMoon.value = n * 1.1 * cl; G.uNight.value = Math.max(n, Math.min(1, Math.max(0, (.10 - Math.sin(te)) / .16)));
    const off = this.cu.uP.value; off.set(-time * w.wind * 2.6, time * w.wind * 0.95, w.cloud, w.cloudBase); this.cu.uC.value.set(w.cloudThick, 0.0035 + 0.004 * w.overcast, w.overcast, 0.42 - 0.2 * w.overcast); this.cu.uCir.value = w.cirrus; G.uCloudP.value.copy(off); G.uCloudP.value.z = w.overcast > .5 ? 0 : w.cloud * (1 - w.overcast);
    /* 天光强度：白天随太阳高度，太阳落下后按暮光衰减，夜里剩月光。off 是太阳贴地平线时的余光 */
    const st = Math.sin(te), tw = Math.min(1, Math.max(0, (st + .20) / .20)) ** 2.2, A = (this.A = (off) => off * tw + Math.max(0, st) + MOON * n * (off + Math.max(0, Math.sin(el))) + .0008); this.cu.uAmbT.value.set(.55, .78, 1.15).multiplyScalar(2.2 * A(.12)); this.cu.uAmbB.value.set(.8, .9, 1.05).multiplyScalar(1.7 * A(.08));
    /* 阴天 / 雪天：漫射光占主导，颜色近中性略冷；夜里偏蓝 */
    const F = G.uFogCol.value, k = 2.9 * A(.15) * (1 - 0.30 * w.fog * w.snowfall), nb = Math.max(n, 1 - tw); F.set(k * (.90 - .22 * nb), k * (.965 - .08 * nb), k * (1.05 + .12 * nb), Math.pow(w.overcast, 1.3));
    const vis1 = w.visibility; G.uHaze.value.set(3.912 / Math.max(vis1, 20) * (vis1 > 5000 ? 0.55 : 1), vis1 > 5000 ? 900 : 5000, w.fog > .5 ? 0.0002 * w.fog : 0, 900); G.uRay.value = 1.5;
  }
  update(w, time, force) {
    this.setup(w, time); const key = [w.sunElev, w.sunAzim, w.haze, w.cloud, w.overcast, w.cirrus, w.cloudBase, w.sunVis].map((v) => v.toFixed(3)).join(); const changed = key !== this.key; let env = false;
    if (changed) { this.pLut.render(this.r, this.lut); this.key = key; }
    if (force) { for (const d of this.dome) this.pCloud.render(this.r, d); this.tile = -1; this.blend = 1; this.cur = 1; env = true; this.last = time; } else {
      if (this.tile < 0 && this.blend >= 1 && time - this.last > (changed ? 1.5 : 3)) { this.tile = 0; this.next = 1 - this.cur; this.last = time; }
      if (this.tile >= 0) { const d = this.dome[this.next], W = 64, x = this.tile * W; d.scissorTest = true; d.scissor.set(x, 0, W, 512); this.pCloud.render(this.r, d); d.scissorTest = false; this.tile++; if (x + W >= 1536) { this.tile = -1; this.cur = this.next; this.blend = 0; env = true; } }
    }
    this.blend = Math.min(1, this.blend + Math.min(.05, Math.max(0, time - (this.pt || time))) / 3.2); this.pt = time; const a = this.dome[1 - this.cur].texture, b = this.dome[this.cur].texture; this.su.uD0.value = a; this.su.uD1.value = b; this.su.uB.value = this.blend; if (env || !this.env) this.bakeEnv(); return changed || env;
  }
  bakeEnv() { const b = this.su.uB.value; this.su.uB.value = 1; const e = this.pm.fromScene(this.envScene, 0, 0.1, 100, { size: 128 }); if (this.env) this.env.dispose(); this.env = e; this.su.uB.value = b; }
  /* 读一小块环境光算平均天光，给曝光和雪地反光用 */
}
