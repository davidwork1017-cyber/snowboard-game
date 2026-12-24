/* 第一人称雪镜：镜框虚边、镜片染色、水滴（折射画面）、起雾。画在成片之上，一次全屏绘制；不开时零开销。
   const g = new Goggles(renderer, W); g.update(dt, st, weather, camera); g.render(); 开关 g.on，强度 g.amount 0..1。
   g.setMode('none' | 'light' | 'full')：不画 / 只有很淡的边缘暗角 / 看得见整圈镜框。脸贴雪时调 g.press(程度, dt)，雪糊上镜片，离开雪面后一块块滑下去。 */
export const GOGGLE_MODES = { none: [0, 0], light: [0.30, 0], full: [1, 1] }; // [边缘暗角, 镜框]
import * as THREE from 'three';
import { Pass } from '../render/common.js';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export class Goggles {
  constructor(r, W) {
    this.r = r; this.W = W; this.on = true; this.amount = 1; this.wet = 0; this.ice = 0; this.fog = 0; this.run = 0; this.t = 0; this.cake = 0; this.slide = 0; this.seed = 0; this.edge = GOGGLE_MODES.light;
    this.p = new Pass(/* glsl */`
      uniform sampler2D tS; uniform float uAsp, uWet, uFog, uRun, uT, uAmt, uFrame, uCake, uSlide, uSeed, uLit; uniform vec3 uTint;
      float h1(vec2 p){ p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
      vec3 h3(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
      /* 水滴：xy 折射偏移，z 覆盖。每格一滴，慢慢变大后沿气流滑走 */
      vec3 drops(vec2 p, float n, float k, float sd){ vec2 q = p * n, i = floor(q), f = fract(q) - .5; vec3 r = h3(i + sd); float life = fract(uT * (.018 + .03 * r.z) + r.x); float on = step(r.y, k); vec2 c = (r.xz - .5) * .55; c += normalize(p + vec2(.001, .30)) * life * life * uRun * .32; vec2 d = f - c; d.x *= 1.12; float w = vn(q * 5. + r.xy * 9.) * .05; float rad = (.07 + .15 * r.z * r.z) * smoothstep(0., .12, life) * smoothstep(1., .86, life); float l = length(d) + w; float m = smoothstep(rad, rad * .82, l) * on * step(.02, rad); return vec3(-d / max(rad, .02) * m, m); }
      void main(){ vec2 p = (vUv - .5) * vec2(uAsp, 1.); 
        /* 镜框：上缘平、下缘有鼻梁缺口，离眼很近所以是虚的 */
        vec2 e = vec2(abs(p.x) / (uAsp * .5), p.y / .5); float nose = .055 * exp(-e.x * e.x * 26.); float bot = -1.06 + nose + .07 * e.x * e.x, top = 1.09 - .06 * e.x * e.x; float ex = pow(clamp(e.x, 0., 2.), 3.); float d = min(min(top - e.y, e.y - bot) * .5, (1.09 - ex * (1. + .08 * e.y * e.y)) * .55 * uAsp * .5); float fr = (1. - smoothstep(-.03, .085, d)) * uFrame; float rim = smoothstep(.0, .14, d) * smoothstep(.34, .10, d) * uFrame;
        float vg = uAmt * smoothstep(.62, 1.42, length(e * vec2(.94, .90))); /* 没有镜框时只留一圈很淡的暗角 */
        vec3 dr = drops(p, 5., uWet * .42, 3.) * vec3(1., 1., smoothstep(.30, .55, vn(p * 2.3 + 5.))) + drops(p + 3.7, 12., uWet * .34, 9.) * vec3(1., 1., smoothstep(.45, .62, vn(p * 3.1 + 11.))); dr.z = min(dr.z, 1.); float edge = smoothstep(.42, .0, d + (vn(p * 5.) - .5) * .10); float fg = uFog * (.30 + .70 * edge) * (1. - .8 * dr.z);
        vec3 add = vec3(0.); float T = 1.; 
        if (dr.z > .003) { vec2 u = clamp(vUv + dr.xy * vec2(-.10 / uAsp, -.10), .002, .998); vec3 s = texture2D(tS, u).rgb; float hl = smoothstep(.55, .95, dot(normalize(vec3(dr.xy, .7)), normalize(vec3(-.5, .7, .6)))); s = s * (.90 - .22 * dot(dr.xy, dr.xy)) + hl * .16; add = s * dr.z; T = 1. - dr.z; }
        if (fg > .003) { vec3 s = (texture2D(tS, vec2(.5, .62)).rgb + texture2D(tS, vec2(.25, .5)).rgb + texture2D(tS, vec2(.75, .5)).rgb) / 3.; s = mix(s, vec3(dot(s, vec3(.33))), .4) * .97 + .02; add = mix(add, s, fg); T *= 1. - fg; }
        /* 糊在镜片上的雪：厚的地方透不过光，薄的地方泛蓝；整块往下滑，边滑边碎，留下几道水痕 */
        if (uCake > .003) {
          float col = vn(vec2(p.x * 3.1 + uSeed, 1.7)), sl = uSlide * (.35 + 1.3 * col); vec2 q = vec2(p.x * 1.9 + uSeed + .05 * sin(p.y * 9. + uSeed), (p.y + sl) * 1.9 / (1. + .35 * uSlide)); 
          /* 大块决定糊在哪，小块让轮廓参差，雪粒加在厚度上：薄的边缘碎成一粒一粒，中间是实的 */
          float gr = vn(p * 150. + uSeed) * .55 + vn(p * 67. + uSeed * 2.) * .45, n = vn(q * 2.1) * .52 + vn(q * 5.3 + 3.1) * .26 + vn(q * 13.) * .14 + vn(q * 31.) * .08, hh = n + .34 * (uCake - .5) * 2. - .16 * uSlide - .22 * smoothstep(.1, .9, p.y + .5) * uSlide + .10 * (dot(p, p) - .22) + (gr - .5) * .15;
          float th = smoothstep(.50, .66, hh), cv = smoothstep(.485, .515, hh);
          vec3 bg = (texture2D(tS, vec2(.5, .80)).rgb + texture2D(tS, vec2(.2, .6)).rgb + texture2D(tS, vec2(.8, .6)).rgb + texture2D(tS, vec2(.5, .35)).rgb) * .25; float lum = clamp(dot(bg, vec3(.3, .59, .11)) * 1.25, uLit * .72, .95);
          vec3 sn = lum * mix(vec3(.84, .90, .98), vec3(1.0, 1.01, 1.03), th) * (.93 + .14 * vn(q * 3.3 + 9.)) * (1. + (gr - .5) * .16); float ca = cv * mix(.50, .985, th) * smoothstep(0., .08, uCake);
          float wt = smoothstep(.55, .75, vn(vec2(p.x * 17. + uSeed, p.y * 1.3 + uSlide * .4))) * min(1., uSlide * 1.6) * uCake * (1. - cv); if (wt > .01) { vec3 w = texture2D(tS, clamp(vUv + vec2(.012 * wt, .03 * wt), .002, .998)).rgb; add = mix(add, w, wt * .7); T *= 1. - wt * .7; }
          add = mix(add, sn, ca); T *= 1. - ca;
        }
        add *= 1. - .55 * vg; T *= 1. - .55 * vg;
        vec3 tint = mix(vec3(1.), uTint, uFrame > .5 ? 1. : .55); T *= dot(tint, vec3(.33)); add *= tint; add += (tint - dot(tint, vec3(.33))) * .30 * T; add += vec3(.012, .016, .022) * rim; /* 镜框内侧一圈漫反射 */
        float k = fr; add = mix(add, vec3(.020, .021, .024) * (1. + .8 * smoothstep(.0, 1., d * 12. + .6)), k); T *= 1. - k; gl_FragColor = vec4(add, T); }`,
      { tS: { value: null }, uAsp: { value: 1 }, uWet: { value: 0 }, uFog: { value: 0 }, uRun: { value: 0 }, uT: { value: 0 }, uAmt: { value: 1 }, uFrame: { value: 0 }, uCake: { value: 0 }, uSlide: { value: 0 }, uSeed: { value: 0 }, uLit: { value: .6 }, uTint: { value: new THREE.Vector3(1.0, .955, .90) } },
      { transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }); this.p.screen = true;
  }
  reset() { this.wet = this.ice = this.fog = this.cake = this.slide = 0; }
  setMode(m) { this.mode = GOGGLE_MODES[m] ? m : 'light'; this.edge = GOGGLE_MODES[this.mode]; this.on = this.mode !== 'none'; return this.mode; }
  /* 脸埋进雪里：k 是贴得多紧 0..1。糊上很快，离开后自己滑落 */
  press(k, dt) {
    if (k < 0.05) return; if (this.cake < 0.08 && !(this.rest > 0)) { this.seed = (this.seed + 7.31) % 90; this.slide = 0; this.held = 0; } this.held = (this.held || 0) + dt; this.wet = Math.min(1, this.wet + dt * 1.2 * k); this.rest = 0.35;
    if (this.held > 0.4) return; /* 糊上去就一下，之后哪怕脸还贴着也开始滑落：留出缝来，看得见自己在翻 */
    const to = Math.min(0.72, 0.30 + 0.45 * k); if (to > this.cake) this.cake += (to - this.cake) * (1 - Math.exp(-dt * 16 * k)); this.pressT = 0.08;
  }
  splash(k) { this.wet = Math.min(1, this.wet + k * 0.4); }
  /* 降雪和板前的雪粉化成水滴；镜头上的雪粒归 src/fx/lens.js；停下来喘气会起雾，跑起来风一吹就散 */
  update(dt, st, w) {
    const sp = st.speed || 0, sn = w.snowfall * (0.25 + 0.75 * Math.min(1, sp / 14)), rate = st.spray ? Math.min(1, st.spray.rate / 40) : 0; this.t += dt * (0.6 + Math.min(1.4, sp / 14)); const go = (v, to, up, dn) => v + (to - v) * (1 - Math.exp(-dt * (to > v ? up : dn))); this.ice = go(this.ice, clamp(sn * 0.9 + Math.max(0, rate - 0.45) * 0.3, 0, 1), 0.30, 0.16); this.wet = go(this.wet, clamp(sn * 0.55 + this.ice * 0.35, 0, 1), 0.07, 0.04); const work = st.mode === 'hike' ? 0.62 : st.mode === 'skate' ? 0.4 : sp < 1 ? 0.22 : 0; this.fog = go(this.fog, work * clamp(0.6 - w.tempC * 0.03, 0.4, 1) * (0.7 + 0.3 * w.snowfall) + 0.10 * w.snowfall, 0.05, 0.05 + 0.03 * sp); this.run = go(this.run, Math.min(1, sp / 16), 2, 2);
    this.pressT = Math.max(0, (this.pressT || 0) - dt); this.rest = Math.max(0, (this.rest || 0) - dt); const day = Math.max(0, Math.sin(w.sunElev || 0)) * (w.sunVis ?? 1); this.lit = (this.night || 0) > 0.5 ? 0.12 : Math.min(0.8, 0.35 + 0.7 * day); if (this.cake > 0 && !this.pressT) { this.slide += dt * (0.42 + 0.60 * Math.min(1, sp / 12) + 0.5 * this.slide); this.cake = Math.max(0, this.cake - dt * (0.20 + 0.46 * this.slide)); if (this.cake < 0.01) this.cake = 0; }
  }
  render() { if (!this.on) return; const u = this.p.u, P = this.W.post, s = this.r.getSize(new THREE.Vector2()); u.tS.value = P.ldr ? P.ldr.texture : null; if (!u.tS.value) return; u.uAsp.value = s.x / s.y; u.uWet.value = Math.max(0, this.wet - 0.03) * this.amount; u.uFog.value = this.fog * this.amount; u.uRun.value = this.run; u.uT.value = this.t; u.uAmt.value = this.edge[0]; u.uFrame.value = this.edge[1]; u.uCake.value = this.cake * this.amount; u.uSlide.value = this.slide; u.uSeed.value = this.seed; u.uLit.value = this.lit ?? 0.6; this.p.render(this.r, null); }
}
